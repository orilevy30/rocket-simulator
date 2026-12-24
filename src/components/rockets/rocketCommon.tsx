import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Environment, Html, Lightformer, Line, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { RocketPartLayout } from '../../data/rocketTypes';
import {
  getBlueprintErrorMaterial,
  getBlueprintErrorWireMaterial,
  getBlueprintGhostMaterial,
  getBlueprintWireMaterial,
} from './materials';

export type BlueprintSlotState = 'placed' | 'empty' | 'error';

export interface RocketModelProps {
  explodeAmount: number;
  cutawayMode: boolean;
  showLabels: boolean;
  selectedPartId: string | null;
  hiddenParts?: Record<string, boolean>;
  blueprintSlots?: Record<string, BlueprintSlotState>;
  onSelectPart?: (id: string) => void;
  onDoubleClickPart?: (id: string) => void;
  onClickSlot?: (partId: string) => void;
}

export interface SharedAnimState {
  explode: number;
  cutaway: number;
}

export interface PartComponentProps {
  part: RocketPartLayout;
  accentColor: string;
  animRef: React.MutableRefObject<SharedAnimState>;
  cutawayMode: boolean;
  explodeAmount: number;
  showLabels: boolean;
  isSelected: boolean;
  isHidden: boolean;
  slotState?: BlueprintSlotState;
  onSelectPart?: (id: string) => void;
  onDoubleClickPart?: (id: string) => void;
  onClickSlot?: (partId: string) => void;
}

/** No-op raycast used for front cutaway windows so clicks pass through to internals */
export const noopRaycast = () => null;

/** Stable hoisted userData constants so R3F never overwrites mesh.userData on re-renders */
export const USER_DATA_OUTER = { isOuterShell: true };
export const USER_DATA_PRESERVE = { preserveEmissive: true };
export const USER_DATA_SKIP_SLOT = { skipSlotSwap: true, preserveEmissive: true };
export const USER_DATA_OUTER_PRESERVE = { isOuterShell: true, preserveEmissive: true };

/** Front cutaway window centered toward the default hero camera azimuth (~30 deg) */
export const CUTAWAY_FRONT_START = -0.64;
export const CUTAWAY_FRONT_LENGTH = 2.4;
export const CUTAWAY_REAR_START = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH;
export const CUTAWAY_REAR_LENGTH = Math.PI * 2 - CUTAWAY_FRONT_LENGTH;

interface SavedMeshState {
  material: THREE.Material | THREE.Material[];
  castShadow: boolean;
  receiveShadow: boolean;
}
const origMeshStateMap = new WeakMap<THREE.Mesh, SavedMeshState>();

interface BaseEmissiveState {
  color: THREE.Color;
  intensity: number;
}
const baseEmissiveMap = new WeakMap<THREE.Material, BaseEmissiveState>();

/** Frame-rate-independent damping for explode & cutaway transitions */
export function useRocketAnimState(
  explodeAmount: number,
  cutawayMode: boolean
): React.MutableRefObject<SharedAnimState> {
  const animRef = useRef<SharedAnimState>({
    explode: explodeAmount,
    cutaway: cutawayMode ? 1 : 0,
  });

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const factor = 1 - Math.exp(-8 * delta);
    animRef.current.explode = THREE.MathUtils.lerp(animRef.current.explode, explodeAmount, factor);
    animRef.current.cutaway = THREE.MathUtils.lerp(
      animRef.current.cutaway,
      cutawayMode ? 1 : 0,
      factor
    );
  });

  return animRef;
}

/**
 * WeakMap-backed visual effect hook:
 * - Swaps meshes into holographic Blueprint Slot wireframes when slotState is 'empty' or 'error'
 * - Triggers tactile pop when placed in Builder Lab
 * - Smoothly modulates hover / selection emissive highlights without mutating mesh.userData
 */
export function useRocketVisualEffects(
  contentRef: React.RefObject<THREE.Group>,
  accentHex: string,
  options: {
    isSelected: boolean;
    isHovered: boolean;
    slotState?: BlueprintSlotState;
  }
) {
  const { isSelected, isHovered, slotState } = options;
  const highlightRef = useRef(0);
  const accentColor = useMemo(() => new THREE.Color(accentHex), [accentHex]);
  const prevSlotRef = useRef<BlueprintSlotState | undefined>(slotState);
  const popScaleRef = useRef(1);

  useLayoutEffect(() => {
    const group = contentRef.current;
    if (!group) return;

    const prev = prevSlotRef.current;
    if ((prev === 'empty' || prev === 'error') && slotState === 'placed') {
      popScaleRef.current = 0.91;
    }
    prevSlotRef.current = slotState;

    const isGhost = slotState === 'empty' || slotState === 'error';
    const solidMat = slotState === 'error' ? getBlueprintErrorMaterial() : getBlueprintGhostMaterial();
    const wireMat = slotState === 'error' ? getBlueprintErrorWireMaterial() : getBlueprintWireMaterial();

    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.skipSlotSwap) return;

      if (isGhost) {
        if (!origMeshStateMap.has(obj)) {
          origMeshStateMap.set(obj, {
            material: obj.material,
            castShadow: obj.castShadow,
            receiveShadow: obj.receiveShadow,
          });
        }
        obj.material = obj.userData.isOuterShell ? wireMat : solidMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      } else {
        const saved = origMeshStateMap.get(obj);
        if (saved) {
          obj.material = saved.material;
          obj.castShadow = saved.castShadow;
          obj.receiveShadow = saved.receiveShadow;
          origMeshStateMap.delete(obj);
        }
      }
    });
  }, [contentRef, slotState]);

  useFrame((state, rawDelta) => {
    const group = contentRef.current;
    if (!group) return;
    const delta = Math.min(rawDelta, 0.1);

    // Subtle horizontal shake when an incompatible part is tested on an error slot
    if (slotState === 'error') {
      group.position.x = Math.sin(state.clock.elapsedTime * 36) * 0.06;
    } else if (group.position.x !== 0) {
      group.position.x = 0;
    }

    // Tactile pop recovery on placement
    if (Math.abs(popScaleRef.current - 1) > 0.001) {
      popScaleRef.current = THREE.MathUtils.lerp(
        popScaleRef.current,
        1,
        1 - Math.exp(-10 * delta)
      );
      group.scale.setScalar(popScaleRef.current);
    } else if (group.scale.x !== 1) {
      group.scale.setScalar(1);
    }

    if (slotState === 'empty' || slotState === 'error') return;

    const targetHighlight = isSelected ? 0.16 : isHovered ? 0.08 : 0;
    const prev = highlightRef.current;
    if (Math.abs(targetHighlight - prev) < 0.001 && targetHighlight === 0) return;

    const next = THREE.MathUtils.lerp(prev, targetHighlight, 1 - Math.exp(-11 * delta));
    highlightRef.current = next;

    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.preserveEmissive) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
        let base = baseEmissiveMap.get(mat);
        if (!base) {
          base = {
            color: mat.emissive.clone(),
            intensity: mat.emissiveIntensity,
          };
          baseEmissiveMap.set(mat, base);
        }

        if (next > 0.002) {
          mat.emissive.copy(base.color).lerp(accentColor, Math.min(0.65, next * 2.8));
          mat.emissiveIntensity = base.intensity + next;
        } else {
          mat.emissive.copy(base.color);
          mat.emissiveIntensity = base.intensity;
        }
      }
    });
  });
}

/** Glowing wireframe ring indicator for Builder Lab empty/error blueprint slots */
export interface BlueprintSlotGhostProps {
  radius: number;
  height: number;
  state: 'empty' | 'error';
  label?: string;
}

export const BlueprintSlotGhost: React.FC<BlueprintSlotGhostProps> = ({
  radius,
  height,
  state,
}) => {
  const ringRef = useRef<THREE.Mesh>(null);
  const color = state === 'error' ? '#f87171' : '#38bdf8';

  useFrame((clockState) => {
    if (!ringRef.current) return;
    const mat = ringRef.current.material as THREE.MeshBasicMaterial;
    const pulse = 0.42 + 0.25 * Math.sin(clockState.clock.elapsedTime * (state === 'error' ? 12 : 3.2));
    mat.opacity = pulse;
  });

  return (
    <group>
      <mesh
        ref={ringRef}
        position={[0, height / 2, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        raycast={noopRaycast}
        userData={USER_DATA_SKIP_SLOT}
      >
        <torusGeometry args={[radius + 0.06, 0.022, 8, 40]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </group>
  );
};

/** Formal Hebrew RTL 3D callout label (zero emojis) with thin engineering leader line */
export interface PartLabelProps {
  part: RocketPartLayout;
  accentColor: string;
  anchor: [number, number, number];
  labelPos: [number, number, number];
  isSelected: boolean;
  onSelect?: () => void;
}

export const PartLabel: React.FC<PartLabelProps> = ({
  part,
  accentColor,
  anchor,
  labelPos,
  isSelected,
  onSelect,
}) => {
  const isRightSide = labelPos[0] >= anchor[0];

  return (
    <group>
      <mesh position={anchor} raycast={noopRaycast} userData={USER_DATA_SKIP_SLOT}>
        <sphereGeometry args={[0.044, 12, 12]} />
        <meshBasicMaterial color={isSelected ? '#ffffff' : accentColor} />
      </mesh>

      <Line
        points={[anchor, labelPos]}
        color={isSelected ? '#e0f2fe' : accentColor}
        lineWidth={isSelected ? 1.8 : 1.1}
        transparent
        opacity={isSelected ? 0.95 : 0.6}
      />

      <Html
        position={labelPos}
        center={false}
        zIndexRange={[10, 0]}
        style={{
          pointerEvents: 'auto',
          transform: isRightSide ? 'translate(6px, -50%)' : 'translate(calc(-100% - 6px), -50%)',
        }}
      >
        <button
          type="button"
          dir="rtl"
          onClick={(e) => {
            e.stopPropagation();
            onSelect?.();
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            padding: '4px 10px',
            borderRadius: '9999px',
            background: isSelected ? 'rgba(14, 28, 52, 0.95)' : 'rgba(10, 16, 30, 0.86)',
            border: `1px solid ${isSelected ? accentColor : 'rgba(148, 163, 184, 0.34)'}`,
            boxShadow: isSelected
              ? `0 0 16px ${accentColor}55, 0 4px 14px rgba(2, 6, 23, 0.72)`
              : '0 4px 12px rgba(2, 6, 23, 0.62)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            color: isSelected ? '#f8fafc' : '#e2e8f0',
            fontSize: '11.5px',
            fontWeight: isSelected ? 600 : 500,
            lineHeight: 1.25,
            whiteSpace: 'nowrap',
            cursor: 'pointer',
            transition: 'all 150ms ease',
            fontFamily: "var(--font-sans, 'Heebo', sans-serif)",
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: accentColor,
              boxShadow: `0 0 8px ${accentColor}`,
              flexShrink: 0,
            }}
          />
          <span>{part.name}</span>
        </button>
      </Html>
    </group>
  );
};

/**
 * Seamless 360-deg open-ended outer cylinder shell (ZERO coplanar end-cap z-fighting)
 * that smoothly transitions into an unobstructed front cutaway window in X-Ray mode.
 */
export interface CutawayCylinderShellProps {
  radiusTop: number;
  radiusBottom: number;
  height: number;
  radialSegments?: number;
  color: string;
  map?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  roughness?: number;
  metalness?: number;
  slotState?: BlueprintSlotState;
  passThroughInCutaway?: boolean;
  animRef: React.MutableRefObject<SharedAnimState>;
  rearOpacity?: number;
  frontOpacity?: number;
}

export const CutawayCylinderShell: React.FC<CutawayCylinderShellProps> = ({
  radiusTop,
  radiusBottom,
  height,
  radialSegments = 56,
  color,
  map,
  roughnessMap,
  bumpMap,
  bumpScale = 0.012,
  roughness = 0.36,
  metalness = 0.24,
  slotState,
  passThroughInCutaway = false,
  animRef,
  rearOpacity = 0.34,
  frontOpacity = 0.06,
}) => {
  const solidMeshRef = useRef<THREE.Mesh>(null);
  const cutawayGroupRef = useRef<THREE.Group>(null);
  const rearMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const frontMatRef = useRef<THREE.MeshPhysicalMaterial>(null);
  const edgeMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);

  const yCenter = height / 2;
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const edgePositions = useMemo(() => {
    const rMid = (radiusTop + radiusBottom) / 2 + 0.004;
    const a1 = CUTAWAY_FRONT_START;
    const a2 = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH;
    return [
      { pos: [Math.sin(a1) * rMid, yCenter, Math.cos(a1) * rMid] as [number, number, number], rotY: a1 },
      { pos: [Math.sin(a2) * rMid, yCenter, Math.cos(a2) * rMid] as [number, number, number], rotY: a2 },
    ];
  }, [radiusTop, radiusBottom, yCenter]);

  useFrame(() => {
    if (isGhostSlot) {
      if (solidMeshRef.current) solidMeshRef.current.visible = true;
      if (cutawayGroupRef.current) cutawayGroupRef.current.visible = false;
      return;
    }

    const c = animRef.current.cutaway;
    const showCutaway = c > 0.015;

    if (solidMeshRef.current) solidMeshRef.current.visible = !showCutaway;
    if (cutawayGroupRef.current) cutawayGroupRef.current.visible = showCutaway;

    if (showCutaway) {
      if (rearMatRef.current) rearMatRef.current.opacity = THREE.MathUtils.lerp(1, rearOpacity, c);
      if (frontMatRef.current) frontMatRef.current.opacity = THREE.MathUtils.lerp(0.55, frontOpacity, c);
      for (const em of edgeMatRefs.current) {
        if (em) em.opacity = c * 0.6;
      }
    }
  });

  const rearRaycast = passThroughInCutaway ? noopRaycast : THREE.Mesh.prototype.raycast;

  return (
    <group>
      <mesh
        ref={solidMeshRef}
        position={[0, yCenter, 0]}
        castShadow
        receiveShadow
        userData={USER_DATA_OUTER}
      >
        <cylinderGeometry args={[radiusTop, radiusBottom, height, radialSegments, 1, true]} />
        <meshStandardMaterial
          color={color}
          map={map}
          roughnessMap={roughnessMap}
          bumpMap={bumpMap}
          bumpScale={bumpScale}
          roughness={roughness}
          metalness={metalness}
          side={THREE.DoubleSide}
        />
      </mesh>

      <group ref={cutawayGroupRef} visible={false}>
        <mesh position={[0, yCenter, 0]} raycast={rearRaycast} userData={USER_DATA_OUTER}>
          <cylinderGeometry
            args={[
              radiusTop,
              radiusBottom,
              height,
              40,
              1,
              true,
              CUTAWAY_REAR_START,
              CUTAWAY_REAR_LENGTH,
            ]}
          />
          <meshStandardMaterial
            ref={rearMatRef}
            color={color}
            map={map}
            bumpMap={bumpMap}
            bumpScale={bumpScale}
            roughness={roughness}
            metalness={metalness}
            transparent
            opacity={rearOpacity}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        <mesh
          position={[0, yCenter, 0]}
          raycast={noopRaycast}
          userData={USER_DATA_OUTER_PRESERVE}
        >
          <cylinderGeometry
            args={[
              radiusTop,
              radiusBottom,
              height,
              32,
              1,
              true,
              CUTAWAY_FRONT_START,
              CUTAWAY_FRONT_LENGTH,
            ]}
          />
          <meshPhysicalMaterial
            ref={frontMatRef}
            color="#bae6fd"
            roughness={0.12}
            metalness={0.1}
            transparent
            opacity={frontOpacity}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        {edgePositions.map((edge, idx) => (
          <mesh
            key={idx}
            position={edge.pos}
            rotation={[0, edge.rotY, 0]}
            raycast={noopRaycast}
            userData={USER_DATA_SKIP_SLOT}
          >
            <boxGeometry args={[0.012, height, 0.012]} />
            <meshBasicMaterial
              ref={(el) => {
                edgeMatRefs.current[idx] = el;
              }}
              color="#38bdf8"
              transparent
              opacity={0.55}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
};

/** Shared wrapper for every part across Liquid, Solid, and Hybrid models */
export interface RocketPartWrapperProps extends PartComponentProps {
  children: React.ReactNode;
  customLabel?: React.ReactNode;
  anchorRadius?: number;
  disableClickInCutaway?: boolean;
}

export const RocketPartWrapper: React.FC<RocketPartWrapperProps> = ({
  part,
  accentColor,
  animRef,
  cutawayMode,
  explodeAmount,
  showLabels,
  isSelected,
  isHidden,
  slotState,
  onSelectPart,
  onDoubleClickPart,
  onClickSlot,
  children,
  customLabel,
  anchorRadius,
  disableClickInCutaway = false,
}) => {
  const outerGroupRef = useRef<THREE.Group>(null);
  const contentRef = useRef<THREE.Group>(null);
  const [isHovered, setIsHovered] = useState(false);

  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  useRocketVisualEffects(contentRef, accentColor, {
    isSelected,
    isHovered,
    slotState,
  });

  useFrame(() => {
    const g = outerGroupRef.current;
    if (!g) return;
    const e = animRef.current.explode;
    g.position.set(
      part.explodedOffset[0] * e,
      part.baseY + part.explodedOffset[1] * e,
      part.explodedOffset[2] * e
    );
  });

  const blockSelect = disableClickInCutaway && cutawayMode && explodeAmount < 0.2;

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (isGhostSlot) {
      if (onClickSlot) {
        e.stopPropagation();
        onClickSlot(part.id);
      }
      return;
    }
    if (blockSelect) return;
    e.stopPropagation();
    onSelectPart?.(part.id);
  };

  const handleDoubleClick = (e: ThreeEvent<MouseEvent>) => {
    if (isGhostSlot || blockSelect) return;
    e.stopPropagation();
    onDoubleClickPart?.(part.id);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    if (blockSelect) return;
    if (isGhostSlot && !onClickSlot) return;
    e.stopPropagation();
    setIsHovered(true);
    document.body.style.cursor = 'pointer';
  };

  const handlePointerOut = () => {
    if (isHovered) {
      setIsHovered(false);
      document.body.style.cursor = 'auto';
    }
  };

  const effAnchorR = anchorRadius ?? part.radius;
  const labelSide = part.labelOffset[0] >= 0 ? 1 : -1;
  const defaultAnchor: [number, number, number] = [
    labelSide * (effAnchorR + 0.03),
    part.height / 2,
    0,
  ];
  const defaultLabelPos: [number, number, number] = [
    part.labelOffset[0],
    part.height / 2 + part.labelOffset[1],
    part.labelOffset[2],
  ];

  return (
    <group ref={outerGroupRef} position={[0, part.baseY, 0]} visible={!isHidden}>
      <group
        ref={contentRef}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      >
        {children}
      </group>

      {(slotState === 'empty' || slotState === 'error') && !isHidden && (
        <BlueprintSlotGhost radius={part.radius} height={part.height} state={slotState} />
      )}

      {showLabels && !isHidden && !isGhostSlot && (
        customLabel ?? (
          <PartLabel
            part={part}
            accentColor={accentColor}
            anchor={defaultAnchor}
            labelPos={defaultLabelPos}
            isSelected={isSelected}
            onSelect={() => onSelectPart?.(part.id)}
          />
        )
      )}
    </group>
  );
};

/** Helper to create PartComponentProps cleanly for any rocket model */
export function buildPartProps(
  part: RocketPartLayout,
  accentColor: string,
  animRef: React.MutableRefObject<SharedAnimState>,
  modelProps: RocketModelProps
): PartComponentProps {
  return {
    part,
    accentColor,
    animRef,
    cutawayMode: modelProps.cutawayMode,
    explodeAmount: modelProps.explodeAmount,
    showLabels: modelProps.showLabels,
    isSelected: modelProps.selectedPartId === part.id,
    isHidden: Boolean(modelProps.hiddenParts?.[part.id]),
    slotState: modelProps.blueprintSlots?.[part.id],
    onSelectPart: modelProps.onSelectPart,
    onDoubleClickPart: modelProps.onDoubleClickPart,
    onClickSlot: modelProps.onClickSlot,
  };
}

/** Subtle deep-space starfield particles */
const StudioStarfield: React.FC = () => {
  const pointsRef = useRef<THREE.Points>(null);

  const { positions, colors } = useMemo(() => {
    const count = 650;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let seed = 2026;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palette = [
      new THREE.Color('#e2e8f0'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#cbd5e1'),
      new THREE.Color('#fde68a'),
    ];
    for (let i = 0; i < count; i++) {
      const r = 60 + rand() * 55;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const c = palette[Math.floor(rand() * palette.length)];
      const b = 0.45 + rand() * 0.55;
      col[i * 3] = c.r * b;
      col[i * 3 + 1] = c.g * b;
      col[i * 3 + 2] = c.b * b;
    }
    return { positions: pos, colors: col };
  }, []);

  useFrame((_, rawDelta) => {
    if (pointsRef.current) {
      pointsRef.current.rotation.y += Math.min(rawDelta, 0.1) * 0.005;
    }
  });

  return (
    <points ref={pointsRef} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.2}
        vertexColors
        transparent
        opacity={0.68}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  );
};

/** Clean dark engineering studio lighting + procedural Lightformer softboxes + circular launch-bay floor */
export interface StudioEnvironmentProps {
  floorY?: number;
  showFloor?: boolean;
  showStars?: boolean;
}

export const StudioEnvironment: React.FC<StudioEnvironmentProps> = ({
  floorY = -12.5,
  showFloor = true,
  showStars = true,
}) => {
  const floorRef = useRef<THREE.Group>(null);

  useFrame((_, rawDelta) => {
    if (!floorRef.current) return;
    floorRef.current.position.y = THREE.MathUtils.lerp(
      floorRef.current.position.y,
      floorY,
      1 - Math.exp(-8 * Math.min(rawDelta, 0.1))
    );
  });

  return (
    <>
      <ambientLight intensity={0.35} color="#cbd5e1" />
      <hemisphereLight args={['#c8e2ff', '#162033', 0.68]} />

      <directionalLight
        position={[15, 19, 16]}
        intensity={2.2}
        color="#fff8ee"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={2}
        shadow-camera-far={65}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-bias={-0.0004}
      />

      {/* Cool aerospace rim light */}
      <directionalLight position={[-16, 8, -14]} intensity={1.55} color="#38bdf8" />
      {/* Warm bounce fill */}
      <directionalLight position={[-11, -7, 12]} intensity={0.62} color="#fdba74" />

      <Environment resolution={256} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#f8fafc"
          position={[0, 14, 4]}
          rotation={[Math.PI / 2.4, 0, 0]}
          scale={[18, 5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.6}
          color="#fff7ed"
          position={[14, 4, 10]}
          rotation={[0, -Math.PI / 3, 0]}
          scale={[6, 20, 1]}
        />
        <Lightformer
          form="rect"
          intensity={2.4}
          color="#38bdf8"
          position={[-14, 2, -8]}
          rotation={[0, (Math.PI * 2) / 3, 0]}
          scale={[5, 22, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.1}
          color="#fbbf24"
          position={[0, -14, 2]}
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[12, 12, 1]}
        />
      </Environment>

      {showStars && <StudioStarfield />}

      {showFloor && (
        <group ref={floorRef} position={[0, floorY, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[18, 64]} />
            <meshStandardMaterial
              color="#070d1a"
              roughness={0.85}
              metalness={0.25}
              transparent
              opacity={0.72}
            />
          </mesh>
          <gridHelper args={[32, 32, '#1e3a5f', '#0f1d33']} position={[0, 0.01, 0]} />
          {[2.4, 5.2, 8.8].map((radius, idx) => (
            <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
              <ringGeometry args={[radius - 0.035, radius + 0.035, 64]} />
              <meshBasicMaterial
                color={idx === 0 ? '#38bdf8' : '#1e3a5f'}
                transparent
                opacity={idx === 0 ? 0.34 : 0.24}
                depthWrite={false}
              />
            </mesh>
          ))}
        </group>
      )}
    </>
  );
};

/**
 * Automatic Box3-based dynamic camera framer with smooth lerp and instant manual override on OrbitControls onStart.
 */
export interface DynamicCameraFramerProps {
  targetRef: React.RefObject<THREE.Object3D>;
  /** Change this string/number key whenever framing should recalculate (e.g. rocketType, partId, mode, resetTrigger) */
  frameKey: string | number;
  /** Optional scale multiplier for framing distance (default 1.38 for comfortable studio margin) */
  padding?: number;
  /** Optional explicit explode factor (0..1) so overview smoothly zooms out as parts spread apart */
  explodeAmount?: number;
  /** Optional focus target override when a user selects a specific part */
  focusTarget?: [number, number, number] | null;
  focusDistance?: number | null;
  /** Preferred hero viewing direction (normalized internally) */
  viewDirection?: [number, number, number];
  minDistance?: number;
  maxDistance?: number;
  /** Snap immediately on first mount without animating from origin */
  snapOnFirstFrame?: boolean;
}

export const DynamicCameraFramer: React.FC<DynamicCameraFramerProps> = ({
  targetRef,
  frameKey,
  padding = 1.48,
  explodeAmount = 0,
  focusTarget = null,
  focusDistance = null,
  viewDirection = [15, 2.2, 26],
  minDistance = 2.0,
  maxDistance = 80,
  snapOnFirstFrame = true,
}) => {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera, size } = useThree();

  const heroDir = useMemo(
    () => new THREE.Vector3(...viewDirection).normalize(),
    [viewDirection[0], viewDirection[1], viewDirection[2]]
  );

  const transitionRef = useRef<{
    active: boolean;
    targetPos: THREE.Vector3;
    targetLookAt: THREE.Vector3;
  }>({
    active: false,
    targetPos: new THREE.Vector3(16, 2.2, 28),
    targetLookAt: new THREE.Vector3(0, 0, 0),
  });

  const hasMountedRef = useRef(false);
  const prevExplodeRef = useRef(explodeAmount);
  const baseFrameDistRef = useRef<number | null>(null);
  const baseFrameCenterRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));

  // Recompute Box3 framing whenever frameKey changes
  useEffect(() => {
    const computeBoxFraming = () => {
      const obj = targetRef.current;
      if (!obj) return false;

      obj.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return false;

      const center = new THREE.Vector3();
      const boxSize = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(boxSize);

      const fovRad =
        camera instanceof THREE.PerspectiveCamera
          ? THREE.MathUtils.degToRad(camera.fov)
          : THREE.MathUtils.degToRad(40);
      const aspect = Math.max(0.5, size.width / Math.max(1, size.height));
      const vTan = Math.tan(fovRad / 2);
      const hTan = vTan * aspect;

      const distV = (boxSize.y * 0.5) / vTan;
      const horizExtent = Math.max(boxSize.x, boxSize.z) * 0.5;
      const distH = horizExtent / hTan;

      const dist = Math.max(minDistance + 0.5, Math.max(distV, distH) * padding);

      // Shift lookAt slightly upward so top nose tips never tuck behind the top-center mode/propulsion bar
      const desiredLookAt = center.clone();
      desiredLookAt.y += boxSize.y * 0.045;

      baseFrameDistRef.current = dist;
      baseFrameCenterRef.current.copy(desiredLookAt);

      const desiredPos = desiredLookAt.clone().addScaledVector(heroDir, dist);

      if (!hasMountedRef.current && snapOnFirstFrame) {
        hasMountedRef.current = true;
        camera.position.copy(desiredPos);
        if (controlsRef.current) {
          controlsRef.current.target.copy(desiredLookAt);
          controlsRef.current.update();
        }
        transitionRef.current.active = false;
      } else {
        hasMountedRef.current = true;
        transitionRef.current.targetLookAt.copy(desiredLookAt);
        transitionRef.current.targetPos.copy(desiredPos);
        transitionRef.current.active = true;
      }
      return true;
    };

    // Defer by one animation frame so freshly mounted model geometry has updated world matrices
    const rafId = requestAnimationFrame(() => {
      computeBoxFraming();
    });
    return () => cancelAnimationFrame(rafId);
  }, [frameKey, padding, heroDir, camera, size.width, size.height, minDistance, snapOnFirstFrame, targetRef]);

  // Smoothly scale overview framing distance when explodeAmount changes (and no part focus override is active)
  useEffect(() => {
    if (explodeAmount === prevExplodeRef.current) return;
    prevExplodeRef.current = explodeAmount;
    if (focusTarget) return;

    const baseDist = baseFrameDistRef.current;
    if (!baseDist) return;

    const lookAt = baseFrameCenterRef.current.clone();
    lookAt.y += 0.25 * explodeAmount;

    const currentTarget = controlsRef.current?.target ?? lookAt;
    const offset = camera.position.clone().sub(currentTarget);
    const dir = offset.lengthSq() > 0.25 ? offset.normalize() : heroDir.clone();

    const dist = baseDist * (1 + 0.36 * explodeAmount);
    transitionRef.current.targetLookAt.copy(lookAt);
    transitionRef.current.targetPos.copy(lookAt).addScaledVector(dir, dist);
    transitionRef.current.active = true;
  }, [explodeAmount, focusTarget, camera, heroDir]);

  // Smoothly zoom to a selected part when focusTarget & focusDistance are provided
  useEffect(() => {
    if (!focusTarget || !focusDistance) return;
    const lookAt = new THREE.Vector3(...focusTarget);
    const currentTarget = controlsRef.current?.target ?? new THREE.Vector3();
    const horiz = new THREE.Vector3(
      camera.position.x - currentTarget.x,
      0,
      camera.position.z - currentTarget.z
    );
    const dir =
      horiz.lengthSq() > 0.25
        ? new THREE.Vector3(horiz.x, 0.16, horiz.z).normalize()
        : heroDir.clone();

    transitionRef.current.targetLookAt.copy(lookAt);
    transitionRef.current.targetPos.copy(lookAt).addScaledVector(dir, focusDistance);
    transitionRef.current.active = true;
  }, [focusTarget?.[0], focusTarget?.[1], focusTarget?.[2], focusDistance, camera, heroDir]);

  useFrame((_, rawDelta) => {
    const controls = controlsRef.current;
    const tr = transitionRef.current;
    if (!controls || !tr.active) return;

    const delta = Math.min(rawDelta, 0.1);
    const alpha = 1 - Math.exp(-5.5 * delta);

    camera.position.lerp(tr.targetPos, alpha);
    controls.target.lerp(tr.targetLookAt, alpha);
    controls.update();

    if (
      camera.position.distanceTo(tr.targetPos) < 0.025 &&
      controls.target.distanceTo(tr.targetLookAt) < 0.025
    ) {
      camera.position.copy(tr.targetPos);
      controls.target.copy(tr.targetLookAt);
      controls.update();
      tr.active = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.06}
      rotateSpeed={0.78}
      zoomSpeed={0.9}
      panSpeed={0.75}
      minDistance={minDistance}
      maxDistance={maxDistance}
      maxPolarAngle={Math.PI * 0.94}
      minPolarAngle={Math.PI * 0.05}
      onStart={() => {
        transitionRef.current.active = false;
      }}
    />
  );
};

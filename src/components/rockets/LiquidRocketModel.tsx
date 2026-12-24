import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ROCKET_TYPES } from '../../data/rocketTypes';
import { ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import { LAB_COLORS, getLabTextures } from './materials';
import {
  CutawayCylinderShell,
  PartComponentProps,
  PartLabel,
  RocketModelProps,
  RocketPartWrapper,
  USER_DATA_OUTER,
  USER_DATA_PRESERVE,
  buildPartProps,
  noopRaycast,
  useRocketAnimState,
} from './rocketCommon';

const LIQUID_CONFIG = ROCKET_TYPES.liquid;
const BODY_R = LIQUID_CONFIG.bodyRadius; // 0.92
const FAIRING_R = LIQUID_CONFIG.fairingRadius ?? 1.12; // 1.12 (bulged wider than body!)

/* ============================================================================
 * 1. BULGED PAYLOAD FAIRING (baseY 14.6, height 5.1, r 0.92 -> 1.12 -> tip)
 * ============================================================================ */

function bulgedFairingRadius(y: number, totalHeight: number): number {
  const taperH = 0.56;
  const barrelTop = 2.15;
  if (y <= taperH) {
    // Smooth aerodynamic flare from slender body (0.92) out to bulged fairing (1.12)
    const t = Math.max(0, y / taperH);
    const smooth = t * t * (3 - 2 * t);
    return THREE.MathUtils.lerp(BODY_R, FAIRING_R, smooth);
  }
  if (y <= barrelTop) {
    return FAIRING_R;
  }
  const t = Math.min(1, (y - barrelTop) / (totalHeight - barrelTop));
  const r = FAIRING_R * Math.pow(Math.max(0, 1 - Math.pow(t, 1.85)), 0.68);
  return Math.max(0.002, r);
}

const LiquidFairingPart: React.FC<PartComponentProps> = (props) => {
  const { part, accentColor, animRef, cutawayMode, explodeAmount, slotState, isSelected, onSelectPart } =
    props;
  const textures = useMemo(() => getLabTextures(), []);

  const leftHalfRef = useRef<THREE.Group>(null);
  const rightHalfRef = useRef<THREE.Group>(null);
  const leftOuterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightOuterMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const leftInnerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightInnerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const labelShiftRef = useRef<THREE.Group>(null);

  const splitOffsetX = part.splitOffsetX ?? 1.7;
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const { rightOuterGeo, leftOuterGeo, rightInnerGeo, leftInnerGeo, ribHeights } = useMemo(() => {
    const steps = 40;
    const outerPts: THREE.Vector2[] = [];
    const innerPts: THREE.Vector2[] = [];
    const wall = 0.052;

    for (let i = 0; i <= steps; i++) {
      const y = (i / steps) * part.height;
      outerPts.push(new THREE.Vector2(bulgedFairingRadius(y, part.height), y));
    }
    for (let i = 0; i <= steps - 2; i++) {
      const y = 0.03 + (i / (steps - 2)) * (part.height - 0.16);
      const rIn = Math.max(0.003, bulgedFairingRadius(y, part.height) - wall);
      innerPts.push(new THREE.Vector2(rIn, y));
    }

    return {
      rightOuterGeo: new THREE.LatheGeometry(outerPts, 28, 0, Math.PI),
      leftOuterGeo: new THREE.LatheGeometry(outerPts, 28, Math.PI, Math.PI),
      rightInnerGeo: new THREE.LatheGeometry(innerPts, 24, 0, Math.PI),
      leftInnerGeo: new THREE.LatheGeometry(innerPts, 24, Math.PI, Math.PI),
      ribHeights: [0.64, 1.4, 2.25, 3.35],
    };
  }, [part.height]);

  useFrame(() => {
    const e = animRef.current.explode;
    const c = animRef.current.cutaway;
    const dx = splitOffsetX * e;

    if (leftHalfRef.current) leftHalfRef.current.position.x = -dx;
    if (rightHalfRef.current) rightHalfRef.current.position.x = dx;
    if (labelShiftRef.current) labelShiftRef.current.position.x = dx;

    if (!isGhostSlot) {
      const transparent = c > 0.015;
      const outerOp = transparent ? THREE.MathUtils.lerp(1, 0.16, c) : 1;
      const innerOp = transparent ? THREE.MathUtils.lerp(1, 0.11, c) : 1;

      for (const mat of [leftOuterMatRef.current, rightOuterMatRef.current]) {
        if (!mat) continue;
        if (mat.transparent !== transparent) {
          mat.transparent = transparent;
          mat.depthWrite = !transparent;
          mat.needsUpdate = true;
        }
        mat.opacity = outerOp;
      }
      for (const mat of [leftInnerMatRef.current, rightInnerMatRef.current]) {
        if (!mat) continue;
        if (mat.transparent !== transparent) {
          mat.transparent = transparent;
          mat.depthWrite = !transparent;
          mat.needsUpdate = true;
        }
        mat.opacity = innerOp;
      }
    }
  });

  const passThroughRaycast =
    !isGhostSlot && cutawayMode && explodeAmount < 0.2
      ? noopRaycast
      : THREE.Mesh.prototype.raycast;

  const renderHalf = (
    side: 'left' | 'right',
    ref: React.RefObject<THREE.Group>,
    outerGeo: THREE.LatheGeometry,
    innerGeo: THREE.LatheGeometry,
    outerMatRef: React.RefObject<THREE.MeshStandardMaterial>,
    innerMatRef: React.RefObject<THREE.MeshStandardMaterial>
  ) => {
    const isRight = side === 'right';
    return (
      <group ref={ref}>
        <mesh
          geometry={outerGeo}
          castShadow
          receiveShadow
          raycast={passThroughRaycast}
          userData={USER_DATA_OUTER}
        >
          <meshStandardMaterial
            ref={outerMatRef}
            color={LAB_COLORS.whiteAluminum}
            map={textures.aerospaceWhiteMap}
            roughnessMap={textures.aerospaceWhiteRoughness}
            bumpMap={textures.aerospaceWhiteBump}
            bumpScale={0.01}
            roughness={0.33}
            metalness={0.22}
          />
        </mesh>

        <mesh geometry={innerGeo} raycast={passThroughRaycast}>
          <meshStandardMaterial
            ref={innerMatRef}
            color={LAB_COLORS.acousticLiner}
            roughness={0.78}
            metalness={0.12}
            side={THREE.BackSide}
          />
        </mesh>

        {ribHeights.map((ry, idx) => {
          const r = bulgedFairingRadius(ry, part.height) - 0.06;
          return (
            <mesh
              key={idx}
              position={[0, ry, 0]}
              rotation={[Math.PI / 2, 0, isRight ? -Math.PI / 2 : Math.PI / 2]}
              raycast={passThroughRaycast}
            >
              <torusGeometry args={[r, 0.018, 8, 28, Math.PI]} />
              <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.4} metalness={0.75} />
            </mesh>
          );
        })}

        {/* Separation flange & pneumatic latches */}
        {[1, -1].map((zSign) => (
          <group key={zSign}>
            <mesh
              position={[isRight ? 0.014 : -0.014, 1.35, zSign * (FAIRING_R - 0.028)]}
              raycast={passThroughRaycast}
            >
              <boxGeometry args={[0.026, 1.5, 0.05]} />
              <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.8} />
            </mesh>
            {[0.95, 1.78].map((ly, li) => (
              <mesh
                key={li}
                position={[isRight ? 0.032 : -0.032, ly, zSign * (FAIRING_R - 0.075)]}
                rotation={[0, 0, Math.PI / 2]}
                raycast={passThroughRaycast}
              >
                <cylinderGeometry args={[0.022, 0.022, 0.08, 10]} />
                <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.3} metalness={0.86} />
              </mesh>
            ))}
          </group>
        ))}

        {/* Bottom docking collar arc at r = 0.92 */}
        <mesh
          position={[0, 0.026, 0]}
          rotation={[Math.PI / 2, 0, isRight ? -Math.PI / 2 : Math.PI / 2]}
          raycast={passThroughRaycast}
        >
          <torusGeometry args={[BODY_R + 0.008, 0.024, 10, 28, Math.PI]} />
          <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.36} metalness={0.8} />
        </mesh>
      </group>
    );
  };

  const customLabel = (
    <group ref={labelShiftRef}>
      <PartLabel
        part={part}
        accentColor={accentColor}
        anchor={[0.88, part.height * 0.66, 0]}
        labelPos={[2.4, part.height * 0.7, 0]}
        isSelected={isSelected}
        onSelect={() => onSelectPart?.(part.id)}
      />
    </group>
  );

  return (
    <RocketPartWrapper {...props} customLabel={customLabel} disableClickInCutaway>
      {renderHalf('right', rightHalfRef, rightOuterGeo, rightInnerGeo, rightOuterMatRef, rightInnerMatRef)}
      {renderHalf('left', leftHalfRef, leftOuterGeo, leftInnerGeo, leftOuterMatRef, leftInnerMatRef)}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 2. PAYLOAD / SATELLITE (baseY 14.8, height 3.1)
 * ============================================================================ */

const LiquidPayloadPart: React.FC<PartComponentProps> = (props) => {
  const textures = useMemo(() => getLabTextures(), []);

  const dishGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new THREE.Vector2(t * 0.38, 0.14 * t * t));
    }
    return new THREE.LatheGeometry(pts, 28);
  }, []);

  return (
    <RocketPartWrapper {...props} anchorRadius={0.7}>
      {/* Payload Adapter Fitting (PAF) cone */}
      <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.62, 0.6, 28]} />
        <meshStandardMaterial
          color={LAB_COLORS.brushedSteel}
          map={textures.brushedMetalMap}
          bumpMap={textures.brushedMetalBump}
          bumpScale={0.01}
          roughness={0.35}
          metalness={0.82}
        />
      </mesh>
      <mesh position={[0, 0.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.43, 0.03, 10, 28]} />
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.32} metalness={0.84} />
      </mesh>

      {/* Octagonal Gold MLI Satellite Bus */}
      <mesh position={[0, 1.32, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.54, 0.56, 1.4, 8]} />
        <meshStandardMaterial
          color={LAB_COLORS.goldMli}
          map={textures.goldMliMap}
          bumpMap={textures.goldMliBump}
          bumpScale={0.04}
          roughness={0.34}
          metalness={0.86}
        />
      </mesh>
      <mesh position={[0, 2.04, 0]} castShadow>
        <cylinderGeometry args={[0.55, 0.55, 0.05, 8]} />
        <meshStandardMaterial color={LAB_COLORS.carbonFiber} map={textures.carbonFiberMap} roughness={0.5} metalness={0.3} />
      </mesh>

      {/* Folded Solar Array Wings */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.6, 1.34, 0]}>
          <mesh castShadow>
            <boxGeometry args={[0.055, 1.28, 0.58]} />
            <meshStandardMaterial color="#1e3a8a" map={textures.solarCellMap} roughness={0.22} metalness={0.55} />
          </mesh>
          <mesh position={[0, 0.65, 0]}>
            <boxGeometry args={[0.068, 0.03, 0.6]} />
            <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.3} metalness={0.85} />
          </mesh>
          <mesh position={[0, -0.65, 0]}>
            <boxGeometry args={[0.068, 0.03, 0.6]} />
            <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.3} metalness={0.85} />
          </mesh>
        </group>
      ))}

      {/* Optical Payload Sensor */}
      <group position={[0, 1.36, 0.52]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh castShadow>
          <cylinderGeometry args={[0.16, 0.18, 0.16, 20]} />
          <meshStandardMaterial color="#1e293b" roughness={0.35} metalness={0.75} />
        </mesh>
        <mesh position={[0, 0.085, 0]}>
          <cylinderGeometry args={[0.135, 0.135, 0.02, 20]} />
          <meshPhysicalMaterial color="#0ea5e9" emissive="#0369a1" emissiveIntensity={0.35} roughness={0.08} clearcoat={1} />
        </mesh>
      </group>

      {/* Parabolic High-Gain Dish */}
      <group position={[0.08, 2.38, 0.06]} rotation={[0.45, 0.25, -0.18]}>
        <mesh geometry={dishGeo} castShadow>
          <meshStandardMaterial color="#f1f5f9" roughness={0.28} metalness={0.4} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 0.17, 0]}>
          <cylinderGeometry args={[0.022, 0.04, 0.28, 12]} />
          <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.85} />
        </mesh>
      </group>
      <mesh position={[0.04, 2.2, 0.02]}>
        <cylinderGeometry args={[0.035, 0.045, 0.3, 12]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.84} />
      </mesh>

      {/* Telemetry Mast */}
      <group position={[-0.26, 2.06, -0.14]}>
        <mesh position={[0, 0.48, 0]}>
          <cylinderGeometry args={[0.016, 0.024, 0.96, 10]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.3} metalness={0.85} />
        </mesh>
        <mesh position={[0, 0.98, 0]}>
          <sphereGeometry args={[0.032, 12, 12]} />
          <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.25} metalness={0.88} />
        </mesh>
      </group>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 3. GNC AVIONICS RING (baseY 13.7, height 0.9, r 0.92)
 * ============================================================================ */

const LiquidAvionicsPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const harnessGeo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = 0.58 + Math.sin(a * 4) * 0.04;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0.26 + Math.cos(a * 4) * 0.04, Math.sin(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 56, 0.02, 8, true);
  }, []);

  return (
    <RocketPartWrapper {...props}>
      <CutawayCylinderShell
        radiusTop={BODY_R}
        radiusBottom={BODY_R}
        height={part.height}
        color={LAB_COLORS.carbonFiber}
        map={textures.carbonFiberMap}
        bumpMap={textures.carbonFiberBump}
        bumpScale={0.016}
        roughness={0.48}
        metalness={0.32}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.38}
      />

      {[0.038, part.height - 0.038].map((fy, idx) => (
        <mesh key={idx} position={[0, fy, 0]}>
          <cylinderGeometry args={[BODY_R + 0.014, BODY_R + 0.014, 0.052, 48, 1, true]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.34} metalness={0.82} side={THREE.DoubleSide} />
        </mesh>
      ))}

      <mesh position={[0, 0.14, 0]}>
        <cylinderGeometry args={[0.8, 0.8, 0.045, 32]} />
        <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.7} />
      </mesh>
      <mesh position={[0, 0.76, 0]}>
        <cylinderGeometry args={[0.78, 0.78, 0.04, 32]} />
        <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.7} />
      </mesh>

      {/* Central Gyro / IMU block */}
      <mesh position={[0, 0.45, 0]} castShadow>
        <boxGeometry args={[0.34, 0.36, 0.34]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.3} metalness={0.85} />
      </mesh>

      {/* 4 Exposed Flight Computer PCBs */}
      {[0.4, 1.97, 3.54, 5.11].map((angle, idx) => (
        <group
          key={idx}
          position={[Math.cos(angle) * 0.54, 0.45, Math.sin(angle) * 0.54]}
          rotation={[0, -angle + Math.PI / 2, 0]}
        >
          <mesh castShadow>
            <boxGeometry args={[0.38, 0.36, 0.032]} />
            <meshStandardMaterial color="#10b981" map={textures.pcbMap} bumpMap={textures.pcbBump} bumpScale={0.015} roughness={0.4} metalness={0.35} />
          </mesh>
          <mesh position={[0.12, 0.12, 0.024]} userData={USER_DATA_PRESERVE}>
            <sphereGeometry args={[0.02, 8, 8]} />
            <meshStandardMaterial color="#34d399" emissive="#10b981" emissiveIntensity={2.2} />
          </mesh>
        </group>
      ))}

      <mesh geometry={harnessGeo}>
        <meshStandardMaterial color="#eab308" roughness={0.3} metalness={0.86} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 4. UPPER STAGE & VACUUM ENGINE (baseY 11.0, height 2.7, r 0.92)
 * ============================================================================ */

const LiquidUpperStagePart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const vacBellGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      pts.push(new THREE.Vector2(0.14 + 0.35 * Math.pow(1 - t, 0.72), 0.06 + t * 0.72));
    }
    return new THREE.LatheGeometry(pts, 28);
  }, []);

  return (
    <RocketPartWrapper {...props}>
      <CutawayCylinderShell
        radiusTop={BODY_R}
        radiusBottom={BODY_R}
        height={part.height}
        color={LAB_COLORS.whiteAluminum}
        map={textures.aerospaceWhiteMap}
        roughnessMap={textures.aerospaceWhiteRoughness}
        bumpMap={textures.aerospaceWhiteBump}
        slotState={slotState}
        animRef={animRef}
      />

      {[0.034, part.height - 0.034].map((ry, i) => (
        <mesh key={i} position={[0, ry, 0]}>
          <cylinderGeometry args={[BODY_R + 0.012, BODY_R + 0.012, 0.048, 48, 1, true]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.82} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* Upper Stage LOX Dome Tank */}
      <group position={[0, 2.15, 0]}>
        <mesh scale={[0.78, 0.42, 0.78]}>
          <sphereGeometry args={[1, 28, 18]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.65} transparent opacity={0.26} depthWrite={false} />
        </mesh>
        <mesh scale={[0.74, 0.38, 0.74]} userData={USER_DATA_PRESERVE}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshPhysicalMaterial color={LAB_COLORS.loxCryoBlue} emissive="#0284c7" emissiveIntensity={0.34} roughness={0.14} transparent opacity={0.72} depthWrite={false} />
        </mesh>
      </group>

      {/* Common bulkhead separator */}
      <mesh position={[0, 1.72, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.76, 0.032, 10, 32]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.82} />
      </mesh>

      {/* Upper Stage RP-1 Dome Tank */}
      <group position={[0, 1.36, 0]}>
        <mesh scale={[0.78, 0.34, 0.78]}>
          <sphereGeometry args={[1, 28, 18]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.65} transparent opacity={0.24} depthWrite={false} />
        </mesh>
        <mesh scale={[0.74, 0.3, 0.74]} userData={USER_DATA_PRESERVE}>
          <sphereGeometry args={[1, 24, 16]} />
          <meshPhysicalMaterial color={LAB_COLORS.rp1Amber} emissive="#b45309" emissiveIntensity={0.25} roughness={0.18} transparent opacity={0.76} depthWrite={false} />
        </mesh>
      </group>

      {/* Feed tube & Vacuum Engine Bell */}
      <mesh position={[0, 1.56, 0]}>
        <cylinderGeometry args={[0.048, 0.048, 1.36, 14]} />
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.86} />
      </mesh>
      <mesh position={[0, 0.88, 0]}>
        <cylinderGeometry args={[0.19, 0.14, 0.22, 18]} />
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.86} />
      </mesh>
      <mesh geometry={vacBellGeo} castShadow>
        <meshStandardMaterial color={LAB_COLORS.inconelNozzle} map={textures.inconelNozzleMap} roughness={0.4} metalness={0.84} side={THREE.DoubleSide} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 5. CARBON-FIBER INTERSTAGE (baseY 9.6, height 1.4, r 0.92)
 * ============================================================================ */

const LiquidInterstagePart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  return (
    <RocketPartWrapper {...props}>
      <CutawayCylinderShell
        radiusTop={BODY_R}
        radiusBottom={BODY_R}
        height={part.height}
        color={LAB_COLORS.carbonFiber}
        map={textures.carbonFiberMap}
        bumpMap={textures.carbonFiberBump}
        bumpScale={0.018}
        roughness={0.48}
        metalness={0.3}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.38}
      />

      {[0.052, part.height - 0.052].map((ry, idx) => (
        <group key={idx} position={[0, ry, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[BODY_R + 0.018, BODY_R + 0.018, 0.072, 48, 1, true]} />
            <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.32} metalness={0.84} side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[BODY_R + 0.02, 0.016, 8, 48]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.88} />
          </mesh>
        </group>
      ))}

      {/* 16 vertical external structural stringers */}
      {Array.from({ length: 16 }).map((_, i) => {
        const a = (i / 16) * Math.PI * 2;
        const r = BODY_R + 0.006;
        return (
          <mesh key={i} position={[Math.sin(a) * r, part.height / 2, Math.cos(a) * r]} rotation={[0, a, 0]}>
            <boxGeometry args={[0.022, part.height - 0.16, 0.02]} />
            <meshStandardMaterial color="#273142" roughness={0.5} metalness={0.45} />
          </mesh>
        );
      })}

      {/* Internal pneumatic pusher ring */}
      <mesh position={[0, part.height * 0.52, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.74, 0.028, 10, 32]} />
        <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.38} metalness={0.8} />
      </mesh>
      {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((a, i) => (
        <mesh key={i} position={[Math.cos(a) * 0.62, part.height * 0.62, Math.sin(a) * 0.62]}>
          <cylinderGeometry args={[0.04, 0.04, 0.66, 12]} />
          <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.32} metalness={0.84} />
        </mesh>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 6. CRYOGENIC LOX TANK (baseY 5.7, height 3.9, r 0.92 + frost + Raceway)
 * ============================================================================ */

const LiquidLoxTankPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const baffleGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.8, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.46, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.032, bevelEnabled: false, curveSegments: 32 });
    geo.rotateX(Math.PI / 2);
    return geo;
  }, []);

  return (
    <RocketPartWrapper {...props}>
      {/* Frost-textured white aerospace outer skin */}
      <CutawayCylinderShell
        radiusTop={BODY_R}
        radiusBottom={BODY_R}
        height={part.height}
        color={LAB_COLORS.loxFrostWhite}
        map={textures.loxFrostMap}
        roughnessMap={textures.loxFrostRoughness}
        bumpMap={textures.loxFrostBump}
        bumpScale={0.018}
        roughness={0.44}
        metalness={0.18}
        slotState={slotState}
        animRef={animRef}
      />

      {/* Exterior Raceway cable/pneumatic conduit running along +X side */}
      <group position={[BODY_R + 0.025, part.height / 2, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.055, part.height - 0.06, 0.11]} />
          <meshStandardMaterial color="#cbd5e1" map={textures.brushedMetalMap} roughness={0.35} metalness={0.76} />
        </mesh>
        {[-1.4, -0.45, 0.45, 1.4].map((cy, ci) => (
          <mesh key={ci} position={[0.01, cy, 0]}>
            <boxGeometry args={[0.068, 0.06, 0.14]} />
            <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.4} metalness={0.8} />
          </mesh>
        ))}
      </group>

      {[0.032, part.height - 0.032].map((ry, i) => (
        <mesh key={i} position={[0, ry, 0]}>
          <cylinderGeometry args={[BODY_R + 0.01, BODY_R + 0.01, 0.046, 48, 1, true]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.82} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* Inner pressure vessel + ellipsoidal domes */}
      <mesh position={[0, part.height / 2, 0]}>
        <cylinderGeometry args={[0.82, 0.82, 2.9, 36, 1, true]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.24} metalness={0.62} transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 3.4, 0]} scale={[0.82, 0.36, 0.82]}>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.72} transparent opacity={0.36} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.5, 0]} scale={[0.82, 0.36, 0.82]}>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.72} transparent opacity={0.36} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>

      {/* Cryogenic LOX liquid volume */}
      <mesh position={[0, 1.85, 0]} userData={USER_DATA_PRESERVE}>
        <cylinderGeometry args={[0.78, 0.78, 2.7, 36]} />
        <meshPhysicalMaterial color={LAB_COLORS.loxCryoBlue} emissive="#0284c7" emissiveIntensity={0.34} roughness={0.14} transparent opacity={0.6} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.5, 0]} scale={[0.78, 0.33, 0.78]} userData={USER_DATA_PRESERVE}>
        <sphereGeometry args={[1, 24, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshPhysicalMaterial color={LAB_COLORS.loxCryoBlue} emissive="#0284c7" emissiveIntensity={0.34} roughness={0.14} transparent opacity={0.62} depthWrite={false} />
      </mesh>

      {/* 4 Anti-slosh baffles */}
      {[1.0, 1.65, 2.3, 2.95].map((by, idx) => (
        <mesh key={idx} position={[0, by, 0]} geometry={baffleGeo}>
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.32} metalness={0.84} />
        </mesh>
      ))}

      {/* Central insulated transfer standpipe */}
      <mesh position={[0, part.height / 2, 0]}>
        <cylinderGeometry args={[0.07, 0.07, part.height - 0.24, 16]} />
        <meshStandardMaterial color="#cbd5e1" map={textures.brushedMetalMap} roughness={0.3} metalness={0.86} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 7. LIQUID FUEL TANK RP-1 (baseY 2.3, height 3.4, r 0.92 + Raceway + Downcomer)
 * ============================================================================ */

const LiquidFuelTankPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const { downcomerA, downcomerB } = useMemo(() => {
    const buildPipe = (angle: number) => {
      const r = 0.855;
      const pts = [
        new THREE.Vector3(Math.sin(angle) * 0.42, 3.34, Math.cos(angle) * 0.42),
        new THREE.Vector3(Math.sin(angle) * r, 2.9, Math.cos(angle) * r),
        new THREE.Vector3(Math.sin(angle + 0.14) * r, 1.7, Math.cos(angle + 0.14) * r),
        new THREE.Vector3(Math.sin(angle) * r, 0.5, Math.cos(angle) * r),
        new THREE.Vector3(Math.sin(angle) * 0.42, 0.04, Math.cos(angle) * 0.42),
      ];
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.038, 10, false);
    };
    return { downcomerA: buildPipe(-0.15), downcomerB: buildPipe(1.18) };
  }, []);

  return (
    <RocketPartWrapper {...props}>
      <CutawayCylinderShell
        radiusTop={BODY_R}
        radiusBottom={BODY_R}
        height={part.height}
        color={LAB_COLORS.whiteAluminum}
        map={textures.fuelTankMap}
        roughnessMap={textures.aerospaceWhiteRoughness}
        bumpMap={textures.aerospaceWhiteBump}
        slotState={slotState}
        animRef={animRef}
      />

      {/* Raceway conduit continuation aligned with LOX tank */}
      <group position={[BODY_R + 0.025, part.height / 2, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.055, part.height - 0.06, 0.11]} />
          <meshStandardMaterial color="#cbd5e1" map={textures.brushedMetalMap} roughness={0.35} metalness={0.76} />
        </mesh>
        {[-1.15, 0, 1.15].map((cy, ci) => (
          <mesh key={ci} position={[0.01, cy, 0]}>
            <boxGeometry args={[0.068, 0.06, 0.14]} />
            <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.4} metalness={0.8} />
          </mesh>
        ))}
      </group>

      {[0.032, part.height - 0.032].map((ry, i) => (
        <mesh key={i} position={[0, ry, 0]}>
          <cylinderGeometry args={[BODY_R + 0.01, BODY_R + 0.01, 0.046, 48, 1, true]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.82} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {/* Inner fuel pressure vessel & domes */}
      <mesh position={[0, 1.7, 0]}>
        <cylinderGeometry args={[0.79, 0.79, 2.4, 36, 1, true]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.62} transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 2.9, 0]} scale={[0.79, 0.34, 0.79]}>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.7} transparent opacity={0.35} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.5, 0]} scale={[0.79, 0.34, 0.79]}>
        <sphereGeometry args={[1, 28, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.7} transparent opacity={0.35} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>

      {/* Warm Amber RP-1 Fuel Volume */}
      <mesh position={[0, 1.56, 0]} userData={USER_DATA_PRESERVE}>
        <cylinderGeometry args={[0.75, 0.75, 2.12, 36]} />
        <meshPhysicalMaterial color={LAB_COLORS.rp1Amber} emissive="#b45309" emissiveIntensity={0.26} roughness={0.18} transparent opacity={0.68} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.5, 0]} scale={[0.75, 0.31, 0.75]} userData={USER_DATA_PRESERVE}>
        <sphereGeometry args={[1, 24, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshPhysicalMaterial color={LAB_COLORS.rp1Amber} emissive="#b45309" emissiveIntensity={0.26} roughness={0.18} transparent opacity={0.68} depthWrite={false} />
      </mesh>

      {/* Structural ring frames + central LOX tunnel + 2 curved copper Downcomers */}
      {[1.0, 1.7, 2.4].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.77, 0.024, 10, 32]} />
          <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.82} />
        </mesh>
      ))}
      <mesh position={[0, 1.7, 0]}>
        <cylinderGeometry args={[0.075, 0.075, 3.3, 16]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.32} metalness={0.86} />
      </mesh>
      <mesh geometry={downcomerA} castShadow>
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.28} metalness={0.88} />
      </mesh>
      <mesh geometry={downcomerB} castShadow>
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.28} metalness={0.88} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 8. TURBOPUMP & COMBUSTION CHAMBER (baseY 1.0, height 1.3, r 0.92)
 * ============================================================================ */

const LiquidTurbopumpPart: React.FC<PartComponentProps> = (props) => {
  const { animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const { chamberGeo, pipes } = useMemo(() => {
    const pts = [
      new THREE.Vector2(0.44, 0.0),
      new THREE.Vector2(0.5, 0.1),
      new THREE.Vector2(0.54, 0.22),
      new THREE.Vector2(0.55, 0.54),
      new THREE.Vector2(0.58, 0.6),
      new THREE.Vector2(0.48, 0.6),
    ];
    const c1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.36, 1.24, 0.24),
      new THREE.Vector3(-0.48, 0.94, 0.3),
      new THREE.Vector3(-0.3, 0.68, 0.22),
      new THREE.Vector3(-0.22, 0.42, 0.16),
    ]);
    const c2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.38, 1.24, 0.2),
      new THREE.Vector3(0.5, 0.92, 0.28),
      new THREE.Vector3(0.32, 0.66, 0.2),
      new THREE.Vector3(0.24, 0.42, 0.14),
    ]);
    const c3 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.14, 1.22, -0.38),
      new THREE.Vector3(0.42, 0.96, -0.34),
      new THREE.Vector3(0.44, 0.68, -0.1),
      new THREE.Vector3(0.22, 0.5, 0.02),
    ]);
    return {
      chamberGeo: new THREE.LatheGeometry(pts, 36),
      pipes: {
        copperA: new THREE.TubeGeometry(c1, 24, 0.038, 10, false),
        copperB: new THREE.TubeGeometry(c2, 24, 0.038, 10, false),
        steelA: new THREE.TubeGeometry(c3, 24, 0.034, 10, false),
      },
    };
  }, []);

  return (
    <RocketPartWrapper {...props}>
      {/* Upper aft thrust-skirt shroud enclosing turbopump bay (y = 0.48..1.30) */}
      <group position={[0, 0.48, 0]}>
        <CutawayCylinderShell
          radiusTop={BODY_R}
          radiusBottom={0.89}
          height={0.82}
          color={LAB_COLORS.whiteAluminum}
          map={textures.aerospaceWhiteMap}
          bumpMap={textures.aerospaceWhiteBump}
          roughness={0.36}
          metalness={0.3}
          slotState={slotState}
          animRef={animRef}
        />
      </group>

      {/* Open-ended aft thrust-skirt collar bands */}
      <mesh position={[0, 1.265, 0]}>
        <cylinderGeometry args={[BODY_R + 0.012, BODY_R + 0.012, 0.05, 48, 1, true]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.34} metalness={0.84} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0.52, 0]}>
        <cylinderGeometry args={[0.905, 0.9, 0.06, 48, 1, true]} />
        <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.38} metalness={0.8} side={THREE.DoubleSide} />
      </mesh>

      {/* Turbopump volute & main impeller housing */}
      <mesh position={[0, 0.92, 0]} castShadow>
        <cylinderGeometry args={[0.23, 0.25, 0.56, 24]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.28} metalness={0.88} />
      </mesh>
      <mesh position={[0, 0.98, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.28, 0.056, 12, 28]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.88} />
      </mesh>
      <mesh position={[0, 0.74, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.29, 0.048, 12, 28]} />
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.86} />
      </mesh>

      {/* Gas generator preburner */}
      <mesh position={[0.42, 0.92, 0.24]} castShadow>
        <cylinderGeometry args={[0.11, 0.12, 0.38, 16]} />
        <meshStandardMaterial color={LAB_COLORS.darkTitanium} map={textures.brushedMetalMap} roughness={0.34} metalness={0.85} />
      </mesh>

      {/* Curved copper & steel plumbing + crimson actuator valves */}
      <mesh geometry={pipes.copperA} castShadow>
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.28} metalness={0.88} />
      </mesh>
      <mesh geometry={pipes.copperB} castShadow>
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.28} metalness={0.88} />
      </mesh>
      <mesh geometry={pipes.steelA} castShadow>
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.3} metalness={0.86} />
      </mesh>
      {[
        [-0.4, 0.92, 0.28] as [number, number, number],
        [0.28, 0.8, 0.36] as [number, number, number],
      ].map((pos, idx) => (
        <mesh key={idx} position={pos}>
          <cylinderGeometry args={[0.06, 0.06, 0.11, 14]} />
          <meshStandardMaterial color={LAB_COLORS.valveCrimson} roughness={0.35} metalness={0.62} />
        </mesh>
      ))}

      {/* Copper Combustion Chamber & Coaxial Injector Plate (y = 0.00..0.60) */}
      <mesh geometry={chamberGeo} castShadow receiveShadow>
        <meshStandardMaterial color={LAB_COLORS.copper} map={textures.brushedMetalMap} roughness={0.28} metalness={0.88} />
      </mesh>
      {[0.18, 0.52].map((my, i) => (
        <mesh key={i} position={[0, my, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.565, 0.036, 12, 32]} />
          <meshStandardMaterial color={LAB_COLORS.bronze} roughness={0.3} metalness={0.88} />
        </mesh>
      ))}
      <mesh position={[0, 0.26, 0]} userData={USER_DATA_PRESERVE}>
        <cylinderGeometry args={[0.35, 0.28, 0.42, 20]} />
        <meshStandardMaterial color="#fb923c" emissive="#ea580c" emissiveIntensity={1.5} roughness={0.4} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 9. DE LAVAL NOZZLE & GIMBAL RING (baseY -0.85, height 1.85, r 0.86)
 * ============================================================================ */

function liquidNozzleRadius(y: number, height: number): number {
  const throatY = height * 0.84;
  if (y <= throatY) {
    const t = y / throatY;
    return 0.3 + 0.55 * Math.pow(1 - t, 0.62);
  }
  const t = (y - throatY) / (height - throatY);
  return 0.3 + 0.14 * t * t;
}

const LiquidNozzlePart: React.FC<PartComponentProps> = (props) => {
  const { part } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const { outerBellGeo, innerBellGeo, coolingRings } = useMemo(() => {
    const steps = 32;
    const outerPts: THREE.Vector2[] = [];
    const innerPts: THREE.Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const y = (i / steps) * part.height;
      const r = liquidNozzleRadius(y, part.height);
      outerPts.push(new THREE.Vector2(r, y));
      innerPts.push(new THREE.Vector2(Math.max(0.05, r - 0.03), y));
    }
    return {
      outerBellGeo: new THREE.LatheGeometry(outerPts, 48),
      innerBellGeo: new THREE.LatheGeometry(innerPts, 40),
      coolingRings: [0.08, 0.32, 0.58, 0.86, 1.14, 1.4, 1.6],
    };
  }, [part.height]);

  return (
    <RocketPartWrapper {...props} anchorRadius={0.84}>
      <mesh geometry={outerBellGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <meshStandardMaterial
          color={LAB_COLORS.inconelNozzle}
          map={textures.inconelNozzleMap}
          bumpMap={textures.inconelNozzleBump}
          bumpScale={0.02}
          roughness={0.38}
          metalness={0.84}
        />
      </mesh>
      <mesh geometry={innerBellGeo}>
        <meshStandardMaterial color="#181c24" roughness={0.72} metalness={0.45} side={THREE.BackSide} />
      </mesh>

      <mesh position={[0, 0.015, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.835, 0.022, 10, 48]} />
        <meshStandardMaterial color={LAB_COLORS.bronze} roughness={0.32} metalness={0.86} />
      </mesh>

      {/* Regenerative cooling coils */}
      {coolingRings.map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[liquidNozzleRadius(ry, part.height) + 0.018, idx % 3 === 0 ? 0.025 : 0.018, 10, 44]} />
          <meshStandardMaterial
            color={idx % 2 === 0 ? LAB_COLORS.copper : LAB_COLORS.bronze}
            roughness={0.3}
            metalness={0.88}
          />
        </mesh>
      ))}

      {/* Prominent Gimbal Steering Ring & Dual Hydraulic TVC Actuators */}
      <mesh position={[0, part.height - 0.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.5, 0.036, 12, 36]} />
        <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.3} metalness={0.88} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.48, part.height - 0.28, 0.14]} rotation={[0.14, 0, side * 0.28]}>
            <cylinderGeometry args={[0.032, 0.024, 0.62, 12]} />
            <meshStandardMaterial color={LAB_COLORS.brushedSteel} roughness={0.26} metalness={0.9} />
          </mesh>
          <mesh position={[side * 0.56, part.height - 0.52, 0.18]}>
            <sphereGeometry args={[0.045, 10, 10]} />
            <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.86} />
          </mesh>
        </group>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 10. LANDING LEGS & LOW STABILIZER FINS (baseY 0.75, height 2.2, 4 legs)
 * ============================================================================ */

const LiquidLegsPart: React.FC<PartComponentProps> = (props) => {
  const { part, accentColor, animRef, isSelected, onSelectPart } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const legRefs = useRef<(THREE.Group | null)[]>([]);
  const labelShiftRef = useRef<THREE.Group>(null);
  const radialOffset = part.radialOffset ?? 1.6;
  // Mounted at 45/135/225/315 deg so they stay 100% clear of the +X exterior Raceway conduit!
  const legAngles = useMemo(
    () => [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4],
    []
  );

  const legFairingGeo = useMemo(() => {
    // Sleek folded Falcon-9-style aerodynamic carbon landing leg housing
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.0);
    shape.lineTo(0.46, 0.06);
    shape.lineTo(0.32, 0.85);
    shape.lineTo(0.08, 2.16);
    shape.lineTo(0, 2.16);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    geo.translate(0, 0, -0.12);
    return geo;
  }, []);

  useFrame(() => {
    const e = animRef.current.explode;
    const dist = radialOffset * e;
    legRefs.current.forEach((g, i) => {
      if (!g) return;
      const a = legAngles[i];
      g.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    });
    if (labelShiftRef.current) {
      labelShiftRef.current.position.x = -dist * 0.72;
    }
  });

  const customLabel = (
    <group ref={labelShiftRef}>
      <PartLabel
        part={part}
        accentColor={accentColor}
        anchor={[-1.08, 0.85, 0.68]}
        labelPos={[-2.9, 0.75, 0.2]}
        isSelected={isSelected}
        onSelect={() => onSelectPart?.(part.id)}
      />
    </group>
  );

  return (
    <RocketPartWrapper {...props} customLabel={customLabel}>
      {legAngles.map((angle, i) => (
        <group
          key={i}
          ref={(el) => {
            legRefs.current[i] = el;
          }}
        >
          <group rotation={[0, -angle, 0]}>
            <group position={[BODY_R - 0.04, 0, 0]}>
              {/* Main folded carbon-fiber landing leg fairing */}
              <mesh geometry={legFairingGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
                <meshStandardMaterial
                  color={LAB_COLORS.carbonFiber}
                  map={textures.carbonFiberMap}
                  bumpMap={textures.carbonFiberBump}
                  bumpScale={0.015}
                  roughness={0.44}
                  metalness={0.36}
                />
              </mesh>
              {/* Telescoping brushed-titanium hydraulic deployment strut */}
              <mesh position={[0.2, 1.1, 0]} rotation={[0, 0, 0.14]}>
                <cylinderGeometry args={[0.036, 0.042, 1.85, 12]} />
                <meshStandardMaterial color={LAB_COLORS.brushedSteel} map={textures.brushedMetalMap} roughness={0.28} metalness={0.88} />
              </mesh>
              {/* Hinged lower foot-pad hinge block */}
              <mesh position={[0.26, 0.06, 0]} castShadow>
                <boxGeometry args={[0.42, 0.1, 0.28]} />
                <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.38} metalness={0.82} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * ROOT LIQUID PROPELLANT ROCKET (Falcon 9 / Saturn Inspired)
 * ============================================================================ */

export const LiquidRocketModel: React.FC<RocketModelProps> = (props) => {
  const animRef = useRocketAnimState(props.explodeAmount, props.cutawayMode);

  const makeProps = (id: string): PartComponentProps => {
    const layout = LIQUID_CONFIG.partsById[id];
    const accent = ROCKET_PARTS_DATA[id]?.accentColor ?? LIQUID_CONFIG.accentColor;
    return buildPartProps(layout, accent, animRef, props);
  };

  return (
    <group position={[0, -LIQUID_CONFIG.centerY, 0]}>
      <LiquidFairingPart {...makeProps('liq-fairing')} />
      <LiquidPayloadPart {...makeProps('liq-payload')} />
      <LiquidAvionicsPart {...makeProps('liq-avionics')} />
      <LiquidUpperStagePart {...makeProps('liq-upper-stage')} />
      <LiquidInterstagePart {...makeProps('liq-interstage')} />
      <LiquidLoxTankPart {...makeProps('liq-lox-tank')} />
      <LiquidFuelTankPart {...makeProps('liq-fuel-tank')} />
      <LiquidTurbopumpPart {...makeProps('liq-turbopump')} />
      <LiquidNozzlePart {...makeProps('liq-nozzle')} />
      <LiquidLegsPart {...makeProps('liq-legs')} />
    </group>
  );
};

export default LiquidRocketModel;

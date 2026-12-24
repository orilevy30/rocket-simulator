import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Html, Lightformer, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { ROCKET_TYPES, type ExhaustStyle, type RocketPropulsionType } from '../../data/rocketTypes';
import type { SimulationParams, SimulationState } from '../../physics/simulationEngine';
import { LiquidRocketModel } from '../rockets/LiquidRocketModel';
import { SolidRocketModel } from '../rockets/SolidRocketModel';
import { HybridRocketModel } from '../rockets/HybridRocketModel';
import { noopRaycast } from '../rockets/rocketCommon';

export interface FlightSimulatorSceneProps {
  simState: SimulationState;
  simParams: SimulationParams;
  simStateRef?: React.MutableRefObject<SimulationState>;
  showVectors?: boolean;
}

/** Smooth monotonic mapping from physical altitude (m) to scene visual Y so liftoff & high space both look crisp */
function altitudeToVisualY(altitudeM: number): number {
  const h = Math.max(0, altitudeM);
  if (h <= 250) {
    return h * 0.2; // 0..250m -> 0..50 world units (dramatic pass of 22-unit launch tower)
  }
  return 50 + 28 * Math.log1p((h - 250) / 140);
}

function getRocketNozzleToCenter(rocketType: RocketPropulsionType): {
  nozzleOffset: number;
  noseTopOffset: number;
} {
  const cfg = ROCKET_TYPES[rocketType];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of cfg.parts) {
    if (p.baseY < minY) minY = p.baseY;
    if (p.baseY + p.height > maxY) maxY = p.baseY + p.height;
  }
  // Model group is positioned at [0, -cfg.centerY, 0], so bottom is (minY - cfg.centerY)
  return {
    nozzleOffset: cfg.centerY - minY,
    noseTopOffset: maxY - cfg.centerY,
  };
}

/** Dynamic atmosphere sky color + fading space starfield driven by altitude */
const DynamicSkyAndStars: React.FC<{
  stateRef: React.MutableRefObject<SimulationState>;
}> = ({ stateRef }) => {
  const { scene } = useThree();
  const starsRef = useRef<THREE.Points>(null);
  const starMatRef = useRef<THREE.PointsMaterial>(null);

  const colors = useMemo(
    () => ({
      day: new THREE.Color('#2c6bb8'),
      mid: new THREE.Color('#102a63'),
      strato: new THREE.Color('#071029'),
      space: new THREE.Color('#03060f'),
      cur: new THREE.Color('#2c6bb8'),
    }),
    []
  );

  const { positions, starColors } = useMemo(() => {
    const count = 900;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let seed = 4242;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#bae6fd'),
      new THREE.Color('#fde68a'),
      new THREE.Color('#cbd5e1'),
    ];
    for (let i = 0; i < count; i++) {
      const r = 160 + rand() * 110;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) - 20;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const c = palette[Math.floor(rand() * palette.length)];
      const b = 0.55 + rand() * 0.45;
      col[i * 3] = c.r * b;
      col[i * 3 + 1] = c.g * b;
      col[i * 3 + 2] = c.b * b;
    }
    return { positions: pos, starColors: col };
  }, []);

  useEffect(() => {
    scene.background = colors.cur;
    scene.fog = new THREE.FogExp2('#2c6bb8', 0.0022);
    return () => {
      scene.background = null;
      scene.fog = null;
    };
  }, [scene, colors]);

  useFrame(({ camera }) => {
    const altKm = stateRef.current.altitude / 1000;

    if (altKm < 18) {
      colors.cur.copy(colors.day).lerp(colors.mid, altKm / 18);
    } else if (altKm < 48) {
      colors.cur.copy(colors.mid).lerp(colors.strato, (altKm - 18) / 30);
    } else {
      colors.cur.copy(colors.strato).lerp(colors.space, Math.min(1, (altKm - 48) / 27));
    }

    scene.background = colors.cur;
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(colors.cur);
      scene.fog.density = THREE.MathUtils.lerp(0.0024, 0.0001, Math.min(1, altKm / 50));
    }

    if (starsRef.current) {
      // Keep star dome centered around camera so stars stay infinitely distant as rocket climbs
      starsRef.current.position.copy(camera.position);
    }
    if (starMatRef.current) {
      starMatRef.current.opacity = THREE.MathUtils.clamp((altKm - 14) / 38, 0, 0.92);
    }
  });

  return (
    <points ref={starsRef} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[starColors, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={starMatRef}
        size={0.55}
        vertexColors
        transparent
        opacity={0}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  );
};

/** Stationary launch pad, flame trench, hold-down clamps, and umbilical tower at Y = 0 */
const LaunchPadComplex: React.FC<{
  stateRef: React.MutableRefObject<SimulationState>;
  rocketRadius: number;
}> = ({ stateRef, rocketRadius }) => {
  const swingArmRef = useRef<THREE.Group>(null);
  const clampRefs = useRef<(THREE.Group | null)[]>([]);
  const releaseProgressRef = useRef(0);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const phase = stateRef.current.phase;
    const released = phase !== 'prelaunch' && phase !== 'ignition';
    const target = released ? 1 : 0;
    releaseProgressRef.current = THREE.MathUtils.lerp(
      releaseProgressRef.current,
      target,
      1 - Math.exp(-4.5 * delta)
    );
    const r = releaseProgressRef.current;

    if (swingArmRef.current) {
      swingArmRef.current.rotation.y = r * 1.15;
    }
    clampRefs.current.forEach((g) => {
      if (g) g.rotation.z = -r * 0.65;
    });
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Ground desert/coastal apron plane */}
      <mesh position={[0, -0.55, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[120, 64]} />
        <meshStandardMaterial color="#1a2433" roughness={0.92} metalness={0.08} />
      </mesh>

      {/* Concrete octagonal launch pad deck */}
      <mesh position={[0, -0.25, 0]} receiveShadow>
        <cylinderGeometry args={[9.5, 11.2, 0.6, 8]} />
        <meshStandardMaterial color="#334155" roughness={0.85} metalness={0.12} />
      </mesh>

      {/* Dark recessed flame deflector trench */}
      <mesh position={[0, 0.06, 0]}>
        <cylinderGeometry args={[2.6, 2.2, 0.12, 24]} />
        <meshStandardMaterial color="#0f172a" roughness={0.9} metalness={0.2} />
      </mesh>

      {/* Steel launch mount table ring */}
      <mesh position={[0, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[Math.max(1.55, rocketRadius + 0.52), 0.18, 12, 36]} />
        <meshStandardMaterial color="#475569" roughness={0.45} metalness={0.78} />
      </mesh>

      {/* 4 Animated Hold-Down Clamps */}
      {[0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].map((angle, idx) => (
        <group key={idx} rotation={[0, angle, 0]}>
          <group
            position={[Math.max(1.45, rocketRadius + 0.42), 0.25, 0]}
            ref={(el) => {
              clampRefs.current[idx] = el;
            }}
          >
            <mesh position={[0, 0.52, 0]} castShadow>
              <boxGeometry args={[0.26, 1.05, 0.36]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.4} metalness={0.75} />
            </mesh>
            <mesh position={[-0.22, 0.96, 0]}>
              <boxGeometry args={[0.38, 0.18, 0.28]} />
              <meshStandardMaterial color="#ea580c" roughness={0.45} metalness={0.4} />
            </mesh>
          </group>
        </group>
      ))}

      {/* Umbilical Launch Tower standing on -X side */}
      <group position={[-4.8, 0, -0.6]}>
        {/* Concrete base pedestal */}
        <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.4, 1.0, 2.4]} />
          <meshStandardMaterial color="#475569" roughness={0.85} metalness={0.15} />
        </mesh>

        {/* 4 Vertical Steel Lattice Columns */}
        {[
          [-0.85, -0.85],
          [0.85, -0.85],
          [-0.85, 0.85],
          [0.85, 0.85],
        ].map(([cx, cz], i) => (
          <mesh key={i} position={[cx, 11.2, cz]} castShadow>
            <cylinderGeometry args={[0.1, 0.12, 21.2, 8]} />
            <meshStandardMaterial color="#b91c1c" roughness={0.5} metalness={0.6} />
          </mesh>
        ))}

        {/* Horizontal Tower Service Platforms */}
        {[3.2, 6.8, 10.4, 14.0, 17.6, 21.2].map((ty, i) => (
          <mesh key={i} position={[0, ty, 0]} castShadow>
            <boxGeometry args={[2.1, 0.16, 2.1]} />
            <meshStandardMaterial color="#64748b" roughness={0.55} metalness={0.68} />
          </mesh>
        ))}

        {/* Retractable Umbilical Swing Arm */}
        <group ref={swingArmRef} position={[0.85, 11.2, 0.4]}>
          <mesh position={[1.85, 0, 0]} castShadow>
            <boxGeometry args={[3.7, 0.28, 0.34]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.4} metalness={0.65} />
          </mesh>
          <mesh position={[3.65, 0, 0]}>
            <boxGeometry args={[0.25, 0.52, 0.52]} />
            <meshStandardMaterial color="#ea580c" roughness={0.45} metalness={0.4} />
          </mesh>
        </group>

        {/* Lightning Protection Mast */}
        <mesh position={[0, 23.6, 0]}>
          <cylinderGeometry args={[0.025, 0.06, 4.6, 8]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.85} />
        </mesh>
      </group>
    </group>
  );
};

/** Distinct procedural propulsion exhaust plume + instanced smoke/vapor particles */
const ExhaustPlumeSystem: React.FC<{
  exhaustStyle: ExhaustStyle;
  maxThrustN: number;
  stateRef: React.MutableRefObject<SimulationState>;
}> = ({ exhaustStyle, maxThrustN, stateRef }) => {
  const plumeGroupRef = useRef<THREE.Group>(null);
  const outerConeRef = useRef<THREE.Mesh>(null);
  const innerConeRef = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const smokeInstRef = useRef<THREE.InstancedMesh>(null);

  const particleCount = exhaustStyle === 'solid' ? 46 : 22;

  const particles = useMemo(() => {
    const arr: { age: number; life: number; vx: number; vy: number; vz: number; baseScale: number }[] = [];
    for (let i = 0; i < particleCount; i++) {
      const a = (i / particleCount) * Math.PI * 2 * 3.7;
      arr.push({
        age: (i / particleCount) * 1.4,
        life: exhaustStyle === 'solid' ? 1.45 : 0.75,
        vx: Math.cos(a) * (exhaustStyle === 'solid' ? 1.6 : 0.65),
        vy: exhaustStyle === 'solid' ? -9.5 - (i % 5) * 1.4 : -13 - (i % 4) * 1.6,
        vz: Math.sin(a) * (exhaustStyle === 'solid' ? 1.6 : 0.65),
        baseScale: exhaustStyle === 'solid' ? 0.55 + (i % 4) * 0.22 : 0.25 + (i % 3) * 0.1,
      });
    }
    return arr;
  }, [particleCount, exhaustStyle]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((clockState, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const s = stateRef.current;
    const thrustFrac = maxThrustN > 0 ? THREE.MathUtils.clamp(s.thrustN / maxThrustN, 0, 1.1) : 0;
    const isBurning = thrustFrac > 0.02;

    if (plumeGroupRef.current) {
      plumeGroupRef.current.visible = isBurning;
    }

    if (lightRef.current) {
      const flicker = 0.88 + 0.24 * Math.sin(clockState.clock.elapsedTime * 48);
      lightRef.current.intensity = isBurning ? thrustFrac * (exhaustStyle === 'solid' ? 16 : 11) * flicker : 0;
    }

    if (!isBurning) return;

    const t = clockState.clock.elapsedTime;
    const pulse = 0.92 + 0.14 * Math.sin(t * 52) + 0.06 * Math.cos(t * 31);
    const lenScale = (0.35 + thrustFrac * 0.9) * pulse;
    const radScale = 0.75 + thrustFrac * 0.35;

    if (outerConeRef.current) {
      outerConeRef.current.scale.set(radScale, lenScale, radScale);
    }
    if (innerConeRef.current) {
      innerConeRef.current.scale.set(radScale * 0.85, lenScale * 0.95, radScale * 0.85);
    }

    // Update InstancedMesh smoke/exhaust puffs
    if (smokeInstRef.current) {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.age += delta;
        if (p.age > p.life) p.age -= p.life;
        const frac = p.age / p.life;
        const spread = 1 + frac * (exhaustStyle === 'solid' ? 3.4 : 1.5);
        dummy.position.set(p.vx * frac * spread, p.vy * frac * (0.6 + thrustFrac * 0.5), p.vz * frac * spread);
        const sc = p.baseScale * (0.45 + frac * (exhaustStyle === 'solid' ? 2.8 : 1.1)) * Math.sin(frac * Math.PI);
        dummy.scale.setScalar(Math.max(0.01, sc * thrustFrac));
        dummy.updateMatrix();
        smokeInstRef.current.setMatrixAt(i, dummy.matrix);
      }
      smokeInstRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const outerColor =
    exhaustStyle === 'liquid'
      ? '#f97316'
      : exhaustStyle === 'solid'
        ? '#fde047'
        : '#93c5fd';
  const innerColor =
    exhaustStyle === 'liquid'
      ? '#fef9c3'
      : exhaustStyle === 'solid'
        ? '#ffffff'
        : '#fef08a';
  const smokeColor =
    exhaustStyle === 'solid' ? '#cbd5e1' : exhaustStyle === 'hybrid' ? '#bae6fd' : '#e2e8f0';
  const smokeOpacity = exhaustStyle === 'solid' ? 0.64 : exhaustStyle === 'hybrid' ? 0.2 : 0.16;
  const coneRadius = exhaustStyle === 'solid' ? 1.18 : exhaustStyle === 'liquid' ? 0.82 : 0.74;
  const coneLength = exhaustStyle === 'liquid' ? 7.6 : exhaustStyle === 'solid' ? 6.6 : 6.0;

  return (
    <group ref={plumeGroupRef} visible={false}>
      {/* Outer luminous flame envelope */}
      <mesh
        ref={outerConeRef}
        position={[0, -coneLength / 2, 0]}
        rotation={[Math.PI, 0, 0]}
        raycast={noopRaycast}
      >
        <coneGeometry args={[coneRadius, coneLength, 24, 1, true]} />
        <meshBasicMaterial
          color={outerColor}
          transparent
          opacity={exhaustStyle === 'solid' ? 0.88 : 0.76}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* Hot white-gold inner core */}
      <mesh
        ref={innerConeRef}
        position={[0, -coneLength * 0.34, 0]}
        rotation={[Math.PI, 0, 0]}
        raycast={noopRaycast}
      >
        <coneGeometry args={[coneRadius * 0.54, coneLength * 0.68, 20]} />
        <meshBasicMaterial color={innerColor} transparent opacity={0.94} depthWrite={false} />
      </mesh>

      {/* Mach-diamond shock nodes on Liquid engine plume */}
      {exhaustStyle === 'liquid' &&
        [1.1, 2.25, 3.45, 4.65].map((dy, i) => (
          <mesh key={i} position={[0, -dy, 0]} scale={[1 - i * 0.16, 1.4, 1 - i * 0.16]} raycast={noopRaycast}>
            <octahedronGeometry args={[0.36, 1]} />
            <meshBasicMaterial color="#fffbeb" transparent opacity={0.8 - i * 0.12} depthWrite={false} />
          </mesh>
        ))}

      {/* Instanced billowing smoke / exhaust puffs */}
      <instancedMesh ref={smokeInstRef} args={[undefined, undefined, particleCount]} raycast={noopRaycast}>
        <dodecahedronGeometry args={[1, 1]} />
        <meshStandardMaterial color={smokeColor} roughness={0.95} transparent opacity={smokeOpacity} depthWrite={false} />
      </instancedMesh>

      {/* Dynamic warm engine glow illuminating pad & booster */}
      <pointLight
        ref={lightRef}
        position={[0, -1.6, 0]}
        color={exhaustStyle === 'hybrid' ? '#fef08a' : '#fb923c'}
        distance={26}
        decay={1.8}
        intensity={0}
      />
    </group>
  );
};

/** Recovery parachute canopy deploying above nose cone during descent-parachute phase */
const RecoveryParachute: React.FC<{
  noseTopOffset: number;
  stateRef: React.MutableRefObject<SimulationState>;
}> = ({ noseTopOffset, stateRef }) => {
  const groupRef = useRef<THREE.Group>(null);
  const deployRef = useRef(0);

  const canopyGeo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const angle = t * (Math.PI * 0.52);
      pts.push(new THREE.Vector2(Math.sin(angle) * 3.1, Math.cos(angle) * 1.9));
    }
    return new THREE.LatheGeometry(pts, 28);
  }, []);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const active = stateRef.current.phase === 'descent-parachute';
    deployRef.current = THREE.MathUtils.lerp(
      deployRef.current,
      active ? 1 : 0,
      1 - Math.exp(-4.5 * delta)
    );
    if (groupRef.current) {
      groupRef.current.visible = deployRef.current > 0.02;
      groupRef.current.scale.setScalar(Math.max(0.01, deployRef.current));
    }
  });

  const shroudCount = 8;

  return (
    <group ref={groupRef} position={[0, noseTopOffset + 0.1, 0]} visible={false}>
      {/* Orange canopy dome */}
      <mesh geometry={canopyGeo} position={[0, 4.4, 0]} raycast={noopRaycast}>
        <meshStandardMaterial color="#f97316" roughness={0.55} side={THREE.DoubleSide} />
      </mesh>
      {/* Crisp white equatorial band on canopy */}
      <mesh position={[0, 4.75, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={noopRaycast}>
        <torusGeometry args={[3.04, 0.08, 8, 28]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.5} />
      </mesh>
      {/* 8 Shroud suspension lines */}
      {Array.from({ length: shroudCount }).map((_, i) => {
        const a = (i / shroudCount) * Math.PI * 2;
        const topX = Math.cos(a) * 2.95;
        const topZ = Math.sin(a) * 2.95;
        const len = Math.hypot(topX, 4.4, topZ);
        const dir = new THREE.Vector3(topX, 4.4, topZ).normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        return (
          <mesh
            key={i}
            position={[topX / 2, 2.2, topZ / 2]}
            quaternion={quat}
            raycast={noopRaycast}
          >
            <cylinderGeometry args={[0.018, 0.018, len, 6]} />
            <meshBasicMaterial color="#e2e8f0" />
          </mesh>
        );
      })}
    </group>
  );
};

/** Memoized static 3D rocket mount so live telemetry updates never re-render the rocket mesh tree */
const STATIC_SIM_MODEL_PROPS = {
  explodeAmount: 0,
  cutawayMode: false,
  showLabels: false,
  selectedPartId: null,
};

const MemoizedSimRocket = React.memo<{ rocketType: RocketPropulsionType }>(({ rocketType }) => {
  if (rocketType === 'liquid') return <LiquidRocketModel {...STATIC_SIM_MODEL_PROPS} />;
  if (rocketType === 'solid') return <SolidRocketModel {...STATIC_SIM_MODEL_PROPS} />;
  return <HybridRocketModel {...STATIC_SIM_MODEL_PROPS} />;
});

/** Single dynamic 3D force vector arrow with unit-height scaled cylinder (zero geometry recreation) */
interface ForceVectorArrowProps {
  xOffset: number;
  color: string;
  label: string;
  directionSign: 1 | -1; // +1 up, -1 down
  magnitudeN: number;
  referenceN: number;
  visible: boolean;
}

const ForceVectorArrow: React.FC<ForceVectorArrowProps> = ({
  xOffset,
  color,
  label,
  directionSign,
  magnitudeN,
  referenceN,
  visible,
}) => {
  if (!visible || magnitudeN < 100) return null;

  const norm = THREE.MathUtils.clamp(magnitudeN / Math.max(1, referenceN), 0.14, 1.6);
  const shaftLen = 1.6 + norm * 3.8;
  const tipH = 0.65;
  const totalLen = shaftLen + tipH;
  const kN = Math.round(magnitudeN / 1000).toLocaleString('en-US');

  return (
    <group position={[xOffset, 0, 0]}>
      {/* Unit-height shaft scaled smoothly along Y (zero CylinderGeometry reallocation) */}
      <mesh
        position={[0, (directionSign * shaftLen) / 2, 0]}
        scale={[1, shaftLen, 1]}
        raycast={noopRaycast}
      >
        <cylinderGeometry args={[0.095, 0.095, 1, 12]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.75} roughness={0.25} />
      </mesh>
      {/* Arrow head cone */}
      <mesh
        position={[0, directionSign * (shaftLen + tipH / 2), 0]}
        rotation={[directionSign === 1 ? 0 : Math.PI, 0, 0]}
        raycast={noopRaycast}
      >
        <coneGeometry args={[0.26, tipH, 16]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.85} roughness={0.22} />
      </mesh>

      {/* Formal Hebrew Vector Label */}
      <Html
        position={[xOffset >= 0 ? 0.55 : -0.55, directionSign * Math.min(totalLen * 0.85, 5.2), 0]}
        center
        zIndexRange={[12, 0]}
      >
        <div
          dir="rtl"
          style={{
            padding: '3px 9px',
            borderRadius: '9999px',
            background: 'rgba(8, 14, 28, 0.88)',
            border: `1px solid ${color}`,
            boxShadow: `0 0 12px ${color}44`,
            color: '#f8fafc',
            fontSize: '11px',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            fontFamily: "var(--font-sans, 'Heebo', sans-serif)",
          }}
        >
          <span>{label}: </span>
          <span style={{ fontFamily: 'var(--font-mono, monospace)', direction: 'ltr', unicodeBidi: 'isolate' }}>
            {kN} kN
          </span>
        </div>
      </Html>
    </group>
  );
};

/** Inner 3D scene contents managing rocket flight motion, exhaust, vectors, and camera tracking */
const SimulatorWorld: React.FC<{
  simState: SimulationState;
  simParams: SimulationParams;
  stateRef: React.MutableRefObject<SimulationState>;
  showVectors: boolean;
}> = ({ simState, simParams, stateRef, showVectors }) => {
  const rocketType = simParams.rocketType;
  const cfg = ROCKET_TYPES[rocketType];
  const { nozzleOffset, noseTopOffset } = useMemo(
    () => getRocketNozzleToCenter(rocketType),
    [rocketType]
  );

  const controlsRef = useRef<OrbitControlsImpl>(null);
  const rocketRigRef = useRef<THREE.Group>(null);
  const lastVisualYRef = useRef(0);
  const { camera } = useThree();

  // Re-frame nicely on the launch pad whenever rocket type changes
  useEffect(() => {
    const startY = nozzleOffset;
    const dist = Math.max(22, cfg.totalHeight * 1.45);
    camera.position.set(dist * 0.62, startY + 2.5, dist * 0.88);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, startY, 0);
      controlsRef.current.update();
    }
    lastVisualYRef.current = 0;
  }, [rocketType, nozzleOffset, cfg.totalHeight, camera]);

  // Smoothly move rocket vertically and track camera delta without fighting user OrbitControls
  useFrame((clockState) => {
    const s = stateRef.current;
    const visualY = altitudeToVisualY(s.altitude);

    if (rocketRigRef.current) {
      // Subtle high-frequency acoustic vibration during active burn
      const isBurning = s.thrustN > 0;
      const shakeAmp = isBurning ? (cfg.physics.exhaustStyle === 'solid' ? 0.045 : 0.022) : 0;
      const t = clockState.clock.elapsedTime;
      const sx = shakeAmp * Math.sin(t * 75);
      const sz = shakeAmp * Math.cos(t * 83);
      rocketRigRef.current.position.set(sx, nozzleOffset + visualY, sz);
    }

    const deltaY = visualY - lastVisualYRef.current;
    if (Math.abs(deltaY) > 0.0001) {
      camera.position.y += deltaY;
      if (controlsRef.current) {
        controlsRef.current.target.y += deltaY;
        controlsRef.current.update();
      }
      lastVisualYRef.current = visualY;
    }
  });

  const dragDirSign: 1 | -1 = simState.velocity >= 0 ? -1 : 1;
  const vectorXBase = cfg.bodyRadius + 1.55;
  const refForce = Math.max(cfg.physics.maxThrustN * 0.85, simState.weightN);

  return (
    <>
      <DynamicSkyAndStars stateRef={stateRef} />

      {/* Daylight-to-Space Studio Lighting */}
      <ambientLight intensity={0.42} color="#dbeafe" />
      <hemisphereLight args={['#e0f2fe', '#1e293b', 0.72]} />
      <directionalLight
        position={[22, 32, 24]}
        intensity={2.4}
        color="#fffbeb"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={2}
        shadow-camera-far={90}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={28}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-18, 12, -16]} intensity={1.1} color="#7dd3fc" />

      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={2.0} color="#ffffff" position={[0, 18, 8]} rotation={[Math.PI / 2.5, 0, 0]} scale={[20, 6, 1]} />
        <Lightformer form="rect" intensity={2.2} color="#fff7ed" position={[16, 6, 12]} rotation={[0, -Math.PI / 3, 0]} scale={[6, 22, 1]} />
        <Lightformer form="rect" intensity={1.8} color="#38bdf8" position={[-16, 4, -10]} rotation={[0, (Math.PI * 2) / 3, 0]} scale={[6, 22, 1]} />
      </Environment>

      {/* Stationary Launch Pad & Umbilical Tower */}
      <LaunchPadComplex stateRef={stateRef} rocketRadius={cfg.bodyRadius} />

      {/* Flying Rocket Assembly Rig */}
      <group ref={rocketRigRef} position={[0, nozzleOffset, 0]}>
        <MemoizedSimRocket rocketType={rocketType} />

        {/* Exhaust plume anchored at nozzle exit */}
        <group position={[0, -nozzleOffset + 0.15, 0]}>
          <ExhaustPlumeSystem
            exhaustStyle={cfg.physics.exhaustStyle}
            maxThrustN={cfg.physics.maxThrustN}
            stateRef={stateRef}
          />
        </group>

        {/* Recovery parachute canopy */}
        <RecoveryParachute noseTopOffset={noseTopOffset} stateRef={stateRef} />

        {/* Live 3D Force Vectors */}
        {showVectors && (
          <group>
            <ForceVectorArrow
              xOffset={vectorXBase}
              color="#10b981"
              label="דחף"
              directionSign={1}
              magnitudeN={simState.thrustN}
              referenceN={refForce}
              visible={simState.thrustN > 1000}
            />
            <ForceVectorArrow
              xOffset={-vectorXBase}
              color="#ef4444"
              label="כוח משיכה"
              directionSign={-1}
              magnitudeN={simState.weightN}
              referenceN={refForce}
              visible={simState.weightN > 1000}
            />
            <ForceVectorArrow
              xOffset={vectorXBase + 1.15}
              color="#38bdf8"
              label="גרר"
              directionSign={dragDirSign}
              magnitudeN={simState.dragN}
              referenceN={refForce * 0.6}
              visible={simParams.dragEnabled && simState.dragN > 500}
            />
          </group>
        )}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.06}
        minDistance={8}
        maxDistance={75}
        maxPolarAngle={Math.PI * 0.62}
        minPolarAngle={Math.PI * 0.1}
      />
    </>
  );
};

export const FlightSimulatorScene: React.FC<FlightSimulatorSceneProps> = ({
  simState,
  simParams,
  simStateRef,
  showVectors = true,
}) => {
  const internalRef = useRef<SimulationState>(simState);
  internalRef.current = simState;
  const activeStateRef = simStateRef ?? internalRef;

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [18, 12, 26], fov: 42, near: 0.1, far: 500 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
      >
        <SimulatorWorld
          simState={simState}
          simParams={simParams}
          stateRef={activeStateRef}
          showVectors={showVectors}
        />
      </Canvas>
    </div>
  );
};

export default FlightSimulatorScene;

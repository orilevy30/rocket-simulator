import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ROCKET_TYPES } from '../../data/rocketTypes';
import { ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import { getLabTextures, LAB_COLORS } from './materials';
import {
  buildPartProps,
  CUTAWAY_FRONT_LENGTH,
  CUTAWAY_FRONT_START,
  CUTAWAY_REAR_LENGTH,
  CUTAWAY_REAR_START,
  CutawayCylinderShell,
  noopRaycast,
  PartComponentProps,
  PartLabel,
  RocketModelProps,
  RocketPartWrapper,
  USER_DATA_OUTER,
  USER_DATA_PRESERVE,
  useRocketAnimState,
} from './rocketCommon';

const HYBRID_CONFIG = ROCKET_TYPES.hybrid;
const UPPER_RADIUS = HYBRID_CONFIG.upperRadius ?? 0.86; // 0.86 — slim shiny silver oxidizer tank
const VALVE_RADIUS = HYBRID_CONFIG.valveRadius ?? 0.94; // 0.94 — exposed anodized-blue valve bay
const LOWER_RADIUS = HYBRID_CONFIG.lowerRadius ?? 1.12; // 1.12 — wide carbon-fiber combustion chamber

/** Smooth sleek research-rocket ogive profile */
function hybridOgiveRadiusAt(y: number, height: number): number {
  const t = THREE.MathUtils.clamp(y / height, 0, 1);
  const r = UPPER_RADIUS * Math.pow(Math.max(0, 1 - Math.pow(t, 1.75)), 0.7);
  return Math.max(0.006, r);
}

/* ============================================================================
 * 1. RESEARCH OGIVE NOSE CONE & SENSOR BAY (hyb-nose-cone, baseY=12.9, height=3.5)
 * ============================================================================ */

const HybridNoseConePart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const outerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const innerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const { outerGeo, innerGeo } = useMemo(() => {
    const steps = 36;
    const outPts: THREE.Vector2[] = [];
    const inPts: THREE.Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const y = (i / steps) * part.height;
      outPts.push(new THREE.Vector2(hybridOgiveRadiusAt(y, part.height), y));
    }
    for (let i = 0; i <= steps - 2; i++) {
      const y = 0.04 + (i / (steps - 2)) * (part.height - 0.22);
      inPts.push(new THREE.Vector2(Math.max(0.008, hybridOgiveRadiusAt(y, part.height) - 0.055), y));
    }
    return {
      outerGeo: new THREE.LatheGeometry(outPts, 48),
      innerGeo: new THREE.LatheGeometry(inPts, 40),
    };
  }, [part.height]);

  useFrame(() => {
    if (isGhostSlot) return;
    const c = animRef.current.cutaway;
    const transparent = c > 0.015;
    const op = THREE.MathUtils.lerp(1, 0.2, c);
    for (const mat of [outerMatRef.current, innerMatRef.current]) {
      if (!mat) continue;
      if (mat.transparent !== transparent) {
        mat.transparent = transparent;
        mat.depthWrite = !transparent;
        mat.needsUpdate = true;
      }
      mat.opacity = op;
    }
  });

  return (
    <RocketPartWrapper {...props} anchorRadius={UPPER_RADIUS}>
      {/* Sleek composite white research ogive cone */}
      <mesh geometry={outerGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <meshStandardMaterial
          ref={outerMatRef}
          color={LAB_COLORS.whiteAluminum}
          map={textures.aerospaceWhiteMap}
          roughness={0.28}
          metalness={0.22}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Inner fiberglass liner */}
      <mesh geometry={innerGeo}>
        <meshStandardMaterial
          ref={innerMatRef}
          color="#334155"
          roughness={0.7}
          metalness={0.18}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Anodized-blue pitot nose tip probe */}
      <mesh position={[0, part.height + 0.14, 0]} castShadow>
        <cylinderGeometry args={[0.016, 0.052, 0.34, 16]} />
        <meshStandardMaterial
          color={LAB_COLORS.anodizedBlue}
          roughness={0.24}
          metalness={0.84}
        />
      </mesh>

      {/* Sleek anodized-blue research collar stripe */}
      <mesh position={[0, 0.24, 0]}>
        <cylinderGeometry
          args={[
            hybridOgiveRadiusAt(0.36, part.height) + 0.005,
            hybridOgiveRadiusAt(0.12, part.height) + 0.005,
            0.24,
            48,
            1,
            true,
          ]}
        />
        <meshStandardMaterial
          color={LAB_COLORS.anodizedBlue}
          roughness={0.28}
          metalness={0.68}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Internal scientific atmospheric sensor payload & recovery chute (visible in cutaway) */}
      <group position={[0, 1.35, 0]}>
        {/* Sensor rack frame */}
        <mesh castShadow>
          <cylinderGeometry args={[0.38, 0.44, 0.85, 12]} />
          <meshStandardMaterial color="#1e293b" roughness={0.42} metalness={0.72} />
        </mesh>
        {/* Optical telemetry sensor lenses */}
        {[0, Math.PI / 2, Math.PI].map((a, idx) => (
          <mesh key={idx} position={[Math.cos(a) * 0.42, 0.1, Math.sin(a) * 0.42]} rotation={[0, -a, Math.PI / 2]}>
            <cylinderGeometry args={[0.09, 0.09, 0.12, 16]} />
            <meshStandardMaterial color="#38bdf8" emissive="#0284c7" emissiveIntensity={0.35} roughness={0.18} metalness={0.7} />
          </mesh>
        ))}
        {/* Packed yellow-orange nylon recovery chute canister below sensor rack */}
        <mesh position={[0, -0.78, 0]}>
          <cylinderGeometry args={[0.52, 0.56, 0.58, 16]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.62} metalness={0.08} />
        </mesh>
      </group>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 2. TELEMETRY & VALVE CONTROL BAY (hyb-avionics, baseY=11.8, height=1.1)
 * ============================================================================ */

const HybridAvionicsPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  return (
    <RocketPartWrapper {...props} anchorRadius={UPPER_RADIUS}>
      <CutawayCylinderShell
        radiusTop={UPPER_RADIUS}
        radiusBottom={UPPER_RADIUS}
        height={part.height}
        radialSegments={48}
        color={LAB_COLORS.whiteAluminum}
        map={textures.aerospaceWhiteMap}
        roughness={0.34}
        metalness={0.28}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.32}
        frontOpacity={0.05}
      />

      {/* Top & bottom machined anodized-blue trim rings */}
      {[0.04, part.height - 0.04].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[UPPER_RADIUS + 0.01, 0.024, 8, 44]} />
          <meshStandardMaterial color={LAB_COLORS.anodizedBlue} roughness={0.26} metalness={0.8} />
        </mesh>
      ))}

      {/* Twin compact external RF telemetry blade antennas */}
      {[-1, 1].map((sign) => (
        <mesh
          key={sign}
          position={[sign * (UPPER_RADIUS + 0.09), part.height * 0.52, 0]}
          rotation={[0, 0, sign * -0.25]}
        >
          <boxGeometry args={[0.2, 0.16, 0.024]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.82} />
        </mesh>
      ))}

      {/* Status telemetry LED indicators around bay */}
      {[0.4, 1.1, 1.8].map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.sin(a) * (UPPER_RADIUS + 0.008), part.height * 0.55, Math.cos(a) * (UPPER_RADIUS + 0.008)]}
          userData={USER_DATA_PRESERVE}
        >
          <sphereGeometry args={[0.028, 10, 10]} />
          <meshStandardMaterial
            color={idx === 1 ? '#38bdf8' : '#10b981'}
            emissive={idx === 1 ? '#0ea5e9' : '#10b981'}
            emissiveIntensity={1.2}
          />
        </mesh>
      ))}

      {/* Internal digital valve-controller PCB stack & LiFePO4 battery */}
      <group position={[0, part.height * 0.5, 0]}>
        <mesh position={[0, 0.14, 0]}>
          <cylinderGeometry args={[0.64, 0.64, 0.06, 32]} />
          <meshStandardMaterial color="#ffffff" map={textures.pcbMap} roughness={0.38} metalness={0.3} />
        </mesh>
        <mesh position={[0, -0.18, 0]}>
          <boxGeometry args={[0.68, 0.34, 0.52]} />
          <meshStandardMaterial color="#1e293b" roughness={0.42} metalness={0.65} />
        </mesh>
      </group>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 3. SHINY SILVER UPPER OXIDIZER TANK (hyb-ox-tank, baseY=7.5, height=4.3, r=0.86)
 *    Single pressurized N2O/LOX tank — NO liquid fuel tank!
 * ============================================================================ */

const HybridOxTankPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  return (
    <RocketPartWrapper {...props} anchorRadius={UPPER_RADIUS}>
      {/* Shiny brushed-silver aluminum outer oxidizer tank skin */}
      <CutawayCylinderShell
        radiusTop={UPPER_RADIUS}
        radiusBottom={UPPER_RADIUS}
        height={part.height}
        radialSegments={56}
        color={LAB_COLORS.hybridSilver}
        map={textures.hybridOxTankMap}
        bumpMap={textures.hybridOxTankBump}
        bumpScale={0.008}
        roughness={0.22}
        metalness={0.78}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.3}
        frontOpacity={0.05}
      />

      {/* Precision circumferential weld seams */}
      {[1.1, 3.2].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[UPPER_RADIUS + 0.006, 0.012, 8, 48]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.25} metalness={0.86} />
        </mesh>
      ))}

      {/* Internal pressurized bluish-silver liquid N2O/LOX volume (y = 0.42..3.0) */}
      <mesh position={[0, 1.72, 0]} userData={USER_DATA_PRESERVE}>
        <cylinderGeometry args={[UPPER_RADIUS - 0.09, UPPER_RADIUS - 0.09, 2.55, 44]} />
        <meshPhysicalMaterial
          color={LAB_COLORS.n2oSilverBlue}
          emissive="#0284c7"
          emissiveIntensity={0.22}
          roughness={0.14}
          metalness={0.15}
          transparent
          opacity={0.72}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Lower hemispherical tank dome */}
      <mesh position={[0, 0.45, 0]} userData={USER_DATA_PRESERVE}>
        <sphereGeometry args={[UPPER_RADIUS - 0.09, 36, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
        <meshPhysicalMaterial
          color="#38bdf8"
          emissive="#0284c7"
          emissiveIntensity={0.2}
          roughness={0.16}
          transparent
          opacity={0.78}
        />
      </mesh>

      {/* Luminous liquid surface meniscus ring */}
      <mesh position={[0, 3.0, 0]} rotation={[Math.PI / 2, 0, 0]} userData={USER_DATA_PRESERVE}>
        <torusGeometry args={[UPPER_RADIUS - 0.1, 0.022, 10, 44]} />
        <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={0.7} />
      </mesh>

      {/* Upper self-pressurizing ullage gas dome (y = 3.0..4.05) */}
      <mesh position={[0, 3.35, 0]} userData={USER_DATA_PRESERVE}>
        <sphereGeometry args={[UPPER_RADIUS - 0.09, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial
          color="#bae6fd"
          emissive="#60a5fa"
          emissiveIntensity={0.25}
          roughness={0.18}
          transparent
          opacity={0.28}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Internal central stainless oxidizer dip tube & bottom filter strainer */}
      <mesh position={[0, 1.65, 0]}>
        <cylinderGeometry args={[0.1, 0.1, 3.2, 20]} />
        <meshStandardMaterial
          color="#e2e8f0"
          map={textures.brushedMetalMap}
          roughness={0.22}
          metalness={0.9}
        />
      </mesh>
      <mesh position={[0, 0.24, 0]}>
        <cylinderGeometry args={[0.18, 0.14, 0.24, 20]} />
        <meshStandardMaterial color={LAB_COLORS.anodizedBlue} roughness={0.3} metalness={0.82} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 4. EXPOSED ANODIZED-BLUE VALVE, PRESSURE GAUGE & INJECTOR BAY
 *    (hyb-valve-injector, baseY=6.2, height=1.3, stepped r=0.86 -> 0.94 -> 1.12)
 * ============================================================================ */

const HybridValveInjectorPart: React.FC<PartComponentProps> = (props) => {
  const { part } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const pillarAngles = useMemo(
    () => [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75],
    []
  );

  const bypassTubeGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 1.06, 0.22),
      new THREE.Vector3(-0.62, 0.92, 0.42),
      new THREE.Vector3(-0.66, 0.65, 0.48),
      new THREE.Vector3(-0.52, 0.36, 0.35),
      new THREE.Vector3(-0.24, 0.2, 0.16),
    ]);
    return new THREE.TubeGeometry(curve, 24, 0.042, 10, false);
  }, []);

  return (
    <RocketPartWrapper {...props} anchorRadius={VALVE_RADIUS + 0.08}>
      {/* Upper machined anodized-blue adapter flange (mates cleanly with r=0.86 silver ox tank) */}
      <mesh position={[0, part.height - 0.1, 0]} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <cylinderGeometry args={[UPPER_RADIUS + 0.015, VALVE_RADIUS, 0.2, 48]} />
        <meshStandardMaterial
          color={LAB_COLORS.anodizedBlue}
          map={textures.anodizedBlueMap}
          bumpMap={textures.anodizedBlueBump}
          bumpScale={0.01}
          roughness={0.26}
          metalness={0.8}
        />
      </mesh>

      {/* Lower stepped anodized-blue transition bulkhead (mates cleanly with r=1.12 carbon chamber!) */}
      <mesh position={[0, 0.13, 0]} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <cylinderGeometry args={[VALVE_RADIUS + 0.04, LOWER_RADIUS + 0.01, 0.26, 48]} />
        <meshStandardMaterial
          color={LAB_COLORS.anodizedBlue}
          map={textures.anodizedBlueMap}
          bumpMap={textures.anodizedBlueBump}
          bumpScale={0.01}
          roughness={0.26}
          metalness={0.8}
        />
      </mesh>

      {/* 4 exposed structural CNC anodized-blue pillars leaving valve & gauge clearly visible! */}
      {pillarAngles.map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(a) * (VALVE_RADIUS - 0.06), part.height / 2, Math.sin(a) * (VALVE_RADIUS - 0.06)]}
          rotation={[0, -a, 0]}
          castShadow
        >
          <boxGeometry args={[0.12, part.height - 0.24, 0.14]} />
          <meshStandardMaterial
            color={LAB_COLORS.anodizedBlue}
            map={textures.anodizedBlueMap}
            roughness={0.28}
            metalness={0.82}
          />
        </mesh>
      ))}

      {/* Central main oxidizer feed pipe plunging straight down into injector plate */}
      <mesh position={[0, 0.65, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.2, 1.18, 28]} />
        <meshStandardMaterial
          color="#cbd5e1"
          map={textures.brushedMetalMap}
          roughness={0.24}
          metalness={0.88}
        />
      </mesh>

      {/* Main anodized-blue ball/solenoid flow-control valve body & servo actuator */}
      <group position={[0, 0.68, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.64, 0.44, 0.56]} />
          <meshStandardMaterial
            color="#1d4ed8"
            map={textures.anodizedBlueMap}
            roughness={0.25}
            metalness={0.82}
          />
        </mesh>
        {/* Side motorized servo actuator housing */}
        <mesh position={[0.48, 0.02, 0.08]} castShadow>
          <boxGeometry args={[0.38, 0.34, 0.36]} />
          <meshStandardMaterial color="#334155" roughness={0.38} metalness={0.76} />
        </mesh>
        {/* Crimson manual override valve collar */}
        <mesh position={[0.3, 0.02, 0.08]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.14, 0.14, 0.1, 20]} />
          <meshStandardMaterial color={LAB_COLORS.valveCrimson} roughness={0.35} metalness={0.48} />
        </mesh>
      </group>

      {/* Prominent circular ANALOG DIAL PRESSURE GAUGE facing front-right (+Z/+X) */}
      <group position={[0.18, 0.68, 0.56]} rotation={[0, 0.28, 0]}>
        {/* Chrome gauge housing */}
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.27, 0.27, 0.14, 32]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.2} metalness={0.92} />
        </mesh>
        {/* White calibrated dial face with black ticks & needle */}
        <mesh position={[0, 0, 0.074]} userData={USER_DATA_PRESERVE}>
          <circleGeometry args={[0.23, 32]} />
          <meshStandardMaterial
            color="#ffffff"
            map={textures.pressureGaugeFaceMap}
            roughness={0.3}
            metalness={0.05}
          />
        </mesh>
        {/* Raised 3D black pointer needle */}
        <mesh position={[0.04, 0.04, 0.082]} rotation={[0, 0, -0.78]}>
          <boxGeometry args={[0.022, 0.16, 0.012]} />
          <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0, 0.086]}>
          <sphereGeometry args={[0.028, 12, 12]} />
          <meshStandardMaterial color="#dc2626" roughness={0.35} metalness={0.4} />
        </mesh>
      </group>

      {/* Stainless high-pressure transducer & bypass sensor line */}
      <mesh geometry={bypassTubeGeo} castShadow>
        <meshStandardMaterial color="#94a3b8" roughness={0.26} metalness={0.88} />
      </mesh>
      <mesh position={[-0.64, 0.66, 0.48]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.095, 0.095, 0.24, 16]} />
        <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.28} metalness={0.86} />
      </mesh>

      {/* Bottom brass showerhead injector manifold disk extending into combustion chamber */}
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.54, 0.5, 0.1, 32]} />
        <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.32} metalness={0.82} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 5. CARBON-FIBER COMBUSTION CHAMBER & HOLLOW CREAM SOLID FUEL GRAIN
 *    (hyb-combustion-grain, baseY=1.2, height=5.0, wider r=1.12!)
 * ============================================================================ */

const HybridCombustionGrainPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const fullGrainRef = useRef<THREE.Mesh>(null);
  const cutawayGrainGroupRef = useRef<THREE.Group>(null);
  const linerRef = useRef<THREE.Mesh>(null);

  const clampRingHeights = useMemo(() => [0.32, 1.72, 3.28, 4.68], []);
  const ribAngles = useMemo(
    () => Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2),
    []
  );

  const { fullGrainGeo, cutawayGrainGeo } = useMemo(() => {
    const outerR = LOWER_RADIUS - 0.13; // 0.99
    const portR = 0.42; // wide hollow combustion port
    const grainH = part.height - 0.56; // 4.44

    // Full 360° hollow cylindrical paraffin/HTPB fuel grain
    const fullShape = new THREE.Shape();
    fullShape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, portR, 0, Math.PI * 2, true);
    fullShape.holes.push(hole);

    const fGeo = new THREE.ExtrudeGeometry(fullShape, {
      depth: grainH,
      bevelEnabled: false,
      curveSegments: 44,
    });
    fGeo.rotateX(-Math.PI / 2);

    // Cutaway-sliced C-section hollow cream grain aligned with CutawayCylinderShell (facing hero camera [+X, +Z])!
    const cutShape = new THREE.Shape();
    const startA = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH - Math.PI / 2;
    const endA = startA + CUTAWAY_REAR_LENGTH;
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const a = startA + (i / steps) * (endA - startA);
      const x = Math.cos(a) * outerR;
      const y = Math.sin(a) * outerR;
      if (i === 0) cutShape.moveTo(x, y);
      else cutShape.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const a = startA + (i / steps) * (endA - startA);
      cutShape.lineTo(Math.cos(a) * portR, Math.sin(a) * portR);
    }
    cutShape.closePath();

    const cGeo = new THREE.ExtrudeGeometry(cutShape, {
      depth: grainH,
      bevelEnabled: false,
      curveSegments: 40,
    });
    cGeo.rotateX(-Math.PI / 2);

    return { fullGrainGeo: fGeo, cutawayGrainGeo: cGeo };
  }, [part.height]);

  useFrame(() => {
    const showCut = !isGhostSlot && animRef.current.cutaway > 0.02;
    if (fullGrainRef.current) fullGrainRef.current.visible = !showCut;
    if (cutawayGrainGroupRef.current) cutawayGrainGroupRef.current.visible = showCut;
    if (linerRef.current) linerRef.current.visible = showCut;
  });

  return (
    <RocketPartWrapper {...props} anchorRadius={LOWER_RADIUS}>
      {/* Wide black woven carbon-fiber combustion chamber casing */}
      <CutawayCylinderShell
        radiusTop={LOWER_RADIUS}
        radiusBottom={LOWER_RADIUS}
        height={part.height}
        radialSegments={56}
        color="#ffffff"
        map={textures.carbonFiberMap}
        bumpMap={textures.carbonFiberBump}
        bumpScale={0.015}
        roughness={0.34}
        metalness={0.36}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.32}
        frontOpacity={0.05}
      />

      {/* 4 metallic circumferential clamping rings */}
      {clampRingHeights.map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <torusGeometry args={[LOWER_RADIUS + 0.018, 0.032, 10, 52]} />
          <meshStandardMaterial
            color="#94a3b8"
            map={textures.brushedMetalMap}
            roughness={0.28}
            metalness={0.86}
          />
        </mesh>
      ))}

      {/* 8 longitudinal aluminum stiffening ribs */}
      {ribAngles.map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(a) * (LOWER_RADIUS + 0.016), part.height / 2, Math.sin(a) * (LOWER_RADIUS + 0.016)]}
          rotation={[0, -a, 0]}
        >
          <boxGeometry args={[0.034, part.height - 0.16, 0.048]} />
          <meshStandardMaterial color="#64748b" roughness={0.36} metalness={0.78} />
        </mesh>
      ))}

      {/* Dark phenolic-glass thermal insulation sleeve (cutaway) */}
      <mesh ref={linerRef} position={[0, part.height / 2, 0]} visible={false}>
        <cylinderGeometry
          args={[
            LOWER_RADIUS - 0.065,
            LOWER_RADIUS - 0.065,
            part.height - 0.2,
            44,
            1,
            true,
            CUTAWAY_REAR_START,
            CUTAWAY_REAR_LENGTH,
          ]}
        />
        <meshStandardMaterial
          color={LAB_COLORS.thermalLiner}
          map={textures.thermalLinerMap}
          bumpMap={textures.thermalLinerBump}
          bumpScale={0.016}
          roughness={0.85}
          metalness={0.08}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Full 360° light cream/off-white hollow paraffin/HTPB solid fuel grain */}
      <mesh ref={fullGrainRef} geometry={fullGrainGeo} position={[0, 0.34, 0]}>
        <meshStandardMaterial
          color={LAB_COLORS.hybridFuelCream}
          map={textures.hybridFuelCreamMap}
          bumpMap={textures.hybridFuelCreamBump}
          bumpScale={0.012}
          roughness={0.58}
          metalness={0.04}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Cutaway-sliced cream solid fuel grain clearly revealing the hollow central combustion port! */}
      <group ref={cutawayGrainGroupRef} visible={false}>
        <mesh geometry={cutawayGrainGeo} position={[0, 0.34, 0]}>
          <meshStandardMaterial
            color={LAB_COLORS.hybridFuelCream}
            map={textures.hybridFuelCreamMap}
            bumpMap={textures.hybridFuelCreamBump}
            bumpScale={0.014}
            roughness={0.56}
            metalness={0.04}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Subtle luminous pale-blue/gold boundary-layer flow core inside hollow port */}
        <mesh position={[0, part.height / 2, 0]} raycast={noopRaycast} userData={USER_DATA_PRESERVE}>
          <cylinderGeometry args={[0.24, 0.3, part.height - 0.6, 20, 1, true]} />
          <meshStandardMaterial
            color="#38bdf8"
            emissive="#f59e0b"
            emissiveIntensity={0.35}
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Aft graphite mixing chamber ring & Viton thermal seal at bottom */}
      <mesh position={[0, 0.16, 0]}>
        <cylinderGeometry args={[LOWER_RADIUS - 0.12, LOWER_RADIUS - 0.12, 0.22, 40, 1, true]} />
        <meshStandardMaterial color={LAB_COLORS.graphiteNozzle} roughness={0.68} metalness={0.3} side={THREE.DoubleSide} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 6. TITANIUM DE LAVAL NOZZLE & RETAINING COLLAR (hyb-nozzle, baseY=-0.5, height=1.7)
 * ============================================================================ */

const HybridNozzlePart: React.FC<PartComponentProps> = (props) => {
  const { part } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const { outerBellGeo, innerBellGeo, boltAngles } = useMemo(() => {
    const outPts: THREE.Vector2[] = [
      new THREE.Vector2(0.88, 0.0),
      new THREE.Vector2(0.76, 0.42),
      new THREE.Vector2(0.56, 0.88),
      new THREE.Vector2(0.42, 1.18), // crisp throat
      new THREE.Vector2(0.62, 1.44),
      new THREE.Vector2(1.06, 1.48),
    ];

    const inPts: THREE.Vector2[] = [
      new THREE.Vector2(0.81, 0.0),
      new THREE.Vector2(0.69, 0.42),
      new THREE.Vector2(0.48, 0.88),
      new THREE.Vector2(0.34, 1.18),
      new THREE.Vector2(0.56, 1.56),
    ];

    return {
      outerBellGeo: new THREE.LatheGeometry(outPts, 48),
      innerBellGeo: new THREE.LatheGeometry(inPts, 40),
      boltAngles: Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2),
    };
  }, []);

  return (
    <RocketPartWrapper {...props} anchorRadius={0.94}>
      {/* Medium titanium / warm dark-copper De Laval nozzle */}
      <mesh geometry={outerBellGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <meshStandardMaterial
          color="#7c6c5f"
          map={textures.inconelNozzleMap}
          bumpMap={textures.inconelNozzleBump}
          bumpScale={0.01}
          roughness={0.34}
          metalness={0.78}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Graphite inner throat & exit wall */}
      <mesh geometry={innerBellGeo}>
        <meshStandardMaterial
          color="#262b34"
          map={textures.graphiteNozzleMap}
          roughness={0.68}
          metalness={0.32}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Precision stiffener bands */}
      {[0.18, 0.72].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[idx === 0 ? 0.84 : 0.62, 0.026, 8, 44]} />
          <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.32} metalness={0.82} />
        </mesh>
      ))}

      {/* Heavy bolted retaining collar clamping cleanly to bottom of carbon-fiber chamber (r=1.12) */}
      <mesh position={[0, part.height - 0.14, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[LOWER_RADIUS + 0.02, LOWER_RADIUS, 0.28, 48]} />
        <meshStandardMaterial
          color="#475569"
          map={textures.brushedMetalMap}
          roughness={0.32}
          metalness={0.84}
        />
      </mesh>
      <mesh position={[0, part.height - 0.28, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[LOWER_RADIUS - 0.02, 0.032, 10, 48]} />
        <meshStandardMaterial color={LAB_COLORS.anodizedBlue} roughness={0.28} metalness={0.8} />
      </mesh>
      {boltAngles.map((a, idx) => (
        <mesh key={idx} position={[Math.cos(a) * 1.02, part.height - 0.3, Math.sin(a) * 1.02]}>
          <cylinderGeometry args={[0.028, 0.028, 0.07, 6]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.25} metalness={0.9} />
        </mesh>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 7. 3 SWEPT-BACK AERODYNAMIC FINS (hyb-fins, baseY=1.25, height=2.6)
 * ============================================================================ */

const HybridFinsPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, isSelected, onSelectPart } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const finRefs = useRef<(THREE.Group | null)[]>([null, null, null]);
  const labelGroupRef = useRef<THREE.Group>(null);
  const radialOffset = part.radialOffset ?? 1.75;

  const { finGeo, accentGeo, angles } = useMemo(() => {
    // Sleek swept-back aerodynamic fin (root x=0 -> swept tip x=1.38)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.12);
    shape.lineTo(0, 2.48);
    shape.lineTo(1.36, 0.96);
    shape.lineTo(1.38, 0.18);
    shape.lineTo(0.84, 0.0);
    shape.lineTo(0.14, 0.34);
    shape.closePath();

    const depth = 0.068;
    const fGeo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    fGeo.translate(0, 0, -depth / 2);

    // Anodized-blue aerodynamic edge stripe
    const aShape = new THREE.Shape();
    aShape.moveTo(0.96, 1.42);
    aShape.lineTo(1.35, 0.96);
    aShape.lineTo(1.37, 0.19);
    aShape.lineTo(1.06, 0.09);
    aShape.closePath();
    const aGeo = new THREE.ExtrudeGeometry(aShape, {
      depth: depth + 0.01,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    aGeo.translate(0, 0, -(depth + 0.01) / 2);

    return {
      finGeo: fGeo,
      accentGeo: aGeo,
      angles: [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3],
    };
  }, []);

  useFrame(() => {
    const rad = radialOffset * animRef.current.explode;
    for (let i = 0; i < angles.length; i++) {
      const fg = finRefs.current[i];
      if (!fg) continue;
      const a = angles[i];
      fg.position.set(Math.cos(a) * rad, 0, -Math.sin(a) * rad);
    }
    if (labelGroupRef.current) {
      labelGroupRef.current.position.x = -rad * 0.65;
    }
  });

  const customLabel = (
    <group ref={labelGroupRef}>
      <PartLabel
        part={part}
        accentColor={props.accentColor}
        anchor={[-1.65, 1.0, 0.65]}
        labelPos={[part.labelOffset[0], part.height / 2 + part.labelOffset[1], part.labelOffset[2]]}
        isSelected={isSelected}
        onSelect={() => onSelectPart?.(part.id)}
      />
    </group>
  );

  return (
    <RocketPartWrapper {...props} anchorRadius={2.2} customLabel={customLabel}>
      {angles.map((angle, idx) => (
        <group
          key={idx}
          ref={(el) => {
            finRefs.current[idx] = el;
          }}
          rotation={[0, angle, 0]}
        >
          <group position={[LOWER_RADIUS - 0.015, 0, 0]}>
            {/* Swept carbon-fiber blade */}
            <mesh geometry={finGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
              <meshStandardMaterial
                color="#2c3648"
                map={textures.carbonFiberMap}
                bumpMap={textures.carbonFiberBump}
                bumpScale={0.012}
                roughness={0.34}
                metalness={0.44}
                side={THREE.DoubleSide}
              />
            </mesh>
            {/* Anodized-blue swept tip accent */}
            <mesh geometry={accentGeo} castShadow>
              <meshStandardMaterial
                color={LAB_COLORS.anodizedBlue}
                map={textures.anodizedBlueMap}
                roughness={0.28}
                metalness={0.78}
              />
            </mesh>
            {/* Brushed aluminum root mounting bracket */}
            <mesh position={[0.04, 1.28, 0]} castShadow>
              <boxGeometry args={[0.12, 2.24, 0.2]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.84} />
            </mesh>
          </group>
        </group>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * COMPLETE HYBRID PROPELLANT ROCKET ASSEMBLY (7 PARTS)
 * ============================================================================ */

export const HybridRocketModel: React.FC<RocketModelProps> = (props) => {
  const animRef = useRocketAnimState(props.explodeAmount, props.cutawayMode);

  const p = (id: string) =>
    buildPartProps(
      HYBRID_CONFIG.partsById[id],
      ROCKET_PARTS_DATA[id]?.accentColor ?? HYBRID_CONFIG.accentColor,
      animRef,
      props
    );

  return (
    <group position={[0, -HYBRID_CONFIG.centerY, 0]}>
      <HybridNoseConePart {...p('hyb-nose-cone')} />
      <HybridAvionicsPart {...p('hyb-avionics')} />
      <HybridOxTankPart {...p('hyb-ox-tank')} />
      <HybridValveInjectorPart {...p('hyb-valve-injector')} />
      <HybridCombustionGrainPart {...p('hyb-combustion-grain')} />
      <HybridNozzlePart {...p('hyb-nozzle')} />
      <HybridFinsPart {...p('hyb-fins')} />
    </group>
  );
};

export default HybridRocketModel;

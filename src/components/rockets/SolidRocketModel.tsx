import React, { useLayoutEffect, useMemo, useRef } from 'react';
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
  USER_DATA_SKIP_SLOT,
  useRocketAnimState,
} from './rocketCommon';

const SOLID_CONFIG = ROCKET_TYPES.solid;
const BODY_RADIUS = SOLID_CONFIG.bodyRadius; // 1.38

/** Helper to create a 6-pointed star core perforation path for solid propellant grains */
function createStarCorePath(outerStarR: number, innerStarR: number, points = 6): THREE.Path {
  const path = new THREE.Path();
  const totalVerts = points * 2;
  for (let i = 0; i < totalVerts; i++) {
    const a = (i / totalVerts) * Math.PI * 2;
    const r = i % 2 === 0 ? outerStarR : innerStarR;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
  return path;
}

/**
 * Creates a cutaway-sliced solid grain shape aligned identically with CutawayCylinderShell
 * (front ~137° window facing hero camera [+X, +Z] is removed so the full-height 6-point
 * star core perforation is dramatically visible from the front in Cutaway/X-Ray mode).
 * Note: ExtrudeGeometry + rotateX(-PI/2) maps 2D angle `a` to CylinderGeometry `theta = a + PI/2`.
 */
function createCutawayStarGrainShape(
  outerR: number,
  outerStarR: number,
  innerStarR: number
): THREE.Shape {
  const shape = new THREE.Shape();
  // Match CutawayCylinderShell's kept rear arc: theta in [CUTAWAY_REAR_START, CUTAWAY_REAR_START + CUTAWAY_REAR_LENGTH]
  const startAngle = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH - Math.PI / 2;
  const endAngle = startAngle + CUTAWAY_REAR_LENGTH;

  // Outer arc from startAngle to endAngle
  const outerSteps = 44;
  for (let i = 0; i <= outerSteps; i++) {
    const a = startAngle + (i / outerSteps) * (endAngle - startAngle);
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }

  // Helper to evaluate star radius at any angle
  const points = 6;
  const sector = Math.PI / points; // half-tooth angle
  const starRadiusAt = (ang: number) => {
    const mod = ((ang % (sector * 2)) + sector * 2) % (sector * 2);
    const t = mod <= sector ? mod / sector : (sector * 2 - mod) / sector;
    return THREE.MathUtils.lerp(outerStarR, innerStarR, t);
  };

  // Trace back along the star cavity vertices falling strictly inside (startAngle, endAngle)
  const totalVerts = points * 2;
  const starVerts: { angle: number; r: number }[] = [];
  for (let i = 0; i < totalVerts; i++) {
    let a = (i / totalVerts) * Math.PI * 2;
    while (a <= startAngle) a += Math.PI * 2;
    if (a < endAngle) {
      starVerts.push({ angle: a, r: i % 2 === 0 ? outerStarR : innerStarR });
    }
  }
  starVerts.sort((a, b) => b.angle - a.angle);

  // Connect outer wall at endAngle cleanly to star profile, walk star vertices, close at startAngle
  const rAtEnd = starRadiusAt(endAngle);
  shape.lineTo(Math.cos(endAngle) * rAtEnd, Math.sin(endAngle) * rAtEnd);
  for (const v of starVerts) {
    shape.lineTo(Math.cos(v.angle) * v.r, Math.sin(v.angle) * v.r);
  }
  const rAtStart = starRadiusAt(startAngle);
  shape.lineTo(Math.cos(startAngle) * rAtStart, Math.sin(startAngle) * rAtStart);
  shape.closePath();
  return shape;
}

/* ============================================================================
 * 1. SHARP STRAIGHT CONICAL NOSE CONE (sol-nose-cone, baseY=10.5, height=3.3)
 * ============================================================================ */

const SolidNoseConePart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const outerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const innerMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const { outerConeGeo, innerConeGeo, tipCapGeo } = useMemo(() => {
    const tipY = part.height - 0.52;
    const tipR = BODY_RADIUS * (1 - tipY / part.height);

    // Straight sharp industrial cone (y = 0..tipY)
    const outerPts: THREE.Vector2[] = [
      new THREE.Vector2(BODY_RADIUS, 0),
      new THREE.Vector2(tipR, tipY),
    ];

    const innerPts: THREE.Vector2[] = [
      new THREE.Vector2(BODY_RADIUS - 0.08, 0.04),
      new THREE.Vector2(Math.max(0.06, tipR - 0.06), tipY - 0.04),
    ];

    // Hardened dark titanium heat-resistant tip cap (y = tipY..part.height)
    const tipPts: THREE.Vector2[] = [
      new THREE.Vector2(tipR + 0.006, tipY),
      new THREE.Vector2(0.055, part.height - 0.05),
      new THREE.Vector2(0.004, part.height),
    ];

    return {
      outerConeGeo: new THREE.LatheGeometry(outerPts, 56),
      innerConeGeo: new THREE.LatheGeometry(innerPts, 44),
      tipCapGeo: new THREE.LatheGeometry(tipPts, 40),
    };
  }, [part.height]);

  useFrame(() => {
    if (isGhostSlot) return;
    const c = animRef.current.cutaway;
    const transparent = c > 0.015;
    const op = THREE.MathUtils.lerp(1, 0.24, c);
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
    <RocketPartWrapper {...props} anchorRadius={BODY_RADIUS}>
      {/* Straight conical metallic nose skin */}
      <mesh geometry={outerConeGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <meshStandardMaterial
          ref={outerMatRef}
          color={LAB_COLORS.solidSteelCasing}
          map={textures.aerospaceWhiteMap}
          bumpMap={textures.aerospaceWhiteBump}
          bumpScale={0.01}
          roughness={0.38}
          metalness={0.34}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Inner structural liner visible in X-Ray */}
      <mesh geometry={innerConeGeo}>
        <meshStandardMaterial
          ref={innerMatRef}
          color="#334155"
          roughness={0.68}
          metalness={0.45}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Hardened dark titanium thermal nose tip cap */}
      <mesh geometry={tipCapGeo} castShadow receiveShadow>
        <meshStandardMaterial
          color="#3f4756"
          map={textures.brushedMetalMap}
          roughness={0.32}
          metalness={0.82}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Internal structural stiffening bulkhead rings */}
      {[0.65, 1.55].map((ry, idx) => {
        const r = BODY_RADIUS * (1 - ry / part.height) - 0.1;
        return (
          <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[r, 0.032, 10, 36]} />
            <meshStandardMaterial color={LAB_COLORS.darkTitanium} roughness={0.42} metalness={0.78} />
          </mesh>
        );
      })}

      {/* Orange aerospace recovery/identification nose collar band */}
      <mesh position={[0, 0.26, 0]}>
        <cylinderGeometry
          args={[
            BODY_RADIUS * (1 - 0.42 / part.height) + 0.005,
            BODY_RADIUS * (1 - 0.1 / part.height) + 0.005,
            0.32,
            56,
            1,
            true,
          ]}
        />
        <meshStandardMaterial
          color={LAB_COLORS.solidHazardOrange}
          roughness={0.44}
          metalness={0.14}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Heavy bolted base mounting flange ring */}
      <mesh position={[0, 0.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[BODY_RADIUS + 0.012, 0.036, 10, 48]} />
        <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.78} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 2. FORWARD AVIONICS & FTS BAY (sol-avionics, baseY=9.1, height=1.4)
 * ============================================================================ */

const SolidAvionicsPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);

  return (
    <RocketPartWrapper {...props} anchorRadius={BODY_RADIUS}>
      {/* Rugged industrial cylindrical housing */}
      <CutawayCylinderShell
        radiusTop={BODY_RADIUS}
        radiusBottom={BODY_RADIUS}
        height={part.height}
        radialSegments={56}
        color={LAB_COLORS.solidSteelCasing}
        map={textures.aerospaceWhiteMap}
        bumpMap={textures.aerospaceWhiteBump}
        bumpScale={0.01}
        roughness={0.42}
        metalness={0.36}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.32}
        frontOpacity={0.05}
      />

      {/* Top & bottom structural flange rings */}
      {[0.05, part.height - 0.05].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[BODY_RADIUS + 0.018, 0.034, 10, 48]} />
          <meshStandardMaterial color="#475569" roughness={0.38} metalness={0.78} />
        </mesh>
      ))}

      {/* Internal structural electronics deck */}
      <mesh position={[0, 0.22, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[BODY_RADIUS - 0.14, BODY_RADIUS - 0.14, 0.08, 40]} />
        <meshStandardMaterial color="#334155" roughness={0.48} metalness={0.72} />
      </mesh>

      {/* Shock-mounted GNC flight computer chassis */}
      <group position={[0.42, 0.68, 0.18]}>
        <mesh castShadow>
          <boxGeometry args={[0.58, 0.62, 0.44]} />
          <meshStandardMaterial color="#1e293b" roughness={0.45} metalness={0.68} />
        </mesh>
        <mesh position={[0, 0, 0.228]}>
          <planeGeometry args={[0.5, 0.52]} />
          <meshStandardMaterial
            color="#ffffff"
            map={textures.pcbMap}
            bumpMap={textures.pcbBump}
            bumpScale={0.015}
            roughness={0.4}
            metalness={0.3}
          />
        </mesh>
      </group>

      {/* Red Flight Termination System (FTS) safety receiver unit */}
      <group position={[-0.46, 0.66, 0.16]}>
        <mesh castShadow>
          <boxGeometry args={[0.48, 0.52, 0.4]} />
          <meshStandardMaterial color="#b91c1c" roughness={0.42} metalness={0.48} />
        </mesh>
        <mesh position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 0.14, 12]} />
          <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.28} metalness={0.85} />
        </mesh>
      </group>

      {/* Cylindrical lithium ignition power battery pack */}
      <mesh position={[0, 0.68, -0.48]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.24, 0.24, 0.88, 24]} />
        <meshStandardMaterial color="#0f766e" roughness={0.38} metalness={0.42} />
      </mesh>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 3. HEAD-END PYROGEN IGNITER (sol-igniter, baseY=7.6, height=1.35)
 * ============================================================================ */

const SolidIgniterPart: React.FC<PartComponentProps> = (props) => {
  const textures = useMemo(() => getLabTextures(), []);
  const portAngles = useMemo(
    () => Array.from({ length: 6 }, (_, i) => (i / 6) * Math.PI * 2),
    []
  );

  return (
    <RocketPartWrapper {...props} anchorRadius={0.56}>
      {/* Upper electrical initiator bulkhead & dual firing connectors */}
      <mesh position={[0, 1.24, 0]} castShadow>
        <cylinderGeometry args={[0.54, 0.56, 0.22, 32]} />
        <meshStandardMaterial
          color="#64748b"
          map={textures.brushedMetalMap}
          roughness={0.34}
          metalness={0.82}
        />
      </mesh>
      {[-0.22, 0.22].map((xOff, idx) => (
        <mesh key={idx} position={[xOff, 1.38, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.14, 14]} />
          <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.28} metalness={0.88} />
        </mesh>
      ))}

      {/* Main metallic pyrogen charge canister with crimson hazard band */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.42, 0.4, 0.82, 32]} />
        <meshStandardMaterial
          color="#94a3b8"
          map={textures.brushedMetalMap}
          roughness={0.32}
          metalness={0.8}
        />
      </mesh>
      <mesh position={[0, 0.76, 0]}>
        <cylinderGeometry args={[0.426, 0.422, 0.24, 32, 1, true]} />
        <meshStandardMaterial color={LAB_COLORS.valveCrimson} roughness={0.4} metalness={0.22} side={THREE.DoubleSide} />
      </mesh>

      {/* Bottom perforated graphite flame diffuser directing jets down the star core */}
      <mesh position={[0, 0.18, 0]} castShadow>
        <cylinderGeometry args={[0.38, 0.28, 0.34, 28]} />
        <meshStandardMaterial
          color={LAB_COLORS.graphiteNozzle}
          map={textures.graphiteNozzleMap}
          roughness={0.74}
          metalness={0.25}
        />
      </mesh>
      {portAngles.map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(a) * 0.22, 0.05, Math.sin(a) * 0.22]}
          rotation={[0.35 * Math.sin(a), 0, -0.35 * Math.cos(a)]}
          userData={USER_DATA_PRESERVE}
        >
          <cylinderGeometry args={[0.05, 0.065, 0.1, 12]} />
          <meshStandardMaterial
            color="#f97316"
            emissive="#ea580c"
            emissiveIntensity={0.45}
            roughness={0.5}
          />
        </mesh>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 4. SEGMENTED PRESSURE CASING & STAR-CORE SOLID GRAIN (sol-casing-grain, baseY=1.1, height=8.0)
 * ============================================================================ */

const SolidCasingGrainPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, slotState } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const isGhostSlot = slotState === 'empty' || slotState === 'error';

  const boltsMeshRef = useRef<THREE.InstancedMesh>(null);
  const fullGrainRef = useRef<THREE.Mesh>(null);
  const cutawayGrainGroupRef = useRef<THREE.Group>(null);
  const linerRef = useRef<THREE.Mesh>(null);

  const jointHeights = useMemo(() => [2.0, 4.0, 6.0], []);
  const totalBolts = jointHeights.length * 24;

  const { fullGrainGeo, cutawayGrainGeo, linerRadius } = useMemo(() => {
    const grainOuterR = BODY_RADIUS - 0.14; // 1.24
    const starOuterR = 0.72;
    const starInnerR = 0.34;
    const grainHeight = part.height - 0.36; // 7.64

    // Full 360° solid propellant grain with 6-point star central perforation
    const fullShape = new THREE.Shape();
    fullShape.absarc(0, 0, grainOuterR, 0, Math.PI * 2, false);
    fullShape.holes.push(createStarCorePath(starOuterR, starInnerR, 6));

    const fGeo = new THREE.ExtrudeGeometry(fullShape, {
      depth: grainHeight,
      bevelEnabled: false,
      curveSegments: 44,
    });
    // Extrude along +Z -> rotateX(-PI/2) maps +Z to +Y so grain stands from y=0 to y=grainHeight
    fGeo.rotateX(-Math.PI / 2);

    // Cutaway-sliced solid grain exposing the 3D star-point core cavity all the way down!
    const cutShape = createCutawayStarGrainShape(grainOuterR, starOuterR, starInnerR);
    const cGeo = new THREE.ExtrudeGeometry(cutShape, {
      depth: grainHeight,
      bevelEnabled: false,
      curveSegments: 44,
    });
    cGeo.rotateX(-Math.PI / 2);

    return {
      fullGrainGeo: fGeo,
      cutawayGrainGeo: cGeo,
      linerRadius: BODY_RADIUS - 0.085,
    };
  }, [part.height]);

  // Populate 72 InstancedMesh bolts across the 3 bolted Field Joint flanges
  useLayoutEffect(() => {
    const mesh = boltsMeshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const jy of jointHeights) {
      for (let b = 0; b < 24; b++) {
        const a = (b / 24) * Math.PI * 2;
        const r = BODY_RADIUS + 0.068;
        dummy.position.set(Math.cos(a) * r, jy, Math.sin(a) * r);
        dummy.rotation.set(0, -a, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [jointHeights]);

  useFrame(() => {
    const showCut = !isGhostSlot && animRef.current.cutaway > 0.02;
    if (fullGrainRef.current) fullGrainRef.current.visible = !showCut;
    if (cutawayGrainGroupRef.current) cutawayGrainGroupRef.current.visible = showCut;
    if (linerRef.current) linerRef.current.visible = showCut;
  });

  return (
    <RocketPartWrapper {...props} anchorRadius={BODY_RADIUS}>
      {/* Industrial gray-white segmented steel pressure casing with orange/black hazard stripes */}
      <CutawayCylinderShell
        radiusTop={BODY_RADIUS}
        radiusBottom={BODY_RADIUS}
        height={part.height}
        radialSegments={56}
        color="#ffffff"
        map={textures.solidCasingMap}
        bumpMap={textures.solidCasingBump}
        bumpScale={0.014}
        roughness={0.44}
        metalness={0.34}
        slotState={slotState}
        animRef={animRef}
        rearOpacity={0.28}
        frontOpacity={0.04}
      />

      {/* 3 bold bolted Field Joint flanges around circumference */}
      {jointHeights.map((jy, idx) => (
        <group key={idx} position={[0, jy, 0]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[BODY_RADIUS + 0.075, BODY_RADIUS + 0.075, 0.24, 56, 1, true]} />
            <meshStandardMaterial
              color="#64748b"
              map={textures.brushedMetalMap}
              roughness={0.36}
              metalness={0.78}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Top & bottom bevelled flange collar rings */}
          {[-0.12, 0.12].map((dy, ci) => (
            <mesh key={ci} position={[0, dy, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[BODY_RADIUS + 0.045, 0.032, 8, 52]} />
              <meshStandardMaterial color="#475569" roughness={0.36} metalness={0.8} />
            </mesh>
          ))}
        </group>
      ))}

      {/* 72 InstancedMesh Field Joint bolts */}
      <instancedMesh
        ref={boltsMeshRef}
        args={[undefined, undefined, totalBolts]}
        castShadow
        userData={USER_DATA_SKIP_SLOT}
      >
        <cylinderGeometry args={[0.034, 0.034, 0.28, 6]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.88} />
      </instancedMesh>

      {/* Top & bottom heavy casing end domes/rings */}
      {[0.08, part.height - 0.08].map((ry, idx) => (
        <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[BODY_RADIUS + 0.02, 0.042, 10, 52]} />
          <meshStandardMaterial color="#334155" roughness={0.38} metalness={0.8} />
        </mesh>
      ))}

      {/* Dark rubber EPDM thermal insulation liner (visible inside cutaway) */}
      <mesh ref={linerRef} position={[0, part.height / 2, 0]} visible={false}>
        <cylinderGeometry
          args={[
            linerRadius,
            linerRadius,
            part.height - 0.16,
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
          bumpScale={0.018}
          roughness={0.86}
          metalness={0.08}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Full 360° star-perforated solid propellant grain (normal / exploded mode) */}
      <mesh ref={fullGrainRef} geometry={fullGrainGeo} position={[0, 0.18, 0]}>
        <meshStandardMaterial
          color={LAB_COLORS.solidPropellantDark}
          map={textures.solidPropellantDarkMap}
          bumpMap={textures.solidPropellantDarkBump}
          bumpScale={0.022}
          roughness={0.9}
          metalness={0.08}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Cutaway-sliced star-perforated solid grain exposing the 6-point star core top-to-bottom! */}
      <group ref={cutawayGrainGroupRef} visible={false}>
        <mesh geometry={cutawayGrainGeo} position={[0, 0.18, 0]}>
          <meshStandardMaterial
            color="#353b48"
            map={textures.solidPropellantDarkMap}
            bumpMap={textures.solidPropellantDarkBump}
            bumpScale={0.024}
            roughness={0.82}
            metalness={0.12}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Subtle luminous amber core accent inside the open star channel so the star geometry pops */}
        <mesh position={[0, part.height / 2, 0]} raycast={noopRaycast} userData={USER_DATA_PRESERVE}>
          <cylinderGeometry args={[0.22, 0.22, part.height - 0.5, 6, 1, true]} />
          <meshStandardMaterial
            color="#fdba74"
            emissive="#f97316"
            emissiveIntensity={0.65}
            transparent
            opacity={0.38}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 5. HEAVY GRAPHITE/COMPOSITE NOZZLE (sol-nozzle, baseY=-0.45, height=1.55)
 *    NO turbopumps, NO external pipes — bolted directly to bottom bulkhead!
 * ============================================================================ */

const SolidNozzlePart: React.FC<PartComponentProps> = (props) => {
  const { part } = props;
  const textures = useMemo(() => getLabTextures(), []);

  const { outerBellGeo, innerBellGeo, throatGeo, boltAngles } = useMemo(() => {
    // Thick heavy wide-angle graphite/carbon-phenolic expansion cone (y = 0..1.38)
    const outPts: THREE.Vector2[] = [
      new THREE.Vector2(1.18, 0.0),   // wide exit lip
      new THREE.Vector2(1.06, 0.36),
      new THREE.Vector2(0.84, 0.78),
      new THREE.Vector2(0.68, 1.06),  // thick throat collar
      new THREE.Vector2(0.88, 1.28),  // converging entry
      new THREE.Vector2(1.32, 1.38),  // heavy bolted pressure bulkhead flange
      new THREE.Vector2(1.32, part.height),
    ];

    const inPts: THREE.Vector2[] = [
      new THREE.Vector2(1.06, 0.0),
      new THREE.Vector2(0.92, 0.36),
      new THREE.Vector2(0.68, 0.78),
      new THREE.Vector2(0.48, 1.06),  // throat inner bore
      new THREE.Vector2(0.76, 1.48),
    ];

    // Dense graphite throat insert ring
    const thPts: THREE.Vector2[] = [
      new THREE.Vector2(0.47, 0.92),
      new THREE.Vector2(0.66, 0.92),
      new THREE.Vector2(0.66, 1.22),
      new THREE.Vector2(0.47, 1.22),
    ];

    return {
      outerBellGeo: new THREE.LatheGeometry(outPts, 52),
      innerBellGeo: new THREE.LatheGeometry(inPts, 44),
      throatGeo: new THREE.LatheGeometry(thPts, 40),
      boltAngles: Array.from({ length: 18 }, (_, i) => (i / 18) * Math.PI * 2),
    };
  }, [part.height]);

  return (
    <RocketPartWrapper {...props} anchorRadius={1.2}>
      {/* Heavy dark graphite/composite outer nozzle body */}
      <mesh geometry={outerBellGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
        <meshStandardMaterial
          color={LAB_COLORS.graphiteNozzle}
          map={textures.graphiteNozzleMap}
          bumpMap={textures.graphiteNozzleBump}
          bumpScale={0.018}
          roughness={0.62}
          metalness={0.32}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Ablative dark carbon-phenolic inner liner */}
      <mesh geometry={innerBellGeo}>
        <meshStandardMaterial
          color="#1e222a"
          map={textures.graphiteNozzleMap}
          roughness={0.76}
          metalness={0.22}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Thick dense graphite throat insert */}
      <mesh geometry={throatGeo}>
        <meshStandardMaterial color="#3b4252" roughness={0.5} metalness={0.45} side={THREE.DoubleSide} />
      </mesh>

      {/* Heavy structural reinforcement rings around the wide expansion cone */}
      {[0.14, 0.56, 1.04].map((ry, idx) => {
        const radii = [1.14, 0.96, 0.72];
        return (
          <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[radii[idx], 0.042, 10, 48]} />
            <meshStandardMaterial color="#475569" roughness={0.42} metalness={0.72} />
          </mesh>
        );
      })}

      {/* Bolted heavy steel mounting flange clamping directly to bottom of solid casing */}
      <mesh position={[0, part.height - 0.08, 0]}>
        <cylinderGeometry args={[1.38, 1.36, 0.16, 52]} />
        <meshStandardMaterial
          color="#475569"
          map={textures.brushedMetalMap}
          roughness={0.38}
          metalness={0.8}
        />
      </mesh>
      {boltAngles.map((a, idx) => (
        <mesh key={idx} position={[Math.cos(a) * 1.28, part.height - 0.18, Math.sin(a) * 1.28]}>
          <cylinderGeometry args={[0.036, 0.036, 0.09, 6]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.88} />
        </mesh>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * 6. 4 WIDE TRAPEZOIDAL STABILIZING FINS (sol-fins, baseY=1.15, height=2.9)
 * ============================================================================ */

const SolidFinsPart: React.FC<PartComponentProps> = (props) => {
  const { part, animRef, isSelected, onSelectPart } = props;
  const textures = useMemo(() => getLabTextures(), []);
  const finRefs = useRef<(THREE.Group | null)[]>([null, null, null, null]);
  const labelGroupRef = useRef<THREE.Group>(null);
  const radialOffset = part.radialOffset ?? 1.9;

  const { finGeo, leadingEdgeGeo, tipStripeGeo, angles } = useMemo(() => {
    // Wide heavy trapezoidal fin silhouette (root at x=0 -> outer span x=1.55)
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.06);
    shape.lineTo(0, 2.75);
    shape.lineTo(1.52, 1.72);
    shape.lineTo(1.55, 0.18);
    shape.lineTo(0.1, 0.06);
    shape.closePath();

    const depth = 0.11;
    const fGeo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.032,
      bevelSegments: 2,
    });
    fGeo.translate(0, 0, -depth / 2);

    // Hardened titanium leading edge strip
    const leShape = new THREE.Shape();
    leShape.moveTo(0.0, 2.75);
    leShape.lineTo(1.52, 1.72);
    leShape.lineTo(1.44, 1.52);
    leShape.lineTo(0.0, 2.48);
    leShape.closePath();
    const lGeo = new THREE.ExtrudeGeometry(leShape, {
      depth: depth + 0.014,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    lGeo.translate(0, 0, -(depth + 0.014) / 2);

    // Orange high-visibility aerodynamic tip band
    const tsShape = new THREE.Shape();
    tsShape.moveTo(1.22, 1.92);
    tsShape.lineTo(1.52, 1.72);
    tsShape.lineTo(1.55, 0.18);
    tsShape.lineTo(1.25, 0.16);
    tsShape.closePath();
    const tGeo = new THREE.ExtrudeGeometry(tsShape, {
      depth: depth + 0.01,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    tGeo.translate(0, 0, -(depth + 0.01) / 2);

    return {
      finGeo: fGeo,
      leadingEdgeGeo: lGeo,
      tipStripeGeo: tGeo,
      angles: [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2],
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
      labelGroupRef.current.position.x = rad * 0.72;
    }
  });

  const customLabel = (
    <group ref={labelGroupRef}>
      <PartLabel
        part={part}
        accentColor={props.accentColor}
        anchor={[2.45, 1.2, 0.1]}
        labelPos={[part.labelOffset[0], part.height / 2 + part.labelOffset[1], part.labelOffset[2]]}
        isSelected={isSelected}
        onSelect={() => onSelectPart?.(part.id)}
      />
    </group>
  );

  return (
    <RocketPartWrapper {...props} anchorRadius={2.6} customLabel={customLabel}>
      {angles.map((angle, idx) => (
        <group
          key={idx}
          ref={(el) => {
            finRefs.current[idx] = el;
          }}
          rotation={[0, angle, 0]}
        >
          <group position={[BODY_RADIUS - 0.02, 0, 0]}>
            {/* Heavy trapezoidal steel-titanium fin */}
            <mesh geometry={finGeo} castShadow receiveShadow userData={USER_DATA_OUTER}>
              <meshStandardMaterial
                color="#9aa6b5"
                map={textures.brushedMetalMap}
                bumpMap={textures.brushedMetalBump}
                bumpScale={0.01}
                roughness={0.4}
                metalness={0.62}
                side={THREE.DoubleSide}
              />
            </mesh>
            {/* Dark titanium leading edge */}
            <mesh geometry={leadingEdgeGeo} castShadow>
              <meshStandardMaterial color="#334155" roughness={0.34} metalness={0.82} />
            </mesh>
            {/* Orange tip warning stripe */}
            <mesh geometry={tipStripeGeo} castShadow>
              <meshStandardMaterial color={LAB_COLORS.solidHazardOrange} roughness={0.42} metalness={0.18} />
            </mesh>
            {/* Heavy bolted root mounting bracket */}
            <mesh position={[0.06, 1.4, 0]} castShadow>
              <boxGeometry args={[0.16, 2.55, 0.28]} />
              <meshStandardMaterial color="#475569" roughness={0.4} metalness={0.78} />
            </mesh>
          </group>
        </group>
      ))}
    </RocketPartWrapper>
  );
};

/* ============================================================================
 * COMPLETE SOLID PROPELLANT ROCKET ASSEMBLY (6 PARTS)
 * ============================================================================ */

export const SolidRocketModel: React.FC<RocketModelProps> = (props) => {
  const animRef = useRocketAnimState(props.explodeAmount, props.cutawayMode);

  const p = (id: string) =>
    buildPartProps(
      SOLID_CONFIG.partsById[id],
      ROCKET_PARTS_DATA[id]?.accentColor ?? SOLID_CONFIG.accentColor,
      animRef,
      props
    );

  return (
    <group position={[0, -SOLID_CONFIG.centerY, 0]}>
      <SolidNoseConePart {...p('sol-nose-cone')} />
      <SolidAvionicsPart {...p('sol-avionics')} />
      <SolidIgniterPart {...p('sol-igniter')} />
      <SolidCasingGrainPart {...p('sol-casing-grain')} />
      <SolidNozzlePart {...p('sol-nozzle')} />
      <SolidFinsPart {...p('sol-fins')} />
    </group>
  );
};

export default SolidRocketModel;

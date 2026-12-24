import React, { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, ThreeEvent, useFrame } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { PartSubComponent, ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import { getLabTextures, LAB_COLORS } from '../rockets/materials';
import {
  CUTAWAY_FRONT_LENGTH,
  CUTAWAY_FRONT_START,
  CUTAWAY_REAR_LENGTH,
  CUTAWAY_REAR_START,
} from '../rockets/rocketCommon';

export interface PartInspectorModelProps {
  partId: string;
  subExplode: number; // 0 to 1 — smoothly separates the 3–5 internal sub-components
  cutaway: boolean; // slices/opens outer housing to reveal internal mechanism
  simulate: boolean; // plays live "how it works" 3D animation
  selectedSubId: string | null;
  onSelectSub?: (subId: string) => void;
}

interface SubGroupProps {
  sub?: PartSubComponent;
  fallbackOffset?: [number, number, number];
  subExplode: number;
  selectedSubId: string | null;
  onSelectSub?: (subId: string) => void;
  children: React.ReactNode;
}

interface BaseEmissive {
  color: THREE.Color;
  intensity: number;
}
const subBaseEmissiveMap = new WeakMap<THREE.Material, BaseEmissive>();

/** Smoothly animated, clickable, highlightable sub-component wrapper */
const SubPartGroup: React.FC<SubGroupProps> = ({
  sub,
  fallbackOffset = [0, 0, 0],
  subExplode,
  selectedSubId,
  onSelectSub,
  children,
}) => {
  const groupRef = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);
  const highlightRef = useRef(0);
  const highlightColor = useMemo(() => new THREE.Color('#38bdf8'), []);

  const isSelected = Boolean(sub && selectedSubId === sub.id);
  const offset = sub?.explodeOffset ?? fallbackOffset;

  useFrame((_, rawDelta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(rawDelta, 0.1);
    const k = 1 - Math.exp(-8.5 * dt);

    g.position.set(
      THREE.MathUtils.lerp(g.position.x, offset[0] * subExplode, k),
      THREE.MathUtils.lerp(g.position.y, offset[1] * subExplode, k),
      THREE.MathUtils.lerp(g.position.z, offset[2] * subExplode, k)
    );

    const target = isSelected ? 0.32 : hovered ? 0.14 : 0;
    const prev = highlightRef.current;
    if (Math.abs(target - prev) < 0.002 && target === 0) return;
    const next = THREE.MathUtils.lerp(prev, target, 1 - Math.exp(-12 * dt));
    highlightRef.current = next;

    g.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.userData.preserveEmissive) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
        let base = subBaseEmissiveMap.get(mat);
        if (!base) {
          base = { color: mat.emissive.clone(), intensity: mat.emissiveIntensity };
          subBaseEmissiveMap.set(mat, base);
        }
        if (next > 0.003) {
          mat.emissive.copy(base.color).lerp(highlightColor, Math.min(0.75, next * 2.4));
          mat.emissiveIntensity = base.intensity + next;
        } else {
          mat.emissive.copy(base.color);
          mat.emissiveIntensity = base.intensity;
        }
      }
    });
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (!sub || !onSelectSub) return;
    e.stopPropagation();
    onSelectSub(sub.id);
  };

  const handleOver = (e: ThreeEvent<PointerEvent>) => {
    if (!sub) return;
    e.stopPropagation();
    setHovered(true);
    document.body.style.cursor = 'pointer';
  };

  const handleOut = () => {
    if (hovered) {
      setHovered(false);
      document.body.style.cursor = 'auto';
    }
  };

  return (
    <group
      ref={groupRef}
      onClick={handleClick}
      onPointerOver={handleOver}
      onPointerOut={handleOut}
    >
      {children}
    </group>
  );
};

/** Helper to look up a sub-component by id or index safely */
function getSub(partId: string, id: string, fallbackIndex: number): PartSubComponent | undefined {
  const subs = ROCKET_PARTS_DATA[partId]?.subComponents;
  if (!subs) return undefined;
  return subs.find((s) => s.id === id) ?? subs[fallbackIndex];
}

const PRESERVE = { preserveEmissive: true };

/** Reusable star perforation path for Solid Rocket inspector */
function buildStarPath(outerR: number, innerR: number, points = 6): THREE.Path {
  const p = new THREE.Path();
  const n = points * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = i % 2 === 0 ? outerR : innerR;
    if (i === 0) p.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else p.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  p.closePath();
  return p;
}

/** Cutaway-sliced 222° C-section star-core grain facing the front hero camera (+X, +Z) */
function buildCutawayStarShape(outerR: number, outerStarR: number, innerStarR: number, points = 6): THREE.Shape {
  const shape = new THREE.Shape();
  const startAngle = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH - Math.PI / 2;
  const endAngle = startAngle + CUTAWAY_REAR_LENGTH;

  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const a = startAngle + (i / steps) * (endAngle - startAngle);
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }

  const sector = Math.PI / points;
  const starRadiusAt = (ang: number) => {
    const mod = ((ang % (sector * 2)) + sector * 2) % (sector * 2);
    const t = mod <= sector ? mod / sector : (sector * 2 - mod) / sector;
    return THREE.MathUtils.lerp(outerStarR, innerStarR, t);
  };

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

  const rEnd = starRadiusAt(endAngle);
  shape.lineTo(Math.cos(endAngle) * rEnd, Math.sin(endAngle) * rEnd);
  for (const v of starVerts) {
    shape.lineTo(Math.cos(v.angle) * v.r, Math.sin(v.angle) * v.r);
  }
  const rStart = starRadiusAt(startAngle);
  shape.lineTo(Math.cos(startAngle) * rStart, Math.sin(startAngle) * rStart);
  shape.closePath();
  return shape;
}

/** Cutaway-sliced 222° C-section hollow cylinder grain facing the front hero camera (+X, +Z) */
function buildCutawayHollowShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  const startA = CUTAWAY_FRONT_START + CUTAWAY_FRONT_LENGTH - Math.PI / 2;
  const endA = startA + CUTAWAY_REAR_LENGTH;
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const a = startA + (i / steps) * (endA - startA);
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const a = startA + (i / steps) * (endA - startA);
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();
  return shape;
}

/* ============================================================================
 * 1. TURBOPUMP & COMBUSTION CHAMBER INSPECTOR (liq-turbopump)
 * ============================================================================ */

const TurbopumpInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const shaftSpinRef = useRef<THREE.Group>(null);
  const turbineSpinRef = useRef<THREE.Group>(null);
  const impellerSpinRef = useRef<THREE.Group>(null);
  const flameRef = useRef<THREE.Mesh>(null);
  const loxBeadsRef = useRef<(THREE.Mesh | null)[]>([]);
  const fuelBeadsRef = useRef<(THREE.Mesh | null)[]>([]);

  const { loxCurve, fuelCurve, loxPipeGeo, fuelPipeGeo } = useMemo(() => {
    const lCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.68, 1.0, 0.25),
      new THREE.Vector3(0.88, 0.52, 0.34),
      new THREE.Vector3(0.7, -0.1, 0.25),
      new THREE.Vector3(0.32, -0.58, 0.12),
    ]);
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.68, 1.0, 0.25),
      new THREE.Vector3(-0.88, 0.52, 0.34),
      new THREE.Vector3(-0.7, -0.1, 0.25),
      new THREE.Vector3(-0.32, -0.58, 0.12),
    ]);
    return {
      loxCurve: lCurve,
      fuelCurve: fCurve,
      loxPipeGeo: new THREE.TubeGeometry(lCurve, 28, 0.08, 12, false),
      fuelPipeGeo: new THREE.TubeGeometry(fCurve, 28, 0.08, 12, false),
    };
  }, []);

  const bladeAngles = useMemo(() => Array.from({ length: 12 }, (_, i) => (i / 12) * Math.PI * 2), []);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const t = state.clock.elapsedTime;
    if (simulate) {
      const spin = dt * 11.5;
      if (shaftSpinRef.current) shaftSpinRef.current.rotation.y += spin;
      if (turbineSpinRef.current) turbineSpinRef.current.rotation.y += spin;
      if (impellerSpinRef.current) impellerSpinRef.current.rotation.y += spin;

      for (let i = 0; i < 6; i++) {
        const u = (t * 0.85 + i / 6) % 1;
        const lb = loxBeadsRef.current[i];
        if (lb) lb.position.copy(loxCurve.getPointAt(u));
        const fb = fuelBeadsRef.current[i];
        if (fb) fb.position.copy(fuelCurve.getPointAt(u));
      }
      if (flameRef.current) {
        const s = 0.94 + 0.14 * Math.sin(t * 24);
        flameRef.current.scale.set(s, 0.95 + 0.1 * Math.cos(t * 19), s);
      }
    }
  });

  return (
    <group>
      {/* 1) High-speed central drive shaft (lt-shaft) */}
      <SubPartGroup
        sub={getSub(partId, 'lt-shaft', 0)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group ref={shaftSpinRef} position={[0, 0.72, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.11, 0.11, 1.55, 24]} />
            <meshStandardMaterial color="#e2e8f0" map={textures.brushedMetalMap} roughness={0.22} metalness={0.92} />
          </mesh>
          {[-0.45, 0.45].map((y, idx) => (
            <mesh key={idx} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.14, 0.03, 10, 24]} />
              <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.25} metalness={0.88} />
            </mesh>
          ))}
        </group>
      </SubPartGroup>

      {/* 2) Inconel turbine wheel & gas generator (lt-turbine) */}
      <SubPartGroup
        sub={getSub(partId, 'lt-turbine', 1)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group ref={turbineSpinRef} position={[-0.42, 0.95, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.42, 0.42, 0.18, 32]} />
            <meshStandardMaterial color="#475569" map={textures.inconelNozzleMap} roughness={0.34} metalness={0.86} />
          </mesh>
          {bladeAngles.map((a, idx) => (
            <mesh
              key={idx}
              position={[Math.cos(a) * 0.44, 0, Math.sin(a) * 0.44]}
              rotation={[0.35, -a, 0]}
            >
              <boxGeometry args={[0.16, 0.14, 0.035]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.88} />
            </mesh>
          ))}
        </group>
      </SubPartGroup>

      {/* 3) Dual LOX & RP-1 centrifugal impellers (lt-impellers) */}
      <SubPartGroup
        sub={getSub(partId, 'lt-impellers', 2)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group ref={impellerSpinRef} position={[0.42, 0.65, 0]}>
          {/* LOX impeller (cryo-blue anodized) */}
          <group position={[0, 0.34, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.36, 0.44, 0.22, 28]} />
              <meshStandardMaterial color="#38bdf8" roughness={0.26} metalness={0.82} />
            </mesh>
            {bladeAngles.slice(0, 8).map((a, idx) => (
              <mesh key={idx} position={[Math.cos(a) * 0.34, 0.04, Math.sin(a) * 0.34]} rotation={[0, -a + 0.4, 0]}>
                <boxGeometry args={[0.2, 0.14, 0.03]} />
                <meshStandardMaterial color="#bae6fd" roughness={0.25} metalness={0.86} />
              </mesh>
            ))}
          </group>
          {/* RP-1 impeller (amber bronze) */}
          <group position={[0, -0.18, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.34, 0.42, 0.22, 28]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.28} metalness={0.82} />
            </mesh>
          </group>
        </group>
      </SubPartGroup>

      {/* 4) Volute housing & high-pressure feed pipes (lt-manifold) */}
      <SubPartGroup
        sub={getSub(partId, 'lt-manifold', 3)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh position={[0, 0.72, 0]}>
          <cylinderGeometry
            args={[0.62, 0.62, 1.05, 36, 1, true, cutaway ? 1.5 : 0, cutaway ? Math.PI * 1.45 : Math.PI * 2]}
          />
          <meshStandardMaterial
            color="#64748b"
            map={textures.brushedMetalMap}
            roughness={0.34}
            metalness={0.8}
            transparent={cutaway}
            opacity={cutaway ? 0.38 : 1}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh geometry={loxPipeGeo} castShadow>
          <meshStandardMaterial color="#7dd3fc" roughness={0.26} metalness={0.82} />
        </mesh>
        <mesh geometry={fuelPipeGeo} castShadow>
          <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.84} />
        </mesh>
        {simulate &&
          Array.from({ length: 6 }, (_, i) => (
            <React.Fragment key={i}>
              <mesh ref={(el) => { loxBeadsRef.current[i] = el; }} userData={PRESERVE}>
                <sphereGeometry args={[0.068, 10, 10]} />
                <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} />
              </mesh>
              <mesh ref={(el) => { fuelBeadsRef.current[i] = el; }} userData={PRESERVE}>
                <sphereGeometry args={[0.068, 10, 10]} />
                <meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={1.6} />
              </mesh>
            </React.Fragment>
          ))}
      </SubPartGroup>

      {/* 5) Copper combustion chamber & coaxial injector showerhead (lt-chamber) */}
      <SubPartGroup
        sub={getSub(partId, 'lt-chamber', 4)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group position={[0, -0.95, 0]}>
          {/* Outer copper regeneratively-cooled chamber wall */}
          <mesh castShadow receiveShadow>
            <cylinderGeometry
              args={[0.62, 0.56, 1.05, 40, 1, true, cutaway ? 1.6 : 0, cutaway ? Math.PI * 1.4 : Math.PI * 2]}
            />
            <meshStandardMaterial
              color={LAB_COLORS.copper}
              map={textures.brushedMetalMap}
              roughness={0.32}
              metalness={0.84}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Perforated coaxial injector plate at top */}
          <mesh position={[0, 0.48, 0]}>
            <cylinderGeometry args={[0.6, 0.6, 0.12, 36]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.88} />
          </mesh>
          {/* Glowing combustion flame core when simulating */}
          {simulate && (
            <mesh ref={flameRef} position={[0, -0.05, 0]} userData={PRESERVE}>
              <coneGeometry args={[0.42, 0.92, 24]} />
              <meshStandardMaterial
                color="#fef08a"
                emissive="#f97316"
                emissiveIntensity={2.0}
                transparent
                opacity={0.88}
              />
            </mesh>
          )}
        </group>
      </SubPartGroup>
    </group>
  );
};

/* ============================================================================
 * 2. SOLID CASING & STAR-CORE GRAIN INSPECTOR (sol-casing-grain)
 * ============================================================================ */

const SolidGrainInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const burnCoreRef = useRef<THREE.Mesh>(null);

  const { fullGrainGeo, cutawayGrainGeo } = useMemo(() => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.88, 0, Math.PI * 2, false);
    shape.holes.push(buildStarPath(0.54, 0.25, 6));
    const fullG = new THREE.ExtrudeGeometry(shape, { depth: 2.3, bevelEnabled: false, curveSegments: 40 });
    fullG.rotateX(-Math.PI / 2);
    fullG.translate(0, -1.15, 0);

    const cutShape = buildCutawayStarShape(0.88, 0.54, 0.25, 6);
    const cutG = new THREE.ExtrudeGeometry(cutShape, { depth: 2.3, bevelEnabled: false, curveSegments: 40 });
    cutG.rotateX(-Math.PI / 2);
    cutG.translate(0, -1.15, 0);

    return { fullGrainGeo: fullG, cutawayGrainGeo: cutG };
  }, []);

  useFrame((state) => {
    if (simulate && burnCoreRef.current) {
      const t = state.clock.elapsedTime;
      const pulse = 1 + 0.16 * Math.sin(t * 7);
      burnCoreRef.current.scale.set(pulse, 1, pulse);
    }
  });

  return (
    <group>
      {/* 1) Segmented steel pressure casing (sc-casing) */}
      <SubPartGroup
        sub={getSub(partId, 'sc-casing', 0)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh castShadow receiveShadow>
          <cylinderGeometry
            args={[
              1.04,
              1.04,
              2.55,
              48,
              1,
              true,
              cutaway ? CUTAWAY_REAR_START : 0,
              cutaway ? CUTAWAY_REAR_LENGTH : Math.PI * 2,
            ]}
          />
          <meshStandardMaterial
            color="#ffffff"
            map={textures.solidCasingMap}
            bumpMap={textures.solidCasingBump}
            bumpScale={0.014}
            roughness={0.44}
            metalness={0.36}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* 2) EPDM rubber thermal insulation liner (sc-liner) */}
      <SubPartGroup
        sub={getSub(partId, 'sc-liner', 1)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh>
          <cylinderGeometry
            args={[
              0.95,
              0.95,
              2.42,
              44,
              1,
              true,
              cutaway ? CUTAWAY_REAR_START : 0,
              cutaway ? CUTAWAY_REAR_LENGTH : Math.PI * 2,
            ]}
          />
          <meshStandardMaterial
            color={LAB_COLORS.thermalLiner}
            map={textures.thermalLinerMap}
            bumpMap={textures.thermalLinerBump}
            bumpScale={0.018}
            roughness={0.86}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* 3) Charcoal solid propellant grain with 6-point star core perforation (sc-grain) */}
      <SubPartGroup
        sub={getSub(partId, 'sc-grain', 2)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh geometry={cutaway ? cutawayGrainGeo : fullGrainGeo} castShadow receiveShadow>
          <meshStandardMaterial
            color="#353b48"
            map={textures.solidPropellantDarkMap}
            bumpMap={textures.solidPropellantDarkBump}
            bumpScale={0.022}
            roughness={0.82}
            metalness={0.12}
            side={THREE.DoubleSide}
          />
        </mesh>
        {simulate && (
          <mesh ref={burnCoreRef} userData={PRESERVE}>
            <cylinderGeometry args={[0.3, 0.36, 2.38, 6]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#f97316"
              emissiveIntensity={2.1}
              transparent
              opacity={0.86}
            />
          </mesh>
        )}
      </SubPartGroup>

      {/* 4) Bolted Field Joint flange rings (sc-joints) */}
      <SubPartGroup
        sub={getSub(partId, 'sc-joints', 3)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        {[-0.8, 0.8].map((jy, idx) => (
          <group key={idx} position={[0, jy, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
              <torusGeometry args={[1.08, 0.065, 10, 48]} />
              <meshStandardMaterial color="#64748b" map={textures.brushedMetalMap} roughness={0.34} metalness={0.82} />
            </mesh>
            {Array.from({ length: 12 }, (_, b) => {
              const a = (b / 12) * Math.PI * 2;
              return (
                <mesh key={b} position={[Math.cos(a) * 1.11, 0, Math.sin(a) * 1.11]}>
                  <cylinderGeometry args={[0.032, 0.032, 0.16, 6]} />
                  <meshStandardMaterial color="#e2e8f0" roughness={0.26} metalness={0.9} />
                </mesh>
              );
            })}
          </group>
        ))}
      </SubPartGroup>
    </group>
  );
};

/* ============================================================================
 * 3. HYBRID COMBUSTION CHAMBER & HOLLOW CREAM GRAIN INSPECTOR (hyb-combustion-grain)
 * ============================================================================ */

const HybridGrainInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const flameRef = useRef<THREE.Mesh>(null);
  const mistRefs = useRef<(THREE.Mesh | null)[]>([]);

  const { fullGrainGeo, cutawayGrainGeo } = useMemo(() => {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.84, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.38, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const fullG = new THREE.ExtrudeGeometry(shape, { depth: 2.2, bevelEnabled: false, curveSegments: 44 });
    fullG.rotateX(-Math.PI / 2);
    fullG.translate(0, -1.1, 0);

    const cutShape = buildCutawayHollowShape(0.84, 0.38);
    const cutG = new THREE.ExtrudeGeometry(cutShape, { depth: 2.2, bevelEnabled: false, curveSegments: 44 });
    cutG.rotateX(-Math.PI / 2);
    cutG.translate(0, -1.1, 0);

    return { fullGrainGeo: fullG, cutawayGrainGeo: cutG };
  }, []);

  useFrame((state) => {
    if (!simulate) return;
    const t = state.clock.elapsedTime;
    if (flameRef.current) {
      const s = 0.92 + 0.12 * Math.sin(t * 16);
      flameRef.current.scale.set(s, 1, s);
    }
    for (let i = 0; i < 8; i++) {
      const m = mistRefs.current[i];
      if (!m) continue;
      const u = (t * 1.1 + i / 8) % 1;
      const a = i * 1.4 + t * 2;
      m.position.set(Math.cos(a) * 0.16, 1.15 - u * 2.3, Math.sin(a) * 0.16);
    }
  });

  return (
    <group>
      {/* 1) Carbon-fiber casing + clamping rings (hcg-case) */}
      <SubPartGroup
        sub={getSub(partId, 'hcg-case', 0)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh castShadow receiveShadow>
          <cylinderGeometry
            args={[
              1.0,
              1.0,
              2.5,
              48,
              1,
              true,
              cutaway ? CUTAWAY_REAR_START : 0,
              cutaway ? CUTAWAY_REAR_LENGTH : Math.PI * 2,
            ]}
          />
          <meshStandardMaterial
            color="#ffffff"
            map={textures.carbonFiberMap}
            bumpMap={textures.carbonFiberBump}
            bumpScale={0.015}
            roughness={0.34}
            metalness={0.38}
            side={THREE.DoubleSide}
          />
        </mesh>
        {[-0.95, 0, 0.95].map((ry, idx) => (
          <mesh key={idx} position={[0, ry, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[1.02, 0.032, 8, 44]} />
            <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.86} />
          </mesh>
        ))}
      </SubPartGroup>

      {/* 2) Phenolic thermal insulation sleeve (hcg-liner) */}
      <SubPartGroup
        sub={getSub(partId, 'hcg-liner', 1)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh>
          <cylinderGeometry
            args={[
              0.91,
              0.91,
              2.34,
              44,
              1,
              true,
              cutaway ? CUTAWAY_REAR_START : 0,
              cutaway ? CUTAWAY_REAR_LENGTH : Math.PI * 2,
            ]}
          />
          <meshStandardMaterial
            color={LAB_COLORS.thermalLiner}
            map={textures.thermalLinerMap}
            roughness={0.84}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* 3) Hollow cream paraffin/HTPB solid fuel grain (hcg-grain) */}
      <SubPartGroup
        sub={getSub(partId, 'hcg-grain', 2)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh geometry={cutaway ? cutawayGrainGeo : fullGrainGeo} castShadow receiveShadow>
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
        {simulate && (
          <>
            <mesh ref={flameRef} userData={PRESERVE}>
              <cylinderGeometry args={[0.25, 0.34, 2.25, 24, 1, true]} />
              <meshStandardMaterial
                color="#fef3c7"
                emissive="#f59e0b"
                emissiveIntensity={1.7}
                transparent
                opacity={0.72}
                side={THREE.DoubleSide}
              />
            </mesh>
            {Array.from({ length: 8 }, (_, i) => (
              <mesh key={i} ref={(el) => { mistRefs.current[i] = el; }} userData={PRESERVE}>
                <sphereGeometry args={[0.055, 8, 8]} />
                <meshStandardMaterial color="#7dd3fc" emissive="#38bdf8" emissiveIntensity={1.4} />
              </mesh>
            ))}
          </>
        )}
      </SubPartGroup>

      {/* 4) Aft graphite mixing ring & Viton seal (hcg-aft-ring) */}
      <SubPartGroup
        sub={getSub(partId, 'hcg-aft-ring', 3)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group position={[0, -1.32, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.94, 0.88, 0.28, 40]} />
            <meshStandardMaterial color={LAB_COLORS.graphiteNozzle} map={textures.graphiteNozzleMap} roughness={0.65} metalness={0.32} />
          </mesh>
          <mesh position={[0, 0.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.88, 0.04, 10, 36]} />
            <meshStandardMaterial color="#18181b" roughness={0.75} />
          </mesh>
        </group>
      </SubPartGroup>
    </group>
  );
};

/* ============================================================================
 * 4. HYBRID VALVE, PRESSURE GAUGE & INJECTOR INSPECTOR (hyb-valve-injector)
 * ============================================================================ */

const HybridValveInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const valveBallRef = useRef<THREE.Group>(null);
  const needleRef = useRef<THREE.Group>(null);
  const sprayRefs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((state) => {
    if (!simulate) return;
    const t = state.clock.elapsedTime;
    const openFrac = 0.5 + 0.5 * Math.sin(t * 2.2);
    if (valveBallRef.current) {
      valveBallRef.current.rotation.z = openFrac * (Math.PI / 2);
    }
    if (needleRef.current) {
      needleRef.current.rotation.z = 1.2 - openFrac * 2.3;
    }
    for (let i = 0; i < 10; i++) {
      const drop = sprayRefs.current[i];
      if (!drop) continue;
      const u = (t * 1.6 + i / 10) % 1;
      const a = (i / 10) * Math.PI * 2;
      const spread = 0.12 + u * 0.44;
      drop.position.set(Math.cos(a) * spread, -0.15 - u * 0.95, Math.sin(a) * spread);
    }
  });

  return (
    <group>
      {/* 1) Anodized-blue CNC manifold block (hv-manifold) */}
      <SubPartGroup
        sub={getSub(partId, 'hv-manifold', 0)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh castShadow receiveShadow>
          <cylinderGeometry
            args={[0.92, 1.04, 1.05, 44, 1, cutaway, cutaway ? 1.5 : 0, cutaway ? Math.PI * 1.45 : Math.PI * 2]}
          />
          <meshStandardMaterial
            color={LAB_COLORS.anodizedBlue}
            map={textures.anodizedBlueMap}
            bumpMap={textures.anodizedBlueBump}
            bumpScale={0.01}
            roughness={0.26}
            metalness={0.82}
            transparent={cutaway}
            opacity={cutaway ? 0.52 : 1}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* 2) Motorized stainless ball valve & servo actuator (hv-ballvalve) */}
      <SubPartGroup
        sub={getSub(partId, 'hv-ballvalve', 1)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group position={[0.25, 0.05, 0]}>
          <group ref={valveBallRef}>
            <mesh castShadow>
              <sphereGeometry args={[0.34, 24, 24]} />
              <meshStandardMaterial color="#e2e8f0" map={textures.brushedMetalMap} roughness={0.2} metalness={0.92} />
            </mesh>
            {/* Central bore channel through ball */}
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.14, 0.14, 0.72, 20]} />
              <meshStandardMaterial color="#0ea5e9" roughness={0.3} metalness={0.5} />
            </mesh>
          </group>
          {/* Side servo motor housing */}
          <mesh position={[0.58, 0, 0]} castShadow>
            <boxGeometry args={[0.42, 0.42, 0.42]} />
            <meshStandardMaterial color="#334155" roughness={0.38} metalness={0.78} />
          </mesh>
          <mesh position={[0.34, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.14, 0.14, 0.12, 20]} />
            <meshStandardMaterial color={LAB_COLORS.valveCrimson} roughness={0.34} metalness={0.45} />
          </mesh>
        </group>
      </SubPartGroup>

      {/* 3) Analog dial pressure gauge & digital transducer (hv-gauge) */}
      <SubPartGroup
        sub={getSub(partId, 'hv-gauge', 2)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group position={[-0.36, 0.08, 0.56]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.38, 0.38, 0.18, 36]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.2} metalness={0.92} />
          </mesh>
          <mesh position={[0, 0, 0.095]} userData={PRESERVE}>
            <circleGeometry args={[0.33, 36]} />
            <meshStandardMaterial color="#ffffff" map={textures.pressureGaugeFaceMap} roughness={0.28} />
          </mesh>
          <group ref={needleRef} position={[0, 0, 0.105]} rotation={[0, 0, -0.6]}>
            <mesh position={[0, 0.11, 0]}>
              <boxGeometry args={[0.028, 0.24, 0.015]} />
              <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.6} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.04, 12, 12]} />
              <meshStandardMaterial color="#dc2626" roughness={0.35} />
            </mesh>
          </group>
        </group>
      </SubPartGroup>

      {/* 4) Brass showerhead injector plate (hv-injector) */}
      <SubPartGroup
        sub={getSub(partId, 'hv-injector', 3)}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <group position={[0, -0.78, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.68, 0.64, 0.18, 36]} />
            <meshStandardMaterial color={LAB_COLORS.copper} roughness={0.3} metalness={0.85} />
          </mesh>
          {Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2;
            return (
              <mesh key={i} position={[Math.cos(a) * 0.36, -0.1, Math.sin(a) * 0.36]}>
                <cylinderGeometry args={[0.04, 0.04, 0.05, 10]} />
                <meshStandardMaterial color="#1e293b" roughness={0.5} />
              </mesh>
            );
          })}
          {simulate &&
            Array.from({ length: 10 }, (_, i) => (
              <mesh key={i} ref={(el) => { sprayRefs.current[i] = el; }} userData={PRESERVE}>
                <sphereGeometry args={[0.052, 8, 8]} />
                <meshStandardMaterial color="#7dd3fc" emissive="#38bdf8" emissiveIntensity={1.6} />
              </mesh>
            ))}
        </group>
      </SubPartGroup>
    </group>
  );
};

/* ============================================================================
 * 5. PROPELLANT TANK INSPECTOR (liq-lox-tank, liq-fuel-tank, hyb-ox-tank)
 * ============================================================================ */

const TankInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const fluidBeadsRef = useRef<(THREE.Mesh | null)[]>([]);
  const isLox = partId === 'liq-lox-tank';
  const isFuel = partId === 'liq-fuel-tank';
  const subs = ROCKET_PARTS_DATA[partId]?.subComponents ?? [];

  const shellColor = isLox
    ? LAB_COLORS.loxFrostWhite
    : isFuel
      ? LAB_COLORS.whiteAluminum
      : LAB_COLORS.hybridSilver;
  const shellMap = isLox
    ? textures.loxFrostMap
    : isFuel
      ? textures.fuelTankMap
      : textures.hybridOxTankMap;
  const fluidColor = isLox ? '#38bdf8' : isFuel ? '#f59e0b' : '#7dd3fc';

  useFrame((state) => {
    if (!simulate) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < 6; i++) {
      const b = fluidBeadsRef.current[i];
      if (!b) continue;
      const u = (t * 0.9 + i / 6) % 1;
      b.position.set(0, 0.85 - u * 2.15, 0);
    }
  });

  return (
    <group>
      {/* Sub 0: Outer tank shell */}
      <SubPartGroup
        sub={subs[0]}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        <mesh castShadow receiveShadow>
          <cylinderGeometry
            args={[0.92, 0.92, 2.35, 48, 1, true, cutaway ? 1.55 : 0, cutaway ? Math.PI * 1.4 : Math.PI * 2]}
          />
          <meshStandardMaterial
            color={shellColor}
            map={shellMap}
            roughness={isLox || isFuel ? 0.34 : 0.22}
            metalness={isLox || isFuel ? 0.28 : 0.78}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* Sub 1: Domes / Baffles */}
      <SubPartGroup
        sub={subs[1]}
        subExplode={subExplode}
        selectedSubId={selectedSubId}
        onSelectSub={onSelectSub}
      >
        {isFuel ? (
          <group>
            {[-0.5, 0.1, 0.7].map((by, idx) => (
              <mesh key={idx} position={[0, by, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.78, 0.045, 10, 40]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.35} metalness={0.82} />
              </mesh>
            ))}
          </group>
        ) : (
          <group>
            <mesh position={[0, 1.05, 0]} userData={PRESERVE}>
              <sphereGeometry args={[0.85, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshPhysicalMaterial
                color={fluidColor}
                emissive={fluidColor}
                emissiveIntensity={0.22}
                roughness={0.18}
                transparent
                opacity={0.55}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh position={[0, -0.95, 0]}>
              <sphereGeometry args={[0.85, 36, 18, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.32} metalness={0.8} side={THREE.DoubleSide} />
            </mesh>
          </group>
        )}
      </SubPartGroup>

      {/* Sub 2: Anti-slosh baffles or dip tube */}
      {subs[2] && (
        <SubPartGroup
          sub={subs[2]}
          subExplode={subExplode}
          selectedSubId={selectedSubId}
          onSelectSub={onSelectSub}
        >
          {isLox ? (
            <group>
              {[-0.45, 0.15, 0.75].map((by, idx) => (
                <mesh key={idx} position={[0, by, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.78, 0.042, 10, 40]} />
                  <meshStandardMaterial color="#cbd5e1" roughness={0.32} metalness={0.84} />
                </mesh>
              ))}
            </group>
          ) : (
            <group>
              <mesh castShadow>
                <cylinderGeometry args={[0.14, 0.14, 2.35, 24]} />
                <meshStandardMaterial
                  color={isFuel ? LAB_COLORS.copper : '#e2e8f0'}
                  roughness={0.26}
                  metalness={0.88}
                />
              </mesh>
              {simulate &&
                Array.from({ length: 6 }, (_, i) => (
                  <mesh key={i} ref={(el) => { fluidBeadsRef.current[i] = el; }} userData={PRESERVE}>
                    <sphereGeometry args={[0.095, 10, 10]} />
                    <meshStandardMaterial color={fluidColor} emissive={fluidColor} emissiveIntensity={1.6} />
                  </mesh>
                ))}
            </group>
          )}
        </SubPartGroup>
      )}

      {/* Sub 3 (LOX standpipe) */}
      {subs[3] && (
        <SubPartGroup
          sub={subs[3]}
          subExplode={subExplode}
          selectedSubId={selectedSubId}
          onSelectSub={onSelectSub}
        >
          <mesh castShadow>
            <cylinderGeometry args={[0.13, 0.13, 2.4, 24]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.24} metalness={0.9} />
          </mesh>
          {simulate &&
            Array.from({ length: 6 }, (_, i) => (
              <mesh key={i} ref={(el) => { fluidBeadsRef.current[i] = el; }} userData={PRESERVE}>
                <sphereGeometry args={[0.095, 10, 10]} />
                <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} />
              </mesh>
            ))}
        </SubPartGroup>
      )}

      {/* Translucent liquid column inside tank */}
      <mesh position={[0, -0.22, 0]} userData={PRESERVE}>
        <cylinderGeometry args={[0.78, 0.78, 1.45, 36]} />
        <meshPhysicalMaterial
          color={fluidColor}
          emissive={fluidColor}
          emissiveIntensity={0.2}
          roughness={0.14}
          transparent
          opacity={0.45}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
};

/* ============================================================================
 * 6. NOZZLE INSPECTOR (liq-nozzle, sol-nozzle, hyb-nozzle)
 * ============================================================================ */

const NozzleInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const gimbalGroupRef = useRef<THREE.Group>(null);
  const plumeBeadsRef = useRef<(THREE.Mesh | null)[]>([]);
  const subs = ROCKET_PARTS_DATA[partId]?.subComponents ?? [];
  const isSolid = partId === 'sol-nozzle';
  const isLiquid = partId === 'liq-nozzle';

  const bellGeo = useMemo(() => {
    const pts: THREE.Vector2[] = isSolid
      ? [
          new THREE.Vector2(1.08, -1.0),
          new THREE.Vector2(0.86, -0.35),
          new THREE.Vector2(0.56, 0.35),
          new THREE.Vector2(0.74, 0.65),
        ]
      : [
          new THREE.Vector2(0.95, -1.1),
          new THREE.Vector2(0.76, -0.45),
          new THREE.Vector2(0.52, 0.15),
          new THREE.Vector2(0.38, 0.55),
          new THREE.Vector2(0.56, 0.85),
        ];
    return new THREE.LatheGeometry(pts, 48, cutaway ? 1.5 : 0, cutaway ? Math.PI * 1.45 : Math.PI * 2);
  }, [isSolid, cutaway]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (gimbalGroupRef.current) {
      gimbalGroupRef.current.rotation.z = simulate && isLiquid ? Math.sin(t * 2.4) * 0.14 : 0;
    }
    if (simulate) {
      for (let i = 0; i < 8; i++) {
        const p = plumeBeadsRef.current[i];
        if (!p) continue;
        const u = (t * 2.1 + i / 8) % 1;
        const a = (i / 8) * Math.PI * 2;
        const spread = u < 0.35 ? 0.24 * (1 - u) : 0.16 + (u - 0.35) * 0.85;
        p.position.set(Math.cos(a) * spread, 0.85 - u * 2.55, Math.sin(a) * spread);
      }
    }
  });

  return (
    <group ref={gimbalGroupRef}>
      {/* Sub 0: Throat insert */}
      <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
        <mesh position={[0, 0.52, 0]} castShadow>
          <cylinderGeometry args={[0.52, 0.44, 0.44, 36]} />
          <meshStandardMaterial
            color={isSolid ? '#334155' : LAB_COLORS.copper}
            map={isSolid ? textures.graphiteNozzleMap : textures.brushedMetalMap}
            roughness={isSolid ? 0.58 : 0.3}
            metalness={isSolid ? 0.4 : 0.84}
          />
        </mesh>
      </SubPartGroup>

      {/* Sub 1: Expansion bell */}
      <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
        <mesh geometry={bellGeo} castShadow receiveShadow>
          <meshStandardMaterial
            color={isSolid ? LAB_COLORS.graphiteNozzle : isLiquid ? LAB_COLORS.inconelNozzle : '#7c6c5f'}
            map={isSolid ? textures.graphiteNozzleMap : textures.inconelNozzleMap}
            bumpMap={isSolid ? textures.graphiteNozzleBump : textures.inconelNozzleBump}
            bumpScale={0.015}
            roughness={isSolid ? 0.65 : 0.35}
            metalness={isSolid ? 0.32 : 0.78}
            side={THREE.DoubleSide}
          />
        </mesh>
      </SubPartGroup>

      {/* Sub 2: Cooling coils / Mount / Collar */}
      {subs[2] && (
        <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          {isLiquid ? (
            <group>
              {[-0.85, -0.35, 0.1].map((cy, idx) => (
                <mesh key={idx} position={[0, cy, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.92 - idx * 0.18, 0.036, 10, 44]} />
                  <meshStandardMaterial color={LAB_COLORS.bronze} roughness={0.34} metalness={0.85} />
                </mesh>
              ))}
            </group>
          ) : (
            <mesh position={[0, 0.78, 0]} castShadow>
              <cylinderGeometry args={[0.98, 0.94, 0.24, 44]} />
              <meshStandardMaterial color="#64748b" map={textures.brushedMetalMap} roughness={0.34} metalness={0.82} />
            </mesh>
          )}
        </SubPartGroup>
      )}

      {/* Sub 3 (Liquid Gimbal ring + hydraulic actuators) */}
      {subs[3] && (
        <SubPartGroup sub={subs[3]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <group position={[0, 0.92, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.68, 0.055, 12, 40]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.88} />
            </mesh>
            {[-0.65, 0.65].map((x, idx) => (
              <mesh key={idx} position={[x, -0.28, 0]} rotation={[0, 0, x > 0 ? 0.32 : -0.32]}>
                <cylinderGeometry args={[0.055, 0.055, 0.72, 14]} />
                <meshStandardMaterial color="#94a3b8" roughness={0.24} metalness={0.9} />
              </mesh>
            ))}
          </group>
        </SubPartGroup>
      )}

      {/* Supersonic glowing exhaust particles when simulating */}
      {simulate && (
        <group>
          <mesh position={[0, -0.85, 0]} rotation={[Math.PI, 0, 0]} userData={PRESERVE}>
            <coneGeometry args={[0.58, 1.55, 24]} />
            <meshStandardMaterial
              color={isSolid ? '#fed7aa' : '#fef08a'}
              emissive={isSolid ? '#f97316' : '#38bdf8'}
              emissiveIntensity={1.6}
              transparent
              opacity={0.55}
            />
          </mesh>
          {Array.from({ length: 8 }, (_, i) => (
            <mesh key={i} ref={(el) => { plumeBeadsRef.current[i] = el; }} userData={PRESERVE}>
              <sphereGeometry args={[0.072, 8, 8]} />
              <meshStandardMaterial color="#ffffff" emissive="#fb923c" emissiveIntensity={2.0} />
            </mesh>
          ))}
        </group>
      )}
    </group>
  );
};

/* ============================================================================
 * 7. GENERALIZED RICH SUB-COMPONENT INSPECTOR FOR REMAINING 13 PARTS
 *    (Fairings, Nose Cones, Payload, Avionics, Upper Stage, Interstage, Igniter, Fins/Legs)
 * ============================================================================ */

const ModularPartInspector: React.FC<PartInspectorModelProps> = ({
  partId,
  subExplode,
  cutaway,
  simulate,
  selectedSubId,
  onSelectSub,
}) => {
  const textures = useMemo(() => getLabTextures(), []);
  const animGroupRef = useRef<THREE.Group>(null);
  const pulseRef = useRef<THREE.Mesh>(null);
  const subs = ROCKET_PARTS_DATA[partId]?.subComponents ?? [];

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const t = state.clock.elapsedTime;
    if (simulate && animGroupRef.current) {
      if (partId.includes('avionics') || partId === 'liq-payload') {
        animGroupRef.current.rotation.y += dt * 1.4;
      } else if (partId === 'liq-legs') {
        animGroupRef.current.rotation.z = -0.35 * (0.5 + 0.5 * Math.sin(t * 2.2));
      } else {
        animGroupRef.current.position.y = Math.sin(t * 3.5) * 0.08;
      }
    }
    if (simulate && pulseRef.current) {
      const s = 0.85 + 0.35 * ((t * 1.2) % 1);
      pulseRef.current.scale.setScalar(s);
      const m = pulseRef.current.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0.05, 0.75 * (1 - ((t * 1.2) % 1)));
    }
  });

  // 7A. Payload Satellite (liq-payload)
  if (partId === 'liq-payload') {
    return (
      <group>
        <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.62, 0.62, 1.25, 8]} />
            <meshStandardMaterial color={LAB_COLORS.goldMli} map={textures.goldMliMap} bumpMap={textures.goldMliBump} bumpScale={0.018} roughness={0.32} metalness={0.86} />
          </mesh>
        </SubPartGroup>
        <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <group ref={animGroupRef}>
            {[-1, 1].map((side) => (
              <mesh
                key={side}
                position={[side * (simulate ? 1.15 : 0.78), 0, 0]}
                rotation={[0, 0, simulate ? side * -0.1 : 0]}
                castShadow
              >
                <boxGeometry args={[simulate ? 1.05 : 0.08, 1.25, 0.68]} />
                <meshStandardMaterial color="#ffffff" map={textures.solarCellMap} roughness={0.22} metalness={0.55} />
              </mesh>
            ))}
          </group>
        </SubPartGroup>
        <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <group position={[0, 0.92, 0]}>
            <mesh rotation={[Math.PI, 0, 0]} castShadow>
              <coneGeometry args={[0.56, 0.28, 32, 1, true]} />
              <meshStandardMaterial color={LAB_COLORS.goldMli} roughness={0.28} metalness={0.88} side={THREE.DoubleSide} />
            </mesh>
            {simulate && (
              <mesh ref={pulseRef} position={[0, 0.35, 0]} rotation={[Math.PI / 2, 0, 0]} userData={PRESERVE}>
                <torusGeometry args={[0.45, 0.025, 8, 32]} />
                <meshBasicMaterial color="#38bdf8" transparent opacity={0.65} />
              </mesh>
            )}
          </group>
        </SubPartGroup>
        <SubPartGroup sub={subs[3]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0, -0.88, 0]} castShadow>
            <cylinderGeometry args={[0.56, 0.82, 0.55, 36]} />
            <meshStandardMaterial color="#94a3b8" map={textures.brushedMetalMap} roughness={0.34} metalness={0.8} />
          </mesh>
        </SubPartGroup>
      </group>
    );
  }

  // 7B. Nose Cones & Fairings (liq-fairing, sol-nose-cone, hyb-nose-cone)
  if (partId === 'liq-fairing' || partId === 'sol-nose-cone' || partId === 'hyb-nose-cone') {
    const isConical = partId === 'sol-nose-cone';
    const isFairing = partId === 'liq-fairing';
    return (
      <group>
        {isFairing ? (
          <>
            <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              <mesh castShadow>
                <cylinderGeometry args={[0.12, 0.95, 2.35, 32, 1, true, Math.PI, Math.PI]} />
                <meshStandardMaterial color={LAB_COLORS.whiteAluminum} map={textures.aerospaceWhiteMap} roughness={0.32} metalness={0.22} side={THREE.DoubleSide} />
              </mesh>
            </SubPartGroup>
            <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              <mesh castShadow>
                <cylinderGeometry args={[0.12, 0.95, 2.35, 32, 1, true, 0, Math.PI]} />
                <meshStandardMaterial color={LAB_COLORS.whiteAluminum} map={textures.aerospaceWhiteMap} roughness={0.32} metalness={0.22} transparent={cutaway} opacity={cutaway ? 0.35 : 1} side={THREE.DoubleSide} />
              </mesh>
            </SubPartGroup>
            <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              <mesh>
                <cylinderGeometry args={[0.08, 0.84, 2.0, 28, 1, true]} />
                <meshStandardMaterial color="#242c3b" roughness={0.85} side={THREE.DoubleSide} />
              </mesh>
            </SubPartGroup>
            <SubPartGroup sub={subs[3]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              <mesh position={[0, -1.25, 0]}>
                <cylinderGeometry args={[0.96, 0.82, 0.35, 40]} />
                <meshStandardMaterial color="#64748b" roughness={0.36} metalness={0.8} />
              </mesh>
            </SubPartGroup>
          </>
        ) : (
          <>
            <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              {isConical ? (
                <mesh position={[0, 1.05, 0]} castShadow>
                  <coneGeometry args={[0.32, 0.65, 32]} />
                  <meshStandardMaterial color="#3f4756" roughness={0.32} metalness={0.82} />
                </mesh>
              ) : (
                <mesh position={[0, 0.15, 0]} castShadow>
                  <coneGeometry args={[0.88, 2.25, 44, 1, true]} />
                  <meshStandardMaterial color={LAB_COLORS.whiteAluminum} map={textures.aerospaceWhiteMap} roughness={0.3} metalness={0.22} transparent={cutaway} opacity={cutaway ? 0.34 : 1} side={THREE.DoubleSide} />
                </mesh>
              )}
            </SubPartGroup>
            <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              {isConical ? (
                <mesh position={[0, -0.1, 0]} castShadow>
                  <cylinderGeometry args={[0.32, 1.05, 1.75, 44, 1, true]} />
                  <meshStandardMaterial color={LAB_COLORS.solidSteelCasing} map={textures.aerospaceWhiteMap} roughness={0.38} metalness={0.36} transparent={cutaway} opacity={cutaway ? 0.35 : 1} side={THREE.DoubleSide} />
                </mesh>
              ) : (
                <mesh position={[0, 0.05, 0]} castShadow>
                  <cylinderGeometry args={[0.38, 0.44, 0.82, 16]} />
                  <meshStandardMaterial color="#1e293b" map={textures.pcbMap} roughness={0.4} metalness={0.5} />
                </mesh>
              )}
            </SubPartGroup>
            <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
              {isConical ? (
                <mesh position={[0, -1.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[1.05, 0.06, 10, 44]} />
                  <meshStandardMaterial color="#475569" roughness={0.36} metalness={0.8} />
                </mesh>
              ) : (
                <mesh position={[0, -0.78, 0]} castShadow>
                  <cylinderGeometry args={[0.52, 0.56, 0.62, 20]} />
                  <meshStandardMaterial color="#f59e0b" roughness={0.62} />
                </mesh>
              )}
            </SubPartGroup>
          </>
        )}
        {simulate && (
          <mesh ref={pulseRef} position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]} userData={PRESERVE}>
            <torusGeometry args={[1.15, 0.025, 8, 40]} />
            <meshBasicMaterial color="#38bdf8" transparent opacity={0.65} />
          </mesh>
        )}
      </group>
    );
  }

  // 7C. Avionics Bays (liq-avionics, sol-avionics, hyb-avionics)
  if (partId.includes('avionics')) {
    return (
      <group>
        <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0.32, 0.1, 0]} castShadow>
            <boxGeometry args={[0.68, 0.56, 0.54]} />
            <meshStandardMaterial color="#ffffff" map={textures.pcbMap} bumpMap={textures.pcbBump} bumpScale={0.014} roughness={0.38} metalness={0.35} />
          </mesh>
        </SubPartGroup>
        <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <group ref={animGroupRef} position={[-0.38, 0.12, 0]}>
            <mesh castShadow>
              <boxGeometry args={[0.54, 0.5, 0.48]} />
              <meshStandardMaterial color={partId === 'sol-avionics' ? '#b91c1c' : LAB_COLORS.goldMli} roughness={0.34} metalness={0.72} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.38, 0.032, 10, 32]} />
              <meshStandardMaterial color="#38bdf8" roughness={0.25} metalness={0.85} />
            </mesh>
          </group>
        </SubPartGroup>
        <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0, -0.32, 0.35]} castShadow>
            <cylinderGeometry args={[0.26, 0.26, 0.65, 20]} />
            <meshStandardMaterial color="#0f766e" roughness={0.38} metalness={0.5} />
          </mesh>
        </SubPartGroup>
        {subs[3] && (
          <SubPartGroup sub={subs[3]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
            <mesh>
              <cylinderGeometry args={[1.02, 1.02, 0.95, 44, 1, true, cutaway ? 1.5 : 0, cutaway ? Math.PI * 1.4 : Math.PI * 2]} />
              <meshStandardMaterial color="#475569" map={textures.carbonFiberMap} roughness={0.38} metalness={0.62} side={THREE.DoubleSide} />
            </mesh>
          </SubPartGroup>
        )}
        {simulate && (
          <mesh ref={pulseRef} position={[0, 0.68, 0]} rotation={[Math.PI / 2, 0, 0]} userData={PRESERVE}>
            <torusGeometry args={[0.92, 0.024, 8, 36]} />
            <meshBasicMaterial color="#10b981" transparent opacity={0.7} />
          </mesh>
        )}
      </group>
    );
  }

  // 7D. Head-End Pyrogen Igniter (sol-igniter)
  if (partId === 'sol-igniter') {
    return (
      <group>
        <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0, 0.82, 0]} castShadow>
            <cylinderGeometry args={[0.58, 0.62, 0.34, 32]} />
            <meshStandardMaterial color="#64748b" map={textures.brushedMetalMap} roughness={0.32} metalness={0.84} />
          </mesh>
        </SubPartGroup>
        <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0, 0.08, 0]} castShadow>
            <cylinderGeometry args={[0.48, 0.46, 1.05, 32]} />
            <meshStandardMaterial color={LAB_COLORS.valveCrimson} roughness={0.4} metalness={0.35} />
          </mesh>
        </SubPartGroup>
        <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <group position={[0, -0.72, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.44, 0.32, 0.45, 28]} />
              <meshStandardMaterial color={LAB_COLORS.graphiteNozzle} map={textures.graphiteNozzleMap} roughness={0.7} />
            </mesh>
            {simulate && (
              <mesh position={[0, -0.55, 0]} rotation={[Math.PI, 0, 0]} userData={PRESERVE}>
                <coneGeometry args={[0.48, 0.95, 20]} />
                <meshStandardMaterial color="#fef08a" emissive="#f97316" emissiveIntensity={2.2} transparent opacity={0.85} />
              </mesh>
            )}
          </group>
        </SubPartGroup>
      </group>
    );
  }

  // 7E. Upper Stage & Interstage (liq-upper-stage, liq-interstage)
  if (partId === 'liq-upper-stage' || partId === 'liq-interstage') {
    const isUpper = partId === 'liq-upper-stage';
    return (
      <group>
        <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          <mesh position={[0, isUpper ? 0.72 : 0, 0]} castShadow>
            <cylinderGeometry
              args={[0.92, 0.92, isUpper ? 0.95 : 1.75, 44, 1, !isUpper, cutaway ? 1.5 : 0, cutaway ? Math.PI * 1.45 : Math.PI * 2]}
            />
            <meshStandardMaterial
              color={isUpper ? LAB_COLORS.loxFrostWhite : '#ffffff'}
              map={isUpper ? textures.loxFrostMap : textures.carbonFiberMap}
              roughness={0.34}
              metalness={isUpper ? 0.25 : 0.42}
              side={THREE.DoubleSide}
            />
          </mesh>
        </SubPartGroup>
        <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          {isUpper ? (
            <mesh position={[0, -0.05, 0]} castShadow>
              <cylinderGeometry args={[0.88, 0.88, 0.72, 40]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.35} metalness={0.45} />
            </mesh>
          ) : (
            <group ref={animGroupRef}>
              {[-0.55, 0.55].map((x, idx) => (
                <mesh key={idx} position={[x, 0.35, 0]} castShadow>
                  <cylinderGeometry args={[0.09, 0.09, 0.92, 16]} />
                  <meshStandardMaterial color="#cbd5e1" roughness={0.25} metalness={0.9} />
                </mesh>
              ))}
            </group>
          )}
        </SubPartGroup>
        <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
          {isUpper ? (
            <group position={[0.45, 0.22, 0.45]}>
              <mesh castShadow>
                <sphereGeometry args={[0.26, 20, 20]} />
                <meshStandardMaterial color="#1e293b" map={textures.carbonFiberMap} roughness={0.35} metalness={0.5} />
              </mesh>
            </group>
          ) : (
            <mesh position={[0, -0.88, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.94, 0.055, 10, 44]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.3} metalness={0.86} />
            </mesh>
          )}
        </SubPartGroup>
        {subs[3] && (
          <SubPartGroup sub={subs[3]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
            <group position={[0, -0.98, 0]}>
              <mesh castShadow>
                <cylinderGeometry args={[0.28, 0.76, 0.92, 40, 1, true]} />
                <meshStandardMaterial color="#475569" map={textures.inconelNozzleMap} roughness={0.35} metalness={0.82} side={THREE.DoubleSide} />
              </mesh>
              {simulate && (
                <mesh position={[0, -0.58, 0]} rotation={[Math.PI, 0, 0]} userData={PRESERVE}>
                  <coneGeometry args={[0.52, 0.92, 24]} />
                  <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={1.6} transparent opacity={0.62} />
                </mesh>
              )}
            </group>
          </SubPartGroup>
        )}
      </group>
    );
  }

  // 7F. Landing Legs & Fins (liq-legs, sol-fins, hyb-fins)
  return (
    <group>
      <SubPartGroup sub={subs[0]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
        <group ref={animGroupRef}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[1.35, 1.55, 0.14]} />
            <meshStandardMaterial
              color={partId === 'sol-fins' ? '#94a3b8' : '#263042'}
              map={partId === 'sol-fins' ? textures.brushedMetalMap : textures.carbonFiberMap}
              roughness={0.36}
              metalness={0.62}
            />
          </mesh>
        </group>
      </SubPartGroup>
      <SubPartGroup sub={subs[1]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
        <mesh position={[0.45, 0.42, 0]} rotation={[0, 0, -0.45]} castShadow>
          <boxGeometry args={[0.26, 1.35, 0.18]} />
          <meshStandardMaterial
            color={partId === 'hyb-fins' ? LAB_COLORS.anodizedBlue : LAB_COLORS.solidHazardOrange}
            roughness={0.34}
            metalness={0.65}
          />
        </mesh>
      </SubPartGroup>
      <SubPartGroup sub={subs[2]} subExplode={subExplode} selectedSubId={selectedSubId} onSelectSub={onSelectSub}>
        <mesh position={[-0.78, 0, 0]} castShadow>
          <boxGeometry args={[0.28, 1.65, 0.34]} />
          <meshStandardMaterial color="#64748b" map={textures.brushedMetalMap} roughness={0.34} metalness={0.82} />
        </mesh>
      </SubPartGroup>
      {simulate && (
        <mesh ref={pulseRef} position={[0, 0, 0]} rotation={[0, Math.PI / 2, 0]} userData={PRESERVE}>
          <torusGeometry args={[1.05, 0.022, 8, 36]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.65} />
        </mesh>
      )}
    </group>
  );
};

/* ============================================================================
 * PUBLIC ROUTER COMPONENT: PartInspectorModel
 * ============================================================================ */

export const PartInspectorModel: React.FC<PartInspectorModelProps> = (props) => {
  const { partId } = props;

  if (partId === 'liq-turbopump') return <TurbopumpInspector {...props} />;
  if (partId === 'sol-casing-grain') return <SolidGrainInspector {...props} />;
  if (partId === 'hyb-combustion-grain') return <HybridGrainInspector {...props} />;
  if (partId === 'hyb-valve-injector') return <HybridValveInspector {...props} />;
  if (partId === 'liq-lox-tank' || partId === 'liq-fuel-tank' || partId === 'hyb-ox-tank') {
    return <TankInspector {...props} />;
  }
  if (partId === 'liq-nozzle' || partId === 'sol-nozzle' || partId === 'hyb-nozzle') {
    return <NozzleInspector {...props} />;
  }
  return <ModularPartInspector {...props} />;
};

/* ============================================================================
 * LEARNING LIBRARY TURNTABLE PREVIEW: PartPreviewTurntable
 * ============================================================================ */

const RotatingStage: React.FC<{ partId: string }> = ({ partId }) => {
  const spinRef = useRef<THREE.Group>(null);
  useFrame((_, rawDelta) => {
    if (spinRef.current) {
      spinRef.current.rotation.y += Math.min(rawDelta, 0.1) * 0.42;
    }
  });

  return (
    <group ref={spinRef} scale={0.95}>
      <PartInspectorModel
        partId={partId}
        subExplode={0.24}
        cutaway
        simulate
        selectedSubId={null}
      />
    </group>
  );
};

export interface PartPreviewTurntableProps {
  partId: string;
  height?: number | string;
}

export const PartPreviewTurntable: React.FC<PartPreviewTurntableProps> = ({
  partId,
  height = 240,
}) => {
  return (
    <div
      style={{
        width: '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        borderRadius: '14px',
        overflow: 'hidden',
        background: 'radial-gradient(circle at 50% 35%, #122038 0%, #070d19 100%)',
        border: '1px solid rgba(148, 163, 184, 0.2)',
      }}
    >
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [3.2, 1.4, 4.4], fov: 38, near: 0.1, far: 100 }}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.15,
        }}
      >
        <ambientLight intensity={0.45} color="#cbd5e1" />
        <hemisphereLight args={['#c8e2ff', '#162033', 0.7]} />
        <directionalLight position={[6, 8, 7]} intensity={2.1} color="#fff8ee" />
        <directionalLight position={[-6, 3, -5]} intensity={1.4} color="#38bdf8" />
        <Environment resolution={128} frames={1}>
          <Lightformer form="rect" intensity={2.2} position={[0, 6, 4]} scale={[8, 4, 1]} color="#e2e8f0" />
          <Lightformer form="rect" intensity={1.8} position={[-6, 1, -3]} scale={[5, 6, 1]} color="#38bdf8" />
        </Environment>
        <RotatingStage partId={partId} />
        <OrbitControls enablePan={false} enableZoom={false} enableDamping dampingFactor={0.08} />
      </Canvas>
    </div>
  );
};

export default PartInspectorModel;

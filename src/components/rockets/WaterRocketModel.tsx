import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { WaterRocketParams, WaterRocketSimState } from '../../physics/simulationEngine';

/* ============================================================================
 * SHARED BOTTLE GEOMETRY PROFILE & PROCEDURAL GAUGE TEXTURE
 * ============================================================================ */

const BOTTLE_BASE_Y = 0.42; // bottom of bottle shoulder (top of neck threads)
const BOTTLE_HEIGHT = 3.25; // total 1.5L PET bottle body span (y = 0.42..3.67)
const BOTTLE_MAX_R = 0.62;
const WATER_MIN_Y = 0.52;
const WATER_MAX_Y = 3.34; // ~80% full level inside inverted 1.5L bottle

/** Authentic 1.5L carbonated PET soda bottle radius profile (local y in 0..BOTTLE_HEIGHT) */
function sodaBottleRadiusAt(localY: number): number {
  const y = THREE.MathUtils.clamp(localY, 0, BOTTLE_HEIGHT);

  // Lower tapered funnel shoulder (0..0.82): narrows smoothly from 0.62 to neck 0.18
  if (y < 0.82) {
    const t = y / 0.82;
    const smooth = t * t * (3 - 2 * t);
    return 0.18 + (BOTTLE_MAX_R - 0.18) * Math.pow(smooth, 0.84);
  }

  // Upper rounded petaloid pressure dome (2.68..3.25)
  if (y > 2.68) {
    const t = (y - 2.68) / (BOTTLE_HEIGHT - 2.68);
    const r = BOTTLE_MAX_R * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.25)));
    return Math.max(0.006, r);
  }

  // Cylindrical 1.5L body with 3 subtle structural waist grooves
  let groove = 0;
  for (const gy of [1.18, 1.75, 2.32]) {
    const d = (y - gy) / 0.095;
    if (Math.abs(d) < 1) {
      groove += 0.022 * Math.pow(Math.cos((d * Math.PI) / 2), 2);
    }
  }
  return BOTTLE_MAX_R - groove;
}

/** Smooth cardstock/EVA nose cone radius profile (local y in 0..1.72) */
function noseConeRadiusAt(localY: number, height: number): number {
  const t = THREE.MathUtils.clamp(localY / height, 0, 1);
  const r = (BOTTLE_MAX_R + 0.014) * Math.pow(Math.max(0, 1 - Math.pow(t, 1.55)), 0.78);
  return Math.max(0.008, r);
}

let cachedPumpGaugeTex: THREE.CanvasTexture | null = null;

/** Procedural PSI / Bar analog dial texture for the bicycle floor pump */
function getPumpGaugeTexture(): THREE.CanvasTexture {
  if (cachedPumpGaugeTex) return cachedPumpGaugeTex;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D context for pump gauge texture');
  }

  const cx = size / 2;
  const cy = size / 2;

  // Clean matte-white dial face
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(cx, cy, 122, 0, Math.PI * 2);
  ctx.fill();

  // Outer dark rim ring
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.stroke();

  // Colored operating arcs (0..100 PSI mapped from 135° to 405°)
  const startA = Math.PI * 0.75;
  const sweepA = Math.PI * 1.5;

  // Low pressure (0..30 PSI) — pale amber
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, startA, startA + sweepA * 0.3);
  ctx.stroke();

  // Optimal classroom launch zone (55..85 PSI) — emerald green
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, startA + sweepA * 0.55, startA + sweepA * 0.85);
  ctx.stroke();

  // Max zone (85..100 PSI) — red warning
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, startA + sweepA * 0.85, startA + sweepA);
  ctx.stroke();

  // Major & minor PSI tick marks (0 to 100 in steps of 5)
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let psi = 0; psi <= 100; psi += 5) {
    const frac = psi / 100;
    const ang = startA + frac * sweepA;
    const isMajor = psi % 20 === 0;
    const rOut = 108;
    const rIn = isMajor ? 84 : 94;

    ctx.strokeStyle = psi >= 85 ? '#b91c1c' : '#0f172a';
    ctx.lineWidth = isMajor ? 3.5 : 1.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
    ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
    ctx.stroke();

    if (isMajor) {
      const rTxt = 68;
      ctx.fillText(String(psi), cx + Math.cos(ang) * rTxt, cy + Math.sin(ang) * rTxt);
    }
  }

  // Unit legend
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PSI', cx, cy + 44);
  ctx.fillStyle = '#64748b';
  ctx.font = '13px sans-serif';
  ctx.fillText('0 - 6.9 BAR', cx, cy + 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cachedPumpGaugeTex = tex;
  return tex;
}

/* ============================================================================
 * 1. PROCEDURAL 1.5L WATER ROCKET MODEL (WaterRocketModel)
 * ============================================================================ */

export interface WaterRocketModelProps {
  waterPercent: number;
  pressurePsi: number;
  finCount: 0 | 2 | 3 | 4;
  hasNoseWeight: boolean;
  isCrashed?: boolean;
  waterRemainingRef?: React.MutableRefObject<number>;
  pressureRef?: React.MutableRefObject<number>;
}

interface BubbleInfo {
  angle: number;
  radialFrac: number;
  phase: number;
  speed: number;
  radius: number;
}

export const WaterRocketModel: React.FC<WaterRocketModelProps> = ({
  waterPercent,
  pressurePsi,
  finCount,
  hasNoseWeight,
  isCrashed = false,
  waterRemainingRef,
  pressureRef,
}) => {
  const lowerWaterRef = useRef<THREE.Mesh>(null);
  const upperWaterRef = useRef<THREE.Mesh>(null);
  const meniscusRef = useRef<THREE.Mesh>(null);
  const meniscusRimRef = useRef<THREE.Mesh>(null);
  const bubbleRefs = useRef<(THREE.Mesh | null)[]>([]);
  const airRingRefs = useRef<(THREE.Mesh | null)[]>([]);

  const {
    bottleOuterGeo,
    bottleInnerGeo,
    lowerWaterGeo,
    noseConeOuterGeo,
    noseConeBandGeo,
    clayWeightGeo,
    collarGeo,
    finGeo,
    finStripeGeo,
    petalAngles,
    bubbles,
  } = useMemo(() => {
    // 1.5L PET bottle outer & inner wall LatheGeometries
    const steps = 56;
    const outPts: THREE.Vector2[] = [];
    const inPts: THREE.Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const ly = (i / steps) * BOTTLE_HEIGHT;
      const r = sodaBottleRadiusAt(ly);
      outPts.push(new THREE.Vector2(r, BOTTLE_BASE_Y + ly));
      if (ly >= 0.03 && ly <= BOTTLE_HEIGHT - 0.03) {
        inPts.push(new THREE.Vector2(Math.max(0.008, r - 0.022), BOTTLE_BASE_Y + ly));
      }
    }

    // Lower funnel water volume (open-topped so zero coplanar z-fighting with meniscus!)
    const lwPts: THREE.Vector2[] = [new THREE.Vector2(0.006, 0)];
    const funnelH = 0.72; // 0.52 -> 1.24
    for (let i = 0; i <= 14; i++) {
      const h = (i / 14) * funnelH;
      const r = Math.max(0.01, sodaBottleRadiusAt(WATER_MIN_Y - BOTTLE_BASE_Y + h) - 0.075);
      lwPts.push(new THREE.Vector2(r, h));
    }

    // Cardstock / EVA foam nose cone (local y = 0..1.72, mounted at y = 3.45)
    const coneH = 1.72;
    const coneOutPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 28; i++) {
      const y = (i / 28) * coneH;
      coneOutPts.push(new THREE.Vector2(noseConeRadiusAt(y, coneH), y));
    }
    const bandPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) {
      const y = 0.44 + (i / 8) * 0.34;
      bandPts.push(new THREE.Vector2(noseConeRadiusAt(y, coneH) + 0.005, y));
    }

    // Internal terracotta clay ballast weight tucked into nose tip (local y = 1.05..1.58)
    const clayPts: THREE.Vector2[] = [new THREE.Vector2(0.006, 1.05)];
    for (let i = 0; i <= 12; i++) {
      const y = 1.05 + (i / 12) * 0.53;
      const r = Math.max(0.006, noseConeRadiusAt(y, coneH) - 0.055);
      clayPts.push(new THREE.Vector2(r, y));
    }
    clayPts.push(new THREE.Vector2(0.006, 1.58));

    // Wrap-around dark duct-tape & plastic fin collar hugging lower bottle taper (y = 0.72..1.52)
    const colPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) {
      const y = 0.72 + (i / 12) * 0.8;
      colPts.push(new THREE.Vector2(sodaBottleRadiusAt(y - BOTTLE_BASE_Y) + 0.018, y));
    }

    // Swept corrugated-plastic fin silhouette
    const fShape = new THREE.Shape();
    fShape.moveTo(0.48, 0.74);
    fShape.lineTo(0.62, 1.28);
    fShape.lineTo(0.62, 1.52);
    fShape.lineTo(1.22, 0.88);
    fShape.lineTo(1.24, 0.16);
    fShape.lineTo(0.84, 0.24);
    fShape.lineTo(0.45, 0.58);
    fShape.closePath();

    const fDepth = 0.036;
    const fGeo = new THREE.ExtrudeGeometry(fShape, {
      depth: fDepth,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    fGeo.translate(0, 0, -fDepth / 2);

    const sShape = new THREE.Shape();
    sShape.moveTo(0.98, 1.12);
    sShape.lineTo(1.21, 0.87);
    sShape.lineTo(1.23, 0.18);
    sShape.lineTo(1.02, 0.21);
    sShape.closePath();
    const sGeo = new THREE.ExtrudeGeometry(sShape, {
      depth: fDepth + 0.006,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 1,
    });
    sGeo.translate(0, 0, -(fDepth + 0.006) / 2);

    const bubbleList: BubbleInfo[] = Array.from({ length: 14 }, (_, i) => ({
      angle: (i * 2.39996) % (Math.PI * 2),
      radialFrac: 0.22 + ((i * 29) % 100) * 0.0052,
      phase: (i * 0.19) % 1,
      speed: 0.24 + (i % 4) * 0.06,
      radius: 0.018 + (i % 3) * 0.008,
    }));

    return {
      bottleOuterGeo: new THREE.LatheGeometry(outPts, 48),
      bottleInnerGeo: new THREE.LatheGeometry(inPts, 36),
      lowerWaterGeo: new THREE.LatheGeometry(lwPts, 36),
      noseConeOuterGeo: new THREE.LatheGeometry(coneOutPts, 44),
      noseConeBandGeo: new THREE.LatheGeometry(bandPts, 44),
      clayWeightGeo: new THREE.LatheGeometry(clayPts, 28),
      collarGeo: new THREE.LatheGeometry(colPts, 40),
      finGeo: fGeo,
      finStripeGeo: sGeo,
      petalAngles: Array.from({ length: 5 }, (_, i) => (i / 5) * Math.PI * 2),
      bubbles: bubbleList,
    };
  }, []);

  // Evenly spaced fins at 360° / finCount (0, 2, 3, or 4); detach 1 fin when crashed
  const finAngles = useMemo(() => {
    if (finCount === 0) return [];
    const list = Array.from({ length: finCount }, (_, i) => (i / finCount) * Math.PI * 2);
    return isCrashed && list.length > 0 ? list.slice(1) : list;
  }, [finCount, isCrashed]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const activeWaterPct = THREE.MathUtils.clamp(
      waterRemainingRef ? waterRemainingRef.current : waterPercent,
      0,
      85
    );
    const activePsi = Math.max(0, pressureRef ? pressureRef.current : pressurePsi);

    // Map 0..80% water linearly onto WATER_MIN_Y..WATER_MAX_Y
    const frac = THREE.MathUtils.clamp(activeWaterPct / 80, 0, 1);
    const waterTopY = WATER_MIN_Y + frac * (WATER_MAX_Y - WATER_MIN_Y);
    const hasWater = activeWaterPct > 0.6;
    const funnelTopY = 1.24;

    // 1) Lower funnel water segment
    if (lowerWaterRef.current) {
      lowerWaterRef.current.visible = hasWater;
      if (hasWater) {
        const lowerFill = THREE.MathUtils.clamp(
          (waterTopY - WATER_MIN_Y) / (funnelTopY - WATER_MIN_Y),
          0.02,
          1
        );
        lowerWaterRef.current.position.y = WATER_MIN_Y;
        lowerWaterRef.current.scale.set(1, lowerFill, 1);
      }
    }

    // 2) Upper cylindrical water segment
    if (upperWaterRef.current) {
      const upperH = Math.max(0, waterTopY - funnelTopY);
      upperWaterRef.current.visible = upperH > 0.015;
      if (upperH > 0.015) {
        upperWaterRef.current.position.y = funnelTopY + upperH / 2;
        upperWaterRef.current.scale.set(1, upperH, 1);
      }
    }

    // 3) Curved shimmering water meniscus disk & rim (strictly inside inner PET wall, +0.012 offset)
    const menR = Math.max(
      0.11,
      Math.min(
        BOTTLE_MAX_R - 0.078,
        sodaBottleRadiusAt(waterTopY - BOTTLE_BASE_Y) - 0.078
      )
    );
    if (meniscusRef.current) {
      meniscusRef.current.visible = hasWater;
      meniscusRef.current.position.y = waterTopY + 0.012;
      meniscusRef.current.scale.set(menR, 1, menR);
    }
    if (meniscusRimRef.current) {
      meniscusRimRef.current.visible = hasWater;
      meniscusRimRef.current.position.y = waterTopY + 0.016;
      meniscusRimRef.current.scale.set(menR * 0.96, menR * 0.96, 1);
    }

    // 4) Rising micro-bubbles inside the water volume
    for (let i = 0; i < bubbles.length; i++) {
      const bm = bubbleRefs.current[i];
      if (!bm) continue;
      if (!hasWater || waterTopY - WATER_MIN_Y < 0.2) {
        bm.visible = false;
        continue;
      }
      bm.visible = true;
      const b = bubbles[i];
      const u = (b.phase + t * b.speed) % 1;
      const by = WATER_MIN_Y + 0.08 + u * Math.max(0.12, waterTopY - WATER_MIN_Y - 0.14);
      const maxR = Math.max(0.08, sodaBottleRadiusAt(by - BOTTLE_BASE_Y) - 0.1);
      const r = b.radialFrac * maxR;
      const wob = Math.sin(t * 3.1 + i) * 0.04;
      bm.position.set(Math.cos(b.angle + wob) * r, by, Math.sin(b.angle + wob) * r);
    }

    // 5) Compressed air pressure rings above the water level (respond directly to pressurePsi)
    const airBottom = Math.max(WATER_MIN_Y + 0.2, waterTopY + 0.18);
    const airTop = 3.44;
    const airSpan = Math.max(0.12, airTop - airBottom);
    const psiNorm = THREE.MathUtils.clamp((activePsi - 15) / 75, 0, 1);

    for (let i = 0; i < 4; i++) {
      const ring = airRingRefs.current[i];
      if (!ring) continue;
      const show = activePsi > 8 && airSpan > 0.22;
      ring.visible = show;
      if (!show) continue;
      const ry = airBottom + ((i + 0.5) / 4) * airSpan;
      const rr = Math.max(0.14, sodaBottleRadiusAt(ry - BOTTLE_BASE_Y) - 0.1);
      const pulse = 1 + (0.025 + psiNorm * 0.035) * Math.sin(t * (2.6 + psiNorm * 3.2) - i * 0.8);
      ring.position.y = ry;
      ring.scale.set(rr * pulse, rr * pulse, 1);
      const mat = ring.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.2 + psiNorm * 0.55;
      mat.emissiveIntensity = 0.35 + psiNorm * 1.1;
    }
  });

  return (
    <group>
      {/* 1. Threaded PET bottle neck & black rubber stopper valve nozzle (y = 0..0.44) */}
      <group>
        {/* Threaded translucent neck */}
        <mesh position={[0, 0.28, 0]} castShadow>
          <cylinderGeometry args={[0.18, 0.18, 0.3, 28, 1, true]} />
          <meshPhysicalMaterial
            color="#e0f2fe"
            roughness={0.18}
            clearcoat={0.85}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Neck retaining ring & threads */}
        <mesh position={[0, 0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.205, 0.022, 8, 28]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.28} metalness={0.15} />
        </mesh>
        {[0.18, 0.24, 0.3].map((ty, idx) => (
          <mesh key={idx} position={[0, ty, 0]} rotation={[Math.PI / 2, 0.04, 0]}>
            <torusGeometry args={[0.186, 0.011, 8, 24]} />
            <meshStandardMaterial color="#bae6fd" roughness={0.25} />
          </mesh>
        ))}
        {/* Black rubber stopper & brass inflation needle port */}
        <mesh position={[0, 0.12, 0]} castShadow>
          <cylinderGeometry args={[0.15, 0.175, 0.22, 24]} />
          <meshStandardMaterial color="#1e2430" roughness={0.78} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[0.048, 0.048, 0.12, 14]} />
          <meshStandardMaterial color="#d4a017" roughness={0.28} metalness={0.88} />
        </mesh>
      </group>

      {/* 2. Authentic 1.5L clear glossy carbonated PET soda bottle */}
      <mesh geometry={bottleOuterGeo}>
        <meshPhysicalMaterial
          color="#dff5ff"
          roughness={0.07}
          metalness={0.04}
          clearcoat={1.0}
          clearcoatRoughness={0.05}
          reflectivity={0.95}
          transparent
          opacity={0.3}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={bottleInnerGeo}>
        <meshPhysicalMaterial
          color="#bae6fd"
          roughness={0.12}
          transparent
          opacity={0.09}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Structural waist groove specular rings */}
      {[1.18, 1.75, 2.32].map((gy, idx) => (
        <mesh key={idx} position={[0, BOTTLE_BASE_Y + gy, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[sodaBottleRadiusAt(gy) + 0.004, 0.008, 8, 44]} />
          <meshPhysicalMaterial
            color="#e0f2fe"
            roughness={0.14}
            transparent
            opacity={0.45}
            depthWrite={false}
          />
        </mesh>
      ))}
      {/* Molded petaloid ribs on inverted upper bottle dome */}
      {petalAngles.map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(a) * 0.28, BOTTLE_BASE_Y + 3.0, Math.sin(a) * 0.28]}
          rotation={[0, -a, 0.65]}
        >
          <capsuleGeometry args={[0.028, 0.28, 6, 8]} />
          <meshPhysicalMaterial
            color="#e0f2fe"
            roughness={0.14}
            transparent
            opacity={0.28}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* 3. Live Dynamic Turquoise Water Volume + Meniscus + Rising Bubbles */}
      <mesh ref={lowerWaterRef} geometry={lowerWaterGeo} position={[0, WATER_MIN_Y, 0]}>
        <meshPhysicalMaterial
          color="#06b6d4"
          emissive="#0284c7"
          emissiveIntensity={0.22}
          roughness={0.12}
          metalness={0.05}
          clearcoat={0.85}
          transparent
          opacity={0.78}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={upperWaterRef} position={[0, 1.8, 0]}>
        <cylinderGeometry args={[BOTTLE_MAX_R - 0.075, BOTTLE_MAX_R - 0.075, 1, 40, 1, true]} />
        <meshPhysicalMaterial
          color="#06b6d4"
          emissive="#0284c7"
          emissiveIntensity={0.22}
          roughness={0.12}
          metalness={0.05}
          clearcoat={0.85}
          transparent
          opacity={0.76}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Meniscus surface disk (scaled strictly inside inner PET bottle wall, +0.012 above water cylinder) */}
      <mesh ref={meniscusRef} position={[0, 1.8, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1, 36]} />
        <meshPhysicalMaterial
          color="#67e8f9"
          emissive="#22d3ee"
          emissiveIntensity={0.38}
          roughness={0.08}
          transparent
          opacity={0.86}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={meniscusRimRef} position={[0, 1.8, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1, 0.018, 8, 36]} />
        <meshStandardMaterial color="#cffafe" emissive="#38bdf8" emissiveIntensity={0.7} />
      </mesh>
      {/* Rising micro-bubbles */}
      {bubbles.map((b, idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            bubbleRefs.current[idx] = el;
          }}
        >
          <sphereGeometry args={[b.radius, 8, 8]} />
          <meshStandardMaterial
            color="#e0f2fe"
            emissive="#7dd3fc"
            emissiveIntensity={0.55}
            transparent
            opacity={0.85}
          />
        </mesh>
      ))}

      {/* 4. Live Compressed Air Pressure Rings above water level */}
      {[0, 1, 2, 3].map((idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            airRingRefs.current[idx] = el;
          }}
          position={[0, 2.5 + idx * 0.25, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <torusGeometry args={[1, 0.022, 8, 36]} />
          <meshStandardMaterial
            color={idx % 2 === 0 ? '#38bdf8' : '#818cf8'}
            emissive={idx % 2 === 0 ? '#0ea5e9' : '#6366f1'}
            emissiveIntensity={0.7}
            transparent
            opacity={0.5}
            depthWrite={false}
          />
        </mesh>
      ))}

      {/* 5. Cardstock / EVA Foam Nose Cone + Visible Clay Ballast Weight (detaches on crash) */}
      {!isCrashed && (
        <group position={[0, 3.42, 0]}>
          {/* Semi-translucent red cardstock cone so students see the clay weight toggle live! */}
          <mesh geometry={noseConeOuterGeo} castShadow receiveShadow>
            <meshPhysicalMaterial
              color="#dc2626"
              roughness={0.38}
              metalness={0.06}
              transparent
              opacity={hasNoseWeight ? 0.62 : 0.88}
              depthWrite={!hasNoseWeight}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Crisp white aerodynamic band */}
          <mesh geometry={noseConeBandGeo}>
            <meshStandardMaterial color="#f8fafc" roughness={0.34} side={THREE.DoubleSide} />
          </mesh>
          {/* Silver duct-tape seam ring */}
          <mesh position={[0, 0.08, 0]}>
            <cylinderGeometry args={[BOTTLE_MAX_R + 0.02, BOTTLE_MAX_R + 0.02, 0.16, 44, 1, true]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.34} metalness={0.45} side={THREE.DoubleSide} />
          </mesh>
          {/* Soft dark EVA foam tip bumper */}
          <mesh position={[0, 1.7, 0]}>
            <sphereGeometry args={[0.072, 16, 12]} />
            <meshStandardMaterial color="#1e293b" roughness={0.82} />
          </mesh>

          {/* Visible terracotta clay ballast weight tucked into nose tip when hasNoseWeight=true */}
          {hasNoseWeight && (
            <group>
              <mesh geometry={clayWeightGeo} castShadow>
                <meshStandardMaterial
                  color="#c2633e"
                  emissive="#9a3412"
                  emissiveIntensity={0.18}
                  roughness={0.85}
                  metalness={0.05}
                  side={THREE.DoubleSide}
                />
              </mesh>
              {/* Soft foam pad supporting ballast */}
              <mesh position={[0, 0.96, 0]}>
                <cylinderGeometry args={[0.32, 0.38, 0.14, 24]} />
                <meshStandardMaterial color="#334155" roughness={0.88} />
              </mesh>
            </group>
          )}
        </group>
      )}

      {/* 6. Dynamic Corrugated-Plastic Fins & Duct-Tape Collar (0, 2, 3, or 4 fins) */}
      {finCount > 0 && (
        <group>
          {/* Wrap-around dark duct-tape fin collar */}
          <mesh geometry={collarGeo} castShadow receiveShadow>
            <meshStandardMaterial color="#1e293b" roughness={0.5} metalness={0.22} side={THREE.DoubleSide} />
          </mesh>
          {/* Silver tape clamping strip */}
          <mesh position={[0, 1.46, 0]}>
            <cylinderGeometry args={[BOTTLE_MAX_R + 0.024, BOTTLE_MAX_R + 0.024, 0.12, 40, 1, true]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.36} metalness={0.42} side={THREE.DoubleSide} />
          </mesh>

          {/* Evenly spaced corrugated-plastic cyan/white fins */}
          {finAngles.map((angle, idx) => (
            <group key={idx} rotation={[0, angle, 0]}>
              <mesh geometry={finGeo} castShadow receiveShadow>
                <meshStandardMaterial
                  color="#0ea5e9"
                  roughness={0.36}
                  metalness={0.1}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh geometry={finStripeGeo} castShadow>
                <meshStandardMaterial color="#f8fafc" roughness={0.34} side={THREE.DoubleSide} />
              </mesh>
              {/* Tape root tabs */}
              {[-0.032, 0.032].map((zOff, ti) => (
                <mesh key={ti} position={[0.58, 1.12, zOff]} rotation={[0, 0, -0.14]}>
                  <boxGeometry args={[0.1, 0.72, 0.015]} />
                  <meshStandardMaterial color="#94a3b8" roughness={0.38} metalness={0.38} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}
    </group>
  );
};

/* ============================================================================
 * 2. COURTYARD LAUNCH PAD, PVC BASE & BICYCLE FLOOR PUMP WITH LIVE GAUGE
 * ============================================================================ */

interface LaunchPadAndPumpProps {
  pressurePsi: number;
  pressureRef: React.MutableRefObject<number>;
}

const CourtyardPadAndPump: React.FC<LaunchPadAndPumpProps> = ({ pressurePsi, pressureRef }) => {
  const gaugeTex = useMemo(() => getPumpGaugeTexture(), []);
  const needleGroupRef = useRef<THREE.Group>(null);
  const handleRef = useRef<THREE.Group>(null);

  const hoseGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.18, 0.14, 0.05),
      new THREE.Vector3(0.68, 0.08, 0.42),
      new THREE.Vector3(1.22, 0.06, 0.85),
      new THREE.Vector3(1.72, 0.1, 1.05),
      new THREE.Vector3(2.05, 0.24, 1.08),
    ]);
    return new THREE.TubeGeometry(curve, 32, 0.038, 10, false);
  }, []);

  useFrame((state) => {
    const psi = THREE.MathUtils.clamp(pressureRef.current ?? pressurePsi, 0, 100);
    // Gauge dial: 0 PSI = +135° (+2.356 rad from +Y), 100 PSI = -135° (-2.356 rad)
    const targetRotZ = 2.356 - (psi / 100) * 4.712;
    if (needleGroupRef.current) {
      needleGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        needleGroupRef.current.rotation.z,
        targetRotZ,
        0.16
      );
    }
    // Subtle idle handle position reflecting pressure
    if (handleRef.current) {
      const pumpBob = psi > 10 ? Math.sin(state.clock.elapsedTime * 1.4) * 0.025 : 0;
      handleRef.current.position.y = 1.98 + (psi / 100) * 0.14 + pumpBob;
    }
  });

  return (
    <group>
      {/* Lush green school courtyard grass ground */}
      <mesh position={[0, -0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[125, 64]} />
        <meshStandardMaterial color="#4a7c44" roughness={0.94} metalness={0.02} />
      </mesh>

      {/* Light-gray courtyard concrete launch pad circle */}
      <mesh position={[0, 0.0, 0]} receiveShadow>
        <cylinderGeometry args={[4.1, 4.25, 0.08, 56]} />
        <meshStandardMaterial color="#cbd5e1" roughness={0.86} metalness={0.04} />
      </mesh>
      {/* Yellow/dark painted classroom safety perimeter ring */}
      <mesh position={[0, 0.046, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.45, 3.66, 56]} />
        <meshStandardMaterial color="#eab308" roughness={0.75} />
      </mesh>

      {/* DIY Schedule-40 White PVC-Pipe Launch Base */}
      <group position={[0, 0.04, 0]}>
        {/* H-frame PVC pipes */}
        <mesh position={[0, 0.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.085, 0.085, 1.55, 16]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.42} metalness={0.08} />
        </mesh>
        {[-0.72, 0.72].map((x, idx) => (
          <group key={idx} position={[x, 0.1, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[0.085, 0.085, 1.48, 16]} />
              <meshStandardMaterial color="#f1f5f9" roughness={0.42} metalness={0.08} />
            </mesh>
            {/* PVC T-connector collar */}
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.11, 0.11, 0.24, 16]} />
              <meshStandardMaterial color="#e2e8f0" roughness={0.44} />
            </mesh>
          </group>
        ))}

        {/* Central PVC launcher riser & orange quick-release bottle clamp */}
        <mesh position={[0, 0.24, 0]} castShadow>
          <cylinderGeometry args={[0.15, 0.17, 0.36, 24]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.42} />
        </mesh>
        <mesh position={[0, 0.42, 0]} castShadow>
          <cylinderGeometry args={[0.25, 0.23, 0.18, 24]} />
          <meshStandardMaterial color="#ea580c" roughness={0.38} metalness={0.14} />
        </mesh>

        {/* Vertical stainless steel launch guide rod */}
        <mesh position={[0.42, 1.68, -0.35]} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 3.2, 12]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.26} metalness={0.88} />
        </mesh>
        <mesh position={[0.22, 0.14, -0.18]} rotation={[0, -0.68, Math.PI / 2]}>
          <cylinderGeometry args={[0.042, 0.042, 0.62, 12]} />
          <meshStandardMaterial color="#94a3b8" roughness={0.35} metalness={0.75} />
        </mesh>
      </group>

      {/* Flexible black rubber air hose from PVC launch base to bicycle floor pump */}
      <mesh geometry={hoseGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#181b22" roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Standing Bicycle Floor Pump with LIVE Analog Pressure Gauge */}
      <group position={[2.12, 0.04, 1.12]} rotation={[0, -0.45, 0]}>
        {/* Heavy dark-steel footplate base */}
        <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.88, 0.1, 0.52]} />
          <meshStandardMaterial color="#1e293b" roughness={0.55} metalness={0.62} />
        </mesh>

        {/* Tall bright yellow/amber vertical steel pump barrel */}
        <mesh position={[0, 1.06, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.115, 0.125, 1.96, 24]} />
          <meshStandardMaterial color="#eab308" roughness={0.32} metalness={0.38} />
        </mesh>
        {/* Top barrel collar */}
        <mesh position={[0, 2.04, 0]}>
          <cylinderGeometry args={[0.135, 0.135, 0.1, 20]} />
          <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.72} />
        </mesh>

        {/* Sliding chrome piston shaft & black ergonomic T-handle */}
        <group ref={handleRef} position={[0, 2.08, 0]}>
          <mesh position={[0, 0.18, 0]} castShadow>
            <cylinderGeometry args={[0.048, 0.048, 0.56, 16]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.18} metalness={0.94} />
          </mesh>
          <mesh position={[0, 0.44, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <capsuleGeometry args={[0.068, 0.78, 8, 14]} />
            <meshStandardMaterial color="#0f172a" roughness={0.65} metalness={0.18} />
          </mesh>
        </group>

        {/* Prominent Analog PSI/Bar Pressure Gauge mounted facing the viewer! */}
        <group position={[0, 0.54, 0.25]} rotation={[-0.28, 0, 0]}>
          {/* Chrome gauge casing */}
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.35, 0.35, 0.14, 36]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.22} metalness={0.88} />
          </mesh>
          {/* Dark rubber protective gauge boot */}
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.35, 0.036, 10, 36]} />
            <meshStandardMaterial color="#1e293b" roughness={0.72} />
          </mesh>
          {/* Calibrated white PSI/Bar dial face */}
          <mesh position={[0, 0, 0.075]}>
            <circleGeometry args={[0.31, 36]} />
            <meshStandardMaterial color="#ffffff" map={gaugeTex} roughness={0.28} />
          </mesh>
          {/* Live rotating 3D gauge pointer needle */}
          <group ref={needleGroupRef} position={[0, 0, 0.088]} rotation={[0, 0, 0]}>
            <mesh position={[0, 0.1, 0]}>
              <boxGeometry args={[0.024, 0.22, 0.012]} />
              <meshStandardMaterial color="#dc2626" roughness={0.35} />
            </mesh>
            <mesh>
              <sphereGeometry args={[0.036, 12, 12]} />
              <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.6} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
};

/* ============================================================================
 * 3. PRESSURIZED WATER SPRAY JET & CRASH SPLASH EFFECTS
 * ============================================================================ */

const WATER_JET_COUNT = 48;
const SPLASH_COUNT = 42;

interface WaterJetPlumeProps {
  simRef: React.MutableRefObject<WaterRocketSimState>;
}

const WaterJetPlume: React.FC<WaterJetPlumeProps> = ({ simRef }) => {
  const dropletsRef = useRef<THREE.InstancedMesh>(null);
  const coneRef = useRef<THREE.Mesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const seeds = useMemo(
    () =>
      Array.from({ length: WATER_JET_COUNT }, (_, i) => ({
        angle: (i * 2.39996) % (Math.PI * 2),
        phase: (i / WATER_JET_COUNT) % 1,
        spread: 0.06 + (i % 7) * 0.055,
        speed: 1.9 + (i % 5) * 0.45,
        size: 0.055 + (i % 4) * 0.025,
      })),
    []
  );

  useFrame((state) => {
    const sim = simRef.current;
    const isWater = sim.phase === 'water-thrust';
    const isAir = sim.phase === 'air-burst';
    const active = isWater || isAir;
    const t = state.clock.elapsedTime;

    if (coneRef.current) {
      coneRef.current.visible = active;
      if (active) {
        const jetLen = isWater ? 2.4 + Math.sin(t * 28) * 0.25 : 1.1;
        coneRef.current.position.y = -jetLen / 2 - 0.05;
        coneRef.current.scale.set(isWater ? 1 : 0.72, jetLen, isWater ? 1 : 0.72);
      }
    }

    const mesh = dropletsRef.current;
    if (!mesh) return;
    mesh.visible = active;
    if (!active) return;

    for (let i = 0; i < WATER_JET_COUNT; i++) {
      const s = seeds[i];
      const u = (s.phase + t * s.speed) % 1;
      const dist = 0.08 + u * (isWater ? 3.6 : 1.8);
      const r = 0.06 + u * (isWater ? 0.55 : 0.42) * s.spread * 2.4;
      dummy.position.set(Math.cos(s.angle + t * 2) * r, -dist, Math.sin(s.angle + t * 2) * r);
      const sc = s.size * (1.2 - u * 0.55) * (isWater ? 1.15 : 0.75);
      dummy.scale.setScalar(Math.max(0.01, sc));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      {/* Translucent foaming pressurized water jet cone */}
      <mesh ref={coneRef} visible={false}>
        <cylinderGeometry args={[0.14, 0.46, 1, 20, 1, true]} />
        <meshStandardMaterial
          color="#e0f2fe"
          emissive="#7dd3fc"
          emissiveIntensity={0.45}
          transparent
          opacity={0.62}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* White/aqua spray droplets shooting downward */}
      <instancedMesh ref={dropletsRef} args={[undefined, undefined, WATER_JET_COUNT]} visible={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshStandardMaterial
          color="#f0f9ff"
          emissive="#bae6fd"
          emissiveIntensity={0.35}
          transparent
          opacity={0.82}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
};

interface CrashSplashBurstProps {
  simRef: React.MutableRefObject<WaterRocketSimState>;
  impactPosRef: React.MutableRefObject<THREE.Vector3>;
}

const CrashSplashBurst: React.FC<CrashSplashBurstProps> = ({ simRef, impactPosRef }) => {
  const splashRef = useRef<THREE.InstancedMesh>(null);
  const puddleRef = useRef<THREE.Mesh>(null);
  const crashStartWallRef = useRef<number | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const drops = useMemo(
    () =>
      Array.from({ length: SPLASH_COUNT }, (_, i) => {
        const a = (i / SPLASH_COUNT) * Math.PI * 2 + (i % 3) * 0.14;
        return {
          vx: Math.cos(a) * (1.4 + (i % 5) * 0.55),
          vy: 1.8 + (i % 6) * 0.65,
          vz: Math.sin(a) * (1.4 + (i % 5) * 0.55),
          size: 0.065 + (i % 4) * 0.03,
        };
      }),
    []
  );

  useFrame((state) => {
    const sim = simRef.current;
    const isCrashed = sim.phase === 'crashed' && sim.crashImpactTime !== null;

    if (!isCrashed) {
      crashStartWallRef.current = null;
      if (splashRef.current) splashRef.current.visible = false;
      if (puddleRef.current) puddleRef.current.visible = false;
      return;
    }

    if (crashStartWallRef.current === null) {
      crashStartWallRef.current = state.clock.elapsedTime;
    }
    const elapsed = state.clock.elapsedTime - crashStartWallRef.current;
    const ip = impactPosRef.current;

    // Wet water splash puddle expanding on ground
    if (puddleRef.current) {
      puddleRef.current.visible = true;
      puddleRef.current.position.set(ip.x, 0.06, ip.z);
      const puddleR = Math.min(1.85, 0.4 + elapsed * 2.6);
      puddleRef.current.scale.set(puddleR, puddleR, 1);
    }

    // Expanding white water splash droplets arcing outward and landing
    const mesh = splashRef.current;
    if (!mesh) return;
    const activeBurst = elapsed < 1.8;
    mesh.visible = activeBurst;
    if (!activeBurst) return;

    const fade = Math.max(0, 1 - elapsed / 1.8);
    for (let i = 0; i < SPLASH_COUNT; i++) {
      const d = drops[i];
      const y = Math.max(0.06, 0.25 + d.vy * elapsed - 4.2 * elapsed * elapsed);
      const x = ip.x + d.vx * elapsed;
      const z = ip.z + d.vz * elapsed;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(Math.max(0.005, d.size * (0.4 + fade * 0.85)));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={splashRef} args={[undefined, undefined, SPLASH_COUNT]} visible={false}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshStandardMaterial
          color="#f0f9ff"
          emissive="#bae6fd"
          emissiveIntensity={0.35}
          transparent
          opacity={0.88}
          depthWrite={false}
        />
      </instancedMesh>
      <mesh ref={puddleRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <circleGeometry args={[1, 32]} />
        <meshPhysicalMaterial
          color="#38bdf8"
          roughness={0.08}
          metalness={0.1}
          transparent
          opacity={0.42}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
};

/* ============================================================================
 * 4. DETACHED CRASH DEBRIS (NOSE CONE + FIN RESTING BESIDE TIPPED BOTTLE)
 * ============================================================================ */

const DetachedWaterDebris: React.FC<{
  visible: boolean;
  hasFin: boolean;
  hasNoseWeight: boolean;
  impactPosRef: React.MutableRefObject<THREE.Vector3>;
}> = ({ visible, hasFin, hasNoseWeight, impactPosRef }) => {
  const debrisRef = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!debrisRef.current) return;
    debrisRef.current.visible = visible;
    if (visible) {
      const ip = impactPosRef.current;
      debrisRef.current.position.set(ip.x, 0.04, ip.z);
    }
  });

  return (
    <group ref={debrisRef} visible={false}>
      {/* Detached red/white cardstock nose cone resting on its side nearby */}
      <group position={[1.45, 0.42, 0.62]} rotation={[0.25, 0.6, 1.32]}>
        <mesh castShadow>
          <coneGeometry args={[0.62, 1.65, 32]} />
          <meshStandardMaterial color="#dc2626" roughness={0.42} />
        </mesh>
        <mesh position={[0, -0.35, 0]}>
          <cylinderGeometry args={[0.48, 0.56, 0.3, 32, 1, true]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.38} side={THREE.DoubleSide} />
        </mesh>
        {hasNoseWeight && (
          <mesh position={[0.22, -0.78, 0.12]}>
            <sphereGeometry args={[0.18, 12, 12]} />
            <meshStandardMaterial color="#c2633e" roughness={0.85} />
          </mesh>
        )}
      </group>

      {/* Detached corrugated-plastic fin resting flat on the courtyard beside the bottle */}
      {hasFin && (
        <mesh position={[-1.05, 0.06, 0.95]} rotation={[Math.PI / 2, 0.35, 0.7]} castShadow>
          <boxGeometry args={[0.62, 0.78, 0.04]} />
          <meshStandardMaterial color="#0ea5e9" roughness={0.38} />
        </mesh>
      )}
    </group>
  );
};

/* ============================================================================
 * 5. SUNNY COURTYARD SKY DOME & CLOUDS
 * ============================================================================ */

const SunnyCourtyardSky: React.FC = () => {
  const skyGeo = useMemo(() => new THREE.SphereGeometry(118, 32, 20), []);
  const skyMat = useMemo(() => {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#2563eb') },
        midColor: { value: new THREE.Color('#60a5fa') },
        horizonColor: { value: new THREE.Color('#dbeafe') },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
          col = mix(col, topColor, smoothstep(0.25, 0.88, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }, []);

  const clouds = useMemo(
    () => [
      { pos: [-26, 26, -38] as [number, number, number], s: 1.5 },
      { pos: [28, 30, -42] as [number, number, number], s: 1.8 },
      { pos: [4, 34, -50] as [number, number, number], s: 1.35 },
      { pos: [-38, 22, -16] as [number, number, number], s: 1.2 },
    ],
    []
  );

  return (
    <group>
      <mesh geometry={skyGeo} material={skyMat} />
      {clouds.map((c, idx) => (
        <group key={idx} position={c.pos} scale={c.s}>
          <mesh>
            <sphereGeometry args={[2.2, 14, 10]} />
            <meshStandardMaterial color="#ffffff" roughness={0.95} transparent opacity={0.9} />
          </mesh>
          <mesh position={[1.9, -0.35, 0.2]}>
            <sphereGeometry args={[1.65, 12, 10]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.95} transparent opacity={0.88} />
          </mesh>
          <mesh position={[-1.85, -0.4, -0.15]}>
            <sphereGeometry args={[1.55, 12, 10]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.95} transparent opacity={0.88} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

/* ============================================================================
 * 6. LIVE WATER ROCKET COURTYARD SCENE WORLD & CAMERA TRACKER
 * ============================================================================ */

export interface WaterRocketSceneProps {
  params: WaterRocketParams;
  simState: WaterRocketSimState;
  simStateRef?: React.MutableRefObject<WaterRocketSimState>;
  resetCameraTrigger?: number;
}

const PRELAUNCH_CAM_POS = new THREE.Vector3(5.3, 3.9, 9.6);
const PRELAUNCH_TARGET = new THREE.Vector3(0.55, 2.7, 0.25);

const WaterRocketWorld: React.FC<WaterRocketSceneProps> = ({
  params,
  simState,
  simStateRef,
  resetCameraTrigger = 0,
}) => {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const rocketGroupRef = useRef<THREE.Group>(null);
  const internalSimRef = useRef<WaterRocketSimState>(simState);
  internalSimRef.current = simStateRef ? simStateRef.current : simState;

  const waterRemainingRef = useRef<number>(simState.waterRemainingPercent);
  const pressureRef = useRef<number>(simState.pressurePsi);
  const impactPosRef = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));
  const crashShakeStartRef = useRef<number | null>(null);
  const prevTargetPosRef = useRef<THREE.Vector3>(PRELAUNCH_TARGET.clone());
  const desiredTargetScratch = useRef<THREE.Vector3>(new THREE.Vector3());
  const nextTargetScratch = useRef<THREE.Vector3>(new THREE.Vector3());
  const deltaMoveScratch = useRef<THREE.Vector3>(new THREE.Vector3());
  const isResettingCamRef = useRef<boolean>(true);

  const isCrashed = simState.phase === 'crashed';

  // Reset camera cleanly on trigger or when returning to prelaunch
  useEffect(() => {
    isResettingCamRef.current = true;
  }, [resetCameraTrigger, simState.phase === 'prelaunch']);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1);
    const sim = simStateRef ? simStateRef.current : simState;
    internalSimRef.current = sim;

    // Sync live water level & gauge pressure refs (no React re-render overhead)
    waterRemainingRef.current =
      sim.phase === 'prelaunch' ? params.waterPercent : sim.waterRemainingPercent;
    pressureRef.current = sim.phase === 'prelaunch' ? params.pressurePsi : sim.pressurePsi;

    // Map physical meters cleanly to courtyard world units
    const worldY = sim.phase === 'crashed' ? 0.68 : 0.42 + sim.altitude * 0.52;
    const worldX = sim.horizontalX * 0.45;
    const worldZ = sim.horizontalZ * 0.45;

    if (sim.phase === 'crashed') {
      if (crashShakeStartRef.current === null) {
        crashShakeStartRef.current = state.clock.elapsedTime;
        impactPosRef.current.set(worldX, 0, worldZ);
      }
    } else {
      crashShakeStartRef.current = null;
      impactPosRef.current.set(worldX, 0, worldZ);
    }

    // Update rocket transform smoothly
    if (rocketGroupRef.current) {
      const vib =
        sim.phase === 'water-thrust'
          ? Math.sin(state.clock.elapsedTime * 55) * 0.025
          : 0;
      rocketGroupRef.current.position.set(worldX + vib, worldY, worldZ);
      if (sim.phase === 'crashed') {
        rocketGroupRef.current.rotation.set(0.18, 0.35, -1.36); // tipped ~78° onto side
      } else {
        rocketGroupRef.current.rotation.set(sim.rollRad * 0.25, sim.rollRad, -sim.pitchRad);
      }
    }

    // Camera tracking + gentle decaying crash shake
    const ctrl = controlsRef.current;
    if (!ctrl) return;

    if (sim.phase === 'prelaunch' && isResettingCamRef.current) {
      const k = 1 - Math.exp(-7 * dt);
      camera.position.lerp(PRELAUNCH_CAM_POS, k);
      ctrl.target.lerp(PRELAUNCH_TARGET, k);
      prevTargetPosRef.current.copy(ctrl.target);
      if (
        camera.position.distanceTo(PRELAUNCH_CAM_POS) < 0.05 &&
        ctrl.target.distanceTo(PRELAUNCH_TARGET) < 0.05
      ) {
        isResettingCamRef.current = false;
      }
      ctrl.update();
      return;
    }

    if (sim.phase !== 'prelaunch') {
      isResettingCamRef.current = false;
      desiredTargetScratch.current.set(worldX, Math.max(1.8, worldY + 1.8), worldZ);
      const k = 1 - Math.exp(-6.5 * dt);
      nextTargetScratch.current.copy(prevTargetPosRef.current).lerp(desiredTargetScratch.current, k);
      deltaMoveScratch.current.copy(nextTargetScratch.current).sub(prevTargetPosRef.current);

      camera.position.add(deltaMoveScratch.current);
      ctrl.target.copy(nextTargetScratch.current);
      prevTargetPosRef.current.copy(nextTargetScratch.current);

      // Brief, gentle Camera Shake decaying over 0.6s after crash impact
      if (crashShakeStartRef.current !== null) {
        const elapsed = state.clock.elapsedTime - crashShakeStartRef.current;
        if (elapsed >= 0 && elapsed < 0.6) {
          const amp = (1 - elapsed / 0.6) * (1 - elapsed / 0.6) * 0.14;
          camera.position.x += Math.sin(elapsed * 58) * amp;
          camera.position.y += Math.cos(elapsed * 47) * amp * 0.7;
        }
      }

      ctrl.update();
    }
  });

  return (
    <>
      <SunnyCourtyardSky />
      <fog attach="fog" args={['#cfe8ff', 42, 120]} />

      {/* Warm outdoor courtyard daylight lighting */}
      <ambientLight intensity={0.52} color="#e0f2fe" />
      <hemisphereLight args={['#bae6fd', '#4a7c44', 0.85]} />
      <directionalLight
        position={[14, 22, 16]}
        intensity={2.35}
        color="#fffbeb"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={70}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={20}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-12, 10, -10]} intensity={0.85} color="#7dd3fc" />

      <Environment resolution={128} frames={1}>
        <Lightformer form="rect" intensity={2.2} position={[0, 12, 8]} scale={[14, 6, 1]} color="#ffffff" />
        <Lightformer form="ring" intensity={1.4} position={[-10, 6, -6]} scale={[8, 8, 1]} color="#bae6fd" />
      </Environment>

      {/* Stationary courtyard launch pad + PVC base + standing bicycle pump */}
      <CourtyardPadAndPump pressurePsi={params.pressurePsi} pressureRef={pressureRef} />

      {/* Moving 1.5L Water Rocket + pressurized water jet plume */}
      <group ref={rocketGroupRef} position={[0, 0.42, 0]}>
        <WaterRocketModel
          waterPercent={params.waterPercent}
          pressurePsi={params.pressurePsi}
          finCount={params.finCount}
          hasNoseWeight={params.hasNoseWeight}
          isCrashed={isCrashed}
          waterRemainingRef={waterRemainingRef}
          pressureRef={pressureRef}
        />
        <WaterJetPlume simRef={internalSimRef} />
      </group>

      {/* Crash impact water splash burst & detached nose/fin debris */}
      <CrashSplashBurst simRef={internalSimRef} impactPosRef={impactPosRef} />
      <DetachedWaterDebris
        visible={isCrashed}
        hasFin={params.finCount > 0}
        hasNoseWeight={params.hasNoseWeight}
        impactPosRef={impactPosRef}
      />

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.07}
        minDistance={3.2}
        maxDistance={24}
        maxPolarAngle={Math.PI * 0.485}
        onStart={() => {
          isResettingCamRef.current = false;
        }}
      />
    </>
  );
};

export const WaterRocketScene: React.FC<WaterRocketSceneProps> = (props) => {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [5.3, 3.9, 9.6], fov: 40, near: 0.1, far: 250 }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      style={{ width: '100%', height: '100%', display: 'block' }}
    >
      <WaterRocketWorld {...props} />
    </Canvas>
  );
};

export default WaterRocketScene;

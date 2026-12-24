import * as THREE from 'three';

export interface LabTextures {
  aerospaceWhiteMap: THREE.CanvasTexture;
  aerospaceWhiteRoughness: THREE.CanvasTexture;
  aerospaceWhiteBump: THREE.CanvasTexture;
  loxFrostMap: THREE.CanvasTexture;
  loxFrostRoughness: THREE.CanvasTexture;
  loxFrostBump: THREE.CanvasTexture;
  fuelTankMap: THREE.CanvasTexture;
  carbonFiberMap: THREE.CanvasTexture;
  carbonFiberBump: THREE.CanvasTexture;
  solidCasingMap: THREE.CanvasTexture;
  solidCasingBump: THREE.CanvasTexture;
  hybridOxTankMap: THREE.CanvasTexture;
  hybridOxTankBump: THREE.CanvasTexture;
  anodizedBlueMap: THREE.CanvasTexture;
  anodizedBlueBump: THREE.CanvasTexture;
  graphiteNozzleMap: THREE.CanvasTexture;
  graphiteNozzleBump: THREE.CanvasTexture;
  hybridFuelCreamMap: THREE.CanvasTexture;
  hybridFuelCreamBump: THREE.CanvasTexture;
  solidPropellantDarkMap: THREE.CanvasTexture;
  solidPropellantDarkBump: THREE.CanvasTexture;
  thermalLinerMap: THREE.CanvasTexture;
  thermalLinerBump: THREE.CanvasTexture;
  brushedMetalMap: THREE.CanvasTexture;
  brushedMetalBump: THREE.CanvasTexture;
  inconelNozzleMap: THREE.CanvasTexture;
  inconelNozzleBump: THREE.CanvasTexture;
  goldMliMap: THREE.CanvasTexture;
  goldMliBump: THREE.CanvasTexture;
  pcbMap: THREE.CanvasTexture;
  pcbBump: THREE.CanvasTexture;
  solarCellMap: THREE.CanvasTexture;
  pressureGaugeFaceMap: THREE.CanvasTexture;
}

let cachedLabTextures: LabTextures | null = null;

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D canvas context for procedural textures');
  }
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildAerospaceWhiteTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cRough, ctxRough] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(101);

  ctxMap.fillStyle = '#eaf0f6';
  ctxMap.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#5c5c5c';
  ctxRough.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 850; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 28 + rand() * 130;
    ctxMap.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(148,163,184,0.11)';
    ctxMap.fillRect(x, y, len, 1);
    ctxRough.fillStyle = rand() > 0.5 ? 'rgba(115,115,115,0.18)' : 'rgba(68,68,68,0.18)';
    ctxRough.fillRect(x, y, len, 1);
  }

  ctxMap.strokeStyle = 'rgba(100, 116, 139, 0.24)';
  ctxMap.lineWidth = 1.5;
  ctxBump.strokeStyle = '#525252';
  ctxBump.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    const p = (i * size) / 4 + 0.5;
    ctxMap.beginPath();
    ctxMap.moveTo(p, 0);
    ctxMap.lineTo(p, size);
    ctxMap.stroke();
    ctxMap.beginPath();
    ctxMap.moveTo(0, p);
    ctxMap.lineTo(size, p);
    ctxMap.stroke();

    ctxBump.beginPath();
    ctxBump.moveTo(p, 0);
    ctxBump.lineTo(p, size);
    ctxBump.stroke();
    ctxBump.beginPath();
    ctxBump.moveTo(0, p);
    ctxBump.lineTo(size, p);
    ctxBump.stroke();
  }

  ctxMap.fillStyle = 'rgba(100, 116, 139, 0.3)';
  ctxBump.fillStyle = '#a8a8a8';
  for (let r = 0; r < 4; r++) {
    const y = (r * size) / 4 + 6;
    for (let x = 10; x < size; x += 22) {
      ctxMap.beginPath();
      ctxMap.arc(x, y, 1.25, 0, Math.PI * 2);
      ctxMap.fill();
      ctxBump.beginPath();
      ctxBump.arc(x, y, 1.4, 0, Math.PI * 2);
      ctxBump.fill();
    }
  }

  return {
    map: finalizeTexture(cMap, 2, 1, true),
    roughness: finalizeTexture(cRough, 2, 1, false),
    bump: finalizeTexture(cBump, 2, 1, false),
  };
}

/** White aluminum with realistic cryogenic LOX frost & condensation band */
function buildLoxFrostTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cRough, ctxRough] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(155);

  ctxMap.fillStyle = '#e8eff6';
  ctxMap.fillRect(0, 0, size, size);
  ctxRough.fillStyle = '#585858';
  ctxRough.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  // Subtle cryogenic icy-white frost condensation zone in middle 65%
  const frostGrad = ctxMap.createLinearGradient(0, size * 0.14, 0, size * 0.88);
  frostGrad.addColorStop(0, 'rgba(224, 242, 254, 0.0)');
  frostGrad.addColorStop(0.18, 'rgba(240, 249, 255, 0.72)');
  frostGrad.addColorStop(0.55, 'rgba(224, 242, 254, 0.82)');
  frostGrad.addColorStop(0.85, 'rgba(240, 249, 255, 0.65)');
  frostGrad.addColorStop(1, 'rgba(224, 242, 254, 0.0)');
  ctxMap.fillStyle = frostGrad;
  ctxMap.fillRect(0, size * 0.14, size, size * 0.74);

  // Frost increases surface roughness (matte rime ice crystals)
  const roughGrad = ctxRough.createLinearGradient(0, size * 0.14, 0, size * 0.88);
  roughGrad.addColorStop(0, 'rgba(90,90,90,0)');
  roughGrad.addColorStop(0.25, 'rgba(205,205,205,0.85)');
  roughGrad.addColorStop(0.75, 'rgba(195,195,195,0.85)');
  roughGrad.addColorStop(1, 'rgba(90,90,90,0)');
  ctxRough.fillStyle = roughGrad;
  ctxRough.fillRect(0, size * 0.14, size, size * 0.74);

  // Crystalline frost flakes & vertical condensation streaks
  for (let i = 0; i < 3600; i++) {
    const x = rand() * size;
    const y = size * (0.16 + rand() * 0.68);
    const r = 0.8 + rand() * 2.4;
    ctxMap.fillStyle =
      rand() > 0.45 ? 'rgba(255, 255, 255, 0.42)' : 'rgba(186, 230, 253, 0.34)';
    ctxMap.beginPath();
    ctxMap.arc(x, y, r, 0, Math.PI * 2);
    ctxMap.fill();

    const b = Math.floor(110 + rand() * 80);
    ctxBump.fillStyle = `rgba(${b},${b},${b},0.45)`;
    ctxBump.fillRect(x, y, r * 1.3, r * 1.3);
  }

  // Sleek aerospace slate & cyan cryogenic marking band near top
  ctxMap.fillStyle = '#1e293b';
  ctxMap.fillRect(0, size * 0.07, size, size * 0.042);
  ctxMap.fillStyle = '#38bdf8';
  ctxMap.fillRect(0, size * 0.122, size, size * 0.014);

  return {
    map: finalizeTexture(cMap, 1, 1, true),
    roughness: finalizeTexture(cRough, 1, 1, false),
    bump: finalizeTexture(cBump, 1, 1, false),
  };
}

function buildFuelTankTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  const rand = mulberry32(202);

  ctx.fillStyle = '#e8edf3';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(148,163,184,0.1)';
    ctx.fillRect(rand() * size, rand() * size, 24 + rand() * 100, 1);
  }

  ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const p = (i * size) / 4 + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Classic orbital optical roll-pattern band
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, size * 0.78, size, size * 0.085);
  ctx.fillStyle = '#e8edf3';
  ctx.fillRect(0, size * 0.78, size * 0.25, size * 0.085);
  ctx.fillRect(size * 0.5, size * 0.78, size * 0.25, size * 0.085);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, size * 0.755, size, size * 0.014);
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, size * 0.06, size, size * 0.036);

  return finalizeTexture(canvas, 1, 1, true);
}

function buildCarbonFiberTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);

  ctxMap.fillStyle = '#161c26';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#606060';
  ctxBump.fillRect(0, 0, size, size);

  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const phase = (((x / cell) | 0) + ((y / cell) | 0)) % 4;
      if (phase === 0 || phase === 1) {
        const grad = ctxMap.createLinearGradient(x, y, x + cell, y);
        grad.addColorStop(0, '#121720');
        grad.addColorStop(0.5, '#2b3446');
        grad.addColorStop(1, '#121720');
        ctxMap.fillStyle = grad;
        ctxMap.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        ctxBump.fillStyle = '#a6a6a6';
        ctxBump.fillRect(x + 1, y + 2, cell - 2, cell - 4);
      } else {
        const grad = ctxMap.createLinearGradient(x, y, x, y + cell);
        grad.addColorStop(0, '#0f141d');
        grad.addColorStop(0.5, '#242c3b');
        grad.addColorStop(1, '#0f141d');
        ctxMap.fillStyle = grad;
        ctxMap.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        ctxBump.fillStyle = '#8a8a8a';
        ctxBump.fillRect(x + 2, y + 1, cell - 4, cell - 2);
      }
    }
  }

  return {
    map: finalizeTexture(cMap, 6, 4, true),
    bump: finalizeTexture(cBump, 6, 4, false),
  };
}

/** Industrial gray-white segmented steel SRB casing with orange/black hazard warning stripes */
function buildSolidCasingTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(313);

  ctxMap.fillStyle = '#cfd6de';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  // Matte industrial steel grain
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctxMap.fillStyle = rand() > 0.5 ? 'rgba(241,245,249,0.2)' : 'rgba(71,85,105,0.14)';
    ctxMap.fillRect(x, y, 16 + rand() * 80, 1.5);
    ctxBump.fillStyle = rand() > 0.5 ? 'rgba(150,150,150,0.22)' : 'rgba(105,105,105,0.22)';
    ctxBump.fillRect(x, y, 16 + rand() * 80, 1.5);
  }

  // Bold SRB orange & charcoal hazard stripe bands (upper & lower)
  const drawHazardBand = (yStart: number, bandH: number) => {
    ctxMap.fillStyle = '#ea580c';
    ctxMap.fillRect(0, yStart, size, bandH);

    // Diagonal black hazard chevrons inside thin upper trim
    ctxMap.save();
    ctxMap.beginPath();
    ctxMap.rect(0, yStart + bandH, size, bandH * 0.42);
    ctxMap.clip();
    ctxMap.fillStyle = '#f59e0b';
    ctxMap.fillRect(0, yStart + bandH, size, bandH * 0.42);
    ctxMap.fillStyle = '#111827';
    const stripeW = 24;
    for (let sx = -size; sx < size * 2; sx += stripeW * 2) {
      ctxMap.beginPath();
      ctxMap.moveTo(sx, yStart + bandH);
      ctxMap.lineTo(sx + stripeW, yStart + bandH);
      ctxMap.lineTo(sx + stripeW - 18, yStart + bandH * 1.42);
      ctxMap.lineTo(sx - 18, yStart + bandH * 1.42);
      ctxMap.closePath();
      ctxMap.fill();
    }
    ctxMap.restore();

    ctxMap.fillStyle = '#1e293b';
    ctxMap.fillRect(0, yStart - 4, size, 4);
    ctxMap.fillRect(0, yStart + bandH * 1.42, size, 4);
  };

  drawHazardBand(size * 0.08, size * 0.065);
  drawHazardBand(size * 0.8, size * 0.06);

  // Dark charcoal vertical alignment stripes
  ctxMap.fillStyle = '#1e293b';
  ctxMap.fillRect(size * 0.16, size * 0.24, 14, size * 0.5);
  ctxMap.fillRect(size * 0.66, size * 0.24, 14, size * 0.5);

  // Segment seam lines
  ctxMap.strokeStyle = 'rgba(51, 65, 85, 0.45)';
  ctxMap.lineWidth = 2.5;
  ctxBump.strokeStyle = '#404040';
  ctxBump.lineWidth = 3;
  for (const frac of [0.25, 0.5, 0.75]) {
    const y = size * frac;
    ctxMap.beginPath();
    ctxMap.moveTo(0, y);
    ctxMap.lineTo(size, y);
    ctxMap.stroke();
    ctxBump.beginPath();
    ctxBump.moveTo(0, y);
    ctxBump.lineTo(size, y);
    ctxBump.stroke();
  }

  return {
    map: finalizeTexture(cMap, 1, 1, true),
    bump: finalizeTexture(cBump, 1, 1, false),
  };
}

/** Shiny brushed silver aluminum for the Hybrid Rocket's upper oxidizer tank */
function buildHybridOxTankTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(414);

  const grad = ctxMap.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, '#cfd8e3');
  grad.addColorStop(0.25, '#e6edf5');
  grad.addColorStop(0.5, '#c4cfd9');
  grad.addColorStop(0.75, '#eef3f8');
  grad.addColorStop(1, '#cfd8e3');
  ctxMap.fillStyle = grad;
  ctxMap.fillRect(0, 0, size, size);

  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  // Ultra-fine lathe-spun circumferential metallic polish lines
  for (let i = 0; i < 2800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 50 + rand() * 200;
    const bright = rand() > 0.5;
    ctxMap.fillStyle = bright ? 'rgba(255,255,255,0.28)' : 'rgba(100,116,139,0.16)';
    ctxMap.fillRect(x, y, len, 1);
    ctxBump.fillStyle = bright ? 'rgba(162,162,162,0.22)' : 'rgba(96,96,96,0.22)';
    ctxBump.fillRect(x, y, len, 1);
  }

  // Thin crisp aerospace cyan N2O identification stripe
  ctxMap.fillStyle = '#0284c7';
  ctxMap.fillRect(0, size * 0.14, size, size * 0.022);
  ctxMap.fillStyle = '#1e3a8a';
  ctxMap.fillRect(0, size * 0.84, size, size * 0.02);

  return {
    map: finalizeTexture(cMap, 1, 1, true),
    bump: finalizeTexture(cBump, 1, 1, false),
  };
}

/** Machined anodized blue aluminum for the Hybrid valve/injector bay */
function buildAnodizedBlueTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(454);

  ctxMap.fillStyle = '#1d4ed8';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 1200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 24 + rand() * 90;
    const bright = rand() > 0.5;
    ctxMap.fillStyle = bright ? 'rgba(96, 165, 250, 0.25)' : 'rgba(30, 58, 138, 0.28)';
    ctxMap.fillRect(x, y, len, 1);
    ctxBump.fillStyle = bright ? 'rgba(160,160,160,0.25)' : 'rgba(96,96,96,0.25)';
    ctxBump.fillRect(x, y, len, 1);
  }

  return {
    map: finalizeTexture(cMap, 2, 1, true),
    bump: finalizeTexture(cBump, 2, 1, false),
  };
}

/** Dark graphite/carbon-phenolic composite nozzle texture */
function buildGraphiteNozzleTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(515);

  ctxMap.fillStyle = '#2c313b';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 1.8;
    const v = rand();
    ctxMap.fillStyle = v > 0.65 ? '#434b59' : v > 0.3 ? '#323845' : '#1d2129';
    ctxMap.fillRect(x, y, r * 2, r);
    const b = Math.floor(65 + v * 120);
    ctxBump.fillStyle = `rgb(${b},${b},${b})`;
    ctxBump.fillRect(x, y, r * 2, r);
  }

  return {
    map: finalizeTexture(cMap, 2, 2, true),
    bump: finalizeTexture(cBump, 2, 2, false),
  };
}

/** Cream off-white cast HTPB/paraffin solid fuel grain for Hybrid Rocket */
function buildHybridFuelCreamTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(616);

  ctxMap.fillStyle = '#efe6d0';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    const v = rand();
    ctxMap.fillStyle =
      v > 0.6
        ? 'rgba(255, 252, 240, 0.35)'
        : v > 0.3
          ? 'rgba(218, 202, 170, 0.3)'
          : 'rgba(186, 168, 134, 0.22)';
    ctxMap.beginPath();
    ctxMap.arc(x, y, r, 0, Math.PI * 2);
    ctxMap.fill();

    const b = Math.floor(95 + v * 75);
    ctxBump.fillStyle = `rgba(${b},${b},${b},0.35)`;
    ctxBump.fillRect(x, y, r, r);
  }

  return {
    map: finalizeTexture(cMap, 2, 2, true),
    bump: finalizeTexture(cBump, 2, 2, false),
  };
}

/** Dark granular composite solid propellant grain for Solid Rocket */
function buildSolidPropellantDarkTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(717);

  ctxMap.fillStyle = '#22262e';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#787878';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 2.1;
    const v = rand();
    ctxMap.fillStyle = v > 0.82 ? '#525b6b' : v > 0.45 ? '#313640' : '#14171d';
    ctxMap.beginPath();
    ctxMap.arc(x, y, r, 0, Math.PI * 2);
    ctxMap.fill();

    const b = Math.floor(42 + v * 172);
    ctxBump.fillStyle = `rgb(${b},${b},${b})`;
    ctxBump.beginPath();
    ctxBump.arc(x, y, r, 0, Math.PI * 2);
    ctxBump.fill();
  }

  return {
    map: finalizeTexture(cMap, 2, 3, true),
    bump: finalizeTexture(cBump, 2, 3, false),
  };
}

/** EPDM rubber thermal insulation liner */
function buildThermalLinerTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(787);

  ctxMap.fillStyle = '#332b29';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 2000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand();
    ctxMap.fillStyle = v > 0.5 ? 'rgba(92, 76, 70, 0.35)' : 'rgba(28, 22, 20, 0.35)';
    ctxMap.fillRect(x, y, 2 + rand() * 6, 1.5);
    const b = Math.floor(70 + v * 115);
    ctxBump.fillStyle = `rgb(${b},${b},${b})`;
    ctxBump.fillRect(x, y, 3, 2);
  }

  return {
    map: finalizeTexture(cMap, 2, 3, true),
    bump: finalizeTexture(cBump, 2, 3, false),
  };
}

function buildBrushedMetalTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(404);

  ctxMap.fillStyle = '#9aa8b8';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const len = 40 + rand() * 180;
    const bright = rand() > 0.5;
    ctxMap.fillStyle = bright ? 'rgba(226, 232, 240, 0.24)' : 'rgba(51, 65, 85, 0.18)';
    ctxMap.fillRect(x, y, len, 1);
    ctxBump.fillStyle = bright ? 'rgba(175, 175, 175, 0.26)' : 'rgba(85, 85, 85, 0.26)';
    ctxBump.fillRect(x, y, len, 1);
  }

  return {
    map: finalizeTexture(cMap, 2, 2, true),
    bump: finalizeTexture(cBump, 2, 2, false),
  };
}

function buildInconelTextures() {
  const size = 512;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);

  const grad = ctxMap.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#475569');
  grad.addColorStop(0.3, '#3b4254');
  grad.addColorStop(0.7, '#323845');
  grad.addColorStop(1, '#252a34');
  ctxMap.fillStyle = grad;
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  const flutes = 96;
  const step = size / flutes;
  for (let i = 0; i < flutes; i++) {
    const x = i * step;
    ctxMap.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctxMap.fillRect(x, 0, 1.5, size);
    ctxMap.fillStyle = 'rgba(148, 163, 184, 0.14)';
    ctxMap.fillRect(x + 2, 0, 1.5, size);
    ctxBump.fillStyle = '#555555';
    ctxBump.fillRect(x, 0, 1.5, size);
    ctxBump.fillStyle = '#aeaeae';
    ctxBump.fillRect(x + 2, 0, 1.8, size);
  }

  return {
    map: finalizeTexture(cMap, 2, 1, true),
    bump: finalizeTexture(cBump, 2, 1, false),
  };
}

function buildGoldMliTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(505);

  ctxMap.fillStyle = '#d4a017';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, size, size);

  for (let i = 0; i < 320; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const r = 8 + rand() * 24;
    const a1 = rand() * Math.PI * 2;
    const a2 = a1 + 1.4 + rand() * 1.4;
    const a3 = a2 + 1.4 + rand() * 1.4;
    const v = rand();

    ctxMap.fillStyle =
      v > 0.65
        ? 'rgba(254, 240, 138, 0.34)'
        : v > 0.3
          ? 'rgba(180, 118, 12, 0.3)'
          : 'rgba(120, 74, 8, 0.25)';
    ctxMap.beginPath();
    ctxMap.moveTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
    ctxMap.lineTo(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r);
    ctxMap.lineTo(cx + Math.cos(a3) * r, cy + Math.sin(a3) * r);
    ctxMap.closePath();
    ctxMap.fill();

    const bumpVal = Math.floor(65 + v * 135);
    ctxBump.fillStyle = `rgba(${bumpVal}, ${bumpVal}, ${bumpVal}, 0.55)`;
    ctxBump.beginPath();
    ctxBump.moveTo(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
    ctxBump.lineTo(cx + Math.cos(a2) * r, cy + Math.sin(a2) * r);
    ctxBump.lineTo(cx + Math.cos(a3) * r, cy + Math.sin(a3) * r);
    ctxBump.closePath();
    ctxBump.fill();
  }

  return {
    map: finalizeTexture(cMap, 2, 2, true),
    bump: finalizeTexture(cBump, 2, 2, false),
  };
}

function buildPcbTextures() {
  const size = 256;
  const [cMap, ctxMap] = createCanvas(size, size);
  const [cBump, ctxBump] = createCanvas(size, size);
  const rand = mulberry32(606);

  ctxMap.fillStyle = '#065f46';
  ctxMap.fillRect(0, 0, size, size);
  ctxBump.fillStyle = '#707070';
  ctxBump.fillRect(0, 0, size, size);

  ctxMap.strokeStyle = '#34d399';
  ctxMap.lineWidth = 2;
  ctxBump.strokeStyle = '#b4b4b4';
  ctxBump.lineWidth = 2;

  for (let i = 0; i < 42; i++) {
    let x = Math.floor(rand() * 16) * 16 + 8;
    let y = Math.floor(rand() * 16) * 16 + 8;
    ctxMap.beginPath();
    ctxMap.moveTo(x, y);
    ctxBump.beginPath();
    ctxBump.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      const dir = Math.floor(rand() * 4);
      const dist = (1 + Math.floor(rand() * 4)) * 16;
      if (dir === 0) x += dist;
      else if (dir === 1) x -= dist;
      else if (dir === 2) y += dist;
      else y -= dist;
      ctxMap.lineTo(x, y);
      ctxBump.lineTo(x, y);
    }
    ctxMap.stroke();
    ctxBump.stroke();

    ctxMap.fillStyle = '#fbbf24';
    ctxMap.beginPath();
    ctxMap.arc(x, y, 3, 0, Math.PI * 2);
    ctxMap.fill();
  }

  for (let i = 0; i < 6; i++) {
    const cx = 24 + Math.floor(rand() * 10) * 20;
    const cy = 24 + Math.floor(rand() * 10) * 20;
    const w = 18 + Math.floor(rand() * 20);
    const h = 16 + Math.floor(rand() * 18);
    ctxMap.fillStyle = '#111827';
    ctxMap.fillRect(cx, cy, w, h);
    ctxMap.strokeStyle = '#cbd5e1';
    ctxMap.lineWidth = 1;
    ctxMap.strokeRect(cx, cy, w, h);
    ctxBump.fillStyle = '#d8d8d8';
    ctxBump.fillRect(cx, cy, w, h);
  }

  return {
    map: finalizeTexture(cMap, 1, 1, true),
    bump: finalizeTexture(cBump, 1, 1, false),
  };
}

function buildSolarCellTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);
  ctx.fillStyle = '#0c1f44';
  ctx.fillRect(0, 0, size, size);

  const cols = 4;
  const rows = 8;
  const cw = size / cols;
  const ch = size / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const grad = ctx.createLinearGradient(c * cw, r * ch, (c + 1) * cw, (r + 1) * ch);
      grad.addColorStop(0, '#122b5c');
      grad.addColorStop(0.5, '#193b7a');
      grad.addColorStop(1, '#0e234d');
      ctx.fillStyle = grad;
      ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.lineWidth = 1;
      for (let g = 1; g <= 3; g++) {
        const gy = r * ch + (g * ch) / 4;
        ctx.beginPath();
        ctx.moveTo(c * cw + 3, gy);
        ctx.lineTo((c + 1) * cw - 3, gy);
        ctx.stroke();
      }
    }
  }
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.lineWidth = 2;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath();
    ctx.moveTo(c * cw, 0);
    ctx.lineTo(c * cw, size);
    ctx.stroke();
  }

  return finalizeTexture(canvas, 1, 2, true);
}

/** Crisp analog dial pressure gauge face for Hybrid Rocket valve bay */
function buildPressureGaugeFaceTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = createCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.44;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  // Outer dial bezel ring
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Green safe arc & red overpressure arc
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#16a34a';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 18, Math.PI * 0.78, Math.PI * 1.85);
  ctx.stroke();

  ctx.strokeStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 18, Math.PI * 1.85, Math.PI * 2.22);
  ctx.stroke();

  // Graduated tick marks
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * 0.78 + (i / 24) * (Math.PI * 1.44);
    const isMajor = i % 4 === 0;
    const r0 = r - (isMajor ? 28 : 18);
    const r1 = r - 6;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = isMajor ? 3.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BAR', cx, cy + 52);

  return finalizeTexture(canvas, 1, 1, true);
}

export function getLabTextures(): LabTextures {
  if (cachedLabTextures) return cachedLabTextures;

  const white = buildAerospaceWhiteTextures();
  const loxFrost = buildLoxFrostTextures();
  const carbon = buildCarbonFiberTextures();
  const solidCasing = buildSolidCasingTextures();
  const hybridOx = buildHybridOxTankTextures();
  const anodizedBlue = buildAnodizedBlueTextures();
  const graphite = buildGraphiteNozzleTextures();
  const hybridCream = buildHybridFuelCreamTextures();
  const solidDark = buildSolidPropellantDarkTextures();
  const liner = buildThermalLinerTextures();
  const metal = buildBrushedMetalTextures();
  const inconel = buildInconelTextures();
  const gold = buildGoldMliTextures();
  const pcb = buildPcbTextures();

  cachedLabTextures = {
    aerospaceWhiteMap: white.map,
    aerospaceWhiteRoughness: white.roughness,
    aerospaceWhiteBump: white.bump,
    loxFrostMap: loxFrost.map,
    loxFrostRoughness: loxFrost.roughness,
    loxFrostBump: loxFrost.bump,
    fuelTankMap: buildFuelTankTexture(),
    carbonFiberMap: carbon.map,
    carbonFiberBump: carbon.bump,
    solidCasingMap: solidCasing.map,
    solidCasingBump: solidCasing.bump,
    hybridOxTankMap: hybridOx.map,
    hybridOxTankBump: hybridOx.bump,
    anodizedBlueMap: anodizedBlue.map,
    anodizedBlueBump: anodizedBlue.bump,
    graphiteNozzleMap: graphite.map,
    graphiteNozzleBump: graphite.bump,
    hybridFuelCreamMap: hybridCream.map,
    hybridFuelCreamBump: hybridCream.bump,
    solidPropellantDarkMap: solidDark.map,
    solidPropellantDarkBump: solidDark.bump,
    thermalLinerMap: liner.map,
    thermalLinerBump: liner.bump,
    brushedMetalMap: metal.map,
    brushedMetalBump: metal.bump,
    inconelNozzleMap: inconel.map,
    inconelNozzleBump: inconel.bump,
    goldMliMap: gold.map,
    goldMliBump: gold.bump,
    pcbMap: pcb.map,
    pcbBump: pcb.bump,
    solarCellMap: buildSolarCellTexture(),
    pressureGaugeFaceMap: buildPressureGaugeFaceTexture(),
  };

  return cachedLabTextures;
}

export const LAB_COLORS = {
  whiteAluminum: '#eaf0f6',
  loxFrostWhite: '#eef6fc',
  brushedSteel: '#94a3b8',
  darkTitanium: '#64748b',
  carbonFiber: '#1b2230',
  solidSteelCasing: '#cfd6de',
  solidHazardOrange: '#ea580c',
  hybridSilver: '#dce4ee',
  anodizedBlue: '#2563eb',
  graphiteNozzle: '#2e3440',
  hybridFuelCream: '#efe6d0',
  solidPropellantDark: '#232730',
  thermalLiner: '#362e2c',
  copper: '#c87533',
  bronze: '#b45309',
  loxCryoBlue: '#38bdf8',
  rp1Amber: '#f59e0b',
  n2oSilverBlue: '#7dd3fc',
  goldMli: '#d4a017',
  inconelNozzle: '#374151',
  acousticLiner: '#242c3b',
  valveCrimson: '#dc2626',
  pcbEmerald: '#10b981',
} as const;

let cachedBlueprintSolid: THREE.MeshStandardMaterial | null = null;
let cachedBlueprintWire: THREE.MeshBasicMaterial | null = null;
let cachedErrorSolid: THREE.MeshStandardMaterial | null = null;
let cachedErrorWire: THREE.MeshBasicMaterial | null = null;

/** Blueprint Lab empty slot materials */
export function getBlueprintGhostMaterial(): THREE.MeshStandardMaterial {
  if (!cachedBlueprintSolid) {
    cachedBlueprintSolid = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.14,
      roughness: 0.35,
      metalness: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  return cachedBlueprintSolid;
}

export function getBlueprintWireMaterial(): THREE.MeshBasicMaterial {
  if (!cachedBlueprintWire) {
    cachedBlueprintWire = new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.28,
      wireframe: true,
      depthWrite: false,
    });
  }
  return cachedBlueprintWire;
}

/** Blueprint Lab error pulse materials */
export function getBlueprintErrorMaterial(): THREE.MeshStandardMaterial {
  if (!cachedErrorSolid) {
    cachedErrorSolid = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.28,
      roughness: 0.35,
      metalness: 0.15,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  return cachedErrorSolid;
}

export function getBlueprintErrorWireMaterial(): THREE.MeshBasicMaterial {
  if (!cachedErrorWire) {
    cachedErrorWire = new THREE.MeshBasicMaterial({
      color: '#f87171',
      transparent: true,
      opacity: 0.55,
      wireframe: true,
      depthWrite: false,
    });
  }
  return cachedErrorWire;
}

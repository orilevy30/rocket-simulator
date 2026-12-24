export type RocketPropulsionType = 'liquid' | 'solid' | 'hybrid';

export type Vector3Tuple = [number, number, number];

export type ExhaustStyle = 'liquid' | 'solid' | 'hybrid';

export interface RocketPartLayout {
  id: string;
  /** Formal Hebrew display name (zero emojis, zero slang) */
  name: string;
  /** Standard English aerospace term */
  englishName: string;
  /** Local bottom Y coordinate at 0% explosion (zero gaps/overlaps) */
  baseY: number;
  /** Vertical span along rocket axis */
  height: number;
  /** Local vertical center Y = baseY + height / 2 */
  centerY: number;
  /** World-space vertical center Y = centerY - rocket.centerY */
  worldCenterY: number;
  /** Outer radius of this part section */
  radius: number;
  /** Exploded offset [x, y, z] applied at 100% explosion */
  explodedOffset: Vector3Tuple;
  /** Horizontal half-split (+/- X) for two-piece fairings */
  splitOffsetX?: number;
  /** Radial outward displacement for fins/legs */
  radialOffset?: number;
  /** Offset from part center for non-overlapping 3D labels */
  labelOffset: Vector3Tuple;
  /** Ideal camera focus distance */
  cameraDistance: number;
}

export interface RocketPhysicsSpec {
  dryMassKg: number;
  propellantMassKg: number;
  maxThrustN: number;
  ispSeconds: number;
  throttleable: boolean;
  throttleLockReason?: string;
  dragAreaM2: number;
  dragCoefficient: number;
  exhaustStyle: ExhaustStyle;
}

export interface RocketTypeConfig {
  id: RocketPropulsionType;
  /** Formal Hebrew rocket type name */
  name: string;
  /** Short label for segmented tabs */
  shortName: string;
  /** Concise formal Hebrew subtitle */
  subtitle: string;
  /** Representative real-world engineering family */
  referenceClass: string;
  /** Main body radius (world units) */
  bodyRadius: number;
  /** Optional wider payload fairing radius (Liquid rocket) */
  fairingRadius?: number;
  /** Optional stepped upper/valve/lower radii (Hybrid rocket) */
  upperRadius?: number;
  valveRadius?: number;
  lowerRadius?: number;
  /** Total assembled height */
  totalHeight: number;
  /** Local Y centering midpoint */
  centerY: number;
  /** Studio floor Y position */
  floorY: number;
  /** Accent hex color for UI indicators */
  accentColor: string;
  /** Ordered TOP-TO-BOTTOM part layout list */
  parts: RocketPartLayout[];
  /** Fast O(1) part layout lookup */
  partsById: Record<string, RocketPartLayout>;
  /** Physics & propulsion performance specification */
  physics: RocketPhysicsSpec;
}

export interface BuilderSlot {
  partId: string;
  label: string;
  baseY: number;
  height: number;
  radius: number;
  required: boolean;
}

export interface BuilderRocketConfig {
  rocketType: RocketPropulsionType;
  title: string;
  description: string;
  /** Blueprint slots ordered bottom-to-top for guided construction */
  slots: BuilderSlot[];
  /** Exact valid part IDs belonging to this propulsion architecture */
  validPartIds: string[];
  /** Incompatible distractor parts from the other two propulsion types */
  distractorPartIds: string[];
}

function createLayout(
  part: Omit<RocketPartLayout, 'centerY' | 'worldCenterY'>,
  rocketCenterY: number
): RocketPartLayout {
  const centerY = Number((part.baseY + part.height / 2).toFixed(4));
  const worldCenterY = Number((centerY - rocketCenterY).toFixed(4));
  return {
    ...part,
    centerY,
    worldCenterY,
  };
}

function indexLayouts(parts: RocketPartLayout[]): Record<string, RocketPartLayout> {
  return parts.reduce(
    (acc, p) => {
      acc[p.id] = p;
      return acc;
    },
    {} as Record<string, RocketPartLayout>
  );
}

// ============================================================================
// 1. LIQUID PROPELLANT ROCKET (Falcon 9 / Saturn Inspired)
// ============================================================================

const LIQUID_CENTER_Y = 9.6;

const LIQUID_PARTS: RocketPartLayout[] = [
  createLayout(
    {
      id: 'liq-fairing',
      name: 'חרטום אווירודינמי תפוח',
      englishName: 'Bulged Payload Fairing',
      baseY: 14.6,
      height: 5.1,
      radius: 1.12,
      splitOffsetX: 1.7,
      explodedOffset: [0, 3.8, 0],
      labelOffset: [3.4, 0.8, 0],
      cameraDistance: 9.5,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-payload',
      name: 'מטען ייעודי ולוויין',
      englishName: 'Orbital Satellite Payload',
      baseY: 14.8,
      height: 3.1,
      radius: 0.72,
      explodedOffset: [0, 3.0, 0],
      labelOffset: [-3.1, -0.1, 0.2],
      cameraDistance: 6.4,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-avionics',
      name: 'טבעת הנחיה, ניווט ובקרה',
      englishName: 'GNC Avionics Ring',
      baseY: 13.7,
      height: 0.9,
      radius: 0.92,
      explodedOffset: [0, 2.2, 0],
      labelOffset: [2.35, 0.1, 0],
      cameraDistance: 5.0,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-upper-stage',
      name: 'שלב עליון ומנוע ריק',
      englishName: 'Upper Stage & Vacuum Engine',
      baseY: 11.0,
      height: 2.7,
      radius: 0.92,
      explodedOffset: [0, 1.5, 0],
      labelOffset: [-2.35, 0.0, 0],
      cameraDistance: 6.6,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-interstage',
      name: 'מתאם בין שלבים מסיבי פחמן',
      englishName: 'Carbon-Fiber Interstage',
      baseY: 9.6,
      height: 1.4,
      radius: 0.92,
      explodedOffset: [0, 0.85, 0],
      labelOffset: [2.35, 0.0, 0],
      cameraDistance: 5.6,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-lox-tank',
      name: 'מיכל חמצן נוזלי LOX',
      englishName: 'Cryogenic LOX Tank',
      baseY: 5.7,
      height: 3.9,
      radius: 0.92,
      explodedOffset: [0, 0.2, 0],
      labelOffset: [-2.4, 0.0, 0],
      cameraDistance: 8.2,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-fuel-tank',
      name: 'מיכל דלק נוזלי RP-1',
      englishName: 'Liquid Fuel Tank (RP-1)',
      baseY: 2.3,
      height: 3.4,
      radius: 0.92,
      explodedOffset: [0, -0.55, 0],
      labelOffset: [2.4, 0.1, 0],
      cameraDistance: 7.6,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-turbopump',
      name: 'מערכת משאבת טורבו ותא בעירה',
      englishName: 'Turbopump & Combustion Chamber',
      baseY: 1.0,
      height: 1.3,
      radius: 0.92,
      explodedOffset: [0, -1.5, 0],
      labelOffset: [2.35, 0.05, 0],
      cameraDistance: 5.4,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-nozzle',
      name: 'נחיר דה-לוואל וטבעת היגוי Gimbal',
      englishName: 'De Laval Nozzle & Gimbal Ring',
      baseY: -0.85,
      height: 1.85,
      radius: 0.86,
      explodedOffset: [0, -2.7, 0],
      labelOffset: [-2.45, -0.1, 0],
      cameraDistance: 6.2,
    },
    LIQUID_CENTER_Y
  ),
  createLayout(
    {
      id: 'liq-legs',
      name: 'רגלי נחיתה וסנפירי ייצוב נמוכים',
      englishName: 'Landing Legs & Base Fins',
      baseY: 0.75,
      height: 2.2,
      radius: 0.92,
      radialOffset: 1.6,
      explodedOffset: [0, -0.6, 0],
      labelOffset: [-3.3, -0.15, 0.2],
      cameraDistance: 7.2,
    },
    LIQUID_CENTER_Y
  ),
];

// ============================================================================
// 2. SOLID PROPELLANT ROCKET (SRB / Minotaur / Vega Inspired)
// ============================================================================

const SOLID_CENTER_Y = 6.4;

const SOLID_PARTS: RocketPartLayout[] = [
  createLayout(
    {
      id: 'sol-nose-cone',
      name: 'חרטום קוני חד וישר',
      englishName: 'Conical Nose Cone',
      baseY: 10.5,
      height: 3.3,
      radius: 1.38,
      explodedOffset: [0, 2.8, 0],
      labelOffset: [2.75, 0.3, 0],
      cameraDistance: 7.4,
    },
    SOLID_CENTER_Y
  ),
  createLayout(
    {
      id: 'sol-avionics',
      name: 'תא הנחיה, ניווט ומטען קדמי',
      englishName: 'Forward Avionics & Payload Bay',
      baseY: 9.1,
      height: 1.4,
      radius: 1.38,
      explodedOffset: [0, 1.8, 0],
      labelOffset: [-2.75, 0.1, 0],
      cameraDistance: 6.0,
    },
    SOLID_CENTER_Y
  ),
  createLayout(
    {
      id: 'sol-igniter',
      name: 'מצת פירוטכני עליון',
      englishName: 'Head-End Pyrogen Igniter',
      baseY: 7.6,
      height: 1.35,
      radius: 0.56,
      explodedOffset: [2.5, 1.1, 0],
      labelOffset: [3.05, 0.05, 0.2],
      cameraDistance: 5.2,
    },
    SOLID_CENTER_Y
  ),
  createLayout(
    {
      id: 'sol-casing-grain',
      name: 'מעטפת לחץ מחולקת וגרגיר דלק מוצק',
      englishName: 'Segmented Pressure Casing & Solid Grain',
      baseY: 1.1,
      height: 8.0,
      radius: 1.38,
      explodedOffset: [0, 0.1, 0],
      labelOffset: [-2.85, 0.0, 0],
      cameraDistance: 12.2,
    },
    SOLID_CENTER_Y
  ),
  createLayout(
    {
      id: 'sol-nozzle',
      name: 'נחיר פליטה עבה מגרפיט/קומפוזיט',
      englishName: 'Heavy Graphite/Composite Nozzle',
      baseY: -0.45,
      height: 1.55,
      radius: 1.18,
      explodedOffset: [0, -2.2, 0],
      labelOffset: [-2.65, -0.15, 0],
      cameraDistance: 6.4,
    },
    SOLID_CENTER_Y
  ),
  createLayout(
    {
      id: 'sol-fins',
      name: 'סנפירי ייצוב טרפזיים רחבים',
      englishName: 'Wide Trapezoidal Stabilizer Fins',
      baseY: 1.15,
      height: 2.9,
      radius: 1.38,
      radialOffset: 1.9,
      explodedOffset: [0, -0.5, 0],
      labelOffset: [3.8, -0.1, 0.2],
      cameraDistance: 8.6,
    },
    SOLID_CENTER_Y
  ),
];

// ============================================================================
// 3. HYBRID PROPELLANT ROCKET (SpaceShipTwo / Research Rocket Inspired)
// ============================================================================

const HYBRID_CENTER_Y = 7.7;

const HYBRID_PARTS: RocketPartLayout[] = [
  createLayout(
    {
      id: 'hyb-nose-cone',
      name: 'חרטום אווירודינמי ומטען מחקר',
      englishName: 'Research Ogive Nose Cone & Sensor Bay',
      baseY: 12.9,
      height: 3.5,
      radius: 0.86,
      explodedOffset: [0, 3.0, 0],
      labelOffset: [2.45, 0.3, 0],
      cameraDistance: 6.8,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-avionics',
      name: 'יחידת טלמטריה ובקרת שסתומים',
      englishName: 'Telemetry & Valve Control Bay',
      baseY: 11.8,
      height: 1.1,
      radius: 0.86,
      explodedOffset: [0, 2.0, 0],
      labelOffset: [-2.35, 0.1, 0],
      cameraDistance: 5.0,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-ox-tank',
      name: 'מיכל מחמצן עליון N2O/LOX',
      englishName: 'Upper Oxidizer Tank (N2O / LOX)',
      baseY: 7.5,
      height: 4.3,
      radius: 0.86,
      explodedOffset: [0, 1.0, 0],
      labelOffset: [2.35, 0.0, 0],
      cameraDistance: 8.2,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-valve-injector',
      name: 'מכלול שסתום בקרת זרימה, מד לחץ ומזרק',
      englishName: 'Flow Control Valve, Pressure Gauge & Injector',
      baseY: 6.2,
      height: 1.3,
      radius: 0.94,
      explodedOffset: [0, 0.1, 0],
      labelOffset: [-2.45, 0.0, 0],
      cameraDistance: 5.2,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-combustion-grain',
      name: 'תא בעירה בסיבי פחמן עם דלק מוצק חלול',
      englishName: 'Carbon-Fiber Chamber & Hollow Solid Fuel Grain',
      baseY: 1.2,
      height: 5.0,
      radius: 1.12,
      explodedOffset: [0, -0.9, 0],
      labelOffset: [2.55, 0.1, 0],
      cameraDistance: 9.0,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-nozzle',
      name: 'נחיר פליטה בינוני מטיטניום וטבעת הידוק',
      englishName: 'Titanium Nozzle & Retaining Collar',
      baseY: -0.5,
      height: 1.7,
      radius: 0.88,
      explodedOffset: [0, -2.4, 0],
      labelOffset: [2.4, -0.15, 0],
      cameraDistance: 6.0,
    },
    HYBRID_CENTER_Y
  ),
  createLayout(
    {
      id: 'hyb-fins',
      name: 'סנפירים אווירודינמיים משוכים לאחור',
      englishName: 'Swept-Back Aerodynamic Fins',
      baseY: 1.25,
      height: 2.6,
      radius: 1.12,
      radialOffset: 1.75,
      explodedOffset: [0, -0.7, 0],
      labelOffset: [-3.35, -0.1, 0.2],
      cameraDistance: 7.4,
    },
    HYBRID_CENTER_Y
  ),
];

export const ROCKET_TYPES: Record<RocketPropulsionType, RocketTypeConfig> = {
  liquid: {
    id: 'liquid',
    name: 'רקטת דלק נוזלי',
    shortName: 'דלק נוזלי',
    subtitle: 'משגר מסלולי דו-שלבי עם מיכלי LOX ו-RP-1, משאבת טורבו ובקרת מצערת מלאה',
    referenceClass: 'משגרי חלל מסלוליים (דוגמת Falcon 9 / Saturn)',
    bodyRadius: 0.92,
    fairingRadius: 1.12,
    totalHeight: 20.55,
    centerY: LIQUID_CENTER_Y,
    floorY: -12.6,
    accentColor: '#38bdf8',
    parts: LIQUID_PARTS,
    partsById: indexLayouts(LIQUID_PARTS),
    physics: {
      dryMassKg: 28000,
      propellantMassKg: 142000,
      maxThrustN: 2650000,
      ispSeconds: 312,
      throttleable: true,
      dragAreaM2: 10.5,
      dragCoefficient: 0.34,
      exhaustStyle: 'liquid',
    },
  },
  solid: {
    id: 'solid',
    name: 'רקטת דלק מוצק',
    shortName: 'דלק מוצק',
    subtitle: 'מאיץ רחב וקשיח בעל דחף ראשוני אדיר ומעטפת לחץ מחולקת ללא משאבות',
    referenceClass: 'מאיצים ומשגרים מוצקים (דוגמת SRB / Minotaur / Vega)',
    bodyRadius: 1.38,
    totalHeight: 14.25,
    centerY: SOLID_CENTER_Y,
    floorY: -9.4,
    accentColor: '#f97316',
    parts: SOLID_PARTS,
    partsById: indexLayouts(SOLID_PARTS),
    physics: {
      dryMassKg: 18500,
      propellantMassKg: 96000,
      maxThrustN: 3400000,
      ispSeconds: 268,
      throttleable: false,
      throttleLockReason:
        'במנוע דלק מוצק לא ניתן לווסת או לכבות את הדחף לאחר ההצתה, מכיוון שהדלק והמחמצן מעורבבים יחד בגרגיר אחד והבעירה נמשכת עד לכלותו.',
      dragAreaM2: 16.0,
      dragCoefficient: 0.42,
      exhaustStyle: 'solid',
    },
  },
  hybrid: {
    id: 'hybrid',
    name: 'רקטה היברידית',
    shortName: 'היברידית',
    subtitle: 'מחמצן נוזלי/גזי עליון, מכלול שסתום ומד לחץ מרכזי ותא בעירה עם דלק מוצק חלול',
    referenceClass: 'רקטות מחקר ותת-מסלוליות (דוגמת SpaceShipTwo)',
    bodyRadius: 1.12,
    upperRadius: 0.86,
    valveRadius: 0.94,
    lowerRadius: 1.12,
    totalHeight: 16.9,
    centerY: HYBRID_CENTER_Y,
    floorY: -10.8,
    accentColor: '#a855f7',
    parts: HYBRID_PARTS,
    partsById: indexLayouts(HYBRID_PARTS),
    physics: {
      dryMassKg: 14000,
      propellantMassKg: 72000,
      maxThrustN: 1850000,
      ispSeconds: 292,
      throttleable: true,
      dragAreaM2: 11.8,
      dragCoefficient: 0.36,
      exhaustStyle: 'hybrid',
    },
  },
};

export const ROCKET_TYPE_LIST: RocketTypeConfig[] = [
  ROCKET_TYPES.liquid,
  ROCKET_TYPES.solid,
  ROCKET_TYPES.hybrid,
];

// ============================================================================
// BUILDER LAB BLUEPRINTS & SCIENTIFIC REJECTION ENGINE
// ============================================================================

function toSlots(parts: RocketPartLayout[], orderIds: string[]): BuilderSlot[] {
  const byId = indexLayouts(parts);
  return orderIds.map((id) => {
    const p = byId[id];
    return {
      partId: p.id,
      label: p.name,
      baseY: p.baseY,
      height: p.height,
      radius: p.radius,
      required: true,
    };
  });
}

const LIQUID_BUILD_ORDER = [
  'liq-nozzle',
  'liq-turbopump',
  'liq-legs',
  'liq-fuel-tank',
  'liq-lox-tank',
  'liq-interstage',
  'liq-upper-stage',
  'liq-avionics',
  'liq-payload',
  'liq-fairing',
];

const SOLID_BUILD_ORDER = [
  'sol-nozzle',
  'sol-fins',
  'sol-casing-grain',
  'sol-igniter',
  'sol-avionics',
  'sol-nose-cone',
];

const HYBRID_BUILD_ORDER = [
  'hyb-nozzle',
  'hyb-fins',
  'hyb-combustion-grain',
  'hyb-valve-injector',
  'hyb-ox-tank',
  'hyb-avionics',
  'hyb-nose-cone',
];

export const BUILDER_CONFIGS: Record<RocketPropulsionType, BuilderRocketConfig> = {
  liquid: {
    rocketType: 'liquid',
    title: 'סדנת הרכבה: רקטת דלק נוזלי',
    description:
      'הרכיבו משגר דלק נוזלי מלא הכולל שני מיכלים נפרדים, משאבת טורבו, נחיר דה-לוואל וחיפוי מתפצל, תוך סינון רכיבים השייכים לטכנולוגיות הנעה אחרות.',
    slots: toSlots(LIQUID_PARTS, LIQUID_BUILD_ORDER),
    validPartIds: LIQUID_BUILD_ORDER,
    distractorPartIds: [
      'sol-casing-grain',
      'sol-igniter',
      'hyb-valve-injector',
      'hyb-combustion-grain',
      'sol-nozzle',
    ],
  },
  solid: {
    rocketType: 'solid',
    title: 'סדנת הרכבה: רקטת דלק מוצק',
    description:
      'הרכיבו מאיץ דלק מוצק עתיר דחף בעל מעטפת לחץ מחולקת, מצת פירוטכני עליון ונחיר גרפיט ישיר — ללא צנרת דלק נוזלי או משאבות טורבו.',
    slots: toSlots(SOLID_PARTS, SOLID_BUILD_ORDER),
    validPartIds: SOLID_BUILD_ORDER,
    distractorPartIds: [
      'liq-turbopump',
      'liq-lox-tank',
      'liq-fuel-tank',
      'hyb-valve-injector',
      'hyb-ox-tank',
    ],
  },
  hybrid: {
    rocketType: 'hybrid',
    title: 'סדנת הרכבה: רקטה היברידית',
    description:
      'הרכיבו רקטה היברידית המשלבת מיכל מחמצן נוזלי אחד בלבד, מכלול שסתום בקרת זרימה ותא בעירה עם דלק מוצק חלול.',
    slots: toSlots(HYBRID_PARTS, HYBRID_BUILD_ORDER),
    validPartIds: HYBRID_BUILD_ORDER,
    distractorPartIds: [
      'liq-turbopump',
      'liq-fuel-tank',
      'sol-casing-grain',
      'sol-igniter',
      'liq-legs',
    ],
  },
};

const SPECIFIC_REJECTION_REASONS: Record<string, string> = {
  'liquid:sol-casing-grain':
    'גרגיר דלק מוצק מעורבב אינו תואם לרקטת דלק נוזלי. במנוע נוזלי הדלק (RP-1) והמחמצן (LOX) מאוחסנים במיכלים נפרדים ומוזרמים לתא הבעירה דרך משאבת טורבו.',
  'liquid:sol-igniter':
    'מצת פירוטכני עליון מיועד להצתת ליבת דלק מוצק לאורך כל אורך המעטפת. ברקטת דלק נוזלי ההצתה מתבצעת ישירות בתא הבעירה התחתון עם פתיחת המזרקים.',
  'liquid:hyb-valve-injector':
    'מכלול שסתום המחמצן היחיד מיועד להזרקת מחמצן מעל גליל דלק מוצק היברידי. ברקטת דלק נוזלי נדרשת מערכת משאבת טורבו דו-ערוצית לשני נוזלים.',
  'liquid:hyb-combustion-grain':
    'תא בעירה המכיל דלק מוצק חלול שייך להנעה היברידית. ברקטת דלק נוזלי תא הבעירה חלול לחלוטין ושורף רסס דלק ומחמצן נוזליים בלבד.',
  'liquid:sol-nozzle':
    'נחיר הגרפיט הרחב והקצר מותאם לעגינה ישירה לבסיס מאיץ מוצק ללא קירור נוזלי. במנוע דלק נוזלי נדרש נחיר דה-לוואל עם קירור רגנרטיבי וטבעת היגוי Gimbal.',
  'solid:liq-turbopump':
    'ברקטת דלק מוצק אין צורך במשאבת טורבו או בצנרת הזנה, משום שהדלק והמחמצן יצוקים מראש יחד בתוך מעטפת הלחץ כגרגיר מוצק אחד.',
  'solid:liq-lox-tank':
    'מנוע דלק מוצק אינו משתמש בחמצן נוזלי קריוגני. המחמצן הכימי (כגון אמוניום פרכלורט) כבר מעורבב בצורה מוצקה בתוך גרגיר הדלק.',
  'solid:liq-fuel-tank':
    'אין מיכל דלק נוזלי ברקטת דלק מוצק — כל הדלק והמחמצן מאוחסנים במצב צבירה מוצק בתוך מעטפת הלחץ המרכזית.',
  'solid:hyb-valve-injector':
    'לא ניתן לשלב שסתום בקרת זרימה במנוע דלק מוצק, שכן אין זרימת מחמצן בין מיכלים ואי אפשר לווסת את קצב הבעירה לאחר ההצתה.',
  'solid:hyb-ox-tank':
    'ברקטת דלק מוצק אין מיכל מחמצן נפרד; המחמצן משולב כימית בתוך חומר ההדף המוצק במעטפת הלחץ.',
  'hybrid:liq-turbopump':
    'רקטה היברידית אינה זקוקה למשאבת טורבו דו-ערוצית מורכבת, משום שרק המחמצן זורם כנוזל בלחץ עצמי או הליום אל תא הבעירה שבו הדלק כבר קבוע כמוצק.',
  'hybrid:liq-fuel-tank':
    'ברקטה היברידית אין מיכל דלק נוזלי. הדלק מצוי במצב מוצק (כגון פאראפין או גומי HTPB) בתוך תא הבעירה התחתון, ורק המחמצן מאוחסן במיכל העליון.',
  'hybrid:sol-casing-grain':
    'מעטפת דלק מוצק מעורבב מכילה גם מחמצן בתוך הגרגיר ואינה מאפשרת כיבוי או ויסות. במנוע היברידי הגליל המוצק מכיל דלק בלבד, ללא מחמצן.',
  'hybrid:sol-igniter':
    'מצת פירוטכני מלא למאיץ מוצק אינו מתאים לתצורה היברידית, שבה תא הבעירה מוצת במקביל לפתיחת שסתום המחמצן המבוקר.',
  'hybrid:liq-legs':
    'רגלי נחיתה מתקפלות של משגר מסלולי כבד אינן תואמות לגיאומטריה ולמסת רקטת המחקר ההיברידית, המשתמשת בסנפירים משוכים לייצוב אווירודינמי.',
};

/**
 * Returns a precise, formal Hebrew aerospace engineering explanation
 * describing why an incompatible part cannot be installed on targetRocket.
 */
export function getBuilderRejectionReason(
  targetRocket: RocketPropulsionType,
  partId: string
): string {
  const key = `${targetRocket}:${partId}`;
  if (SPECIFIC_REJECTION_REASONS[key]) {
    return SPECIFIC_REJECTION_REASONS[key];
  }
  const targetName = ROCKET_TYPES[targetRocket].name;
  if (partId.startsWith('liq-')) {
    return `רכיב זה מתוכנן עבור מערכת דלק נוזלי ואינו תואם לתצורה המבנית ולמערכת ההנעה של ${targetName}.`;
  }
  if (partId.startsWith('sol-')) {
    return `רכיב זה מיועד למאיץ דלק מוצק ואינו מתאים למבנה או לאופן הבעירה של ${targetName}.`;
  }
  if (partId.startsWith('hyb-')) {
    return `רכיב זה מותאם לארכיטקטורה הדו-שלבית של רקטה היברידית ואינו תואם ל${targetName}.`;
  }
  return `רכיב זה אינו תואם לתצורה ההנדסית של ${targetName}.`;
}

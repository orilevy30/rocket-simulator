import { ROCKET_TYPES, type RocketPropulsionType } from '../data/rocketTypes';

export const G0 = 9.80665; // m/s^2 standard gravity
export const SEA_LEVEL_AIR_DENSITY = 1.225; // kg/m^3
export const ATMOSPHERE_SCALE_HEIGHT_M = 8500; // m
export const EARTH_RADIUS_M = 6371000; // m
export const FIXED_DT = 1 / 60; // seconds (60 Hz deterministic step)
export const IGNITION_DURATION_S = 0.6; // seconds hold-down thrust build-up

export type FailureReasonId =
  | 'low-twr'
  | 'no-fins-instability'
  | 'missing-nose-cone'
  | 'missing-critical-part'
  | 'unbalanced-cg'
  | 'excess-water'
  | 'low-pressure'
  | 'empty-water';

export type OutcomeCategory = 'crash' | 'spin' | 'ok';

export interface CrashReport {
  reasonId: FailureReasonId;
  headline: string;
  physicsExplanation: string;
  fixRecommendation: string;
  outcomeCategory: OutcomeCategory;
}

export interface SimulationParams {
  rocketType: RocketPropulsionType;
  /** Thrust throttle setting: 0.2 to 1.0 (defensively accepts 20..100 as well) */
  throttle: number;
  /** Additional payload mass in kilograms */
  payloadMassKg: number;
  /** Initial propellant fill percentage (10..100) */
  fuelPercent: number;
  /** Whether aerodynamic air drag is active during ascent */
  dragEnabled: boolean;
  /** Optional missing part IDs passed from Builder Lab failure-testing */
  missingParts?: string[];
  /** Whether stabilizing fins/legs are installed (defaults to true) */
  hasFins?: boolean;
  /** Whether aerodynamic nose cone/fairing is installed (defaults to true) */
  hasNoseCone?: boolean;
}

export type FlightPhase =
  | 'prelaunch'
  | 'ignition'
  | 'liftoff'
  | 'powered-ascent'
  | 'wobble'
  | 'tumbling'
  | 'meco'
  | 'apogee'
  | 'descent-parachute'
  | 'landed'
  | 'crashed';

export const FLIGHT_PHASE_LABELS: Record<FlightPhase, string> = {
  prelaunch: 'מוכן לשיגור',
  ignition: 'הצתה ובניית דחף',
  liftoff: 'המראה מן הכן',
  'powered-ascent': 'בעירה פעילה וטיפוס',
  wobble: 'אי-יציבות באוויר',
  tumbling: 'התהפכות ונפילה',
  meco: 'סיום דלק (MECO)',
  apogee: 'שיא גובה (Apogee)',
  'descent-parachute': 'ירידה במצנח',
  landed: 'נחיתה הושלמה',
  crashed: 'התרסקות',
};

export interface TelemetryPoint {
  time: number;
  altitude: number;
  velocity: number;
}

export interface SimulationState {
  time: number;
  altitude: number;
  velocity: number;
  acceleration: number;
  /** Proper felt acceleration in G (1.0 at rest on pad, 0.0 in vacuum freefall) */
  gForce: number;
  massKg: number;
  fuelMassKg: number;
  fuelPercent: number;
  /** Current engine thrust magnitude in Newtons (>= 0) */
  thrustN: number;
  /** Current gravitational weight magnitude in Newtons (>= 0) */
  weightN: number;
  /** Current aerodynamic drag magnitude in Newtons (>= 0, opposes velocity) */
  dragN: number;
  /** Signed vertical net force in Newtons (+ upward, - downward) */
  netForceN: number;
  /** Current dynamic pressure q = 0.5 * rho * v^2 in Pascals */
  dynamicPressurePa: number;
  /** Peak dynamic pressure recorded during flight in Pascals */
  maxQPa: number;
  maxAltitude: number;
  maxVelocity: number;
  phase: FlightPhase;
  isRunning: boolean;
  isPaused: boolean;
  /** True when throttle/mass yields TWR <= 1 at full ignition so rocket cannot lift off */
  insufficientThrust: boolean;
  deltaVRemaining: number;
  deltaVTotal: number;
  airDensity: number;
  /** Attitude angles (radians) for 3D wobble, tumbling & crash rendering */
  pitchRad: number;
  rollRad: number;
  yawRad: number;
  /** Lateral drift offsets (meters) during instability & crash */
  horizontalOffsetX: number;
  horizontalOffsetZ: number;
  /** Normalized aerodynamic instability level (0..1) */
  instabilityLevel: number;
  /** Current Thrust-to-Weight Ratio (thrustN / weightN) */
  twr: number;
  /** Simulation timestamp when crash impact occurred (or null) */
  crashImpactTime: number | null;
  /** Structured middle-school Hebrew failure report (or null) */
  crashReport: CrashReport | null;
  history: TelemetryPoint[];
}

const HISTORY_SAMPLE_INTERVAL_S = 0.25;
const MAX_HISTORY_POINTS = 400;
const TUMBLE_ANGLE_RAD = 0.96; // ~55 degrees

const FIN_PART_IDS: Record<RocketPropulsionType, string> = {
  liquid: 'liq-legs',
  solid: 'sol-fins',
  hybrid: 'hyb-fins',
};

const NOSE_PART_IDS: Record<RocketPropulsionType, string> = {
  liquid: 'liq-fairing',
  solid: 'sol-nose-cone',
  hybrid: 'hyb-nose-cone',
};

const PROPULSION_CRITICAL_IDS = new Set([
  'liq-nozzle',
  'liq-turbopump',
  'liq-lox-tank',
  'liq-fuel-tank',
  'sol-nozzle',
  'sol-casing-grain',
  'sol-igniter',
  'hyb-nozzle',
  'hyb-combustion-grain',
  'hyb-valve-injector',
  'hyb-ox-tank',
]);

const GUIDANCE_CRITICAL_IDS = new Set([
  'liq-avionics',
  'liq-interstage',
  'liq-upper-stage',
  'sol-avionics',
  'hyb-avionics',
]);

function normalizeThrottle(rawThrottle: number, throttleable: boolean): number {
  if (!throttleable) return 1.0;
  const fraction = rawThrottle > 1.001 ? rawThrottle / 100 : rawThrottle;
  return Math.max(0.2, Math.min(1.0, fraction));
}

function normalizeFuelFraction(fuelPercent: number): number {
  const clamped = Math.max(0, Math.min(100, fuelPercent));
  return clamped / 100;
}

export function computeAirDensity(altitudeM: number): number {
  const h = Math.max(0, altitudeM);
  return SEA_LEVEL_AIR_DENSITY * Math.exp(-h / ATMOSPHERE_SCALE_HEIGHT_M);
}

export function computeGravity(altitudeM: number): number {
  const h = Math.max(0, altitudeM);
  const ratio = EARTH_RADIUS_M / (EARTH_RADIUS_M + h);
  return G0 * ratio * ratio;
}

/**
 * Tsiolkovsky Rocket Equation:
 *   deltaV = Isp * g0 * ln(m0 / mf)
 */
export function computeTsiolkovskyDeltaV(
  ispSeconds: number,
  initialMassKg: number,
  finalMassKg: number
): number {
  if (ispSeconds <= 0 || finalMassKg <= 0 || initialMassKg <= finalMassKg) {
    return 0;
  }
  return ispSeconds * G0 * Math.log(initialMassKg / finalMassKg);
}

interface FailureDiagnosis {
  missingPropulsionIds: string[];
  missingGuidanceIds: string[];
  noFins: boolean;
  noNoseCone: boolean;
}

function inspectRocketFailureConfig(params: SimulationParams): FailureDiagnosis {
  const missingSet = new Set(params.missingParts ?? []);
  const finId = FIN_PART_IDS[params.rocketType];
  const noseId = NOSE_PART_IDS[params.rocketType];

  const missingPropulsionIds: string[] = [];
  const missingGuidanceIds: string[] = [];
  for (const id of missingSet) {
    if (PROPULSION_CRITICAL_IDS.has(id)) missingPropulsionIds.push(id);
    else if (GUIDANCE_CRITICAL_IDS.has(id)) missingGuidanceIds.push(id);
  }

  return {
    missingPropulsionIds,
    missingGuidanceIds,
    noFins: params.hasFins === false || missingSet.has(finId),
    noNoseCone: params.hasNoseCone === false || missingSet.has(noseId),
  };
}

function buildSpaceCrashReport(
  reasonId: FailureReasonId,
  params: SimulationParams,
  missingIds: string[] = []
): CrashReport {
  const config = ROCKET_TYPES[params.rocketType];

  if (reasonId === 'missing-critical-part') {
    const names = missingIds
      .map((id) => config.partsById[id]?.name)
      .filter(Boolean)
      .slice(0, 2);
    const missingLabel =
      names.length > 0 ? names.join(' ו-') : 'רכיב מערכת חיוני';
    const isPropulsion = missingIds.some((id) => PROPULSION_CRITICAL_IDS.has(id));

    return {
      reasonId: 'missing-critical-part',
      headline: `השיגור נכשל מפני שחסר ברקטה חלק חיוני: ${missingLabel}.`,
      physicsExplanation: isPropulsion
        ? 'ללא מערכת הנעה שלמה (מיכלים, תא בעירה ונחיר) הרקטה אינה יכולה ליצור דחף יציב שיגבר על כוח המשיכה. הגזים בורחים ללא כיוון והרקטה נופלת חזרה אל כן השיגור.'
        : 'ללא מערכת הניווט והמבנה השלם הרקטה אינה יכולה לשמור על מסלול ישר. כוחות האוויר והתאוצה גורמים לה לאבד איזון ולהתהפך.',
      fixRecommendation: `התקן את החלק החסר (${missingLabel}) או לחץ על "התקן את כל החלקים" ונסה לשגר שוב.`,
      outcomeCategory: 'crash',
    };
  }

  if (reasonId === 'low-twr') {
    return {
      reasonId: 'low-twr',
      headline: 'היחס בין הדחף למשקל היה נמוך מ-\u200E1, ולכן הרקטה לא הצליחה להמריא.',
      physicsExplanation:
        'כוח המשיכה שמשך את הרקטה כלפי מטה היה גדול יותר מכוח הדחף שדחף אותה כלפי מעלה. כדי להתרומם ולהאיץ למעלה, כוח הדחף חייב להיות גדול יותר ממשקל הרקטה.',
      fixRecommendation:
        'הקטן את מסת המטען הייעודי, הגדל את כוח הדחף במצערת, או ודא שיש מספיק דלק לשיגור.',
      outcomeCategory: 'crash',
    };
  }

  if (reasonId === 'no-fins-instability') {
    return {
      reasonId: 'no-fins-instability',
      headline: 'הרקטה איבדה יציבות אווירודינמית, הסתחררה באוויר והתרסקה.',
      physicsExplanation:
        'ללא סנפירי ייצוב בתחתית, מרכז הלחץ של האוויר עבר קדימה לפני מרכז הכובד של הרקטה. במצב כזה כל משב אוויר קל דוחף את החרטום הצידה ומגלגל את הרקטה במקום ליישר אותה.',
      fixRecommendation:
        'הפעל את סנפירי הייצוב בתחתית הרקטה כדי להחזיר את מרכז הלחץ לאחור ולשמור על טיסה ישרה.',
      outcomeCategory: 'spin',
    };
  }

  return {
    reasonId: 'missing-nose-cone',
    headline: 'ללא חרטום אווירודינמי, התנגדות האוויר העצומה ערערה את הרקטה וגרמה להתרסקות.',
    physicsExplanation:
      'הקצה הקדמי השטוח יצר התנגדות אוויר (גרר) גדולה פי שלושה ומערבולות חזקות בראש הרקטה. כוחות האוויר הלא-מאוזנים היטו את הרקטה הצידה עד שהתהפכה ונפלה.',
    fixRecommendation:
      'הפעל את החרטום האווירודינמי בראש הרקטה כדי לחתוך את האוויר בצורה חלקה ולהקטין את הגרר.',
    outcomeCategory: 'crash',
  };
}

export function createInitialSimulationState(
  params: SimulationParams
): SimulationState {
  const config = ROCKET_TYPES[params.rocketType];
  const physics = config.physics;
  const fuelFraction = normalizeFuelFraction(params.fuelPercent);
  const initialFuelMass = physics.propellantMassKg * fuelFraction;
  const finalDryMass = physics.dryMassKg + Math.max(0, params.payloadMassKg);
  const initialMass = finalDryMass + initialFuelMass;
  const weightN = initialMass * G0;
  const deltaVTotal = computeTsiolkovskyDeltaV(
    physics.ispSeconds,
    initialMass,
    finalDryMass
  );
  const effectiveThrottle = normalizeThrottle(
    params.throttle,
    physics.throttleable
  );
  const maxAvailableThrust =
    initialFuelMass > 0 ? physics.maxThrustN * effectiveThrottle : 0;
  const potentialTwr = weightN > 0 ? maxAvailableThrust / weightN : 0;

  return {
    time: 0,
    altitude: 0,
    velocity: 0,
    acceleration: 0,
    gForce: 1.0,
    massKg: initialMass,
    fuelMassKg: initialFuelMass,
    fuelPercent: Number((fuelFraction * 100).toFixed(2)),
    thrustN: 0,
    weightN,
    dragN: 0,
    netForceN: 0,
    dynamicPressurePa: 0,
    maxQPa: 0,
    maxAltitude: 0,
    maxVelocity: 0,
    phase: 'prelaunch',
    isRunning: false,
    isPaused: false,
    insufficientThrust: maxAvailableThrust <= weightN,
    deltaVRemaining: deltaVTotal,
    deltaVTotal,
    airDensity: SEA_LEVEL_AIR_DENSITY,
    pitchRad: 0,
    rollRad: 0,
    yawRad: 0,
    horizontalOffsetX: 0,
    horizontalOffsetZ: 0,
    instabilityLevel: 0,
    twr: Number(potentialTwr.toFixed(2)),
    crashImpactTime: null,
    crashReport: null,
    history: [{ time: 0, altitude: 0, velocity: 0 }],
  };
}

/**
 * Pure deterministic single physics step with realistic failure, wobble, tumbling & crash states.
 */
export function stepSimulation(
  state: SimulationState,
  params: SimulationParams,
  dt: number = FIXED_DT
): SimulationState {
  if (
    !state.isRunning ||
    state.isPaused ||
    state.phase === 'landed' ||
    state.phase === 'crashed' ||
    dt <= 0
  ) {
    return state;
  }

  const config = ROCKET_TYPES[params.rocketType];
  const physics = config.physics;
  const finalDryMass = physics.dryMassKg + Math.max(0, params.payloadMassKg);
  const effectiveThrottle = normalizeThrottle(
    params.throttle,
    physics.throttleable
  );
  const exhaustVelocity = physics.ispSeconds * G0;
  const nextTime = state.time + dt;
  const diag = inspectRocketFailureConfig(params);

  let phase: FlightPhase =
    state.phase === 'prelaunch' ? 'ignition' : state.phase;
  let fuelMassKg = state.fuelMassKg;
  let altitude = state.altitude;
  let velocity = state.velocity;
  let pitchRad = state.pitchRad;
  let rollRad = state.rollRad;
  let yawRad = state.yawRad;
  let horizontalOffsetX = state.horizontalOffsetX;
  let horizontalOffsetZ = state.horizontalOffsetZ;
  let instabilityLevel = state.instabilityLevel;
  let crashImpactTime = state.crashImpactTime;
  let crashReport = state.crashReport;

  const g = computeGravity(altitude);
  const airDensity = computeAirDensity(altitude);
  const currentMassBeforeBurn = finalDryMass + fuelMassKg;
  const currentWeight = currentMassBeforeBurn * g;

  // Check severe propulsion failure (missing engine/tank/nozzle/igniter/valve)
  const hasMissingPropulsion = diag.missingPropulsionIds.length > 0;
  const hasMissingGuidance = diag.missingGuidanceIds.length > 0;
  const hasAeroInstability = diag.noFins || diag.noNoseCone || hasMissingGuidance;

  // 1. Compute thrust and propellant consumption
  let thrustN = 0;
  let insufficientThrust = false;

  if (phase === 'ignition') {
    if (fuelMassKg > 0) {
      const ramp = Math.min(1, 0.15 + 0.85 * (nextTime / IGNITION_DURATION_S));
      const propPenalty = hasMissingPropulsion ? 0.32 : 1.0;
      thrustN = physics.maxThrustN * effectiveThrottle * ramp * propPenalty;
      const burnRate = (thrustN / exhaustVelocity) * 0.35;
      fuelMassKg = Math.max(0, fuelMassKg - burnRate * dt);
    }
  } else if (
    phase === 'liftoff' ||
    phase === 'powered-ascent' ||
    phase === 'wobble'
  ) {
    if (fuelMassKg > 0) {
      const propPenalty = hasMissingPropulsion ? 0.25 : 1.0;
      thrustN = physics.maxThrustN * effectiveThrottle * propPenalty;
      const burnRate = thrustN / exhaustVelocity;
      const burned = burnRate * dt;
      if (burned >= fuelMassKg) {
        thrustN *= fuelMassKg / burned;
        fuelMassKg = 0;
      } else {
        fuelMassKg -= burned;
      }
    }
  } else if (phase === 'tumbling') {
    // Engine sputters briefly then cuts out during uncontrolled tumble
    if (fuelMassKg > 0 && instabilityLevel < 0.92) {
      thrustN = physics.maxThrustN * effectiveThrottle * 0.18;
      fuelMassKg = Math.max(0, fuelMassKg - (thrustN / exhaustVelocity) * dt);
    } else {
      thrustN = 0;
    }
  }

  const massKg = finalDryMass + fuelMassKg;
  const weightN = massKg * g;
  const twr = weightN > 0 ? thrustN / weightN : 0;

  // 2. Dynamic pressure and aerodynamic drag
  const dynamicPressurePa = 0.5 * airDensity * velocity * velocity;
  const noseDragMultiplier = diag.noNoseCone ? 3.2 : 1.0;
  let dragN = 0;
  if (phase === 'descent-parachute') {
    const chuteCdA = finalDryMass * 0.085;
    dragN = dynamicPressurePa * chuteCdA;
  } else if (params.dragEnabled || diag.noNoseCone) {
    dragN =
      dynamicPressurePa *
      physics.dragCoefficient *
      noseDragMultiplier *
      physics.dragAreaM2;
  }

  let netForceN = 0;
  let acceleration = 0;
  let gForce = 1.0;

  // 3. Handle Ignition hold-down & pad failure (Missing propulsion or TWR <= 1)
  if (phase === 'ignition') {
    if (nextTime >= IGNITION_DURATION_S) {
      if (hasMissingPropulsion) {
        // Sputters weakly, tips on the pad and crashes cleanly within ~2.2s
        insufficientThrust = true;
        instabilityLevel = Math.min(1, (nextTime - IGNITION_DURATION_S) / 1.4);
        pitchRad = instabilityLevel * 0.45;
        rollRad = Math.sin(nextTime * 14) * 0.12;
        altitude = Math.max(0, Math.sin(instabilityLevel * Math.PI) * 3.5);
        horizontalOffsetX = instabilityLevel * 2.2;
        if (nextTime >= IGNITION_DURATION_S + 1.5) {
          altitude = 0;
          velocity = 0;
          acceleration = 0;
          thrustN = 0;
          pitchRad = 1.35;
          phase = 'crashed';
          crashImpactTime = nextTime;
          crashReport = buildSpaceCrashReport(
            'missing-critical-part',
            params,
            diag.missingPropulsionIds
          );
        }
      } else if (thrustN > currentWeight && fuelMassKg > 0) {
        phase = 'liftoff';
      } else {
        // Low TWR (< 1): strains, lifts barely a few meters or stalls and drops onto pad
        insufficientThrust = true;
        const stallElapsed = nextTime - IGNITION_DURATION_S;
        const stallDuration = 1.9;
        const u = Math.min(1, stallElapsed / stallDuration);
        // Weak puff hop of up to ~5m if TWR is close to 1, then drops heavily
        const hopHeight = Math.max(1.5, Math.min(6.5, twr * 6.0));
        altitude = Math.max(0, Math.sin(u * Math.PI) * hopHeight);
        velocity = (Math.cos(u * Math.PI) * Math.PI * hopHeight) / stallDuration;
        pitchRad = u * 0.38;
        rollRad = Math.sin(nextTime * 10) * 0.08;
        horizontalOffsetX = u * 1.6;
        instabilityLevel = u * 0.6;
        if (stallElapsed >= stallDuration) {
          altitude = 0;
          velocity = 0;
          acceleration = 0;
          thrustN = 0;
          pitchRad = 1.32;
          phase = 'crashed';
          crashImpactTime = nextTime;
          crashReport = buildSpaceCrashReport('low-twr', params);
        }
      }
    } else {
      netForceN = Math.max(0, thrustN - weightN);
      acceleration = 0;
      gForce = 1.0;
    }
  }

  // 4. Airborne flight dynamics (normal + wobble/tumbling instability)
  if (phase !== 'ignition' && phase !== 'crashed') {
    // Escalate aerodynamic instability when fins, nose cone, or guidance are missing
    if (hasAeroInstability && (phase === 'liftoff' || phase === 'powered-ascent' || phase === 'wobble' || phase === 'tumbling')) {
      if ((phase === 'liftoff' || phase === 'powered-ascent') && (altitude > 6 || nextTime > 1.35)) {
        phase = 'wobble';
      }
      if (phase === 'wobble') {
        const rate = diag.noFins ? 0.42 : hasMissingGuidance ? 0.38 : 0.34;
        instabilityLevel = Math.min(1, instabilityLevel + dt * rate);
        // Growing aerodynamic divergence oscillation + progressive tilt
        pitchRad += dt * (0.28 + instabilityLevel * 0.85) + Math.sin(nextTime * 9.5) * dt * 0.35;
        rollRad += dt * (0.65 + instabilityLevel * 1.4);
        yawRad = Math.sin(nextTime * 6.2) * instabilityLevel * 0.45;
        if (Math.abs(pitchRad) >= TUMBLE_ANGLE_RAD) {
          phase = 'tumbling';
        }
      } else if (phase === 'tumbling') {
        instabilityLevel = Math.min(1, instabilityLevel + dt * 0.25);
        pitchRad += dt * 1.85;
        rollRad += dt * 2.4;
        yawRad += dt * 0.9;
      }
    }

    const verticalThrust = thrustN * Math.cos(Math.min(Math.PI, Math.abs(pitchRad)));
    const lateralThrust = thrustN * Math.sin(Math.min(Math.PI, Math.abs(pitchRad)));

    const signedDrag = velocity >= 0 ? -dragN : dragN;
    // Extra downward drag/gravity pull during uncontrolled tumble so crash resolves cleanly
    const tumbleGravityBoost = phase === 'tumbling' ? weightN * 0.65 : 0;
    netForceN = verticalThrust - weightN - tumbleGravityBoost + signedDrag;
    acceleration = netForceN / massKg;
    gForce = Math.max(0, (acceleration + g) / G0);

    velocity = velocity + acceleration * dt;
    altitude = altitude + velocity * dt;

    if (phase === 'wobble' || phase === 'tumbling') {
      const lateralSpeed = Math.max(4, (lateralThrust / massKg) * 0.8 + instabilityLevel * 14);
      horizontalOffsetX += lateralSpeed * dt;
      horizontalOffsetZ += Math.sin(nextTime * 2.5) * instabilityLevel * 3.5 * dt;
    }

    if (altitude < 0 && velocity >= 0 && phase !== 'tumbling') {
      altitude = 0;
    }

    // 5. Phase transitions
    if (phase === 'liftoff' && altitude >= 60 && !hasAeroInstability) {
      phase = 'powered-ascent';
    }
    if (
      (phase === 'liftoff' || phase === 'powered-ascent') &&
      fuelMassKg <= 0
    ) {
      phase = 'meco';
    }
    if (phase === 'meco' && velocity <= 2.0 && velocity >= -5.0 && altitude > 10) {
      phase = 'apogee';
    }
    if (
      (phase === 'meco' || phase === 'apogee') &&
      altitude > 0 &&
      velocity < -5.0
    ) {
      phase = 'descent-parachute';
    }

    // Ground contact check
    if (altitude <= 0 && nextTime > IGNITION_DURATION_S + 0.35) {
      altitude = 0;
      velocity = 0;
      acceleration = 0;
      netForceN = 0;
      dragN = 0;
      thrustN = 0;
      gForce = 1.0;

      if (phase === 'wobble' || phase === 'tumbling' || hasAeroInstability) {
        phase = 'crashed';
        pitchRad = 1.36; // ~78 deg tipped on ground
        crashImpactTime = nextTime;
        if (hasMissingGuidance) {
          crashReport = buildSpaceCrashReport(
            'missing-critical-part',
            params,
            diag.missingGuidanceIds
          );
        } else if (diag.noFins) {
          crashReport = buildSpaceCrashReport('no-fins-instability', params);
        } else {
          crashReport = buildSpaceCrashReport('missing-nose-cone', params);
        }
      } else {
        phase = 'landed';
      }
    }
  }

  const maxQPa = Math.max(state.maxQPa, dynamicPressurePa);
  const maxAltitude = Math.max(state.maxAltitude, altitude);
  const maxVelocity = Math.max(state.maxVelocity, velocity);
  const fuelPercent =
    physics.propellantMassKg > 0
      ? Number(((fuelMassKg / physics.propellantMassKg) * 100).toFixed(2))
      : 0;
  const deltaVRemaining = computeTsiolkovskyDeltaV(
    physics.ispSeconds,
    massKg,
    finalDryMass
  );

  // Sample telemetry history cleanly
  let history = state.history;
  const lastSample = history[history.length - 1];
  const shouldRecord =
    !lastSample ||
    nextTime - lastSample.time >= HISTORY_SAMPLE_INTERVAL_S ||
    phase === 'landed' ||
    phase === 'crashed';

  if (shouldRecord) {
    const nextPoint: TelemetryPoint = {
      time: Number(nextTime.toFixed(2)),
      altitude: Number(altitude.toFixed(1)),
      velocity: Number(velocity.toFixed(1)),
    };
    if (history.length >= MAX_HISTORY_POINTS) {
      history = [...history.slice(1), nextPoint];
    } else {
      history = [...history, nextPoint];
    }
  }

  return {
    time: nextTime,
    altitude,
    velocity,
    acceleration,
    gForce,
    massKg,
    fuelMassKg,
    fuelPercent,
    thrustN,
    weightN,
    dragN,
    netForceN,
    dynamicPressurePa,
    maxQPa,
    maxAltitude,
    maxVelocity,
    phase,
    isRunning: phase !== 'landed' && phase !== 'crashed',
    isPaused: false,
    insufficientThrust,
    deltaVRemaining,
    deltaVTotal: state.deltaVTotal,
    airDensity,
    pitchRad,
    rollRad,
    yawRad,
    horizontalOffsetX,
    horizontalOffsetZ,
    instabilityLevel,
    twr: Number(twr.toFixed(2)),
    crashImpactTime,
    crashReport,
    history,
  };
}

// ============================================================================
// CLASSROOM 1.5L WATER ROCKET PHYSICS ENGINE
// ============================================================================

export interface WaterRocketParams {
  /** Initial water volume percentage (0..80) */
  waterPercent: number;
  /** Air pressure in PSI (20..90) */
  pressurePsi: number;
  /** Number of stabilizing fins mounted on bottle collar */
  finCount: 0 | 2 | 3 | 4;
  /** Whether small clay ballast weight is placed in nose cone tip */
  hasNoseWeight: boolean;
}

export type WaterRocketPhase =
  | 'prelaunch'
  | 'water-thrust'
  | 'air-burst'
  | 'coast'
  | 'wobble'
  | 'tumbling'
  | 'descent'
  | 'landed'
  | 'crashed';

export const WATER_PHASE_LABELS: Record<WaterRocketPhase, string> = {
  prelaunch: 'מוכן לשיגור בחצר',
  'water-thrust': 'דחף סילון מים',
  'air-burst': 'פליטת אוויר דחוס',
  coast: 'טיפוס בתנופה',
  wobble: 'אי-יציבות באוויר',
  tumbling: 'סחרור והתהפכות',
  descent: 'ירידה מבוקרת',
  landed: 'נחיתה תקינה',
  crashed: 'התרסקות',
};

export type WaterRocketOutcome = 'ok' | 'spin' | 'crash';

export const WATER_OUTCOME_LABELS: Record<WaterRocketOutcome, string> = {
  ok: 'טיסה תקינה',
  spin: 'סחרור',
  crash: 'התרסקות',
};

export interface WaterRocketSimState {
  time: number;
  altitude: number;
  velocity: number;
  acceleration: number;
  waterRemainingPercent: number;
  pressurePsi: number;
  thrustN: number;
  weightN: number;
  dragN: number;
  pitchRad: number;
  rollRad: number;
  horizontalX: number;
  horizontalZ: number;
  maxAltitude: number;
  phase: WaterRocketPhase;
  isRunning: boolean;
  crashImpactTime: number | null;
  crashReport: CrashReport | null;
  outcome: WaterRocketOutcome;
  outcomeLabel: string;
}

const BOTTLE_VOLUME_L = 1.5;
const PSI_TO_PA = 6894.757;
const ATM_PA = 101325;
const WATER_DENSITY = 1000; // kg/m^3
const WATER_NOZZLE_AREA_M2 = Math.PI * 0.0105 * 0.0105; // 21mm soda neck
const WATER_DISCHARGE_COEFF = 0.36; // yields realistic ~0.45-0.85s visible water jet
const WATER_DRAG_AREA = 0.0068; // ~9.3cm bottle diameter cross section

function computeWaterRocketDryMass(params: WaterRocketParams): number {
  const bottleAndConeKg = 0.14;
  const noseWeightKg = params.hasNoseWeight ? 0.05 : 0;
  const finsKg = params.finCount * 0.008;
  return bottleAndConeKg + noseWeightKg + finsKg;
}

function buildWaterCrashReport(
  reasonId: FailureReasonId,
  params: WaterRocketParams
): CrashReport {
  if (reasonId === 'excess-water') {
    return {
      reasonId: 'excess-water',
      headline: 'הבקבוק היה מלא מדי במים (\u200E' + Math.round(params.waterPercent) + '%), ולכן הוא היה כבד מדי ונותר מעט מדי אוויר דחוס.',
      physicsExplanation:
        'כאשר מעל \u200E65% מהבקבוק מלא במים, כוח המשיכה גדול מאוד ונפח האוויר הדחוס קטן מדי. הלחץ נופל כמעט מיד, הדחף נגמר מהר והרקטה נופלת חזרה לקרקע.',
      fixRecommendation: 'כוון את כמות המים ל-\u200E35% כדי לשמור על איזון בין מסת המים לנפח האוויר הדחוס.',
      outcomeCategory: 'crash',
    };
  }
  if (reasonId === 'empty-water') {
    return {
      reasonId: 'empty-water',
      headline: 'לא היו מספיק מים בבקבוק (\u200E' + Math.round(params.waterPercent) + '%) כדי לייצר דחף משמעותי.',
      physicsExplanation:
        'האוויר קל פי \u200E800 ממים. לפי החוק השלישי של ניוטון, זריקת אוויר כמעט ללא מים יוצרת כוח תגובה חלש מאוד שאינו מצליח להרים את הבקבוק לגובה.',
      fixRecommendation: 'מלא את הבקבוק במים לרמה של \u200E30%\u200E–\u200E40% (מומלץ \u200E35%) ושגר שוב.',
      outcomeCategory: 'crash',
    };
  }
  if (reasonId === 'low-pressure') {
    return {
      reasonId: 'low-pressure',
      headline: 'לחץ האוויר (\u200E' + Math.round(params.pressurePsi) + ' PSI) היה נמוך מדי להמראה תקינה.',
      physicsExplanation:
        'האוויר הדחוס הוא מאגר האנרגיה שדוחף את המים החוצה. בלחץ נמוך מ-\u200E30 PSI הדחף חלש מדי מול משקל הבקבוק והמים, והרקטה צונחת כמעט מיד.',
      fixRecommendation: 'הגדל את לחץ האוויר במשאבה לטווח של \u200E60\u200E–\u200E80 PSI ונסה שוב.',
      outcomeCategory: 'crash',
    };
  }
  if (params.finCount <= 2 && !params.hasNoseWeight) {
    return {
      reasonId: 'no-fins-instability',
      headline: 'הרקטה נכנסה לסחרור והתרסקה בגלל חוסר סנפירים וחוסר משקולת בחרטום.',
      physicsExplanation:
        'בלי \u200E3\u200E–\u200E4 סנפירים ובלי משקולת בחרטום, מרכז הכובד נמצא מאחורי מרכז הלחץ של האוויר. כל משב רוח הופך את הבקבוק באוויר וגורם לו להתרסק הצידה.',
      fixRecommendation: 'בחר \u200E3 או \u200E4 סנפירים והפעל את תוספת המשקולת הקטנה בחרטום כדי לשמור על טיסה ישרה.',
      outcomeCategory: 'spin',
    };
  }
  if (params.finCount <= 2) {
    return {
      reasonId: 'no-fins-instability',
      headline: 'מספר הסנפירים (\u200E' + params.finCount + ') לא הספיק לייצוב, והרקטה נכנסה לסחרור.',
      physicsExplanation:
        'סנפירים מועטים אינם מצליחים להחזיק את מרכז הלחץ מאחורי מרכז הכובד מכל כיווני הרוח. לכן הבקבוק נוטה הצידה, מסתחרר ומתרסק.',
      fixRecommendation: 'התקן \u200E3 או \u200E4 סנפירים סימטריים בתחתית הבקבוק ושגר שוב.',
      outcomeCategory: 'spin',
    };
  }
  return {
    reasonId: 'unbalanced-cg',
    headline: 'ללא משקולת קטנה בחרטום, מרכז הכובד זז אחורה והרקטה נכנסה לסחרור.',
    physicsExplanation:
      'ברגע שהמים נפלטים מהבקבוק, החלק הקדמי הופך קל מדי ומרכז הכובד אינו נמצא מספיק קדימה לפני מרכז הלחץ. התוצאה היא נטייה חריפה, סחרור ונפילה.',
    fixRecommendation: 'הפעל את האפשרות "תוספת משקולת קטנה בחרטום" כדי למשוך את מרכז הכובד קדימה.',
    outcomeCategory: 'spin',
  };
}

export function createInitialWaterRocketState(
  params: WaterRocketParams
): WaterRocketSimState {
  const waterPct = Math.max(0, Math.min(80, params.waterPercent));
  const dryMass = computeWaterRocketDryMass(params);
  const waterMass = BOTTLE_VOLUME_L * (waterPct / 100);
  const weightN = (dryMass + waterMass) * G0;

  return {
    time: 0,
    altitude: 0,
    velocity: 0,
    acceleration: 0,
    waterRemainingPercent: waterPct,
    pressurePsi: params.pressurePsi,
    thrustN: 0,
    weightN,
    dragN: 0,
    pitchRad: 0,
    rollRad: 0,
    horizontalX: 0,
    horizontalZ: 0,
    maxAltitude: 0,
    phase: 'prelaunch',
    isRunning: false,
    crashImpactTime: null,
    crashReport: null,
    outcome: 'ok',
    outcomeLabel: WATER_OUTCOME_LABELS.ok,
  };
}

/**
 * Pure deterministic 60Hz physics step for the 1.5L DIY Classroom Water Rocket.
 */
export function stepWaterRocket(
  state: WaterRocketSimState,
  params: WaterRocketParams,
  dt: number = FIXED_DT
): WaterRocketSimState {
  if (
    !state.isRunning ||
    state.phase === 'landed' ||
    state.phase === 'crashed' ||
    dt <= 0
  ) {
    return state;
  }

  const nextTime = state.time + dt;
  const initialWaterPct = Math.max(0, Math.min(80, params.waterPercent));
  const dryMass = computeWaterRocketDryMass(params);
  const isUnstable = params.finCount <= 2 || !params.hasNoseWeight;
  const isExcessWater = initialWaterPct > 65;
  const isEmptyWater = initialWaterPct < 10;
  const isLowPressure = params.pressurePsi < 30;

  let phase: WaterRocketPhase =
    state.phase === 'prelaunch'
      ? initialWaterPct > 0
        ? 'water-thrust'
        : 'air-burst'
      : state.phase;

  let waterRemainingPercent = state.waterRemainingPercent;
  let pressurePsi = state.pressurePsi;
  let altitude = state.altitude;
  let velocity = state.velocity;
  let pitchRad = state.pitchRad;
  let rollRad = state.rollRad;
  let horizontalX = state.horizontalX;
  let horizontalZ = state.horizontalZ;
  let crashImpactTime = state.crashImpactTime;
  let crashReport = state.crashReport;
  let outcome = state.outcome;

  // Polytropic pressure based on expanded air volume
  const initialAirFraction = Math.max(0.12, 1 - initialWaterPct / 100);
  const currentAirFraction = Math.max(0.12, 1 - waterRemainingPercent / 100);
  const initialAbsPa = ATM_PA + params.pressurePsi * PSI_TO_PA;
  const gamma = 1.25;

  let thrustN = 0;

  if (phase === 'water-thrust') {
    const currentAbsPa =
      initialAbsPa * Math.pow(initialAirFraction / currentAirFraction, gamma);
    const currentGaugePa = Math.max(0, currentAbsPa - ATM_PA);
    pressurePsi = currentGaugePa / PSI_TO_PA;

    if (waterRemainingPercent > 0.15 && currentGaugePa > 3500) {
      const exhaustVel = Math.sqrt((2 * currentGaugePa) / WATER_DENSITY);
      const massFlowKgS =
        WATER_DISCHARGE_COEFF * WATER_DENSITY * WATER_NOZZLE_AREA_M2 * exhaustVel;
      const waterLostL = massFlowKgS * dt; // 1 kg = 1 L
      const pctLost = (waterLostL / BOTTLE_VOLUME_L) * 100;

      // Scale thrust cleanly for realistic 35-68m classroom apex at optimal 30-40% water (55-90 PSI)
      const excessPenalty = isExcessWater ? 0.48 : 1.0;
      const lowPressurePenalty = isLowPressure ? 0.38 : 1.0;
      thrustN =
        massFlowKgS * exhaustVel * 1.14 * excessPenalty * lowPressurePenalty;

      waterRemainingPercent = Math.max(0, waterRemainingPercent - pctLost);
    } else {
      waterRemainingPercent = Math.max(0, waterRemainingPercent);
      phase = 'air-burst';
    }
  } else if (phase === 'air-burst') {
    // Brief compressed-air puff (~0.22s)
    const decayRate = isEmptyWater ? 9.5 : 8.0;
    pressurePsi = Math.max(0, pressurePsi * Math.exp(-decayRate * dt));
    const airFactor = isEmptyWater ? 0.12 : 0.24;
    thrustN =
      pressurePsi * PSI_TO_PA * WATER_NOZZLE_AREA_M2 * airFactor;
    if (pressurePsi < 2.2) {
      pressurePsi = 0;
      thrustN = 0;
      phase = isUnstable ? 'wobble' : 'coast';
    }
  } else {
    pressurePsi = Math.max(0, pressurePsi * Math.exp(-6 * dt));
    thrustN = 0;
  }

  const waterMassKg = (waterRemainingPercent / 100) * BOTTLE_VOLUME_L;
  const totalMassKg = dryMass + waterMassKg;
  const weightN = totalMassKg * G0;

  // Aerodynamic drag (tuned so optimal 35% @ 70 PSI reaches ~50m, 90 PSI ~65m)
  const cd = params.finCount >= 3 ? 0.42 : 0.56;
  const dragMagnitude =
    0.5 * SEA_LEVEL_AIR_DENSITY * velocity * velocity * cd * WATER_DRAG_AREA;
  // Soften descent slightly when stable so landing feels natural
  const descentDragBoost =
    phase === 'descent' && !isUnstable && !isExcessWater && !isLowPressure && !isEmptyWater
      ? 2.2
      : 1.0;
  const dragN = dragMagnitude * descentDragBoost;

  // Instability wobble / tumble progression when finCount <= 2 or !hasNoseWeight
  if (isUnstable && nextTime > 0.08 && (phase === 'water-thrust' || phase === 'air-burst' || phase === 'coast' || phase === 'wobble' || phase === 'tumbling')) {
    if (phase === 'coast' || (phase === 'water-thrust' && altitude > 1.2)) {
      phase = 'wobble';
    }
    if (phase === 'wobble' || phase === 'water-thrust' || phase === 'air-burst') {
      const severity =
        (params.finCount === 0 ? 1.85 : params.finCount <= 2 ? 1.4 : 1.0) +
        (params.hasNoseWeight ? 0 : 0.95);
      pitchRad += dt * (1.25 * severity) + Math.sin(nextTime * 15) * dt * 0.55;
      rollRad += dt * (2.6 * severity);
      if (Math.abs(pitchRad) >= TUMBLE_ANGLE_RAD) {
        phase = 'tumbling';
        outcome = 'spin';
      }
    } else if (phase === 'tumbling') {
      pitchRad += dt * 3.8;
      rollRad += dt * 5.0;
      outcome = 'spin';
    }
  } else if (isExcessWater || isLowPressure || isEmptyWater) {
    // Mild nose tilt during weak/failed hop
    if (nextTime > 0.45 && altitude > 0.2) {
      pitchRad = Math.min(0.65, pitchRad + dt * 0.55);
    }
  }

  const verticalThrust = thrustN * Math.cos(Math.min(Math.PI, Math.abs(pitchRad)));
  const signedDrag = velocity >= 0 ? -dragN : dragN;
  const tumbleDragPenalty =
    phase === 'tumbling' && velocity > 0 ? dragN * 2.8 + weightN * 0.45 : 0;
  const netForceN = verticalThrust - weightN - tumbleDragPenalty + signedDrag;
  let acceleration = netForceN / totalMassKg;

  // On launch pad when pressure is too low to overcome weight
  if (altitude <= 0 && nextTime < 0.85 && verticalThrust < weightN && velocity <= 0) {
    if (nextTime > 0.55 && (isLowPressure || isExcessWater || isEmptyWater)) {
      // Weak sputter and tip over onto launch pad
      const reasonId: FailureReasonId = isLowPressure
        ? 'low-pressure'
        : isExcessWater
          ? 'excess-water'
          : 'empty-water';
      return {
        ...state,
        time: nextTime,
        altitude: 0,
        velocity: 0,
        acceleration: 0,
        waterRemainingPercent,
        pressurePsi: 0,
        thrustN: 0,
        weightN,
        dragN: 0,
        pitchRad: 1.36,
        rollRad: 0.35,
        horizontalX: 0.45,
        phase: 'crashed',
        isRunning: false,
        crashImpactTime: nextTime,
        crashReport: buildWaterCrashReport(reasonId, params),
        outcome: 'crash',
        outcomeLabel: WATER_OUTCOME_LABELS.crash,
      };
    }
    acceleration = Math.max(0, acceleration);
  }

  velocity = velocity + acceleration * dt;
  altitude = altitude + velocity * dt;

  // Lateral drift during wobble/tumbling
  if (phase === 'wobble' || phase === 'tumbling') {
    const lateralV = Math.sin(Math.min(Math.PI / 2, Math.abs(pitchRad))) * Math.max(4, Math.abs(velocity) * 0.65);
    horizontalX += lateralV * dt;
    horizontalZ += Math.cos(nextTime * 3.5) * 1.6 * dt;
  } else if (isExcessWater || isLowPressure || isEmptyWater) {
    horizontalX += Math.sin(pitchRad) * 1.4 * dt;
  }

  // Transition coast -> descent after apex
  if (phase === 'coast' && velocity < -0.5) {
    phase = 'descent';
  }

  // Ground impact / landing check
  if (altitude <= 0 && nextTime > 0.32) {
    altitude = 0;
    velocity = 0;
    acceleration = 0;
    thrustN = 0;
    pressurePsi = 0;

    // Determine whether this flight succeeded or failed
    if (isUnstable) {
      phase = 'crashed';
      pitchRad = 1.36; // ~78 deg tipped on ground
      crashImpactTime = nextTime;
      outcome = 'spin';
      crashReport = buildWaterCrashReport(
        params.finCount <= 2 ? 'no-fins-instability' : 'unbalanced-cg',
        params
      );
    } else if (isExcessWater) {
      phase = 'crashed';
      pitchRad = 1.34;
      crashImpactTime = nextTime;
      outcome = 'crash';
      crashReport = buildWaterCrashReport('excess-water', params);
    } else if (isLowPressure) {
      phase = 'crashed';
      pitchRad = 1.32;
      crashImpactTime = nextTime;
      outcome = 'crash';
      crashReport = buildWaterCrashReport('low-pressure', params);
    } else if (isEmptyWater) {
      phase = 'crashed';
      pitchRad = 1.32;
      crashImpactTime = nextTime;
      outcome = 'crash';
      crashReport = buildWaterCrashReport('empty-water', params);
    } else {
      phase = 'landed';
      pitchRad = 0;
      rollRad = 0;
      outcome = 'ok';
      crashReport = null;
    }
  }

  const maxAltitude = Math.max(state.maxAltitude, altitude);
  const outcomeLabel = WATER_OUTCOME_LABELS[outcome];

  return {
    time: nextTime,
    altitude,
    velocity,
    acceleration,
    waterRemainingPercent: Number(waterRemainingPercent.toFixed(1)),
    pressurePsi: Number(pressurePsi.toFixed(1)),
    thrustN,
    weightN,
    dragN,
    pitchRad,
    rollRad,
    horizontalX,
    horizontalZ,
    maxAltitude,
    phase,
    isRunning: phase !== 'landed' && phase !== 'crashed',
    crashImpactTime,
    crashReport,
    outcome,
    outcomeLabel,
  };
}

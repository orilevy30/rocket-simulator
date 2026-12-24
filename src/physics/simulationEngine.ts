import { ROCKET_TYPES, type RocketPropulsionType } from '../data/rocketTypes';

export const G0 = 9.80665; // m/s^2 standard gravity
export const SEA_LEVEL_AIR_DENSITY = 1.225; // kg/m^3
export const ATMOSPHERE_SCALE_HEIGHT_M = 8500; // m
export const EARTH_RADIUS_M = 6371000; // m
export const FIXED_DT = 1 / 60; // seconds (60 Hz deterministic step)
export const IGNITION_DURATION_S = 0.6; // seconds hold-down thrust build-up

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
}

export type FlightPhase =
  | 'prelaunch'
  | 'ignition'
  | 'liftoff'
  | 'powered-ascent'
  | 'meco'
  | 'apogee'
  | 'descent-parachute'
  | 'landed';

export const FLIGHT_PHASE_LABELS: Record<FlightPhase, string> = {
  prelaunch: 'מוכן לשיגור',
  ignition: 'הצתה ובניית דחף',
  liftoff: 'המראה מן הכן',
  'powered-ascent': 'בעירה פעילה וטיפוס',
  meco: 'סיום דלק (MECO)',
  apogee: 'שיא גובה (Apogee)',
  'descent-parachute': 'ירידה במצנח',
  landed: 'נחיתה הושלמה',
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
  history: TelemetryPoint[];
}

const HISTORY_SAMPLE_INTERVAL_S = 0.25;
const MAX_HISTORY_POINTS = 400;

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
    history: [{ time: 0, altitude: 0, velocity: 0 }],
  };
}

/**
 * Pure deterministic single physics step.
 * Caller sets `isRunning: true` (and `phase: 'ignition'` if starting from `'prelaunch'`) to launch.
 */
export function stepSimulation(
  state: SimulationState,
  params: SimulationParams,
  dt: number = FIXED_DT
): SimulationState {
  if (!state.isRunning || state.isPaused || state.phase === 'landed' || dt <= 0) {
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

  let phase: FlightPhase =
    state.phase === 'prelaunch' ? 'ignition' : state.phase;
  let fuelMassKg = state.fuelMassKg;
  let altitude = state.altitude;
  let velocity = state.velocity;

  const g = computeGravity(altitude);
  const airDensity = computeAirDensity(altitude);

  // 1. Compute thrust and propellant consumption
  let thrustN = 0;
  let insufficientThrust = false;

  if (phase === 'ignition') {
    if (fuelMassKg > 0) {
      const ramp = Math.min(1, 0.15 + 0.85 * (nextTime / IGNITION_DURATION_S));
      thrustN = physics.maxThrustN * effectiveThrottle * ramp;
      // Small pre-liftoff ignition burn
      const burnRate = (thrustN / exhaustVelocity) * 0.35;
      fuelMassKg = Math.max(0, fuelMassKg - burnRate * dt);
    }
  } else if (phase === 'liftoff' || phase === 'powered-ascent') {
    if (fuelMassKg > 0) {
      thrustN = physics.maxThrustN * effectiveThrottle;
      const burnRate = thrustN / exhaustVelocity;
      const burned = burnRate * dt;
      if (burned >= fuelMassKg) {
        // Scale thrust proportionally for the final partial step
        thrustN *= fuelMassKg / burned;
        fuelMassKg = 0;
      } else {
        fuelMassKg -= burned;
      }
    }
  }

  const massKg = finalDryMass + fuelMassKg;
  const weightN = massKg * g;

  // 2. Compute dynamic pressure and aerodynamic drag
  const dynamicPressurePa = 0.5 * airDensity * velocity * velocity;
  let dragN = 0;
  if (phase === 'descent-parachute') {
    // Recovery parachute tuned for gentle ~13-15 m/s touchdown near sea level
    const chuteCdA = finalDryMass * 0.085;
    dragN = dynamicPressurePa * chuteCdA;
  } else if (params.dragEnabled) {
    dragN = dynamicPressurePa * physics.dragCoefficient * physics.dragAreaM2;
  }

  // 3. Handle hold-down ignition vs airborne motion
  let netForceN = 0;
  let acceleration = 0;
  let gForce = 1.0;

  if (phase === 'ignition') {
    if (nextTime >= IGNITION_DURATION_S) {
      if (thrustN > weightN && fuelMassKg > 0) {
        phase = 'liftoff';
      } else {
        // Rocket is too heavy (TWR <= 1) — remains clamped on pad
        insufficientThrust = true;
        if (fuelMassKg <= 0) {
          phase = 'landed';
        }
      }
    }
  }

  if (phase !== 'ignition' && phase !== 'landed') {
    const signedDrag = velocity >= 0 ? -dragN : dragN;
    netForceN = thrustN - weightN + signedDrag;
    acceleration = netForceN / massKg;
    // Accelerometer proper acceleration in G: (a + g) / g0
    gForce = Math.max(0, (acceleration + g) / G0);

    velocity = velocity + acceleration * dt;
    altitude = altitude + velocity * dt;

    // Prevent sinking below pad during initial liftoff tick
    if (altitude < 0 && velocity >= 0) {
      altitude = 0;
    }

    // 4. Phase transitions
    if (phase === 'liftoff' && altitude >= 60) {
      phase = 'powered-ascent';
    }
    if ((phase === 'liftoff' || phase === 'powered-ascent') && fuelMassKg <= 0) {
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
    if (
      altitude <= 0 &&
      (phase === 'descent-parachute' ||
        phase === 'apogee' ||
        phase === 'meco' ||
        velocity < 0)
    ) {
      altitude = 0;
      velocity = 0;
      acceleration = 0;
      netForceN = 0;
      dragN = 0;
      thrustN = 0;
      gForce = 1.0;
      phase = 'landed';
    }
  } else if (phase === 'ignition') {
    netForceN = Math.max(0, thrustN - weightN);
    acceleration = 0;
    gForce = 1.0;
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
    phase === 'landed';

  if (shouldRecord) {
    const nextPoint: TelemetryPoint = {
      time: Number(nextTime.toFixed(2)),
      altitude: Number(altitude.toFixed(1)),
      velocity: Number(velocity.toFixed(1)),
    };
    if (history.length >= MAX_HISTORY_POINTS) {
      // Decimate older half slightly or keep sliding window for smooth chart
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
    isRunning: phase !== 'landed',
    isPaused: false,
    insufficientThrust,
    deltaVRemaining,
    deltaVTotal: state.deltaVTotal,
    airDensity,
    history,
  };
}

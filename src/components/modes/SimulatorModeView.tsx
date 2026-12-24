import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Gauge,
  Lock,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Wind,
} from 'lucide-react';
import {
  ROCKET_TYPE_LIST,
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';
import {
  computeTsiolkovskyDeltaV,
  createInitialSimulationState,
  FIXED_DT,
  FLIGHT_PHASE_LABELS,
  G0,
  stepSimulation,
  type SimulationParams,
  type SimulationState,
} from '../../physics/simulationEngine';
import { FlightSimulatorScene } from '../simulator/FlightSimulatorScene';

export interface SimulatorModeViewProps {
  rocketType: RocketPropulsionType;
  onChangeRocketType: (type: RocketPropulsionType) => void;
}

function formatAltitude(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

function formatNumber(n: number, decimals = 0): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatForceKN(newtons: number): string {
  return `${(newtons / 1000).toFixed(1)} kN`;
}

function formatPressureKPa(pascals: number): string {
  if (pascals >= 1000) {
    return `${(pascals / 1000).toFixed(2)} kPa`;
  }
  return `${Math.round(pascals)} Pa`;
}

interface DualChartProps {
  history: SimulationState['history'];
}

function TelemetryDualChart({ history }: DualChartProps) {
  const width = 330;
  const height = 104;
  const padX = 8;
  const padY = 10;

  const { altPath, velPath, maxAltLabel, maxVelLabel } = useMemo(() => {
    const pts = history.length > 0 ? history : [{ time: 0, altitude: 0, velocity: 0 }];
    const maxTime = Math.max(5, pts[pts.length - 1].time);
    let maxAlt = 100;
    let minVel = 0;
    let maxVel = 50;

    for (const p of pts) {
      if (p.altitude > maxAlt) maxAlt = p.altitude;
      if (p.velocity > maxVel) maxVel = p.velocity;
      if (p.velocity < minVel) minVel = p.velocity;
    }
    const velSpan = Math.max(20, maxVel - minVel);

    const buildPath = (getter: (p: { time: number; altitude: number; velocity: number }) => number, minV: number, span: number) =>
      pts
        .map((p, idx) => {
          const x = padX + (p.time / maxTime) * (width - padX * 2);
          const norm = (getter(p) - minV) / span;
          const y = height - padY - Math.max(0, Math.min(1, norm)) * (height - padY * 2);
          return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return {
      altPath: buildPath((p) => p.altitude, 0, maxAlt),
      velPath: buildPath((p) => p.velocity, minVel, velSpan),
      maxAltLabel: formatAltitude(maxAlt),
      maxVelLabel: `${Math.round(maxVel)} m/s`,
    };
  }, [history]);

  return (
    <div className="telemetry-chart-wrap">
      <div className="chart-legend">
        <span>גרף טיסה בזמן אמת</span>
        <div className="chart-legend-items">
          <span>
            <span className="legend-dot" style={{ background: '#38bdf8' }} />
            גובה ({maxAltLabel})
          </span>
          <span>
            <span className="legend-dot" style={{ background: '#fb923c' }} />
            מהירות ({maxVelLabel})
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        aria-label="גרף גובה ומהירות לאורך זמן"
      >
        {/* Gridlines */}
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" />
        <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" />
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="rgba(148,163,184,0.22)" />

        {/* Altitude Path */}
        <path
          d={altPath}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Velocity Path */}
        <path
          d={velPath}
          fill="none"
          stroke="#fb923c"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function SimulatorModeView({
  rocketType,
  onChangeRocketType,
}: SimulatorModeViewProps) {
  const [throttlePercent, setThrottlePercent] = useState(100);
  const [payloadMassKg, setPayloadMassKg] = useState(2500);
  const [fuelPercent, setFuelPercent] = useState(100);
  const [dragEnabled, setDragEnabled] = useState(true);
  const [isPhysicsOpen, setIsPhysicsOpen] = useState(true);

  const rocketConfig = ROCKET_TYPES[rocketType];
  const isThrottleable = rocketConfig.physics.throttleable;
  const effectiveThrottlePercent = isThrottleable ? throttlePercent : 100;

  const simParams = useMemo<SimulationParams>(
    () => ({
      rocketType,
      throttle: effectiveThrottlePercent / 100,
      payloadMassKg,
      fuelPercent,
      dragEnabled,
    }),
    [rocketType, effectiveThrottlePercent, payloadMassKg, fuelPercent, dragEnabled]
  );

  const [simState, setSimState] = useState<SimulationState>(() =>
    createInitialSimulationState(simParams)
  );
  const simStateRef = useRef<SimulationState>(simState);
  const simParamsRef = useRef<SimulationParams>(simParams);
  simParamsRef.current = simParams;

  // Reset prelaunch state cleanly when switching rocket type
  useEffect(() => {
    const initial = createInitialSimulationState({
      rocketType,
      throttle: ROCKET_TYPES[rocketType].physics.throttleable
        ? throttlePercent / 100
        : 1,
      payloadMassKg,
      fuelPercent,
      dragEnabled,
    });
    simStateRef.current = initial;
    setSimState(initial);
    // Only reset on rocketType change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rocketType]);

  // Keep prelaunch live preview updated when sliders change before launch
  useEffect(() => {
    if (simStateRef.current.phase === 'prelaunch' && !simStateRef.current.isRunning) {
      const updated = createInitialSimulationState(simParams);
      simStateRef.current = updated;
      setSimState(updated);
    }
  }, [simParams]);

  // Fixed-dt deterministic simulation loop (60 Hz)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let accumulator = 0;
    let lastUiCommit = 0;

    const tick = (now: number) => {
      const frameDt = Math.min(0.25, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      let curr = simStateRef.current;
      if (curr.isRunning && !curr.isPaused) {
        accumulator += frameDt;
        let stepped = false;
        while (accumulator >= FIXED_DT) {
          curr = stepSimulation(curr, simParamsRef.current, FIXED_DT);
          accumulator -= FIXED_DT;
          stepped = true;
          if (!curr.isRunning) {
            accumulator = 0;
            break;
          }
        }
        if (stepped) {
          simStateRef.current = curr;
          if (now - lastUiCommit >= 80 || !curr.isRunning) {
            lastUiCommit = now;
            setSimState(curr);
          }
        }
      } else {
        accumulator = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleLaunch = useCallback(() => {
    const base =
      simStateRef.current.phase === 'landed'
        ? createInitialSimulationState(simParamsRef.current)
        : simStateRef.current;

    const launched: SimulationState = {
      ...base,
      isRunning: true,
      isPaused: false,
      phase: base.phase === 'prelaunch' ? 'ignition' : base.phase,
    };
    simStateRef.current = launched;
    setSimState(launched);
  }, []);

  const handleTogglePause = useCallback(() => {
    const curr = simStateRef.current;
    if (!curr.isRunning) {
      return;
    }
    const next: SimulationState = {
      ...curr,
      isPaused: !curr.isPaused,
    };
    simStateRef.current = next;
    setSimState(next);
  }, []);

  const handleResetLaunch = useCallback(() => {
    const initial = createInitialSimulationState(simParamsRef.current);
    simStateRef.current = initial;
    setSimState(initial);
  }, []);

  const handleSelectRocket = (nextType: RocketPropulsionType) => {
    if (nextType === rocketType) {
      return;
    }
    onChangeRocketType(nextType);
  };

  // Physics live calculations for Tsiolkovsky & Newton panel
  const dryMassWithPayload =
    rocketConfig.physics.dryMassKg + Math.max(0, payloadMassKg);
  const initialMassTotal =
    dryMassWithPayload +
    rocketConfig.physics.propellantMassKg * (fuelPercent / 100);
  const liveDeltaV = computeTsiolkovskyDeltaV(
    rocketConfig.physics.ispSeconds,
    initialMassTotal,
    dryMassWithPayload
  );
  const massRatio =
    dryMassWithPayload > 0 ? initialMassTotal / dryMassWithPayload : 1;

  const isBurnPhase =
    simState.phase === 'ignition' ||
    simState.phase === 'liftoff' ||
    simState.phase === 'powered-ascent';
  const isPrelaunch = simState.phase === 'prelaunch';

  const throttleBg = `linear-gradient(to left, #fb923c 0%, #38bdf8 ${((effectiveThrottlePercent - 20) / 80) * 100}%, rgba(51, 65, 85, 0.85) ${((effectiveThrottlePercent - 20) / 80) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;
  const payloadBg = `linear-gradient(to left, #38bdf8 0%, #818cf8 ${(payloadMassKg / 25000) * 100}%, rgba(51, 65, 85, 0.85) ${(payloadMassKg / 25000) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;
  const fuelBg = `linear-gradient(to left, #34d399 0%, #38bdf8 ${((fuelPercent - 10) / 90) * 100}%, rgba(51, 65, 85, 0.85) ${((fuelPercent - 10) / 90) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;

  return (
    <>
      {/* Full-Viewport Live 3D Launch & Flight Simulator */}
      <div className="canvas-viewport">
        <FlightSimulatorScene
          simState={simState}
          simParams={simParams}
          simStateRef={simStateRef}
          showVectors
        />
      </div>

      <div className="ui-overlay-layer">
        {/* Right-Side Live Flight Control Panel */}
        <aside
          className="sim-right-panel glass-panel ui-interactive"
          aria-label="בקרת שיגור ופרמטרים פיזיקליים"
        >
          <div className="sim-right-scroll">
            {/* Rocket Type Selector */}
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Rocket size={14} />
                  <span>בחירת דגם רקטה לשיגור</span>
                </span>
              </div>
              <div className="sim-type-grid" role="group" aria-label="סוג רקטה">
                {ROCKET_TYPE_LIST.map((cfg) => (
                  <button
                    key={cfg.id}
                    type="button"
                    className={`sim-type-btn ${
                      rocketType === cfg.id ? 'is-active' : ''
                    }`}
                    onClick={() => handleSelectRocket(cfg.id)}
                  >
                    {cfg.shortName}
                  </button>
                ))}
              </div>
            </section>

            {/* Flight Parameters */}
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Gauge size={14} />
                  <span>פרמטרי מנוע ומסה</span>
                </span>
              </div>

              {/* Throttle Slider */}
              <div className="slider-control-group">
                <div className="slider-label-row">
                  <span>מצערת / כוח דחף (%)</span>
                  <span className="value-badge">
                    {effectiveThrottlePercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={1}
                  value={effectiveThrottlePercent}
                  disabled={!isThrottleable}
                  aria-label="מצערת כוח דחף באחוזים"
                  style={{
                    background: throttleBg,
                    opacity: isThrottleable ? 1 : 0.65,
                    cursor: isThrottleable ? 'pointer' : 'not-allowed',
                  }}
                  onChange={(e) => setThrottlePercent(Number(e.target.value))}
                />

                {!isThrottleable && rocketConfig.physics.throttleLockReason && (
                  <div className="throttle-lock-box" role="note">
                    <Lock size={14} />
                    <span>{rocketConfig.physics.throttleLockReason}</span>
                  </div>
                )}
              </div>

              {/* Payload Mass Slider */}
              <div className="slider-control-group">
                <div className="slider-label-row">
                  <span>מסת מטען ייעודי (ק&quot;ג)</span>
                  <span className="value-badge">
                    {formatNumber(payloadMassKg)} kg
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25000}
                  step={500}
                  value={payloadMassKg}
                  disabled={!isPrelaunch}
                  aria-label="מסת מטען ייעודי בקילוגרמים"
                  style={{
                    background: payloadBg,
                    opacity: isPrelaunch ? 1 : 0.6,
                  }}
                  onChange={(e) => setPayloadMassKg(Number(e.target.value))}
                />
              </div>

              {/* Fuel Quantity Slider */}
              <div className="slider-control-group">
                <div className="slider-label-row">
                  <span>כמות דלק התחלתית (%)</span>
                  <span className="value-badge">{fuelPercent}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={fuelPercent}
                  disabled={!isPrelaunch}
                  aria-label="כמות דלק התחלתית באחוזים"
                  style={{
                    background: fuelBg,
                    opacity: isPrelaunch ? 1 : 0.6,
                  }}
                  onChange={(e) => setFuelPercent(Number(e.target.value))}
                />
              </div>

              {/* Air Drag Toggle */}
              <button
                type="button"
                className={`toggle-row-card ${dragEnabled ? 'is-active' : ''}`}
                onClick={() => setDragEnabled((prev) => !prev)}
                aria-pressed={dragEnabled}
              >
                <span className="toggle-row-label">
                  <span className="toggle-row-icon" aria-hidden="true">
                    <Wind size={14} />
                  </span>
                  <span>התנגדות אוויר (גרר אווירודינמי)</span>
                </span>
                <span className="switch-track" aria-hidden="true" />
              </button>

              {simState.insufficientThrust && (
                <div
                  className="thrust-warning-box"
                  style={{ marginTop: 9 }}
                  role="alert"
                >
                  <AlertTriangle size={14} />
                  <span>
                    יחס דחף למשקל נמוך מ-1: הדחף המרבי אינו גובר על משקל הרקטה.
                    העלו את המצערת או הקטינו את מסת המטען.
                  </span>
                </div>
              )}
            </section>
          </div>

          {/* Launch / Pause / Reset Action Buttons */}
          <div className="sim-action-bar">
            <button
              type="button"
              className="launch-btn"
              onClick={handleLaunch}
              disabled={simState.isRunning && simState.phase !== 'landed'}
            >
              <Rocket size={16} />
              <span>שגר רקטה</span>
            </button>

            <div className="btn-pair">
              <button
                type="button"
                className="btn-glass btn-compact"
                onClick={handleTogglePause}
                disabled={!simState.isRunning}
              >
                {simState.isPaused ? <Play size={13} /> : <Pause size={13} />}
                <span>{simState.isPaused ? 'המשך' : 'השהה'}</span>
              </button>
              <button
                type="button"
                className="btn-glass btn-compact"
                onClick={handleResetLaunch}
              >
                <RotateCcw size={13} />
                <span>אפס שיגור</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Left Column: Telemetry HUD + Physics Behind the Rocket */}
        <div className="sim-left-column">
          {/* Telemetry HUD */}
          <section
            className="telemetry-hud glass-panel-strong"
            aria-label="טלמטריית טיסה בזמן אמת"
          >
            <div className="telemetry-top-row">
              <span className="panel-section-title">
                <Activity size={14} />
                <span>טלמטריה בזמן אמת</span>
              </span>
              <span
                className={`phase-badge ${
                  isBurnPhase
                    ? 'is-burn'
                    : simState.phase === 'landed'
                      ? 'is-landed'
                      : ''
                }`}
              >
                {FLIGHT_PHASE_LABELS[simState.phase]}
              </span>
            </div>

            <div className="telemetry-grid">
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">גובה</span>
                <span className="telemetry-cell-value">
                  {formatAltitude(simState.altitude)}
                </span>
              </div>
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">מהירות</span>
                <span className="telemetry-cell-value">
                  {formatNumber(simState.velocity, 1)} m/s
                </span>
              </div>
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">תאוצה</span>
                <span className="telemetry-cell-value">
                  {simState.gForce.toFixed(2)} G
                </span>
              </div>
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">מסה נוכחית</span>
                <span className="telemetry-cell-value">
                  {formatNumber(Math.round(simState.massKg))} kg
                </span>
              </div>
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">דלק נותר</span>
                <span className="telemetry-cell-value">
                  {Math.round(simState.fuelPercent)}%
                </span>
              </div>
              <div className="telemetry-cell">
                <span className="telemetry-cell-label">זמן טיסה</span>
                <span className="telemetry-cell-value">
                  T+{simState.time.toFixed(1)}s
                </span>
              </div>
            </div>

            <TelemetryDualChart history={simState.history} />
          </section>

          {/* Physics Behind the Rocket Panel */}
          <section
            className={`physics-panel glass-panel ${
              isPhysicsOpen ? '' : 'is-collapsed'
            }`}
            aria-label="הפיזיקה שמאחורי הרקטה"
          >
            <button
              type="button"
              className="physics-toggle-header"
              onClick={() => setIsPhysicsOpen((prev) => !prev)}
              aria-expanded={isPhysicsOpen}
            >
              <span className="panel-section-title">
                <BookOpen size={14} />
                <span>הפיזיקה שמאחורי הרקטה</span>
              </span>
              {isPhysicsOpen ? (
                <ChevronDown size={15} />
              ) : (
                <ChevronUp size={15} />
              )}
            </button>

            {isPhysicsOpen && (
              <div className="physics-scroll">
                {/* 1. Newton's Third Law */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    1. החוק השלישי של ניוטון (פעולה ותגובה)
                  </h3>
                  <p className="physics-law-text">
                    המנוע פולט מסת גזים לוהטים לאחור במהירות גבוהה; בתגובה מופעל
                    כוח דחף שווה ומנוגד כלפי מעלה, הפועל גם בריק מוחלט ללא צורך
                    באוויר חיצוני.
                  </p>
                </div>

                {/* 2. Newton's Second Law */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    2. החוק השני של ניוטון ושינוי המסה
                  </h3>
                  <div className="formula-box">
                    F_net = T - W - D = m · a
                  </div>
                  <p className="physics-law-text">
                    ככל שהדלק נשרף, מסת הרקטה קטנה ולכן אותו דחף מייצר תאוצה
                    גבוהה יותר בהמשך הטיפוס.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      דחף: <span className="mono-label">{formatForceKN(simState.thrustN)}</span>
                    </span>
                    <span className="live-metric-chip">
                      משקל: <span className="mono-label">{formatForceKN(simState.weightN)}</span>
                    </span>
                    <span className="live-metric-chip">
                      גרר: <span className="mono-label">{formatForceKN(simState.dragN)}</span>
                    </span>
                    <span className="live-metric-chip">
                      תאוצה: <span className="mono-label">{simState.acceleration.toFixed(1)} m/s²</span>
                    </span>
                  </div>
                </div>

                {/* 3. Tsiolkovsky Rocket Equation */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    3. נוסחת טסיולקובסקי (משוואת הטיל)
                  </h3>
                  <div className="formula-box">
                    Δv = Isp · g0 · ln(m0 / mf)
                  </div>
                  <p className="physics-law-text">
                    קובעת את תוספת המהירות המרבית שרקטה יכולה להשיג בהתאם למתקף
                    הסגולי של המנוע וליחס בין המסה ההתחלתית למסה הסופית הריקה.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      Isp: <span className="mono-label">{rocketConfig.physics.ispSeconds} s</span>
                    </span>
                    <span className="live-metric-chip">
                      g0: <span className="mono-label">{G0.toFixed(2)} m/s²</span>
                    </span>
                    <span className="live-metric-chip">
                      m0/mf: <span className="mono-label">{massRatio.toFixed(2)}</span>
                    </span>
                    <span className="live-metric-chip">
                      Δv כולל: <span className="mono-label">{formatNumber(Math.round(liveDeltaV))} m/s</span>
                    </span>
                    <span className="live-metric-chip">
                      Δv נותר: <span className="mono-label">{formatNumber(Math.round(simState.deltaVRemaining))} m/s</span>
                    </span>
                  </div>
                </div>

                {/* 4. De Laval Nozzle */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    4. עקרון נחיר דה-לוואל (מתכנס-מתבדר)
                  </h3>
                  <p className="physics-law-text">
                    הגזים הדחוסים מואצים בצוואר הצר עד למהירות הקול (מאך 1),
                    ובהמשך מתפשטים בפעמון המתרחב ומאיצים למהירות על-קולית המגדילה
                    משמעותית את הדחף והיעילות.
                  </p>
                </div>

                {/* 5. Aerodynamic Drag & Max-Q */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    5. גרר אווירודינמי ולחץ דינמי שיא (Max-Q)
                  </h3>
                  <div className="formula-box">
                    q = 0.5 · ρ(h) · v²
                  </div>
                  <p className="physics-law-text">
                    הלחץ האווירודינמי מגיע לשיא (Max-Q) כאשר מהירות הרקטה כבר
                    גבוהה אך צפיפות האוויר עדיין משמעותית, ולאחר מכן דועך ככל
                    שהאטמוספירה מידלדלת.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      לחץ דינמי q: <span className="mono-label">{formatPressureKPa(simState.dynamicPressurePa)}</span>
                    </span>
                    <span className="live-metric-chip">
                      שיא Max-Q: <span className="mono-label">{formatPressureKPa(simState.maxQPa)}</span>
                    </span>
                    <span className="live-metric-chip">
                      צפיפות ρ: <span className="mono-label">{simState.airDensity.toFixed(3)} kg/m³</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

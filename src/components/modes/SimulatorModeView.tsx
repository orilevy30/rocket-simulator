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
  ShieldAlert,
  ShieldCheck,
  Wind,
  Wrench,
} from 'lucide-react';
import {
  ROCKET_TYPE_LIST,
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';
import { ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import {
  createInitialSimulationState,
  FIXED_DT,
  FLIGHT_PHASE_LABELS,
  stepSimulation,
  type SimulationParams,
  type SimulationState,
} from '../../physics/simulationEngine';
import { FlightSimulatorScene } from '../simulator/FlightSimulatorScene';
import { CrashReportModal } from '../ui/CrashReportModal';

export interface SimulatorModeViewProps {
  rocketType: RocketPropulsionType;
  onChangeRocketType: (type: RocketPropulsionType) => void;
  missingParts: string[];
  onClearMissingParts: () => void;
}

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

interface DualChartProps {
  history: SimulationState['history'];
}

function TelemetryDualChart({ history }: DualChartProps) {
  const width = 330;
  const height = 96;
  const padX = 8;
  const padY = 10;

  const { altPath, velPath, maxAltLabel, maxVelLabel } = useMemo(() => {
    const pts =
      history.length > 0 ? history : [{ time: 0, altitude: 0, velocity: 0 }];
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

    const buildPath = (
      getter: (p: { time: number; altitude: number; velocity: number }) => number,
      minV: number,
      span: number
    ) =>
      pts
        .map((p, idx) => {
          const x = padX + (p.time / maxTime) * (width - padX * 2);
          const norm = (getter(p) - minV) / span;
          const y =
            height -
            padY -
            Math.max(0, Math.min(1, norm)) * (height - padY * 2);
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
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="rgba(148,163,184,0.14)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="rgba(148,163,184,0.14)"
          strokeDasharray="3 3"
        />
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="rgba(148,163,184,0.22)"
        />

        <path
          d={altPath}
          fill="none"
          stroke="#38bdf8"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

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
  missingParts,
  onClearMissingParts,
}: SimulatorModeViewProps) {
  const [throttlePercent, setThrottlePercent] = useState(100);
  const [payloadMassKg, setPayloadMassKg] = useState(2500);
  const [fuelPercent, setFuelPercent] = useState(100);
  const [dragEnabled, setDragEnabled] = useState(true);
  const [hasFins, setHasFins] = useState(
    () => !missingParts.includes(FIN_PART_IDS[rocketType])
  );
  const [hasNoseCone, setHasNoseCone] = useState(
    () => !missingParts.includes(NOSE_PART_IDS[rocketType])
  );
  const [isPhysicsOpen, setIsPhysicsOpen] = useState(true);

  const rocketConfig = ROCKET_TYPES[rocketType];
  const isThrottleable = rocketConfig.physics.throttleable;
  const effectiveThrottlePercent = isThrottleable ? throttlePercent : 100;

  // Keep fin/nose toggles synced when arriving from Builder Lab with missing parts
  useEffect(() => {
    setHasFins(!missingParts.includes(FIN_PART_IDS[rocketType]));
    setHasNoseCone(!missingParts.includes(NOSE_PART_IDS[rocketType]));
  }, [missingParts, rocketType]);

  const effectiveMissingParts = useMemo(() => {
    const finId = FIN_PART_IDS[rocketType];
    const noseId = NOSE_PART_IDS[rocketType];
    const filtered = missingParts.filter((id) => {
      if (id === finId && hasFins) return false;
      if (id === noseId && hasNoseCone) return false;
      return true;
    });
    return filtered;
  }, [missingParts, rocketType, hasFins, hasNoseCone]);

  const simParams = useMemo<SimulationParams>(
    () => ({
      rocketType,
      throttle: effectiveThrottlePercent / 100,
      payloadMassKg,
      fuelPercent,
      dragEnabled,
      hasFins,
      hasNoseCone,
      missingParts: effectiveMissingParts,
    }),
    [
      rocketType,
      effectiveThrottlePercent,
      payloadMassKg,
      fuelPercent,
      dragEnabled,
      hasFins,
      hasNoseCone,
      effectiveMissingParts,
    ]
  );

  const [simState, setSimState] = useState<SimulationState>(() =>
    createInitialSimulationState(simParams)
  );
  const simStateRef = useRef<SimulationState>(simState);
  const simParamsRef = useRef<SimulationParams>(simParams);
  simParamsRef.current = simParams;

  // Reset prelaunch state cleanly when switching rocket type
  useEffect(() => {
    const initial = createInitialSimulationState(simParamsRef.current);
    simStateRef.current = initial;
    setSimState(initial);
  }, [rocketType]);

  // Keep prelaunch live preview updated when sliders or toggles change before launch
  useEffect(() => {
    if (
      simStateRef.current.phase === 'prelaunch' &&
      !simStateRef.current.isRunning
    ) {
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
      simStateRef.current.phase === 'landed' ||
      simStateRef.current.phase === 'crashed'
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

  // Preserves ALL current slider & toggle settings while resetting to prelaunch
  const handleResetLaunch = useCallback(() => {
    const initial = createInitialSimulationState(simParamsRef.current);
    simStateRef.current = initial;
    setSimState(initial);
  }, []);

  const handleRestoreAllParts = useCallback(() => {
    onClearMissingParts();
    setHasFins(true);
    setHasNoseCone(true);
  }, [onClearMissingParts]);

  const handleSelectRocket = (nextType: RocketPropulsionType) => {
    if (nextType === rocketType) {
      return;
    }
    onClearMissingParts();
    onChangeRocketType(nextType);
  };

  const isBurnPhase =
    simState.phase === 'ignition' ||
    simState.phase === 'liftoff' ||
    simState.phase === 'powered-ascent';
  const isDangerPhase =
    simState.phase === 'wobble' ||
    simState.phase === 'tumbling' ||
    simState.phase === 'crashed';
  const isPrelaunch = simState.phase === 'prelaunch';

  const missingNames = useMemo(
    () =>
      effectiveMissingParts.map(
        (id) => ROCKET_PARTS_DATA[id]?.name ?? id
      ),
    [effectiveMissingParts]
  );

  const throttleBg = `linear-gradient(to left, #fb923c 0%, #38bdf8 ${((effectiveThrottlePercent - 20) / 80) * 100}%, rgba(51, 65, 85, 0.85) ${((effectiveThrottlePercent - 20) / 80) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;
  const payloadBg = `linear-gradient(to left, #38bdf8 0%, #818cf8 ${(payloadMassKg / 120000) * 100}%, rgba(51, 65, 85, 0.85) ${(payloadMassKg / 120000) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;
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
          aria-label="בקרת שיגור ופרמטרים"
        >
          <div className="sim-right-scroll">
            {/* Rocket Type Selector */}
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Rocket size={14} />
                  <span>בחר דגם רקטה לשיגור</span>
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

            {/* Incomplete Rocket Warning from Builder Lab */}
            {effectiveMissingParts.length > 0 && (
              <section className="panel-section">
                <div className="incomplete-warning-card" role="alert">
                  <div className="incomplete-warning-head">
                    <ShieldAlert size={15} />
                    <span>
                      בדיקת כשל: חסרים {effectiveMissingParts.length} רכיבים
                    </span>
                  </div>
                  <p className="incomplete-warning-list">
                    {missingNames.join(' · ')}
                  </p>
                  <button
                    type="button"
                    className="btn-glass btn-compact"
                    style={{ width: '100%' }}
                    onClick={handleRestoreAllParts}
                  >
                    <Wrench size={13} />
                    <span>התקן את כל החלקים</span>
                  </button>
                </div>
              </section>
            )}

            {/* Flight Parameters */}
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Gauge size={14} />
                  <span>פרמטרי מנוע, משקל ויציבות</span>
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

              {/* Payload Mass Slider (up to 120,000 kg so students can test TWR < 1 crashes) */}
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
                  max={120000}
                  step={2500}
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

              {/* Stability & Failure-Testing Toggles */}
              <div className="toggle-stack">
                <button
                  type="button"
                  className={`toggle-row-card ${hasFins ? 'is-active' : ''}`}
                  disabled={!isPrelaunch}
                  onClick={() => setHasFins((prev) => !prev)}
                  aria-pressed={hasFins}
                >
                  <span className="toggle-row-label">
                    <span className="toggle-row-icon" aria-hidden="true">
                      <ShieldCheck size={14} />
                    </span>
                    <span>סנפירי ייצוב מותקנים</span>
                  </span>
                  <span className="switch-track" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className={`toggle-row-card ${hasNoseCone ? 'is-active' : ''}`}
                  disabled={!isPrelaunch}
                  onClick={() => setHasNoseCone((prev) => !prev)}
                  aria-pressed={hasNoseCone}
                >
                  <span className="toggle-row-label">
                    <span className="toggle-row-icon" aria-hidden="true">
                      <Rocket size={14} />
                    </span>
                    <span>חרטום אווירודינמי מותקן</span>
                  </span>
                  <span className="switch-track" aria-hidden="true" />
                </button>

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
                    <span>התנגדות אוויר (גרר)</span>
                  </span>
                  <span className="switch-track" aria-hidden="true" />
                </button>
              </div>

              {simState.insufficientThrust && (
                <div
                  className="thrust-warning-box"
                  style={{ marginTop: 9 }}
                  role="alert"
                >
                  <AlertTriangle size={14} />
                  <span>
                    יחס דחף למשקל נמוך מ-1 (TWR = {simState.twr.toFixed(2)}):
                    הרקטה כבדה מדי ועלולה ליפול חזרה לכן השיגור. ניתן לשגר כדי
                    לצפות בכשל.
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
              disabled={
                simState.isRunning &&
                simState.phase !== 'landed' &&
                simState.phase !== 'crashed'
              }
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

        {/* Left Column: Telemetry HUD + Middle-School Physics Behind the Rocket */}
        <div className="sim-left-column">
          <section
            className="telemetry-hud glass-panel-strong"
            aria-label="טלמטריית טיסה בזמן אמת"
          >
            <div className="telemetry-top-row">
              <span className="panel-section-title">
                <Activity size={14} />
                <span>נתוני טיסה בזמן אמת</span>
              </span>
              <span
                className={`phase-badge ${
                  isDangerPhase
                    ? 'is-crash'
                    : isBurnPhase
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
                <span className="telemetry-cell-label">יחס דחף/משקל</span>
                <span className="telemetry-cell-value">
                  {simState.twr.toFixed(2)}
                </span>
              </div>
            </div>

            <TelemetryDualChart history={simState.history} />
          </section>

          {/* Grades 7-9 Physics Panel (Zero University Math) */}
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
                    המנוע דוחף גזים לוהטים בעוצמה כלפי מטה, ובתגובה הגזים
                    דוחפים את הרקטה כלפי מעלה בכוח שווה והפוך — ולכן רקטה
                    פועלת גם בחלל שבו אין אוויר.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      כוח דחף כלפי מעלה:{' '}
                      <span className="mono-label">
                        {formatForceKN(simState.thrustN)}
                      </span>
                    </span>
                  </div>
                </div>

                {/* 2. Newton's Second Law & Fuel Weight Drop */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    2. החוק השני של ניוטון וירידת משקל הדלק
                  </h3>
                  <div className="formula-box">F = m × a</div>
                  <p className="physics-law-text">
                    כדי שהרקטה תמריא, הדחף חייב להיות גדול מכוח המשיכה. ככל
                    שהדלק נשרף הרקטה נהיית קלה יותר, ולכן אותו מנוע מאיץ אותה
                    מהר יותר בהמשך הטיסה.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      משקל:{' '}
                      <span className="mono-label">
                        {formatForceKN(simState.weightN)}
                      </span>
                    </span>
                    <span className="live-metric-chip">
                      מסה:{' '}
                      <span className="mono-label">
                        {formatNumber(Math.round(simState.massKg))} kg
                      </span>
                    </span>
                    <span className="live-metric-chip">
                      תאוצה:{' '}
                      <span className="mono-label">
                        {simState.acceleration.toFixed(1)} m/s²
                      </span>
                    </span>
                  </div>
                </div>

                {/* 3. Drag & Stability (CG vs CP) */}
                <div className="physics-law-card">
                  <h3 className="physics-law-title">
                    3. התנגדות אוויר ויציבות (מרכז כובד מול מרכז לחץ)
                  </h3>
                  <p className="physics-law-text">
                    חרטום מחודד מקטין את התנגדות האוויר (הגרר), והסנפירים
                    בתחתית מושכים את מרכז הלחץ לאחור — מאחורי מרכז הכובד —
                    וכך שומרים על טיסה ישרה ומונעים סחרור.
                  </p>
                  <div className="physics-live-row">
                    <span className="live-metric-chip">
                      כוח גרר:{' '}
                      <span className="mono-label">
                        {formatForceKN(simState.dragN)}
                      </span>
                    </span>
                    <span className="live-metric-chip">
                      יציבות:{' '}
                      <span>
                        {hasFins && hasNoseCone ? 'תקינה' : 'לא יציבה'}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Crash Report Modal when Rocket Crashes */}
        {simState.phase === 'crashed' && simState.crashReport && (
          <CrashReportModal
            report={simState.crashReport}
            onReturnToDesign={handleResetLaunch}
          />
        )}
      </div>
    </>
  );
}

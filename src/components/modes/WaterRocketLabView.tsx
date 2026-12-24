import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  ClipboardList,
  Droplets,
  FlaskConical,
  Gauge,
  Info,
  Package,
  Rocket,
  RotateCcw,
  Scale,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  OPTIMAL_WATER_EXPLANATION,
  WATER_ROCKET_ANALOGIES,
  WATER_ROCKET_BUILD_STEPS,
  WATER_ROCKET_SAFETY_RULES,
  WATER_ROCKET_SUPPLIES,
} from '../../data/waterRocketData';
import {
  createInitialWaterRocketState,
  FIXED_DT,
  stepWaterRocket,
  WATER_PHASE_LABELS,
  type WaterRocketOutcome,
  type WaterRocketParams,
  type WaterRocketSimState,
} from '../../physics/simulationEngine';
import { WaterRocketScene } from '../rockets/WaterRocketModel';
import { CrashReportModal } from '../ui/CrashReportModal';

type WaterLabTab = 'simulator' | 'guide';

interface AttemptRecord {
  attemptNumber: number;
  waterPercent: number;
  pressurePsi: number;
  finCount: 0 | 2 | 3 | 4;
  hasNoseWeight: boolean;
  maxAltitude: number;
  outcome: WaterRocketOutcome;
  outcomeLabel: string;
}

const FIN_OPTIONS: (0 | 2 | 3 | 4)[] = [0, 2, 3, 4];

function psiToBar(psi: number): string {
  return (psi * 0.0689476).toFixed(1);
}

function outcomeBadgeClass(outcome: WaterRocketOutcome): string {
  if (outcome === 'ok') return 'is-ok';
  if (outcome === 'spin') return 'is-spin';
  return 'is-crash';
}

export function WaterRocketLabView() {
  const [activeTab, setActiveTab] = useState<WaterLabTab>('simulator');

  // Water Rocket Design Parameters (preserved across Crash -> Return to Design)
  const [waterPercent, setWaterPercent] = useState(35);
  const [pressurePsi, setPressurePsi] = useState(70);
  const [finCount, setFinCount] = useState<0 | 2 | 3 | 4>(4);
  const [hasNoseWeight, setHasNoseWeight] = useState(true);
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0);

  // 3-Attempts Comparison Table (auto-recorded on flight end)
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const attemptCounterRef = useRef(0);
  const recordedCurrentFlightRef = useRef(false);

  const params = useMemo<WaterRocketParams>(
    () => ({
      waterPercent,
      pressurePsi,
      finCount,
      hasNoseWeight,
    }),
    [waterPercent, pressurePsi, finCount, hasNoseWeight]
  );

  const [simState, setSimState] = useState<WaterRocketSimState>(() =>
    createInitialWaterRocketState(params)
  );
  const simStateRef = useRef<WaterRocketSimState>(simState);
  const paramsRef = useRef<WaterRocketParams>(params);
  paramsRef.current = params;

  // Live preview of water level, fins, nose weight, and pump gauge before launch
  useEffect(() => {
    if (
      simStateRef.current.phase === 'prelaunch' &&
      !simStateRef.current.isRunning
    ) {
      const updated = createInitialWaterRocketState(params);
      simStateRef.current = updated;
      setSimState(updated);
    }
  }, [params]);

  const recordFlightResult = useCallback(
    (finalState: WaterRocketSimState, usedParams: WaterRocketParams) => {
      if (recordedCurrentFlightRef.current) {
        return;
      }
      recordedCurrentFlightRef.current = true;
      attemptCounterRef.current += 1;
      const entry: AttemptRecord = {
        attemptNumber: attemptCounterRef.current,
        waterPercent: usedParams.waterPercent,
        pressurePsi: usedParams.pressurePsi,
        finCount: usedParams.finCount,
        hasNoseWeight: usedParams.hasNoseWeight,
        maxAltitude: finalState.maxAltitude,
        outcome: finalState.outcome,
        outcomeLabel: finalState.outcomeLabel,
      };
      setAttempts((prev) => [...prev.slice(-2), entry]);
    },
    []
  );

  // Fixed-dt 60Hz deterministic water rocket simulation loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let accumulator = 0;
    let lastUiCommit = 0;

    const tick = (now: number) => {
      const frameDt = Math.min(0.25, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      let curr = simStateRef.current;
      if (curr.isRunning) {
        accumulator += frameDt;
        let stepped = false;
        while (accumulator >= FIXED_DT) {
          curr = stepWaterRocket(curr, paramsRef.current, FIXED_DT);
          accumulator -= FIXED_DT;
          stepped = true;
          if (!curr.isRunning) {
            accumulator = 0;
            break;
          }
        }
        if (stepped) {
          simStateRef.current = curr;
          if (curr.phase === 'landed' || curr.phase === 'crashed') {
            recordFlightResult(curr, paramsRef.current);
          }
          if (now - lastUiCommit >= 70 || !curr.isRunning) {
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
  }, [recordFlightResult]);

  const handleLaunch = useCallback(() => {
    const base = createInitialWaterRocketState(paramsRef.current);
    recordedCurrentFlightRef.current = false;
    const launched: WaterRocketSimState = {
      ...base,
      isRunning: true,
    };
    simStateRef.current = launched;
    setSimState(launched);
  }, []);

  // Preserves ALL current design settings while resetting to launch pad
  const handleResetToPrelaunch = useCallback(() => {
    const initial = createInitialWaterRocketState(paramsRef.current);
    simStateRef.current = initial;
    setSimState(initial);
    setResetCameraTrigger((c) => c + 1);
  }, []);

  const isPrelaunch = simState.phase === 'prelaunch';
  const isDangerPhase =
    simState.phase === 'wobble' ||
    simState.phase === 'tumbling' ||
    simState.phase === 'crashed';
  const isThrustPhase =
    simState.phase === 'water-thrust' || simState.phase === 'air-burst';

  const waterTrackBg = `linear-gradient(to left, #38bdf8 0%, #0ea5e9 ${(waterPercent / 80) * 100}%, rgba(51, 65, 85, 0.85) ${(waterPercent / 80) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;
  const pressureTrackBg = `linear-gradient(to left, #fb923c 0%, #38bdf8 ${((pressurePsi - 20) / 70) * 100}%, rgba(51, 65, 85, 0.85) ${((pressurePsi - 20) / 70) * 100}%, rgba(51, 65, 85, 0.85) 100%)`;

  return (
    <>
      {/* Full-Viewport 3D Courtyard Water Rocket Scene when in Simulator sub-view */}
      {activeTab === 'simulator' && (
        <div className="canvas-viewport">
          <WaterRocketScene
            params={params}
            simState={simState}
            simStateRef={simStateRef}
            resetCameraTrigger={resetCameraTrigger}
          />
        </div>
      )}

      {/* Top Sub-View Switcher below TopNav */}
      <div className="ui-overlay-layer">
        <div
          className="subbar-center glass-panel ui-interactive"
          role="tablist"
          aria-label="תצוגות פרויקט רקטת המים"
        >
          <div className="propulsion-switcher">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'simulator'}
              className={`propulsion-pill-btn ${
                activeTab === 'simulator' ? 'is-active' : ''
              }`}
              onClick={() => setActiveTab('simulator')}
            >
              <FlaskConical size={14} />
              <span>סימולטור תכנון לשיגור בחצר</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'guide'}
              className={`propulsion-pill-btn ${
                activeTab === 'guide' ? 'is-active' : ''
              }`}
              onClick={() => setActiveTab('guide')}
            >
              <BookOpen size={14} />
              <span>השוואה לרקטת חלל ומדריך בנייה</span>
            </button>
          </div>
        </div>

        {activeTab === 'simulator' ? (
          <>
            {/* Right Control Panel: Water, Pressure, Fins, Nose Weight */}
            <aside
              className="sim-right-panel glass-panel ui-interactive"
              style={{ top: 126 }}
              aria-label="תכנון רקטת המים לפני שיגור"
            >
              <div className="sim-right-scroll">
                <section className="panel-section">
                  <div className="panel-section-header">
                    <span className="panel-section-title">
                      <Droplets size={14} />
                      <span>תכנון רקטת המים (בקבוק ‎1.5 ליטר)</span>
                    </span>
                  </div>

                  {/* Water Volume Slider (0% - 80%) */}
                  <div className="slider-control-group">
                    <div className="slider-label-row">
                      <span>כמות מים בבקבוק (%)</span>
                      <span className="value-badge">{waterPercent}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={5}
                      value={waterPercent}
                      disabled={!isPrelaunch}
                      aria-label="כמות מים בבקבוק באחוזים"
                      style={{
                        background: waterTrackBg,
                        opacity: isPrelaunch ? 1 : 0.6,
                      }}
                      onChange={(e) => setWaterPercent(Number(e.target.value))}
                    />
                  </div>

                  {/* Air Pressure Slider (20 - 90 PSI + Bar) */}
                  <div className="slider-control-group">
                    <div className="slider-label-row">
                      <span>לחץ אוויר במשאבה</span>
                      <span className="value-badge">
                        {pressurePsi} PSI · {psiToBar(pressurePsi)} Bar
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={90}
                      step={5}
                      value={pressurePsi}
                      disabled={!isPrelaunch}
                      aria-label="לחץ אוויר במשאבה ביחידות PSI"
                      style={{
                        background: pressureTrackBg,
                        opacity: isPrelaunch ? 1 : 0.6,
                      }}
                      onChange={(e) => setPressurePsi(Number(e.target.value))}
                    />
                  </div>

                  {/* Fin Count Segmented Selector (0 | 2 | 3 | 4) */}
                  <div className="slider-control-group">
                    <div className="slider-label-row">
                      <span>מספר סנפירים</span>
                      <span className="value-badge">{finCount}</span>
                    </div>
                    <div
                      className="fin-selector-grid"
                      role="group"
                      aria-label="בחר מספר סנפירים"
                    >
                      {FIN_OPTIONS.map((count) => (
                        <button
                          key={count}
                          type="button"
                          disabled={!isPrelaunch}
                          className={`sim-type-btn ${
                            finCount === count ? 'is-active' : ''
                          }`}
                          onClick={() => setFinCount(count)}
                        >
                          {count}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Nose Weight Toggle */}
                  <button
                    type="button"
                    disabled={!isPrelaunch}
                    className={`toggle-row-card ${
                      hasNoseWeight ? 'is-active' : ''
                    }`}
                    onClick={() => setHasNoseWeight((prev) => !prev)}
                    aria-pressed={hasNoseWeight}
                  >
                    <span className="toggle-row-label">
                      <span className="toggle-row-icon" aria-hidden="true">
                        <Scale size={14} />
                      </span>
                      <span>תוספת משקולת קטנה בחרטום</span>
                    </span>
                    <span className="switch-track" aria-hidden="true" />
                  </button>
                </section>

                {/* Live Optimal Water Balance Tip */}
                <section className="panel-section">
                  <div className="why-matters-box">
                    <span className="highlight-label">
                      <Info size={13} />
                      <span>למה ‎30%–‎40% מים נותנים את התוצאה הטובה ביותר?</span>
                    </span>
                    <p className="highlight-text">{OPTIMAL_WATER_EXPLANATION}</p>
                  </div>
                </section>
              </div>

              {/* Action Buttons */}
              <div className="sim-action-bar">
                <button
                  type="button"
                  className="launch-btn"
                  onClick={handleLaunch}
                  disabled={simState.isRunning}
                >
                  <Rocket size={16} />
                  <span>שגר רקטת מים</span>
                </button>

                <button
                  type="button"
                  className="btn-glass btn-compact"
                  style={{ width: '100%' }}
                  onClick={handleResetToPrelaunch}
                >
                  <RotateCcw size={13} />
                  <span>אפס לשיגור</span>
                </button>
              </div>
            </aside>

            {/* Left Column: Live Readouts + 3-Attempts Comparison Table */}
            <div className="sim-left-column" style={{ top: 126 }}>
              <section
                className="telemetry-hud glass-panel-strong"
                aria-label="נתוני שיגור רקטת מים"
              >
                <div className="telemetry-top-row">
                  <span className="panel-section-title">
                    <Activity size={14} />
                    <span>נתוני שיגור בזמן אמת</span>
                  </span>
                  <span
                    className={`phase-badge ${
                      isDangerPhase
                        ? 'is-crash'
                        : isThrustPhase
                          ? 'is-burn'
                          : simState.phase === 'landed'
                            ? 'is-landed'
                            : ''
                    }`}
                  >
                    {WATER_PHASE_LABELS[simState.phase]}
                  </span>
                </div>

                <div className="telemetry-grid">
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">גובה נוכחי</span>
                    <span className="telemetry-cell-value">
                      {simState.altitude.toFixed(1)} m
                    </span>
                  </div>
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">גובה שיא</span>
                    <span className="telemetry-cell-value">
                      {simState.maxAltitude.toFixed(1)} m
                    </span>
                  </div>
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">מהירות</span>
                    <span className="telemetry-cell-value">
                      {simState.velocity.toFixed(1)} m/s
                    </span>
                  </div>
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">מים נותרים</span>
                    <span className="telemetry-cell-value">
                      {Math.round(simState.waterRemainingPercent)}%
                    </span>
                  </div>
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">לחץ אוויר</span>
                    <span className="telemetry-cell-value">
                      {Math.round(simState.pressurePsi)} PSI
                    </span>
                  </div>
                  <div className="telemetry-cell">
                    <span className="telemetry-cell-label">זמן טיסה</span>
                    <span className="telemetry-cell-value">
                      {simState.time.toFixed(1)} s
                    </span>
                  </div>
                </div>
              </section>

              {/* 3-Attempts Comparison Table */}
              <section
                className="attempts-table-panel glass-panel"
                aria-label="טבלת 3 הניסיונות האחרונים של הקבוצה"
              >
                <div className="panel-section-header" style={{ marginBottom: 8 }}>
                  <span className="panel-section-title">
                    <ClipboardList size={14} />
                    <span>טבלת 3 הניסיונות האחרונים של הקבוצה</span>
                  </span>
                  <span className="count-pill">{attempts.length} / 3</span>
                </div>

                {attempts.length === 0 ? (
                  <p className="attempts-empty-text">
                    שגר את רקטת המים כדי לתעד אוטומטית את הניסוי ולהשוות בין
                    שלושת הניסיונות האחרונים של הקבוצה.
                  </p>
                ) : (
                  <div className="attempts-table-wrap">
                    <table className="attempts-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>מים</th>
                          <th>לחץ</th>
                          <th>סנפירים</th>
                          <th>משקולת</th>
                          <th>גובה שיא</th>
                          <th>תוצאה</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attempts.map((row) => (
                          <tr key={row.attemptNumber}>
                            <td className="mono-label">{row.attemptNumber}</td>
                            <td className="mono-label">{row.waterPercent}%</td>
                            <td className="mono-label">{row.pressurePsi}</td>
                            <td className="mono-label">{row.finCount}</td>
                            <td>{row.hasNoseWeight ? 'כן' : 'לא'}</td>
                            <td className="mono-label">
                              {row.maxAltitude.toFixed(1)}m
                            </td>
                            <td>
                              <span
                                className={`outcome-badge ${outcomeBadgeClass(
                                  row.outcome
                                )}`}
                              >
                                {row.outcomeLabel}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Crash Report Modal on Water Rocket Crash */}
            {simState.phase === 'crashed' && simState.crashReport && (
              <CrashReportModal
                report={simState.crashReport}
                onReturnToDesign={handleResetToPrelaunch}
              />
            )}
          </>
        ) : (
          /* View B: Space Analogy Table + Classroom Build & Safety Guide */
          <div className="water-guide-root ui-interactive animate-fade-in">
            <div className="water-guide-grid">
              {/* Column 1: Space Rocket Analogies + Optimal Water Balance */}
              <div className="water-guide-col">
                <section className="guide-card glass-panel">
                  <div className="panel-section-header">
                    <span className="panel-section-title">
                      <Gauge size={15} />
                      <span>מה ברקטת המים מקביל לרקטת חלל?</span>
                    </span>
                  </div>

                  <table className="analogy-table">
                    <thead>
                      <tr>
                        <th>ברקטת המים</th>
                        <th>ברקטת חלל</th>
                        <th>העיקרון המשותף</th>
                      </tr>
                    </thead>
                    <tbody>
                      {WATER_ROCKET_ANALOGIES.map((item) => (
                        <tr key={item.id}>
                          <td className="analogy-strong">{item.waterPart}</td>
                          <td className="analogy-accent">
                            {item.spaceEquivalent}
                          </td>
                          <td>{item.explanation}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>

                <section className="guide-card glass-panel">
                  <div className="panel-section-header">
                    <span className="panel-section-title">
                      <Package size={15} />
                      <span>רשימת ציוד לקבוצה של ‎2–‎3 תלמידים</span>
                    </span>
                    <span className="count-pill">
                      {WATER_ROCKET_SUPPLIES.length}
                    </span>
                  </div>

                  <ul className="guide-bullet-list">
                    {WATER_ROCKET_SUPPLIES.map((item) => (
                      <li key={item} className="guide-bullet-item">
                        <span className="guide-bullet-dot" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              {/* Column 2: 5 Build Steps + Courtyard Safety Rules */}
              <div className="water-guide-col">
                <section className="guide-card glass-panel">
                  <div className="panel-section-header">
                    <span className="panel-section-title">
                      <Wrench size={15} />
                      <span>5 שלבי בנייה ברורים לכיתה</span>
                    </span>
                  </div>

                  <div className="guide-steps-list">
                    {WATER_ROCKET_BUILD_STEPS.map((s) => (
                      <div key={s.step} className="how-step-card">
                        <div className="subcomp-head">
                          <span className="step-circle">{s.step}</span>
                          <span className="subcomp-title">{s.title}</span>
                        </div>
                        <p className="subcomp-role">{s.detail}</p>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="guide-card safety-card glass-panel">
                  <div className="panel-section-header">
                    <span className="panel-section-title safety-title">
                      <ShieldAlert size={15} />
                      <span>דגשי בטיחות חובה לשיגור בחצר</span>
                    </span>
                  </div>

                  <ul className="guide-bullet-list">
                    {WATER_ROCKET_SAFETY_RULES.map((rule) => (
                      <li key={rule} className="guide-bullet-item">
                        <span
                          className="guide-bullet-dot is-safety"
                          aria-hidden="true"
                        />
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

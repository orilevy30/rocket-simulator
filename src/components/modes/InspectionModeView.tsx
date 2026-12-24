import { useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import {
  ArrowRight,
  Cog,
  Cpu,
  Hash,
  Info,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';
import { ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import {
  DynamicCameraFramer,
  StudioEnvironment,
} from '../rockets/rocketCommon';
import { PartInspectorModel } from '../parts/PartInspectorModels';

export interface InspectionModeViewProps {
  rocketType: RocketPropulsionType;
  partId: string;
  onSelectPartId: (id: string) => void;
  onBackToAssembly: () => void;
}

type InspectionTab = 'composition' | 'how-it-works';

export function InspectionModeView({
  rocketType,
  partId,
  onSelectPartId,
  onBackToAssembly,
}: InspectionModeViewProps) {
  const [subExplode, setSubExplode] = useState(0.18);
  const [cutaway, setCutaway] = useState(false);
  const [simulate, setSimulate] = useState(false);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectionTab>('composition');
  const [resetCount, setResetCount] = useState(0);

  const partGroupRef = useRef<THREE.Group>(null);

  const rocketConfig = ROCKET_TYPES[rocketType];
  const validPartId = ROCKET_PARTS_DATA[partId]
    ? partId
    : rocketConfig.parts[0].id;
  const partInfo = ROCKET_PARTS_DATA[validPartId];
  const subExplodePercent = Math.round(subExplode * 100);

  const handleChangePart = (nextPartId: string) => {
    onSelectPartId(nextPartId);
    setSelectedSubId(null);
    setSubExplode(0.18);
    setCutaway(false);
    setSimulate(false);
    setResetCount((c) => c + 1);
  };

  const sliderBg = `linear-gradient(to left, #38bdf8 0%, #818cf8 ${subExplodePercent}%, rgba(51, 65, 85, 0.85) ${subExplodePercent}%, rgba(51, 65, 85, 0.85) 100%)`;

  return (
    <>
      {/* Isolated 3D Component Inspection Viewport */}
      <div className="canvas-viewport">
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [4.2, 1.8, 5.8], fov: 38, near: 0.1, far: 150 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.12,
          }}
          onPointerMissed={() => setSelectedSubId(null)}
        >
          <StudioEnvironment showFloor={false} showStars />

          <group ref={partGroupRef}>
            <PartInspectorModel
              partId={validPartId}
              subExplode={subExplode}
              cutaway={cutaway}
              simulate={simulate}
              selectedSubId={selectedSubId}
              onSelectSub={(id) => {
                setSelectedSubId((prev) => (prev === id ? null : id));
                setActiveTab('composition');
              }}
            />
          </group>

          <DynamicCameraFramer
            targetRef={partGroupRef}
            frameKey={`${validPartId}-${resetCount}-${Math.round(subExplode * 4)}`}
            padding={1.58 + subExplode * 0.48}
            explodeAmount={subExplode * 0.6}
            minDistance={2.2}
            maxDistance={26}
          />
        </Canvas>
      </div>

      {/* Overlay Controls */}
      <div className="ui-overlay-layer">
        {/* Top Floating Switcher + Return to Full Rocket */}
        <div className="inspect-topbar glass-panel ui-interactive">
          <button
            type="button"
            className="btn-glass btn-compact"
            onClick={onBackToAssembly}
          >
            <ArrowRight size={14} />
            <span>חזרה לרקטה השלמה</span>
          </button>

          <select
            className="inspect-part-select"
            value={validPartId}
            aria-label="בחר רכיב לחקר מבודד"
            onChange={(e) => handleChangePart(e.target.value)}
          >
            {rocketConfig.parts.map((layout) => (
              <option key={layout.id} value={layout.id}>
                {layout.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn-glass btn-compact"
            onClick={() => setResetCount((c) => c + 1)}
            title="אפס את זווית המצלמה"
          >
            <RotateCcw size={13} />
            <span>איפוס מבט</span>
          </button>
        </div>

        {/* Right-Side Compact Inspection Controls */}
        <aside
          className="inspect-right-controls glass-panel ui-interactive"
          aria-label="בקרת חקר חלק מבודד"
        >
          <section className="panel-section">
            <div className="panel-section-header">
              <span className="panel-section-title">
                <SlidersHorizontal size={14} />
                <span>פירוק פנימי</span>
              </span>
              <span className="value-badge" aria-live="polite">
                {subExplodePercent}%
              </span>
            </div>

            <div className="slider-control-group">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={subExplodePercent}
                aria-label="שיעור פירוק פנימי של תתי-הרכיבים"
                style={{ background: sliderBg }}
                onChange={(e) => setSubExplode(Number(e.target.value) / 100)}
              />
              <div className="btn-pair">
                <button
                  type="button"
                  className={`btn-glass btn-compact ${
                    subExplodePercent === 0 ? 'active' : ''
                  }`}
                  onClick={() => setSubExplode(0)}
                >
                  מורכב
                </button>
                <button
                  type="button"
                  className={`btn-glass btn-compact ${
                    subExplodePercent === 100 ? 'active' : ''
                  }`}
                  onClick={() => setSubExplode(1)}
                >
                  מפורק לגמרי
                </button>
              </div>
            </div>
          </section>

          <section className="panel-section">
            <div className="toggle-stack">
              <button
                type="button"
                className={`primary-cta-btn ${simulate ? 'active' : ''}`}
                onClick={() => setSimulate((prev) => !prev)}
                aria-pressed={simulate}
              >
                {simulate ? <Pause size={15} /> : <Play size={15} />}
                <span>
                  {simulate ? 'השהה אנימציה' : 'הפעל אנימציית פעולה'}
                </span>
              </button>

              <button
                type="button"
                className={`toggle-row-card ${cutaway ? 'is-active' : ''}`}
                onClick={() => setCutaway((prev) => !prev)}
                aria-pressed={cutaway}
              >
                <span className="toggle-row-label">
                  <span className="toggle-row-icon" aria-hidden="true">
                    <Scissors size={14} />
                  </span>
                  <span>חתך פנימי לחלק</span>
                </span>
                <span className="switch-track" aria-hidden="true" />
              </button>
            </div>
          </section>
        </aside>

        {/* Left-Side Technical Breakdown Panel (Grades 7-9 + 2 Tabs) */}
        <article
          key={partInfo.id}
          className="inspect-left-panel glass-panel-strong ui-interactive animate-fade-in"
          aria-label={`ניתוח של ${partInfo.name}`}
        >
          <div
            className="card-accent-strip"
            style={{
              background: `linear-gradient(90deg, ${partInfo.accentColor}, rgba(56, 189, 248, 0.45))`,
            }}
            aria-hidden="true"
          />

          <header className="part-summary-header">
            <div>
              <div className="part-summary-badges">
                <span className="meta-pill">{partInfo.categoryLabel}</span>
                <span className="meta-pill">{partInfo.locationLabel}</span>
              </div>
              <h2 className="part-summary-title">{partInfo.name}</h2>
              <span className="part-summary-eng mono-label">
                {partInfo.englishName}
              </span>
            </div>
          </header>

          {/* Grades 7-9 Highlight Cards: Why It Matters + Key Number Fact */}
          <div className="inspect-highlights">
            <div className="why-matters-box">
              <span className="highlight-label">
                <Info size={13} />
                <span>למה החלק הזה חשוב?</span>
              </span>
              <p className="highlight-text">{partInfo.whyItMatters}</p>
            </div>

            <div className="key-fact-box">
              <span className="highlight-label is-fact">
                <Hash size={13} />
                <span>עובדת מפתח מספרית</span>
              </span>
              <p className="highlight-text">{partInfo.keyNumberFact}</p>
            </div>
          </div>

          {/* 2 Clean RTL Tabs */}
          <div
            className="two-tab-bar"
            role="tablist"
            aria-label="לשוניות חקר החלק"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'composition'}
              className={`tab-btn ${
                activeTab === 'composition' ? 'is-active' : ''
              }`}
              onClick={() => setActiveTab('composition')}
            >
              <Layers size={14} />
              <span>ממה הוא מורכב</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'how-it-works'}
              className={`tab-btn ${
                activeTab === 'how-it-works' ? 'is-active' : ''
              }`}
              onClick={() => setActiveTab('how-it-works')}
            >
              <Cog size={14} />
              <span>איך זה עובד</span>
            </button>
          </div>

          <div className="panel-scroll-body">
            {activeTab === 'composition' ? (
              <>
                <p className="part-summary-text">{partInfo.engineeringRole}</p>

                <div className="panel-section-header" style={{ marginBottom: 2 }}>
                  <span className="panel-section-title">
                    <Cpu size={14} />
                    <span>לחץ על תת-רכיב כדי להדגיש אותו במודל</span>
                  </span>
                  <span className="count-pill">
                    {partInfo.subComponents.length}
                  </span>
                </div>

                {partInfo.subComponents.map((sub, idx) => {
                  const isSelected = selectedSubId === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      className={`subcomp-card ${
                        isSelected ? 'is-selected' : ''
                      }`}
                      onClick={() =>
                        setSelectedSubId((prev) =>
                          prev === sub.id ? null : sub.id
                        )
                      }
                      aria-pressed={isSelected}
                    >
                      <div className="subcomp-head">
                        <span className="step-circle">{idx + 1}</span>
                        <span className="subcomp-title">{sub.name}</span>
                      </div>
                      <span className="subcomp-material">
                        חומר גלם: {sub.material}
                      </span>
                      <p className="subcomp-role">תפקיד: {sub.role}</p>
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                {partInfo.howItWorksSteps.map((step) => (
                  <div key={step.step} className="how-step-card">
                    <div className="subcomp-head">
                      <span className="step-circle">{step.step}</span>
                      <span className="subcomp-title">{step.title}</span>
                    </div>
                    <p className="subcomp-role">{step.detail}</p>
                  </div>
                ))}

                {/* Operating Conditions Cards */}
                <div
                  className="panel-section-header"
                  style={{ marginTop: 4, marginBottom: 2 }}
                >
                  <span className="panel-section-title">
                    <span>תנאי עבודה אופייניים</span>
                  </span>
                </div>

                <div className="conditions-grid">
                  <div className="condition-tile">
                    <span className="condition-label">טמפרטורת פעולה</span>
                    <span className="condition-value">
                      {partInfo.operatingConditions.temperature}
                    </span>
                  </div>
                  <div className="condition-tile">
                    <span className="condition-label">לחץ עבודה</span>
                    <span className="condition-value">
                      {partInfo.operatingConditions.pressure}
                    </span>
                  </div>
                  <div className="condition-tile is-wide">
                    <span className="condition-label">
                      {partInfo.operatingConditions.keyMetricLabel}
                    </span>
                    <span className="condition-value">
                      {partInfo.operatingConditions.keyMetricValue}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </article>
      </div>
    </>
  );
}

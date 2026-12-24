import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import {
  ChevronLeft,
  ChevronRight,
  Cpu,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Rocket,
  RotateCcw,
  SlidersHorizontal,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import {
  ROCKET_TYPE_LIST,
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';
import { ROCKET_PARTS_DATA } from '../../data/rocketPartsData';
import {
  DynamicCameraFramer,
  StudioEnvironment,
} from '../rockets/rocketCommon';
import { LiquidRocketModel } from '../rockets/LiquidRocketModel';
import { SolidRocketModel } from '../rockets/SolidRocketModel';
import { HybridRocketModel } from '../rockets/HybridRocketModel';

export interface AssemblyModeViewProps {
  rocketType: RocketPropulsionType;
  onChangeRocketType: (type: RocketPropulsionType) => void;
  selectedPartId: string | null;
  onSelectPart: (id: string | null) => void;
  onInspectPart: (id: string) => void;
}

export function AssemblyModeView({
  rocketType,
  onChangeRocketType,
  selectedPartId,
  onSelectPart,
  onInspectPart,
}: AssemblyModeViewProps) {
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [cutawayMode, setCutawayMode] = useState(false);
  const [showLabels, setShowLabels] = useState(false);
  const [hiddenParts, setHiddenParts] = useState<Record<string, boolean>>({});
  const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(false);
  const [resetCount, setResetCount] = useState(0);

  const rocketGroupRef = useRef<THREE.Group>(null);

  const rocketConfig = ROCKET_TYPES[rocketType];
  const parts = rocketConfig.parts;
  const explodePercent = Math.round(explodeAmount * 100);

  const hiddenCount = useMemo(
    () => parts.filter((part) => Boolean(hiddenParts[part.id])).length,
    [parts, hiddenParts]
  );

  const selectedLayout = selectedPartId
    ? rocketConfig.partsById[selectedPartId] ?? null
    : null;
  const selectedPartInfo = selectedPartId
    ? ROCKET_PARTS_DATA[selectedPartId] ?? null
    : null;

  const focusTarget = useMemo<[number, number, number] | null>(() => {
    if (!selectedLayout) {
      return null;
    }
    return [
      selectedLayout.explodedOffset[0] * explodeAmount,
      selectedLayout.worldCenterY +
        selectedLayout.explodedOffset[1] * explodeAmount,
      selectedLayout.explodedOffset[2] * explodeAmount,
    ];
  }, [selectedLayout, explodeAmount]);

  const handleSwitchRocket = (nextType: RocketPropulsionType) => {
    if (nextType === rocketType) {
      return;
    }
    setExplodeAmount(0);
    setCutawayMode(false);
    setHiddenParts({});
    onSelectPart(null);
    onChangeRocketType(nextType);
    setResetCount((c) => c + 1);
  };

  const handleResetCamera = () => {
    onSelectPart(null);
    setResetCount((c) => c + 1);
  };

  const handleToggleHidePart = (id: string) => {
    setHiddenParts((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const sliderTrackBg = `linear-gradient(to left, #38bdf8 0%, #6366f1 ${explodePercent}%, rgba(51, 65, 85, 0.85) ${explodePercent}%, rgba(51, 65, 85, 0.85) 100%)`;

  const modelProps = {
    explodeAmount,
    cutawayMode,
    showLabels,
    selectedPartId,
    hiddenParts,
    onSelectPart: (id: string) => onSelectPart(id),
    onDoubleClickPart: (id: string) => onInspectPart(id),
  };

  return (
    <>
      {/* Full-Bleed 3D Studio Viewport */}
      <div className="canvas-viewport">
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: [16, 2, 28], fov: 40, near: 0.1, far: 300 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onPointerMissed={() => onSelectPart(null)}
        >
          <StudioEnvironment
            floorY={rocketConfig.floorY}
            showFloor
            showStars
          />

          <group ref={rocketGroupRef}>
            {rocketType === 'liquid' && <LiquidRocketModel {...modelProps} />}
            {rocketType === 'solid' && <SolidRocketModel {...modelProps} />}
            {rocketType === 'hybrid' && <HybridRocketModel {...modelProps} />}
          </group>

          <DynamicCameraFramer
            targetRef={rocketGroupRef}
            frameKey={`${rocketType}-${resetCount}`}
            padding={1.48}
            explodeAmount={explodeAmount}
            focusTarget={focusTarget}
            focusDistance={selectedLayout ? selectedLayout.cameraDistance : null}
            minDistance={4.5}
            maxDistance={68}
          />
        </Canvas>
      </div>

      {/* Prominent 3-Way Rocket Type Switcher below TopNav */}
      <div className="ui-overlay-layer">
        <div
          className="subbar-center glass-panel ui-interactive"
          role="tablist"
          aria-label="בחירת סוג הנעה"
        >
          <div className="propulsion-switcher">
            {ROCKET_TYPE_LIST.map((cfg) => {
              const isActive = cfg.id === rocketType;
              return (
                <button
                  key={cfg.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`propulsion-pill-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => handleSwitchRocket(cfg.id)}
                  title={cfg.subtitle}
                >
                  <span
                    className="propulsion-dot"
                    style={{
                      backgroundColor: cfg.accentColor,
                      color: cfg.accentColor,
                    }}
                    aria-hidden="true"
                  />
                  {cfg.id === 'liquid' && <Droplets size={14} />}
                  {cfg.id === 'solid' && <Flame size={14} />}
                  {cfg.id === 'hybrid' && <Zap size={14} />}
                  <span>{cfg.shortName}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Right RTL Control Drawer */}
        <aside
          className={`studio-drawer-anchor ${
            isDrawerCollapsed ? 'is-collapsed' : ''
          }`}
          aria-label="לוח בקרה לתצוגת פירוק והרכבה"
        >
          <button
            type="button"
            className="drawer-collapse-tab"
            onClick={() => setIsDrawerCollapsed((prev) => !prev)}
            aria-expanded={!isDrawerCollapsed}
            aria-label={isDrawerCollapsed ? 'פתח לוח בקרה' : 'כווץ לוח בקרה'}
            title={isDrawerCollapsed ? 'פתח לוח בקרה' : 'כווץ לוח בקרה'}
          >
            {isDrawerCollapsed ? (
              <ChevronLeft size={18} />
            ) : (
              <ChevronRight size={18} />
            )}
          </button>

          <div className="studio-drawer glass-panel">
            {/* Exploded View Slider */}
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <SlidersHorizontal size={14} />
                  <span>מצב פירוק והרכבה</span>
                </span>
                <span className="value-badge" aria-live="polite">
                  {explodePercent}%
                </span>
              </div>

              <div className="slider-control-group">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={explodePercent}
                  aria-label="שיעור פירוק הרקטה"
                  style={{ background: sliderTrackBg }}
                  onChange={(e) => setExplodeAmount(Number(e.target.value) / 100)}
                />

                <div className="btn-pair">
                  <button
                    type="button"
                    className={`btn-glass btn-compact ${
                      explodePercent === 0 ? 'active' : ''
                    }`}
                    onClick={() => setExplodeAmount(0)}
                  >
                    <Minimize2 size={13} />
                    <span>הרכב הכל</span>
                  </button>
                  <button
                    type="button"
                    className={`btn-glass btn-compact ${
                      explodePercent === 100 ? 'active' : ''
                    }`}
                    onClick={() => setExplodeAmount(1)}
                  >
                    <Maximize2 size={13} />
                    <span>פרק הכל</span>
                  </button>
                </div>
              </div>
            </section>

            {/* View Mode Toggles + Reset Camera */}
            <section className="panel-section">
              <div className="toggle-stack">
                <button
                  type="button"
                  className={`toggle-row-card ${cutawayMode ? 'is-active' : ''}`}
                  onClick={() => setCutawayMode((prev) => !prev)}
                  aria-pressed={cutawayMode}
                >
                  <span className="toggle-row-label">
                    <span className="toggle-row-icon" aria-hidden="true">
                      <Layers size={14} />
                    </span>
                    <span>מצב חתך / שקיפות (X-Ray)</span>
                  </span>
                  <span className="switch-track" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className={`toggle-row-card ${showLabels ? 'is-active' : ''}`}
                  onClick={() => setShowLabels((prev) => !prev)}
                  aria-pressed={showLabels}
                >
                  <span className="toggle-row-label">
                    <span className="toggle-row-icon" aria-hidden="true">
                      <Tag size={14} />
                    </span>
                    <span>תוויות חלקים</span>
                  </span>
                  <span className="switch-track" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className="btn-glass btn-compact"
                  onClick={handleResetCamera}
                  style={{ width: '100%' }}
                >
                  <RotateCcw size={13} />
                  <span>איפוס מצלמה</span>
                </button>
              </div>
            </section>

            {/* Dynamic Per-Model Parts List */}
            <section className="parts-list-section" aria-label="רשימת רכיבים">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Rocket size={14} />
                  <span>רכיבי {rocketConfig.name}</span>
                </span>
                <div className="parts-header-tools">
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      className="show-all-pill"
                      onClick={() => setHiddenParts({})}
                    >
                      הצג הכל
                    </button>
                  )}
                  <span className="count-pill">{parts.length}</span>
                </div>
              </div>

              <div
                key={rocketType}
                className="parts-scroll-list"
                role="list"
              >
                {parts.map((layout) => {
                  const info = ROCKET_PARTS_DATA[layout.id];
                  const isSelected = selectedPartId === layout.id;
                  const isHidden = Boolean(hiddenParts[layout.id]);
                  const accent = info?.accentColor ?? rocketConfig.accentColor;

                  return (
                    <div
                      key={layout.id}
                      role="listitem"
                      className={`part-item-row ${
                        isSelected ? 'is-selected' : ''
                      } ${isHidden ? 'is-hidden' : ''}`}
                    >
                      <button
                        type="button"
                        className="part-item-select"
                        onClick={() => onSelectPart(layout.id)}
                        aria-current={isSelected ? 'true' : undefined}
                      >
                        <span
                          className="part-dot"
                          style={{ backgroundColor: accent, color: accent }}
                          aria-hidden="true"
                        />
                        <span className="part-item-text">
                          <span className="part-item-name">{layout.name}</span>
                          <span className="part-item-cat">
                            {info?.categoryLabel ?? rocketConfig.shortName}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        className={`part-vis-btn ${
                          isHidden ? 'is-hidden' : ''
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleHidePart(layout.id);
                        }}
                        aria-label={
                          isHidden
                            ? `הצג את ${layout.name}`
                            : `הסתר את ${layout.name}`
                        }
                        title={isHidden ? 'הצג רכיב' : 'הסתר רכיב'}
                      >
                        {isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </aside>

        {/* Floating Bottom-Left Summary Card on Part Selection */}
        {selectedPartInfo && (
          <article
            key={selectedPartInfo.id}
            className="part-summary-card glass-panel-strong ui-interactive animate-fade-in"
            aria-label={`תקציר רכיב ${selectedPartInfo.name}`}
          >
            <div
              className="card-accent-strip"
              style={{
                background: `linear-gradient(90deg, ${selectedPartInfo.accentColor}, rgba(56, 189, 248, 0.45))`,
              }}
              aria-hidden="true"
            />
            <header className="part-summary-header">
              <div>
                <div className="part-summary-badges">
                  <span className="meta-pill">
                    {selectedPartInfo.categoryLabel}
                  </span>
                  <span className="meta-pill">
                    {selectedPartInfo.locationLabel}
                  </span>
                </div>
                <h2 className="part-summary-title">{selectedPartInfo.name}</h2>
                <span className="part-summary-eng mono-label">
                  {selectedPartInfo.englishName}
                </span>
              </div>
              <button
                type="button"
                className="icon-close-btn"
                onClick={() => onSelectPart(null)}
                aria-label="סגור חלונית תקציר"
                title="סגור"
              >
                <X size={15} />
              </button>
            </header>

            <div className="part-summary-body">
              <p className="part-summary-text">
                {selectedPartInfo.shortSummary}
              </p>
              <p className="part-summary-text">
                {selectedPartInfo.engineeringRole}
              </p>
            </div>

            <footer className="part-summary-footer">
              <button
                type="button"
                className="primary-cta-btn"
                onClick={() => onInspectPart(selectedPartInfo.id)}
              >
                <Cpu size={15} />
                <span>חקור חלק בנפרד</span>
              </button>
            </footer>
          </article>
        )}

        {!selectedPartInfo && (
          <div className="canvas-hint-pill glass-pill" aria-hidden="true">
            <span>גרירה לסיבוב</span>
            <span>|</span>
            <span>גלגלת להתקרבות</span>
            <span>|</span>
            <span>לחיצה על רכיב למידע או לחיצה כפולה לחקר מבודד</span>
          </div>
        )}
      </div>
    </>
  );
}

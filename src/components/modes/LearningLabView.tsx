import { useCallback, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cpu,
  Droplets,
  Flame,
  HelpCircle,
  RefreshCw,
  Rocket,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  BUILDER_CONFIGS,
  getBuilderRejectionReason,
  ROCKET_TYPE_LIST,
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';
import {
  PART_CATEGORY_LABELS,
  PRESENCE_STATUS_LABELS,
  ROCKET_PARTS_DATA,
  ROCKET_PARTS_LIST,
  type PartCategory,
  type PresenceStatus,
} from '../../data/rocketPartsData';
import {
  DynamicCameraFramer,
  StudioEnvironment,
  type BlueprintSlotState,
} from '../rockets/rocketCommon';
import { LiquidRocketModel } from '../rockets/LiquidRocketModel';
import { SolidRocketModel } from '../rockets/SolidRocketModel';
import { HybridRocketModel } from '../rockets/HybridRocketModel';
import { PartPreviewTurntable } from '../parts/PartInspectorModels';

export interface LearningLabViewProps {
  rocketType: RocketPropulsionType;
  onChangeRocketType: (type: RocketPropulsionType) => void;
  onLaunchBuiltRocket: (
    type: RocketPropulsionType,
    missingParts?: string[]
  ) => void;
  onInspectPart: (rocketType: RocketPropulsionType, partId: string) => void;
}

type LearningSubTab = 'library' | 'builder';
type CategoryFilter = 'all' | PartCategory;

interface BuilderFeedback {
  type: 'success' | 'error';
  message: string;
  key: number;
}

function deterministicShuffle(ids: readonly string[], seedStr: string): string[] {
  const arr = [...ids];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = arr.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function statusClass(status: PresenceStatus): string {
  if (status === 'yes') return 'is-yes';
  if (status === 'partial') return 'is-partial';
  return 'is-no';
}

export function LearningLabView({
  rocketType,
  onChangeRocketType,
  onLaunchBuiltRocket,
  onInspectPart,
}: LearningLabViewProps) {
  const [subTab, setSubTab] = useState<LearningSubTab>('library');

  // --- Tab A: Learning Library state ---
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [selectedLibraryPartId, setSelectedLibraryPartId] = useState<string>(
    ROCKET_PARTS_LIST[0].id
  );
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});

  // --- Tab B: Builder Lab state ---
  const [builderRocketType, setBuilderRocketType] =
    useState<RocketPropulsionType>(rocketType);
  const [placedPartIds, setPlacedPartIds] = useState<string[]>([]);
  const [errorPartId, setErrorPartId] = useState<string | null>(null);
  const [errorSlotId, setErrorSlotId] = useState<string | null>(null);
  const [builderFeedback, setBuilderFeedback] =
    useState<BuilderFeedback | null>(null);
  const [builderResetCount, setBuilderResetCount] = useState(0);
  const errorTimerRef = useRef<number | null>(null);
  const builderGroupRef = useRef<THREE.Group>(null);

  const filteredLibraryParts = useMemo(() => {
    if (categoryFilter === 'all') {
      return ROCKET_PARTS_LIST;
    }
    return ROCKET_PARTS_LIST.filter((p) => p.category === categoryFilter);
  }, [categoryFilter]);

  const activeLibraryPart =
    ROCKET_PARTS_DATA[selectedLibraryPartId] ?? ROCKET_PARTS_LIST[0];
  const selectedQuizAnswer = quizAnswers[activeLibraryPart.id];

  // Builder configuration & pool
  const builderConfig = BUILDER_CONFIGS[builderRocketType];
  const builderRocketConfig = ROCKET_TYPES[builderRocketType];

  const builderPickerIds = useMemo(() => {
    const combined = [
      ...builderConfig.validPartIds,
      ...builderConfig.distractorPartIds,
    ];
    return deterministicShuffle(
      combined,
      `${builderRocketType}-${builderResetCount}`
    );
  }, [builderConfig, builderRocketType, builderResetCount]);

  const placedSet = useMemo(() => new Set(placedPartIds), [placedPartIds]);
  const totalRequired = builderConfig.validPartIds.length;
  const isBuildComplete = placedPartIds.length >= totalRequired;
  const missingBuilderParts = useMemo(
    () => builderConfig.validPartIds.filter((id) => !placedSet.has(id)),
    [builderConfig.validPartIds, placedSet]
  );
  const buildProgressPercent = Math.round(
    (placedPartIds.length / totalRequired) * 100
  );

  const blueprintSlots = useMemo<Record<string, BlueprintSlotState>>(() => {
    const map: Record<string, BlueprintSlotState> = {};
    for (const partId of builderConfig.validPartIds) {
      if (placedSet.has(partId)) {
        map[partId] = 'placed';
      } else if (errorSlotId === partId) {
        map[partId] = 'error';
      } else {
        map[partId] = 'empty';
      }
    }
    return map;
  }, [builderConfig.validPartIds, placedSet, errorSlotId]);

  const clearErrorHighlight = useCallback(() => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
  }, []);

  const handleSwitchBuilderRocket = (nextType: RocketPropulsionType) => {
    clearErrorHighlight();
    setBuilderRocketType(nextType);
    onChangeRocketType(nextType);
    setPlacedPartIds([]);
    setErrorPartId(null);
    setErrorSlotId(null);
    setBuilderFeedback(null);
    setBuilderResetCount((c) => c + 1);
  };

  const handleRestartBuilder = () => {
    clearErrorHighlight();
    setPlacedPartIds([]);
    setErrorPartId(null);
    setErrorSlotId(null);
    setBuilderFeedback(null);
    setBuilderResetCount((c) => c + 1);
  };

  const handlePickBuilderPart = (partId: string) => {
    if (placedSet.has(partId)) {
      return;
    }

    const isValid = builderConfig.validPartIds.includes(partId);
    const partInfo = ROCKET_PARTS_DATA[partId];

    if (isValid) {
      clearErrorHighlight();
      setErrorPartId(null);
      setErrorSlotId(null);
      setPlacedPartIds((prev) => [...prev, partId]);
      setBuilderFeedback({
        type: 'success',
        message: `הרכיב "${partInfo?.name ?? partId}" הותקן בהצלחה במקומו בתרשים.`,
        key: Date.now(),
      });
    } else {
      const reason = getBuilderRejectionReason(builderRocketType, partId);
      const nextEmptySlot =
        builderConfig.slots.find((s) => !placedSet.has(s.partId))?.partId ??
        null;
      setErrorPartId(partId);
      setErrorSlotId(nextEmptySlot);
      setBuilderFeedback({
        type: 'error',
        message: reason,
        key: Date.now(),
      });
      clearErrorHighlight();
      errorTimerRef.current = window.setTimeout(() => {
        setErrorPartId(null);
        setErrorSlotId(null);
        errorTimerRef.current = null;
      }, 900);
    }
  };

  const handleClickBlueprintSlot = (slotPartId: string) => {
    if (placedSet.has(slotPartId)) {
      return;
    }
    const slotInfo = ROCKET_PARTS_DATA[slotPartId];
    setBuilderFeedback({
      type: 'success',
      message: `עמדה פנויה עבור חלק מקטגוריית ${slotInfo?.categoryLabel ?? 'מבנה'} (${slotInfo?.locationLabel ?? ''}). בחר את החלק המתאים מרשימת החלקים.`,
      key: Date.now(),
    });
  };

  const builderModelProps = {
    explodeAmount: 0,
    cutawayMode: false,
    showLabels: false,
    selectedPartId: null,
    blueprintSlots,
    onClickSlot: handleClickBlueprintSlot,
  };

  return (
    <div className="learning-lab-root">
      {/* Top 2-Tab Switch: Learning Library | Builder Lab */}
      <div className="learning-subtabs-bar">
        <div
          className="learning-subtabs-pill glass-panel"
          role="tablist"
          aria-label="אזור למידה והרכבה עצמית"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'library'}
            className={`learning-subtab-btn ${
              subTab === 'library' ? 'is-active' : ''
            }`}
            onClick={() => setSubTab('library')}
          >
            <BookOpen size={15} />
            <span>ספריית למידה</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'builder'}
            className={`learning-subtab-btn ${
              subTab === 'builder' ? 'is-active' : ''
            }`}
            onClick={() => setSubTab('builder')}
          >
            <Wrench size={15} />
            <span>סדנת הרכבה</span>
          </button>
        </div>
      </div>

      {subTab === 'library' ? (
        /* TAB A: Learning Library */
        <div className="library-layout">
          <section
            className="library-catalog-panel glass-panel"
            aria-label="קטלוג רכיבי רקטות"
          >
            <div
              className="category-filter-bar"
              role="group"
              aria-label="סינון לפי קטגוריה"
            >
              <button
                type="button"
                className={`filter-pill-btn ${
                  categoryFilter === 'all' ? 'is-active' : ''
                }`}
                onClick={() => setCategoryFilter('all')}
              >
                כל הרכיבים ({ROCKET_PARTS_LIST.length})
              </button>
              {(
                ['structure', 'payload-avionics', 'propulsion'] as PartCategory[]
              ).map((cat) => {
                const count = ROCKET_PARTS_LIST.filter(
                  (p) => p.category === cat
                ).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    className={`filter-pill-btn ${
                      categoryFilter === cat ? 'is-active' : ''
                    }`}
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {PART_CATEGORY_LABELS[cat]} ({count})
                  </button>
                );
              })}
            </div>

            <div className="library-cards-grid">
              {filteredLibraryParts.map((part) => {
                const isSelected = activeLibraryPart.id === part.id;
                const parentRocket = ROCKET_TYPES[part.rocketType];
                return (
                  <button
                    key={part.id}
                    type="button"
                    className={`library-part-card ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    onClick={() => setSelectedLibraryPartId(part.id)}
                  >
                    <div className="library-card-top">
                      <span className="meta-pill">{part.categoryLabel}</span>
                      <span
                        className="meta-pill"
                        style={{
                          borderColor: `${parentRocket.accentColor}55`,
                          color: parentRocket.accentColor,
                        }}
                      >
                        {parentRocket.shortName}
                      </span>
                    </div>
                    <h3 className="library-card-title">{part.name}</h3>
                    <p className="library-card-summary">{part.shortSummary}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Left Detail View: Rotating 3D Preview + Why It Matters + Comparison Table + Quiz */}
          <aside
            key={activeLibraryPart.id}
            className="library-detail-panel glass-panel-strong animate-fade-in"
            aria-label={`כרטיס לימוד עבור ${activeLibraryPart.name}`}
          >
            <div className="library-preview-stage">
              <PartPreviewTurntable
                partId={activeLibraryPart.id}
                height={200}
              />
            </div>

            <div className="library-detail-scroll">
              <div>
                <div className="part-summary-badges">
                  <span className="meta-pill">
                    {activeLibraryPart.categoryLabel}
                  </span>
                  <span className="meta-pill">
                    {ROCKET_TYPES[activeLibraryPart.rocketType].name}
                  </span>
                </div>
                <h2 className="part-summary-title">{activeLibraryPart.name}</h2>
                <span className="part-summary-eng mono-label">
                  {activeLibraryPart.englishName}
                </span>
              </div>

              <p className="part-summary-text">
                {activeLibraryPart.whyItMatters}
              </p>

              <div className="key-fact-box">
                <span className="highlight-label is-fact">
                  <span>עובדת מפתח מספרית</span>
                </span>
                <p className="highlight-text">
                  {activeLibraryPart.keyNumberFact}
                </p>
              </div>

              {/* Comparison Table: "באילו רקטות החלק קיים" */}
              <div>
                <div className="panel-section-header" style={{ marginBottom: 6 }}>
                  <span className="panel-section-title">
                    <span>באילו רקטות החלק קיים</span>
                  </span>
                </div>

                <table className="comparison-table">
                  <thead>
                    <tr>
                      <th>דלק נוזלי</th>
                      <th>דלק מוצק</th>
                      <th>היברידית</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <span
                          className={`status-tag ${statusClass(
                            activeLibraryPart.presentInRockets.liquid
                          )}`}
                        >
                          {
                            PRESENCE_STATUS_LABELS[
                              activeLibraryPart.presentInRockets.liquid
                            ]
                          }
                        </span>
                      </td>
                      <td>
                        <span
                          className={`status-tag ${statusClass(
                            activeLibraryPart.presentInRockets.solid
                          )}`}
                        >
                          {
                            PRESENCE_STATUS_LABELS[
                              activeLibraryPart.presentInRockets.solid
                            ]
                          }
                        </span>
                      </td>
                      <td>
                        <span
                          className={`status-tag ${statusClass(
                            activeLibraryPart.presentInRockets.hybrid
                          )}`}
                        >
                          {
                            PRESENCE_STATUS_LABELS[
                              activeLibraryPart.presentInRockets.hybrid
                            ]
                          }
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <p
                  className="part-summary-text"
                  style={{ marginTop: 6, fontSize: '0.76rem' }}
                >
                  {activeLibraryPart.presentInRockets.comparisonNote}
                </p>
              </div>

              {/* Interactive Comprehension Question */}
              <div className="quiz-box">
                <div className="panel-section-title">
                  <HelpCircle size={14} />
                  <span>שאלת הבנה אינטראקטיבית</span>
                </div>

                <p className="quiz-question">
                  {activeLibraryPart.quiz.question}
                </p>

                <div className="quiz-options">
                  {activeLibraryPart.quiz.options.map((opt, idx) => {
                    const isAnswered = selectedQuizAnswer !== undefined;
                    const isCorrect =
                      idx === activeLibraryPart.quiz.correctIndex;
                    const isPicked = selectedQuizAnswer === idx;

                    let stateCls = '';
                    if (isAnswered) {
                      if (isCorrect) stateCls = 'is-correct';
                      else if (isPicked) stateCls = 'is-wrong';
                    }

                    return (
                      <button
                        key={opt}
                        type="button"
                        className={`quiz-option-btn ${stateCls}`}
                        onClick={() =>
                          setQuizAnswers((prev) => ({
                            ...prev,
                            [activeLibraryPart.id]: idx,
                          }))
                        }
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>

                {selectedQuizAnswer !== undefined && (
                  <div
                    className={`quiz-explanation animate-fade-in ${
                      selectedQuizAnswer === activeLibraryPart.quiz.correctIndex
                        ? 'is-correct'
                        : 'is-wrong'
                    }`}
                    role="status"
                  >
                    <strong>
                      {selectedQuizAnswer ===
                      activeLibraryPart.quiz.correctIndex
                        ? 'תשובה נכונה: '
                        : 'תשובה שגויה: '}
                    </strong>
                    {activeLibraryPart.quiz.explanation}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="primary-cta-btn"
                onClick={() =>
                  onInspectPart(
                    activeLibraryPart.rocketType,
                    activeLibraryPart.id
                  )
                }
              >
                <Cpu size={15} />
                <span>פתח חלק זה בחקר המבודד</span>
              </button>
            </div>
          </aside>
        </div>
      ) : (
        /* TAB B: Builder Lab */
        <div className="builder-layout">
          {/* Right-Side Rocket Selector + Shuffled Parts Picker */}
          <aside
            className="builder-picker-panel glass-panel"
            aria-label="סדנת הרכבה ובחירת רכיבים"
          >
            <section className="panel-section">
              <div className="panel-section-header">
                <span className="panel-section-title">
                  <Wrench size={14} />
                  <span>בחר דגם רקטה לבנייה</span>
                </span>
                <button
                  type="button"
                  className="show-all-pill"
                  onClick={handleRestartBuilder}
                  title="אפס את ההרכבה"
                >
                  אפס
                </button>
              </div>

              <div
                className="sim-type-grid"
                role="group"
                aria-label="סוג רקטה לבנייה"
              >
                {ROCKET_TYPE_LIST.map((cfg) => (
                  <button
                    key={cfg.id}
                    type="button"
                    className={`sim-type-btn ${
                      builderRocketType === cfg.id ? 'is-active' : ''
                    }`}
                    onClick={() => handleSwitchBuilderRocket(cfg.id)}
                  >
                    {cfg.shortName}
                  </button>
                ))}
              </div>

              <div
                className="slider-label-row"
                style={{ marginTop: 10, fontSize: '0.76rem' }}
              >
                <span>
                  הורכבו {placedPartIds.length} מתוך {totalRequired} רכיבים
                </span>
                <span className="mono-label">{buildProgressPercent}%</span>
              </div>
              <div
                className="builder-progress-bar"
                role="progressbar"
                aria-valuenow={placedPartIds.length}
                aria-valuemin={0}
                aria-valuemax={totalRequired}
              >
                <div
                  className="builder-progress-fill"
                  style={{ width: `${buildProgressPercent}%` }}
                />
              </div>
            </section>

            {builderFeedback && (
              <div
                key={builderFeedback.key}
                className={`builder-feedback-box ${
                  builderFeedback.type === 'success'
                    ? 'is-success animate-fade-in'
                    : 'is-error animate-shake'
                }`}
                role="status"
                aria-live="polite"
              >
                {builderFeedback.type === 'success' ? (
                  <CheckCircle2 size={15} />
                ) : (
                  <AlertCircle size={15} />
                )}
                <span>{builderFeedback.message}</span>
              </div>
            )}

            <div className="builder-parts-scroll">
              <p
                className="part-summary-text"
                style={{ fontSize: '0.74rem', marginBottom: 4 }}
              >
                בחר את הרכיבים המתאימים למבנה {builderRocketConfig.name}. רכיבים
                ממערכת הנעה אחרת יידחו עם הסבר מדעי:
              </p>

              {builderPickerIds.map((partId) => {
                const info = ROCKET_PARTS_DATA[partId];
                if (!info) {
                  return null;
                }
                const isPlaced = placedSet.has(partId);
                const isError = errorPartId === partId;

                return (
                  <button
                    key={partId}
                    type="button"
                    disabled={isPlaced}
                    className={`builder-part-btn ${
                      isPlaced ? 'is-placed' : ''
                    } ${isError ? 'is-error animate-shake' : ''}`}
                    onClick={() => handlePickBuilderPart(partId)}
                  >
                    <span className="part-item-text">
                      <span className="part-item-name">{info.name}</span>
                      <span className="part-item-cat">
                        {info.categoryLabel}
                      </span>
                    </span>
                    {isPlaced ? (
                      <CheckCircle2 size={16} color="#34d399" />
                    ) : (
                      <span
                        className="part-dot"
                        style={{
                          backgroundColor: info.accentColor,
                          color: info.accentColor,
                        }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Failure-Testing Launch CTA when partially assembled */}
            {placedPartIds.length >= 1 && !isBuildComplete && (
              <div className="builder-failure-footer">
                <button
                  type="button"
                  className="btn-glass builder-test-fail-btn"
                  onClick={() =>
                    onLaunchBuiltRocket(builderRocketType, missingBuilderParts)
                  }
                >
                  <AlertTriangle size={14} />
                  <span>שגר בכל זאת (בדיקת כשל)</span>
                </button>
              </div>
            )}
          </aside>

          {/* Left/Center 3D Blueprint Canvas */}
          <section
            className="builder-stage-panel glass-panel"
            aria-label="תרשים תלת-מימדי לבניית הרקטה"
          >
            <Canvas
              shadows
              dpr={[1, 2]}
              camera={{ position: [15, 2, 26], fov: 40, near: 0.1, far: 300 }}
              gl={{
                antialias: true,
                powerPreference: 'high-performance',
                toneMapping: THREE.ACESFilmicToneMapping,
                toneMappingExposure: 1.08,
              }}
            >
              <StudioEnvironment
                floorY={builderRocketConfig.floorY}
                showFloor
                showStars
              />

              <group ref={builderGroupRef}>
                {builderRocketType === 'liquid' && (
                  <LiquidRocketModel {...builderModelProps} />
                )}
                {builderRocketType === 'solid' && (
                  <SolidRocketModel {...builderModelProps} />
                )}
                {builderRocketType === 'hybrid' && (
                  <HybridRocketModel {...builderModelProps} />
                )}
              </group>

              <DynamicCameraFramer
                targetRef={builderGroupRef}
                frameKey={`builder-${builderRocketType}-${builderResetCount}`}
                padding={1.48}
                minDistance={6}
                maxDistance={60}
              />
            </Canvas>

            {/* Top Badge inside Blueprint Stage */}
            <div
              style={{
                position: 'absolute',
                top: 12,
                right: 14,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '5px 12px',
                borderRadius: '999px',
                fontSize: '0.76rem',
                color: '#e0f2fe',
                pointerEvents: 'none',
              }}
              className="glass-pill"
            >
              {builderRocketType === 'liquid' && <Droplets size={13} />}
              {builderRocketType === 'solid' && <Flame size={13} />}
              {builderRocketType === 'hybrid' && <Zap size={13} />}
              <span>{builderConfig.title}</span>
            </div>

            {/* Completion Banner with Launch Handoff to Simulator */}
            {isBuildComplete && (
              <div className="builder-complete-banner glass-panel-strong animate-fade-in">
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    color: '#6ee7b7',
                    fontWeight: 700,
                    fontSize: '0.96rem',
                  }}
                >
                  <CheckCircle2 size={19} />
                  <span>
                    ההרכבה הושלמה: {builderRocketConfig.name} מוכנה לשיגור
                  </span>
                </div>
                <p className="part-summary-text" style={{ fontSize: '0.78rem' }}>
                  כל {totalRequired} הרכיבים הותקנו בהצלחה במקומם. העבר את הרקטה
                  ישירות לסימולטור כדי לבדוק את הביצועים שלה באוויר.
                </p>
                <div className="btn-pair">
                  <button
                    type="button"
                    className="launch-btn"
                    style={{ height: 36, fontSize: '0.8rem' }}
                    onClick={() => onLaunchBuiltRocket(builderRocketType, [])}
                  >
                    <Rocket size={15} />
                    <span>שגר את הרקטה שבניתי בסימולטור</span>
                  </button>
                  <button
                    type="button"
                    className="btn-glass btn-compact"
                    style={{ height: 36 }}
                    onClick={handleRestartBuilder}
                  >
                    <RefreshCw size={14} />
                    <span>בנייה מחדש</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

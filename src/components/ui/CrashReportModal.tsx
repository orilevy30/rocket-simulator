import { useState } from 'react';
import {
  AlertTriangle,
  Lightbulb,
  RotateCcw,
  Wrench,
} from 'lucide-react';
import type { CrashReport } from '../../physics/simulationEngine';

export interface CrashReportModalProps {
  report: CrashReport;
  onReturnToDesign: () => void;
}

export function CrashReportModal({
  report,
  onReturnToDesign,
}: CrashReportModalProps) {
  const [showFix, setShowFix] = useState(false);

  return (
    <div
      className="crash-modal-backdrop ui-interactive animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crash-report-title"
    >
      <div className="crash-modal-card glass-panel-strong">
        <div className="crash-accent-bar" aria-hidden="true" />

        <header className="crash-modal-header">
          <div className="crash-icon-badge" aria-hidden="true">
            <AlertTriangle size={20} />
          </div>
          <div>
            <span className="crash-tag-pill">ניתוח כשל טיסה</span>
            <h2 id="crash-report-title" className="crash-modal-title">
              דוח תקלה: למה הרקטה התרסקה?
            </h2>
          </div>
        </header>

        <div className="crash-modal-body">
          <p className="crash-headline">{report.headline}</p>

          <div className="crash-physics-box">
            <span className="crash-box-label">הסבר פיזיקלי</span>
            <p className="crash-physics-text">{report.physicsExplanation}</p>
          </div>

          {showFix && (
            <div className="crash-fix-box animate-fade-in" role="status">
              <div className="crash-fix-head">
                <Wrench size={14} />
                <span>המלצה לתיקון לפני השיגור הבא</span>
              </div>
              <p className="crash-fix-text">{report.fixRecommendation}</p>
            </div>
          )}
        </div>

        <footer className="crash-modal-footer">
          <button
            type="button"
            className={`btn-glass crash-fix-toggle ${showFix ? 'active' : ''}`}
            onClick={() => setShowFix((prev) => !prev)}
            aria-expanded={showFix}
          >
            <Lightbulb size={15} />
            <span>איך מתקנים?</span>
          </button>

          <button
            type="button"
            className="primary-cta-btn crash-return-btn"
            onClick={onReturnToDesign}
          >
            <RotateCcw size={15} />
            <span>חזור לתכנון ותקן</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

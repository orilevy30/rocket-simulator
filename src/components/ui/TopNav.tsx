import {
  Activity,
  BookOpen,
  Boxes,
  Cpu,
  Droplets,
  Flame,
  FlaskConical,
  Rocket,
  Zap,
} from 'lucide-react';
import {
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';

export type LabMode =
  | 'assembly'
  | 'inspection'
  | 'simulator'
  | 'learning'
  | 'water-lab';

export interface TopNavProps {
  activeMode: LabMode;
  onSelectMode: (mode: LabMode) => void;
  rocketType: RocketPropulsionType;
}

const MODE_TABS: {
  id: LabMode;
  label: string;
  icon: 'assembly' | 'inspection' | 'simulator' | 'learning' | 'water-lab';
}[] = [
  { id: 'assembly', label: 'פירוק והרכבה', icon: 'assembly' },
  { id: 'inspection', label: 'חקר חלקים', icon: 'inspection' },
  { id: 'simulator', label: 'סימולטור פיזיקה', icon: 'simulator' },
  { id: 'learning', label: 'למידה והרכבה עצמית', icon: 'learning' },
  { id: 'water-lab', label: 'פרויקט כיתה: רקטת מים', icon: 'water-lab' },
];

export function TopNav({
  activeMode,
  onSelectMode,
  rocketType,
}: TopNavProps) {
  const activeRocket = ROCKET_TYPES[rocketType];
  const isWaterLab = activeMode === 'water-lab';

  return (
    <header className="topnav glass-panel ui-interactive" role="banner">
      {/* Start (Right in RTL): Application Brand */}
      <div className="topnav-brand">
        <div className="topnav-logo" aria-hidden="true">
          <Rocket size={18} strokeWidth={2.1} />
        </div>
        <div className="topnav-titles">
          <h1 className="topnav-title">מעבדת רקטות חלל</h1>
          <span className="topnav-subtitle">
            מעבדה תלת-מימדית לחקר הנעה ושיגור
          </span>
        </div>
      </div>

      {/* Center: 5 Main Mode Navigation Buttons */}
      <nav
        className="topnav-modes"
        role="tablist"
        aria-label="מצבי המעבדה"
      >
        {MODE_TABS.map((tab) => {
          const isActive = activeMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`topnav-mode-btn ${isActive ? 'is-active' : ''} ${
                tab.id === 'water-lab' ? 'is-water-tab' : ''
              }`}
              onClick={() => onSelectMode(tab.id)}
            >
              {tab.icon === 'assembly' && <Boxes size={14} />}
              {tab.icon === 'inspection' && <Cpu size={14} />}
              {tab.icon === 'simulator' && <Activity size={14} />}
              {tab.icon === 'learning' && <BookOpen size={14} />}
              {tab.icon === 'water-lab' && <FlaskConical size={14} />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* End (Left in RTL): Subtle Active Propulsion Indicator Pill */}
      <div className="topnav-status">
        <div
          className="topnav-rocket-pill"
          title={
            isWaterLab
              ? 'פרויקט כיתה: רקטת מים מבקבוק 1.5 ליטר'
              : `דגם הנעה פעיל: ${activeRocket.name}`
          }
        >
          <span
            className="topnav-rocket-dot"
            style={{
              backgroundColor: isWaterLab ? '#38bdf8' : activeRocket.accentColor,
              color: isWaterLab ? '#38bdf8' : activeRocket.accentColor,
            }}
            aria-hidden="true"
          />
          {isWaterLab ? (
            <Droplets size={13} />
          ) : rocketType === 'liquid' ? (
            <Droplets size={13} />
          ) : rocketType === 'solid' ? (
            <Flame size={13} />
          ) : (
            <Zap size={13} />
          )}
          <span className="topnav-rocket-label">
            {isWaterLab ? 'רקטת מים (כיתה)' : activeRocket.name}
          </span>
        </div>
      </div>
    </header>
  );
}

import {
  Activity,
  BookOpen,
  Boxes,
  Cpu,
  Droplets,
  Flame,
  Rocket,
  Zap,
} from 'lucide-react';
import {
  ROCKET_TYPES,
  type RocketPropulsionType,
} from '../../data/rocketTypes';

export type LabMode = 'assembly' | 'inspection' | 'simulator' | 'learning';

export interface TopNavProps {
  activeMode: LabMode;
  onSelectMode: (mode: LabMode) => void;
  rocketType: RocketPropulsionType;
}

const MODE_TABS: {
  id: LabMode;
  label: string;
  icon: 'assembly' | 'inspection' | 'simulator' | 'learning';
}[] = [
  { id: 'assembly', label: 'פירוק והרכבה', icon: 'assembly' },
  { id: 'inspection', label: 'חקר חלקים', icon: 'inspection' },
  { id: 'simulator', label: 'סימולטור פיזיקה', icon: 'simulator' },
  { id: 'learning', label: 'למידה והרכבה עצמית', icon: 'learning' },
];

export function TopNav({
  activeMode,
  onSelectMode,
  rocketType,
}: TopNavProps) {
  const activeRocket = ROCKET_TYPES[rocketType];

  return (
    <header className="topnav glass-panel ui-interactive" role="banner">
      {/* Start (Right in RTL): Application Brand */}
      <div className="topnav-brand">
        <div className="topnav-logo" aria-hidden="true">
          <Rocket size={18} strokeWidth={2.1} />
        </div>
        <div className="topnav-titles">
          <h1 className="topnav-title">מעבדת רקטות חלל</h1>
          <span className="topnav-subtitle">מערכת חקר, הנעה וסימולציה תלת-מימדית</span>
        </div>
      </div>

      {/* Center: 4 Main Mode Navigation Buttons */}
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
              className={`topnav-mode-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectMode(tab.id)}
            >
              {tab.icon === 'assembly' && <Boxes size={15} />}
              {tab.icon === 'inspection' && <Cpu size={15} />}
              {tab.icon === 'simulator' && <Activity size={15} />}
              {tab.icon === 'learning' && <BookOpen size={15} />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* End (Left in RTL): Subtle Active Rocket Propulsion Indicator Pill */}
      <div className="topnav-status">
        <div
          className="topnav-rocket-pill"
          title={`דגם הנעה פעיל: ${activeRocket.name}`}
        >
          <span
            className="topnav-rocket-dot"
            style={{
              backgroundColor: activeRocket.accentColor,
              color: activeRocket.accentColor,
            }}
            aria-hidden="true"
          />
          {rocketType === 'liquid' && <Droplets size={13} />}
          {rocketType === 'solid' && <Flame size={13} />}
          {rocketType === 'hybrid' && <Zap size={13} />}
          <span className="topnav-rocket-label">{activeRocket.name}</span>
        </div>
      </div>
    </header>
  );
}

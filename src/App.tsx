import { useCallback, useEffect, useState } from 'react';
import {
  ROCKET_TYPES,
  type RocketPropulsionType,
} from './data/rocketTypes';
import { TopNav, type LabMode } from './components/ui/TopNav';
import { AssemblyModeView } from './components/modes/AssemblyModeView';
import { InspectionModeView } from './components/modes/InspectionModeView';
import { SimulatorModeView } from './components/modes/SimulatorModeView';
import { LearningLabView } from './components/modes/LearningLabView';
import { WaterRocketLabView } from './components/modes/WaterRocketLabView';
import './styles/ui.css';

export function App() {
  const [activeMode, setActiveMode] = useState<LabMode>('assembly');
  const [rocketType, setRocketType] = useState<RocketPropulsionType>('liquid');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [inspectedPartId, setInspectedPartId] = useState<string>(
    ROCKET_TYPES.liquid.parts[0].id
  );
  const [simMissingParts, setSimMissingParts] = useState<string[]>([]);

  // Escape clears selection in Assembly Mode or returns from Inspection Mode
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (activeMode === 'inspection') {
        setActiveMode('assembly');
      } else if (activeMode === 'assembly' && selectedPartId !== null) {
        setSelectedPartId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeMode, selectedPartId]);

  const handleChangeRocketType = useCallback((nextType: RocketPropulsionType) => {
    setRocketType(nextType);
    setSelectedPartId(null);
    setInspectedPartId(ROCKET_TYPES[nextType].parts[0].id);
    setSimMissingParts([]);
  }, []);

  const handleSelectMode = useCallback(
    (nextMode: LabMode) => {
      if (nextMode === 'inspection') {
        const cfg = ROCKET_TYPES[rocketType];
        const candidate =
          selectedPartId && cfg.partsById[selectedPartId]
            ? selectedPartId
            : cfg.partsById[inspectedPartId]
              ? inspectedPartId
              : cfg.parts[0].id;
        setInspectedPartId(candidate);
      }
      setActiveMode(nextMode);
    },
    [rocketType, selectedPartId, inspectedPartId]
  );

  const handleInspectFromAssembly = useCallback((partId: string) => {
    setSelectedPartId(partId);
    setInspectedPartId(partId);
    setActiveMode('inspection');
  }, []);

  const handleInspectFromLibrary = useCallback(
    (targetRocketType: RocketPropulsionType, partId: string) => {
      setRocketType(targetRocketType);
      setSelectedPartId(partId);
      setInspectedPartId(partId);
      setActiveMode('inspection');
    },
    []
  );

  const handleLaunchBuiltRocket = useCallback(
    (builtType: RocketPropulsionType, missingParts: string[] = []) => {
      setRocketType(builtType);
      setSelectedPartId(null);
      setInspectedPartId(ROCKET_TYPES[builtType].parts[0].id);
      setSimMissingParts(missingParts);
      setActiveMode('simulator');
    },
    []
  );

  const handleClearMissingParts = useCallback(() => {
    setSimMissingParts([]);
  }, []);

  return (
    <div className="lab-shell">
      <TopNav
        activeMode={activeMode}
        onSelectMode={handleSelectMode}
        rocketType={rocketType}
      />

      {activeMode === 'assembly' && (
        <AssemblyModeView
          rocketType={rocketType}
          onChangeRocketType={handleChangeRocketType}
          selectedPartId={selectedPartId}
          onSelectPart={setSelectedPartId}
          onInspectPart={handleInspectFromAssembly}
        />
      )}

      {activeMode === 'inspection' && (
        <InspectionModeView
          rocketType={rocketType}
          partId={inspectedPartId}
          onSelectPartId={setInspectedPartId}
          onBackToAssembly={() => setActiveMode('assembly')}
        />
      )}

      {activeMode === 'simulator' && (
        <SimulatorModeView
          rocketType={rocketType}
          onChangeRocketType={handleChangeRocketType}
          missingParts={simMissingParts}
          onClearMissingParts={handleClearMissingParts}
        />
      )}

      {activeMode === 'learning' && (
        <LearningLabView
          rocketType={rocketType}
          onChangeRocketType={handleChangeRocketType}
          onLaunchBuiltRocket={handleLaunchBuiltRocket}
          onInspectPart={handleInspectFromLibrary}
        />
      )}

      {activeMode === 'water-lab' && <WaterRocketLabView />}
    </div>
  );
}

export default App;

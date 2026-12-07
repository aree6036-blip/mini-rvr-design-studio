import { useState } from 'react';
import type { ClassDesign, PlayerBuild, ScenarioProfile } from '@/domain/types';
import { Select } from '@/ui/components';
import { allClassesColumns, buildAcrossScenarios, type CompareColumn } from './columns';

export function AllClassesButton({ classes, onSet }: { classes: ClassDesign[]; onSet: (c: CompareColumn[]) => void }) {
  return (
    <button className="small" disabled={classes.length === 0} title="One column per class (first 4 alphabetically)" onClick={() => onSet(allClassesColumns(classes))}>
      Compare all classes
    </button>
  );
}

export function ThisBuildSetup({ builds, clsName, scenarios, onSet }: { builds: PlayerBuild[]; clsName: Map<string, string>; scenarios: ScenarioProfile[]; onSet: (c: CompareColumn[]) => void }) {
  const [id, setId] = useState('');
  const sel = builds.find((b) => b.id === id) ?? builds[0];
  return (
    <span className="row nowrap" style={{ gap: 4 }}>
      <Select ariaLabel="Build for scenario comparison" value={sel?.id ?? ''} onChange={setId} disabled={!builds.length} options={builds.length ? builds.map((b) => ({ value: b.id, label: `${clsName.get(b.classId) ?? '?'}: ${b.name}` })) : [{ value: '', label: 'No saved builds' }]} />
      <button className="small" disabled={!sel} title="Same build, one built-in scenario per column" onClick={() => sel && onSet(buildAcrossScenarios(sel, scenarios))}>
        This build across scenarios
      </button>
    </span>
  );
}

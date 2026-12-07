/** Pure helpers for the Compare workspace: column model, subjects, quick setups. */
import type { BuildOverrides, Subject } from '@/domain/loadout';
import type { ClassDesign, Id, PlayerBuild, ScenarioProfile } from '@/domain/types';

export type ColumnKind = 'class' | 'build' | 'snapshot' | 'weapon';

export interface CompareColumn {
  id: string;
  kind: ColumnKind;
  entityId: Id;
  overrides?: BuildOverrides;
  /** Used only when "Same scenario for all columns" is off. */
  scenarioId?: Id;
}

export const MAX_COLUMNS = 4;
export const MIN_COLUMNS = 2;

export const KIND_LABELS: Record<ColumnKind, string> = { class: 'Class', build: 'Saved build', snapshot: 'Snapshot', weapon: 'Weapon set' };

let counter = 0;
export const newColumnId = () => `col_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function hasOverrides(o: BuildOverrides | undefined): boolean {
  return !!o && (!!o.masteryPoints || (!!o.passiveToggles && Object.keys(o.passiveToggles).length > 0) || o.activeWeaponIndex !== undefined);
}

export function subjectOf(c: CompareColumn): Subject {
  switch (c.kind) {
    case 'class':
      return { kind: 'class', classId: c.entityId };
    case 'build':
      return { kind: 'build', buildId: c.entityId, overrides: hasOverrides(c.overrides) ? c.overrides : undefined };
    case 'snapshot':
      return { kind: 'snapshot', snapshotId: c.entityId };
    case 'weapon':
      return { kind: 'weapon', weaponId: c.entityId };
  }
}

/** Scope family: class potential and snapshots are "potential"; builds are concrete; weapons stand alone. */
export function scopeFamily(k: ColumnKind): 'potential' | 'build' | 'weapon' {
  return k === 'build' ? 'build' : k === 'weapon' ? 'weapon' : 'potential';
}

export function allClassesColumns(classes: ClassDesign[]): CompareColumn[] {
  return classes
    .filter((c) => !c.archived)
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MAX_COLUMNS)
    .map((c) => ({ id: newColumnId(), kind: 'class' as const, entityId: c.id }));
}

export function buildAcrossScenarios(build: PlayerBuild, scenarios: ScenarioProfile[]): CompareColumn[] {
  const list = scenarios.filter((s) => s.builtin);
  return (list.length >= MIN_COLUMNS ? list : scenarios).slice(0, MAX_COLUMNS).map((s) => ({ id: newColumnId(), kind: 'build' as const, entityId: build.id, scenarioId: s.id }));
}

export interface Delta {
  diff: number;
}

/** Numeric difference of a value against the first column, or null when not comparable / equal. */
export function deltaOf(value: number | null, base: number | null): number | null {
  if (value === null || base === null || !Number.isFinite(value) || !Number.isFinite(base)) return null;
  const d = value - base;
  return Math.abs(d) < 0.05 ? null : d;
}

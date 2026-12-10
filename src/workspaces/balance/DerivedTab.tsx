import type { LabReport } from '@/domain/lab';
import { Badge } from '@/ui/components';
import { DerivedPanel } from './derivedViews';
import { Note } from './shared';

/** Derived attributes of the evaluated state (CME-01/02/05/07/12/13). */
export function DerivedTab({ report, loadoutLabel, activeWeaponName, subjectKind }: { report: LabReport; loadoutLabel: string; activeWeaponName: string | null; subjectKind: string }) {
  const unsupported = [...new Set(report.abilities.flatMap((a) => a.modified.unsupported))].map((u) => `Ability effect not included in numeric estimates: ${u}`);
  const knowsWeapon = subjectKind === 'build' || subjectKind === 'weapon';
  return (
    <div className="col" style={{ gap: 10 }}>
      <Note>
        Derived attributes of <strong>{loadoutLabel}</strong> under scenario "{report.ctx.scenario.name}". Active weapon:{' '}
        <strong>{knowsWeapon ? (activeWeaponName ?? 'none') : 'not known for this subject (weapon conditions are conditional)'}</strong>.
        Only enabled passives with an Active state change the values; Conditional and Inactive effects are listed but not applied.
        {!knowsWeapon && <> <Badge tone="warn">weapon unknown</Badge></>}
      </Note>
      <DerivedPanel derived={report.derived} extraUnsupported={unsupported} />
    </div>
  );
}

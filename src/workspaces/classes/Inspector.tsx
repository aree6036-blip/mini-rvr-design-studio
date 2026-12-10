/** Class Builder inspector (spec §12): details, numbers, effects, sources, warnings and quick edit. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Save, Wand2, X } from 'lucide-react';
import type { Ability, Passive, ResearchAnnotation, ResearchEntry } from '@/domain/types';
import { describeEffect, generateAbilityDescription, generatePassiveDescription } from '@/domain/descriptions';
import { validateAbility, validatePassive } from '@/domain/validation';
import { fmtQ } from '@/domain/quantity';
import { effPrimary, effTags } from '@/domain/researchFilter';
import { Badge, Empty, Field, QuantityInput, StatusBadge, TextInput, chooseAction } from '@/ui/components';
import { AbilityIcon, EntityIcon, KIND_LABEL, kindOf } from '@/ui/icons';
import { ValidationList, UsageList, pathFor } from '../designer/parts';
import { useEntityEditor } from '../designer/useEntityEditor';
import { useWeapons } from '@/state/data';
import { passiveNames } from '../designer/balance';

type Def = Ability | Passive;

export function ResearchInspector({ entry, annotation, adapted, onAdapt, slotLabel }: {
  entry: ResearchEntry;
  annotation: ResearchAnnotation | undefined;
  adapted: Def[];
  onAdapt: (mode: 'slot' | 'library') => void;
  slotLabel: string | null;
}) {
  return (
    <div className="inspector col" aria-label="Inspector">
      <div className="row nowrap">
        <AbilityIcon kind="research" size={28} />
        <div style={{ minWidth: 0 }}>
          <h3 className="ellipsis">{entry.original_name}</h3>
          <div className="tiny muted">
            {entry.source_game} · {entry.profession}
            {entry.specialization ? ` / ${entry.specialization}` : ''} · {entry.content_type} · {entry.kind}
          </div>
        </div>
      </div>
      <div className="row" style={{ gap: 4 }}>
        <Badge>{effPrimary(entry, annotation)}</Badge>
        {effTags(entry, annotation).slice(0, 8).map((t) => (
          <Badge key={t} tone="info">{t}</Badge>
        ))}
      </div>
      <div className="small pre">{entry.description}</div>
      <div className="tiny faint">Research records are read-only reference material. Source numbers are not Mini RvR values and are never copied.</div>
      <div className="row">
        {slotLabel && (
          <button className="small primary" onClick={() => onAdapt('slot')}>
            <Wand2 size={12} /> Adapt into {slotLabel}
          </button>
        )}
        <button className="small" onClick={() => onAdapt('library')}>
          <Wand2 size={12} /> Adapt to library
        </button>
        <Link className="small" to={`/research?id=${encodeURIComponent(entry.id)}`}>
          <ExternalLink size={12} /> Open in Research Library
        </Link>
      </div>
      {adapted.length > 0 && (
        <div className="small">
          Already adapted as:{' '}
          {adapted.map((d, i) => (
            <span key={d.id}>
              {i > 0 && ', '}
              <Link to={pathFor(d)}>{d.name}</Link>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const Q_FIELDS = [
  ['cooldown', 'Cooldown'],
  ['castTime', 'Cast time'],
  ['range', 'Range'],
  ['resourceCost', 'Resource cost'],
  ['maxTargets', 'Max targets'],
  ['areaRadius', 'Area radius'],
] as const;

/** Quick edit of an ability or passive in its class context; shared definitions use the shared-edit rule. */
export function DefInspector({ def, abilities, passives, classId }: { def: Def; abilities: Ability[]; passives: Passive[]; classId?: string }) {
  const ed = useEntityEditor<Def>(def);
  const d = ed.draft;
  const names = useMemo(() => passiveNames(abilities, passives), [abilities, passives]);
  const abilityMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const description = d.kind === 'ability' ? generateAbilityDescription(d) : generatePassiveDescription(d, names);
  const weapons = useWeapons();
  const weaponMap = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons]);
  const warnings = useMemo(() => (d.kind === 'ability' ? validateAbility(d, undefined, { abilities: abilityMap, weapons: weaponMap }) : validatePassive(d, abilityMap, weaponMap)), [d, abilityMap, weaponMap]);
  const dis = ed.locked;
  const saveShared = async () => {
    const choice = await chooseAction(`Save changes to ${d.name}`, `${d.name} is used by ${ed.sharedBy} designs. Update it everywhere, or create an independent variant${classId ? ' used only by this class' : ''}?`, [
      { id: 'variant', label: classId ? 'Create variant for this class' : 'Create variant' },
      { id: 'shared', label: `Update shared (${ed.sharedBy})`, primary: true },
    ]);
    if (choice === 'shared') await ed.saveShared('shared');
    if (choice === 'variant') await ed.saveShared('variant', classId ? { kind: 'class', id: classId } : undefined);
  };
  return (
    <div className="inspector col" aria-label="Inspector">
      <div className="row nowrap">
        <EntityIcon entity={d} size={28} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h3 className="ellipsis">{d.name}</h3>
          <div className="tiny muted">
            {KIND_LABEL[kindOf(d)]} · rev {d.revision}
          </div>
        </div>
        <StatusBadge status={d.status} />
      </div>
      <div className="row" style={{ gap: 4 }}>
        <Badge tone={ed.sharedBy > 1 ? 'warn' : undefined} title="Classes and weapon sets using this definition">used by {ed.sharedBy}</Badge>
        {d.primaryArchetype && <Badge>{d.primaryArchetype}</Badge>}
        {d.sourceResearchIds.length > 0 && <Badge tone="info">{d.sourceResearchIds.length} source(s)</Badge>}
        <div className="spacer" />
        <Link className="small" to={pathFor(d)}>
          <ExternalLink size={12} /> Open full editor
        </Link>
      </div>
      {ed.locked && <div className="banner ok small">Approved definitions are read-only. Open the full editor to create a new draft.</div>}
      {ed.shared && !ed.locked && (
        <div className="banner warn small">
          <span>Shared by {ed.sharedBy} designs. Edits stay a draft until saved.</span>
          <div className="spacer" />
          <button className="small" disabled={!ed.dirty} onClick={ed.discard} aria-label="Discard quick edits">
            <X size={12} />
          </button>
          <button className="small primary" disabled={!ed.dirty} onClick={() => void saveShared()}>
            <Save size={12} /> Save…
          </button>
        </div>
      )}
      <Field label="Name">
        <TextInput ariaLabel="Quick edit name" disabled={dis} value={d.name} onChange={(v) => ed.update((x) => ({ ...x, name: v }))} />
      </Field>
      <Field label="Short description">
        <TextInput ariaLabel="Quick edit short description" disabled={dis} value={d.shortDescription} onChange={(v) => ed.update((x) => ({ ...x, shortDescription: v }))} />
      </Field>
      {d.kind === 'ability' && (
        <div className="grid2">
          {Q_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              <QuantityInput ariaLabel={`Quick edit ${label.toLowerCase()}`} disabled={dis} value={d[k]} onChange={(q) => ed.update((x) => ({ ...x, [k]: q }) as Def)} />
            </Field>
          ))}
        </div>
      )}
      <div>
        <h4>Description</h4>
        <div className="gen-desc small">{description || <span className="faint">No effects yet.</span>}</div>
      </div>
      {d.kind === 'ability' && (
        <div>
          <h4>Effects ({d.effects.length})</h4>
          {d.effects.length ? (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {d.effects.map((e) => (
                <li key={e.id}>{describeEffect(e)}</li>
              ))}
            </ul>
          ) : (
            <div className="small faint">No effects. Add them in the full editor.</div>
          )}
          <div className="kv small" style={{ marginTop: 6 }}>
            <span className="k">Target</span>
            <span>{d.targetType.replace(/_/g, ' ')}</span>
            <span className="k">Activation</span>
            <span>{d.activation.replace(/_/g, ' ')}</span>
            <span className="k">Channel</span>
            <span>{fmtQ(d.channelDuration)}</span>
            <span className="k">Charges</span>
            <span>{fmtQ(d.charges)}</span>
          </div>
        </div>
      )}
      {d.kind === 'passive' && (
        <div className="small muted">
          {d.rules.length} rule(s) · {d.enabledByDefault ? 'enabled by default' : 'disabled by default'} · {d.category.replace(/_/g, ' ')}
        </div>
      )}
      {d.designNotes && (
        <div>
          <h4>Notes</h4>
          <div className="small pre muted" style={{ maxHeight: 120, overflow: 'auto' }}>{d.designNotes}</div>
        </div>
      )}
      <div>
        <h4>Validation</h4>
        <ValidationList warnings={warnings} />
      </div>
      <div>
        <h4>Where used</h4>
        <UsageList usage={ed.usage} />
      </div>
    </div>
  );
}

export function SlotHint({ label, accepts, onPick, onCreate, disabled }: { label: string; accepts: 'ability' | 'passive'; onPick: () => void; onCreate: () => void; disabled?: boolean }) {
  return (
    <div className="inspector col" aria-label="Inspector">
      <h3>{label}</h3>
      <div className="small muted">
        Empty slot for {accepts === 'passive' ? 'a passive' : 'an active ability'}. Drag one from the library, double-click a library item, or:
      </div>
      <div className="row">
        <button className="small primary" disabled={disabled} onClick={onPick}>
          Choose {accepts === 'passive' ? 'passive' : 'ability'}…
        </button>
        <button className="small" disabled={disabled} onClick={onCreate}>
          New {accepts === 'passive' ? 'passive' : 'ability'} here
        </button>
      </div>
    </div>
  );
}

export function NothingSelected() {
  return <Empty title="Nothing selected">Click a slot or a library item to inspect it. Select a slot first, then double-click library items to fill it quickly.</Empty>;
}

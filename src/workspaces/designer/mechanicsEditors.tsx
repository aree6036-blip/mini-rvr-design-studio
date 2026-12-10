/**
 * Shared editors for the structured combat mechanics (schema 2): weapon filters, condition lists,
 * recipients and the directional trigger picker. Presentation only: meaning lives in
 * src/domain/mechanics.ts.
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Ability, ConditionType, PassiveCondition, RecipientSpec, TriggerType, WeaponFilter, WeaponHands } from '@/domain/types';
import { CONDITION_TYPES, RECIPIENT_PRIORITIES, RECIPIENT_TYPES, SUGGESTED_WEAPON_TAGS, WEAPON_HANDS } from '@/domain/types';
import { newCondition } from '@/domain/factories';
import { ALLY_RECIPIENTS, AREA_RECIPIENTS, CONDITION_LABELS, ORIGIN_LABELS, RECIPIENT_LABELS, TRIGGER_DEFS, emptyWeaponFilter, newRecipients } from '@/domain/mechanics';
import { unknownQ } from '@/domain/quantity';
import { useAbilities, useWeapons } from '@/state/data';
import { Badge, Checkbox, ChipSelect, Field, QuantityInput, Select } from '@/ui/components';

export const HANDS_LABEL: Record<WeaponHands, string> = { one_hand: 'One-handed', two_hand: 'Two-handed', main_and_off_hand: 'Main hand + off hand', dual_wield: 'Dual wield', off_hand: 'Off hand', other: 'Other' };
export const humanize = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());

/** Chips with suggestions plus a free-text field (Enter or Add). */
export function FreeChips({ values, suggestions, onChange, disabled, label, placeholder }: { values: string[]; suggestions: readonly string[]; onChange: (v: string[]) => void; disabled?: boolean; label: string; placeholder: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const t = draft.trim();
    if (t && !values.some((v) => v.toLowerCase() === t.toLowerCase())) onChange([...values, t]);
    setDraft('');
  };
  return (
    <div role="group" aria-label={label} className="row" style={{ gap: 4 }}>
      <ChipSelect disabled={disabled} values={values} options={suggestions.map((s) => ({ value: s, label: s.replace(/_/g, ' ') }))} onChange={onChange} placeholder={placeholder} />
      {!disabled && (
        <>
          <input aria-label={`${label} (custom)`} value={draft} placeholder="custom…" style={{ width: 90 }} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
          <button type="button" className="small" aria-label={`Add custom ${label}`} disabled={!draft.trim()} onClick={add}>
            Add
          </button>
        </>
      )}
    </div>
  );
}

/** Reusable weapon filter editor (CME-02). */
export function WeaponFilterEditor({ filter, onChange, disabled, label }: { filter: WeaponFilter; onChange: (f: WeaponFilter) => void; disabled?: boolean; label: string }) {
  const weapons = useWeapons().filter((w) => !w.archived);
  const set = <K extends keyof WeaponFilter>(k: K, v: WeaponFilter[K]) => onChange({ ...filter, [k]: v });
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean))];
  return (
    <div className="weapon-filter col" role="group" aria-label={label} style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label="Match mode">
          <Select ariaLabel={`${label} mode`} disabled={disabled} value={filter.mode} onChange={(v) => set('mode', v)} options={[{ value: 'include', label: 'Include (matches)' }, { value: 'exclude', label: 'Exclude (does not match)' }]} />
        </Field>
        <Field label="Range class">
          <Select ariaLabel={`${label} range`} disabled={disabled} value={filter.range} onChange={(v) => set('range', v)} options={[{ value: 'any', label: 'Any range' }, { value: 'melee', label: 'Melee' }, { value: 'ranged', label: 'Ranged' }]} />
        </Field>
      </div>
      <Field label="Weapon sets (any of)">
        <ChipSelect disabled={disabled} values={filter.weaponSetIds} options={weapons.map((w) => ({ value: w.id, label: w.name }))} onChange={(v) => set('weaponSetIds', v)} placeholder="Add weapon set…" />
      </Field>
      <div className="grid2">
        <Field label="Categories (any of)">
          <FreeChips label="Weapon categories" placeholder="Add category…" disabled={disabled} values={filter.categories} suggestions={uniq(weapons.map((w) => w.weaponCategory))} onChange={(v) => set('categories', v)} />
        </Field>
        <Field label="Tags (all of)">
          <FreeChips label="Weapon tags" placeholder="Add tag…" disabled={disabled} values={filter.tags} suggestions={[...new Set([...SUGGESTED_WEAPON_TAGS, ...weapons.flatMap((w) => w.weaponTags ?? [])])]} onChange={(v) => set('tags', v)} />
        </Field>
        <Field label="Hands (any of)">
          <ChipSelect disabled={disabled} values={filter.hands} options={WEAPON_HANDS.map((h) => ({ value: h, label: HANDS_LABEL[h] }))} onChange={(v) => set('hands', v as WeaponHands[])} placeholder="Add hands…" />
        </Field>
        <Field label="Damage types (any of)">
          <ChipSelect disabled={disabled} values={filter.damageTypes} options={['physical', 'magical', 'mixed']} onChange={(v) => set('damageTypes', v as WeaponFilter['damageTypes'])} placeholder="Add damage type…" />
        </Field>
        <Field label="Main-hand types (any of)">
          <FreeChips label="Main-hand types" placeholder="Add main-hand type…" disabled={disabled} values={filter.mainHandTypes} suggestions={uniq(weapons.map((w) => w.mainHandType))} onChange={(v) => set('mainHandTypes', v)} />
        </Field>
        <Field label="Off-hand types (any of)">
          <FreeChips label="Off-hand types" placeholder="Add off-hand type…" disabled={disabled} values={filter.offHandTypes} suggestions={uniq(weapons.map((w) => w.offHandType))} onChange={(v) => set('offHandTypes', v)} />
        </Field>
      </div>
      <div className="tiny faint">All filled criteria must match (AND); empty criteria are ignored. An empty filter matches any weapon.</div>
    </div>
  );
}

function conditionUnit(type: ConditionType): 'none' | '%' | 'count' {
  if (type === 'health_threshold' || type === 'resource_threshold') return '%';
  if (type === 'ally_nearby' || type === 'enemy_nearby') return 'count';
  return 'none';
}

const NON_TEXT = ['weapon_equipped', 'weapon_wielded', 'weapon_in_loadout', 'ability_equipped', 'ability_used', 'health_threshold', 'resource_threshold'];

/**
 * Structured condition list (used by rules, effects, modifiers and trigger alternatives).
 * `label` prefixes every aria-label ("<label> 1 type").
 */
export function ConditionListEditor({ conditions, logic, onChange, disabled, label, addLabel = 'Add condition', emptyText, abilities }: {
  conditions: PassiveCondition[];
  logic: 'all' | 'any';
  onChange: (c: PassiveCondition[], logic: 'all' | 'any') => void;
  disabled: boolean;
  label: string;
  addLabel?: string;
  emptyText?: string;
  abilities?: Ability[];
}) {
  const weapons = useWeapons();
  const allAbilities = useAbilities();
  const abl = abilities ?? allAbilities.filter((a) => !a.archived);
  const setCond = (c: PassiveCondition) => onChange(conditions.map((x) => (x.id === c.id ? c : x)), logic);
  return (
    <div className="col" style={{ gap: 6 }}>
      {conditions.length > 1 && (
        <Field label="Combine conditions">
          <Select ariaLabel={`${label} logic`} disabled={disabled} value={logic} onChange={(v) => onChange(conditions, v)} options={[{ value: 'all', label: 'ALL must hold (AND)' }, { value: 'any', label: 'ANY may hold (OR)' }]} />
        </Field>
      )}
      {conditions.length === 0 && emptyText && <div className="small faint">{emptyText}</div>}
      {conditions.map((c, i) => {
        const numeric = conditionUnit(c.type) !== 'none';
        const textual = !NON_TEXT.includes(c.type);
        const wf = c.type === 'weapon_wielded' || c.type === 'weapon_in_loadout';
        const name = `${label} ${i + 1}`;
        return (
          <div key={c.id} className="cond col" style={{ gap: 4 }}>
            <div className="row nowrap condition-row" style={{ alignItems: 'end' }}>
              {i > 0 && <Badge>{logic === 'all' ? 'AND' : 'OR'}</Badge>}
              <Field label="Condition">
                <Select<ConditionType>
                  ariaLabel={`${name} type`}
                  disabled={disabled}
                  value={c.type}
                  onChange={(v) =>
                    setCond({
                      ...c,
                      type: v,
                      threshold: unknownQ(conditionUnit(v) === 'none' ? 'count' : conditionUnit(v)),
                      comparison: v.endsWith('nearby') ? 'at_least' : 'below',
                      refId: null,
                      weaponFilter: v === 'weapon_wielded' || v === 'weapon_in_loadout' ? emptyWeaponFilter() : undefined,
                    })
                  }
                  options={CONDITION_TYPES.map((x) => ({ value: x, label: CONDITION_LABELS[x] }))}
                />
              </Field>
              <Checkbox disabled={disabled} checked={c.negate} onChange={(v) => setCond({ ...c, negate: v })} label="NOT" />
              {numeric && (
                <>
                  <Field label="Comparison">
                    <Select ariaLabel={`${name} comparison`} disabled={disabled} value={c.comparison} onChange={(v) => setCond({ ...c, comparison: v })} options={c.type.endsWith('nearby') ? [{ value: 'at_least', label: 'at least' }, { value: 'at_most', label: 'at most' }] : [{ value: 'below', label: 'below' }, { value: 'above', label: 'above' }]} />
                  </Field>
                  <Field label={c.type.endsWith('nearby') ? 'Count' : 'Threshold'}>
                    <QuantityInput ariaLabel={`${name} threshold`} disabled={disabled} value={c.threshold} onChange={(q) => setCond({ ...c, threshold: q })} allowNA={false} />
                  </Field>
                </>
              )}
              {c.type === 'weapon_equipped' && (
                <>
                  <Field label="Weapon set">
                    <Select ariaLabel={`${name} weapon`} disabled={disabled} value={c.refId ?? ''} onChange={(v) => setCond({ ...c, refId: v || null })} options={[{ value: '', label: 'Any / choose…' }, ...weapons.map((w) => ({ value: w.id, label: w.name }))]} />
                  </Field>
                  <Badge tone="warn" title="Legacy: does not say whether the weapon must be currently wielded or merely in the loadout.">
                    legacy, ambiguous
                  </Badge>
                  {!disabled && (
                    <button type="button" className="small" onClick={() => setCond({ ...c, type: 'weapon_wielded', weaponFilter: emptyWeaponFilter({ weaponSetIds: c.refId ? [c.refId] : [] }), refId: null })}>
                      Convert to "currently wielded"
                    </button>
                  )}
                </>
              )}
              {(c.type === 'ability_equipped' || c.type === 'ability_used') && (
                <Field label="Ability">
                  <Select ariaLabel={`${name} ability`} disabled={disabled} value={c.refId ?? ''} onChange={(v) => setCond({ ...c, refId: v || null })} options={[{ value: '', label: 'Choose ability…' }, ...abl.map((a) => ({ value: a.id, label: a.name }))]} />
                </Field>
              )}
              {textual && (
                <Field label="Detail" className="grow">
                  <input aria-label={`${name} text`} disabled={disabled} defaultValue={c.text} key={c.text} placeholder={c.type === 'buff_present' ? 'buff name' : c.type === 'positional' ? 'e.g. behind the target' : ''} onBlur={(e) => e.target.value !== c.text && setCond({ ...c, text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                </Field>
              )}
              {!disabled && (
                <button className="ghost icon small danger" aria-label={`Remove ${name.toLowerCase()}`} onClick={() => onChange(conditions.filter((x) => x.id !== c.id), logic)}>
                  <Trash2 size={12} />
                </button>
              )}
            </div>
            {wf && <WeaponFilterEditor label={`${name} weapon filter`} disabled={disabled} filter={c.weaponFilter ?? emptyWeaponFilter()} onChange={(f) => setCond({ ...c, weaponFilter: f })} />}
          </div>
        );
      })}
      {!disabled && (
        <div>
          <button className="small" onClick={() => onChange([...conditions, newCondition()], logic)}>
            <Plus size={12} /> {addLabel}
          </button>
        </div>
      )}
    </div>
  );
}

/** Trigger type picker grouped by who causes the event (CME-04). */
export function TriggerSelect({ value, onChange, disabled, ariaLabel }: { value: TriggerType; onChange: (t: TriggerType) => void; disabled?: boolean; ariaLabel: string }) {
  const groups: [string, (d: (typeof TRIGGER_DEFS)[number]) => boolean][] = [
    ['Owner deals / causes', (d) => d.direction === 'dealt'],
    ['Owner receives', (d) => d.direction === 'received'],
    ['Owner state and actions', (d) => d.direction === 'self' || d.direction === 'none'],
    ['Legacy / custom', (d) => d.direction === 'unspecified'],
  ];
  return (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as TriggerType)}>
      {groups.map(([g, f]) => (
        <optgroup key={g} label={g}>
          {TRIGGER_DEFS.filter(f).map((d) => (
            <option key={d.type} value={d.type}>
              {d.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Recipients and geometry of one effect (CME-09). */
export function RecipientsEditor({ value, onChange, disabled }: { value: RecipientSpec; onChange: (r: RecipientSpec | undefined) => void; disabled?: boolean }) {
  const set = <K extends keyof RecipientSpec>(k: K, v: RecipientSpec[K]) => onChange({ ...value, [k]: v });
  const area = AREA_RECIPIENTS.has(value.type);
  return (
    <div className="recipients col" style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label="Recipient type">
          <Select ariaLabel="Recipient type" disabled={disabled} value={value.type} onChange={(v) => set('type', v)} options={RECIPIENT_TYPES.map((t) => ({ value: t, label: RECIPIENT_LABELS[t] }))} />
        </Field>
        <Field label="Origin">
          <Select ariaLabel="Recipient origin" disabled={disabled} value={value.origin} onChange={(v) => set('origin', v)} options={(Object.keys(ORIGIN_LABELS) as RecipientSpec['origin'][]).map((o) => ({ value: o, label: ORIGIN_LABELS[o] }))} />
        </Field>
        {area && (
          <>
            <Field label="Radius">
              <QuantityInput ariaLabel="Recipient radius" disabled={disabled} value={value.radius} onChange={(q) => set('radius', q)} />
            </Field>
            <Field label="Minimum radius">
              <QuantityInput ariaLabel="Recipient minimum radius" disabled={disabled} value={value.minRadius} onChange={(q) => set('minRadius', q)} />
            </Field>
            <Field label="Cone angle">
              <QuantityInput ariaLabel="Recipient cone angle" disabled={disabled} value={value.coneAngle} onChange={(q) => set('coneAngle', q)} />
            </Field>
            <Field label="Target cap" hint="Unknown cap is not zero: the global area cap applies">
              <QuantityInput ariaLabel="Recipient target cap" disabled={disabled} value={value.maxTargets} onChange={(q) => set('maxTargets', q)} />
            </Field>
            <Field label="Line of sight">
              <Select ariaLabel="Recipient line of sight" disabled={disabled} value={value.lineOfSight} onChange={(v) => set('lineOfSight', v)} options={[{ value: 'unspecified', label: 'Unspecified' }, { value: 'required', label: 'Required' }, { value: 'not_required', label: 'Not required' }]} />
            </Field>
            <Field label="Priority when capped">
              <Select ariaLabel="Recipient priority" disabled={disabled} value={value.priority} onChange={(v) => set('priority', v)} options={RECIPIENT_PRIORITIES.map((p) => ({ value: p, label: humanize(p) }))} />
            </Field>
          </>
        )}
        {area && ALLY_RECIPIENTS.has(value.type) && (
          <Field label="Include the owner">
            <Select ariaLabel="Recipient include self" disabled={disabled} value={value.includeSelf} onChange={(v) => set('includeSelf', v)} options={[{ value: 'unspecified', label: 'Unspecified' }, { value: 'include', label: 'Include self' }, { value: 'exclude', label: 'Exclude self' }]} />
          </Field>
        )}
      </div>
      {!disabled && (
        <div>
          <button type="button" className="small danger" onClick={() => onChange(undefined)}>
            Remove (use legacy target)
          </button>
        </div>
      )}
    </div>
  );
}

export { newRecipients };

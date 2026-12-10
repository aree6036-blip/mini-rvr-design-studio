/** Configurable effect components editor (spec §10.2-10.3). Used by abilities, passive rules and add-effect modifiers. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { Effect, EffectTarget, LifetimeMode, Quantity, Unit } from '@/domain/types';
import { EFFECT_TARGETS, LIFETIME_LABELS, LIFETIME_MODES } from '@/domain/types';
import { ATTRIBUTE_DEF, ATTRIBUTE_DEFS, ATTRIBUTE_OP_LABELS, BARRIER_POLICY_LABELS, CC_SELECTOR_LABELS, attributeOps, attributeValueUnit, type AttributeOp } from '@/domain/mechanics';
import { EFFECT_CATALOG, EFFECT_GROUP_LABELS, EFFECT_TARGET_LABELS, effectDef, newEffect, type EffectGroup } from '@/domain/effects';
import { describeEffect } from '@/domain/descriptions';
import { newId } from '@/domain/ids';
import { ConditionListEditor, RecipientsEditor, newRecipients } from './mechanicsEditors';
import { Badge, Checkbox, Field, QuantityInput, Select, TextInput } from '@/ui/components';

const GROUPS = Object.keys(EFFECT_GROUP_LABELS) as EffectGroup[];

export function EffectTypePicker({ onPick, label = 'Add effect…', disabled }: { onPick: (type: string) => void; label?: string; disabled?: boolean }) {
  return (
    <select aria-label={label} value="" disabled={disabled} onChange={(e) => e.target.value && onPick(e.target.value)}>
      <option value="">{label}</option>
      {GROUPS.map((g) => (
        <optgroup key={g} label={EFFECT_GROUP_LABELS[g]}>
          {EFFECT_CATALOG.filter((d) => d.group === g).map((d) => (
            <option key={d.type} value={d.type}>
              {d.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

const ENUM_LABELS: Record<string, Record<string, string>> = {
  'barrier.reapplication': BARRIER_POLICY_LABELS,
  'barrier.comparisonBasis': { unspecified: 'Unspecified', remaining_capacity: 'Remaining capacity', original_strength: 'Original strength' },
  'attribute_modifier.operation': ATTRIBUTE_OP_LABELS,
  'cc_duration_modifier.ccCategory': CC_SELECTOR_LABELS,
  'cc_duration_modifier.operation': { percent: 'Relative % change (-50 halves)', add: 'Add / subtract seconds' },
  'cc_duration_modifier.direction': { incoming: 'Incoming (applied to the recipient)' },
};
const enumLabel = (type: string, key: string, v: string) => ENUM_LABELS[`${type}.${key}`]?.[v] ?? v.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** Worked example for percent attributes: relative vs percentage points. */
function percentExample(v: number | null): string {
  const d = v ?? -5;
  const f = (n: number) => `${Math.round(n * 100) / 100}%`;
  return `Example with a base of 10% and ${d > 0 ? '+' : ''}${d}: relative % gives ${f(10 * (1 + d / 100))}; percentage points give ${f(10 + d)}.`;
}

export function EffectBody({ effect, onChange, disabled }: { effect: Effect; onChange: (e: Effect) => void; disabled?: boolean }) {
  const def = effectDef(effect.type);
  const setMany = (patch: Record<string, Effect['params'][string]>) => onChange({ ...effect, params: { ...effect.params, ...patch } });
  const set = (k: string, v: Effect['params'][string]) => setMany({ [k]: v });
  const hasDuration = !!def?.params.some((p) => p.key === 'duration' && p.kind === 'quantity');
  const lifetime = effect.lifetime;
  const durationHidden = hasDuration && lifetime !== undefined && lifetime !== 'fixed';
  const isAttr = effect.type === 'attribute_modifier';
  const attrKey = typeof effect.params.attribute === 'string' ? effect.params.attribute : '';
  const attrDef = ATTRIBUTE_DEF.get(attrKey);
  const attrOps = attrDef ? attributeOps(attrDef) : [];
  const attrOp = (typeof effect.params.operation === 'string' ? effect.params.operation : 'percent') as AttributeOp;
  const isCc = effect.type === 'cc_duration_modifier';
  const ccOp = effect.params.operation === 'add' ? 'add' : 'percent';
  const reapp = typeof effect.params.reapplication === 'string' ? effect.params.reapplication : 'unspecified';
  const valueQ = (p: { key: string; unit: Unit }): Quantity => {
    const v = effect.params[p.key];
    const base: Quantity = v && typeof v === 'object' ? v : { value: null, unit: p.unit, status: 'unknown' };
    if (isAttr && p.key === 'value') return { ...base, unit: attributeValueUnit(attrDef, attrOp) };
    if (isCc && p.key === 'value') return { ...base, unit: ccOp === 'add' ? 's' : '%' };
    return base;
  };
  const setLifetime = (v: string) => {
    const { lifetime: _drop, ...rest } = effect;
    void _drop;
    onChange(v ? { ...rest, lifetime: v as LifetimeMode } : rest);
  };
  const recipients = effect.recipients;
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label={recipients ? 'Applies to (overridden by recipients)' : 'Applies to'}>
          <Select<EffectTarget> ariaLabel="Effect target" value={effect.target} disabled={disabled || !!recipients} onChange={(v) => onChange({ ...effect, target: v })} options={EFFECT_TARGETS.map((t) => ({ value: t, label: EFFECT_TARGET_LABELS[t] }))} />
        </Field>
        {hasDuration && (
          <Field label="Lifetime" hint={lifetime === undefined ? 'Legacy: lifetime implied by the duration field' : lifetime === 'unknown' ? 'Unknown is not permanent and not instant' : undefined}>
            <Select ariaLabel="Lifetime" disabled={disabled} value={lifetime ?? ''} onChange={setLifetime} options={[{ value: '', label: 'Not specified (legacy)' }, ...LIFETIME_MODES.map((m) => ({ value: m as string, label: LIFETIME_LABELS[m] }))]} />
          </Field>
        )}
        {def?.params.map((p) => {
          const v = effect.params[p.key];
          if (p.key === 'duration' && p.kind === 'quantity' && durationHidden)
            return (
              <div key={p.key} className="tiny faint" data-testid="duration-hidden" style={{ alignSelf: 'end' }}>
                Duration not used: lifetime is "{LIFETIME_LABELS[lifetime!]}". Choose "Fixed duration" to set seconds.
              </div>
            );
          if (effect.type === 'barrier') {
            if (p.key === 'comparisonBasis' && reapp !== 'replace_if_stronger') return null;
            if (p.key === 'maxCapacity' && reapp !== 'add_capacity_to_cap') return null;
            if (p.key === 'maxCount' && reapp !== 'independent_stacks') return null;
          }
          if (p.kind === 'quantity') {
            const q = valueQ(p);
            return (
              <Field key={p.key} label={p.label} hint={isAttr && p.key === 'value' && attrDef?.isPercent ? percentExample(q.status === 'set' ? q.value : null) : p.help}>
                <QuantityInput ariaLabel={p.label} disabled={disabled} value={q} onChange={(x) => set(p.key, x)} />
              </Field>
            );
          }
          if (p.kind === 'enum') {
            let options = p.options.map((o) => ({ value: o, label: enumLabel(effect.type, p.key, o) }));
            let onSel = (x: string) => set(p.key, x);
            if (isAttr && p.key === 'attribute') {
              options = ATTRIBUTE_DEFS.map((d) => ({ value: d.key, label: d.label }));
              onSel = (x) => {
                const nd = ATTRIBUTE_DEF.get(x);
                const ops = nd ? attributeOps(nd) : [];
                const op = ops.includes(attrOp) ? attrOp : ops[0] ?? 'percent';
                const cur = valueQ({ key: 'value', unit: 'none' });
                setMany({ attribute: x, operation: op, value: { ...cur, unit: attributeValueUnit(nd, op) } });
              };
            } else if (isAttr && p.key === 'operation') {
              const ops = attrDef ? attrOps : (p.options as readonly AttributeOp[]);
              options = ops.map((o) => ({ value: o, label: ATTRIBUTE_OP_LABELS[o] }));
              onSel = (x) => setMany({ operation: x, value: { ...valueQ({ key: 'value', unit: 'none' }), unit: attributeValueUnit(attrDef, x as AttributeOp) } });
            } else if (isCc && p.key === 'operation') {
              onSel = (x) => setMany({ operation: x, value: { ...valueQ({ key: 'value', unit: '%' }), unit: x === 'add' ? 's' : '%' } });
            }
            const cur = typeof v === 'string' ? v : p.default;
            const hint = p.key === 'attribute' && attrDef?.analysis === 'unsupported' ? undefined : p.help;
            return (
              <Field key={p.key} label={p.label} hint={hint}>
                <Select ariaLabel={p.label} disabled={disabled} value={cur} onChange={onSel} options={options} />
                {p.key === 'attribute' && attrDef?.analysis === 'unsupported' && (
                  <Badge tone="warn" title={attrDef.unsupportedReason}>
                    unsupported: {attrDef.unsupportedReason}
                  </Badge>
                )}
              </Field>
            );
          }
          if (p.kind === 'bool')
            return (
              <Field key={p.key} label={p.label}>
                <Checkbox disabled={disabled} checked={typeof v === 'boolean' ? v : p.default} onChange={(x) => set(p.key, x)} label={p.label} />
              </Field>
            );
          return (
            <Field key={p.key} label={p.label} className={p.key === 'text' ? 'span2' : ''}>
              <TextInput ariaLabel={p.label} disabled={disabled} value={typeof v === 'string' ? v : ''} onChange={(x) => set(p.key, x)} />
            </Field>
          );
        })}
      </div>
      {isAttr && attrDef && (
        <div className="tiny faint">
          {attrDef.isPercent ? 'This attribute is itself a percentage: use percentage points for absolute changes, relative % to scale it.' : `Unit: ${attributeValueUnit(attrDef, attrOp)}.`}
        </div>
      )}
      <div className="recipients-block">
        {recipients ? (
          <Field label="Recipients">
            <RecipientsEditor value={recipients} disabled={disabled} onChange={(r) => { const { recipients: _r, ...rest } = effect; void _r; onChange(r ? { ...rest, recipients: r } : rest); }} />
          </Field>
        ) : (
          !disabled && (
            <div className="row">
              <button type="button" className="small" onClick={() => onChange({ ...effect, recipients: newRecipients() })}>
                Specify recipients
              </button>
              <span className="tiny faint">Radius, target cap, origin and self inclusion; replaces the legacy "Applies to".</span>
            </div>
          )
        )}
      </div>
      <ConditionListEditor
        label="Effect structured condition"
        addLabel="Add effect condition"
        disabled={!!disabled}
        conditions={effect.conditions ?? []}
        logic={effect.conditionLogic ?? 'all'}
        onChange={(c, l) => {
          const { conditions: _c, conditionLogic: _l, ...rest } = effect;
          void _c;
          void _l;
          onChange(c.length ? { ...rest, conditions: c, conditionLogic: l } : rest);
        }}
      />
      <div className="grid2">
        <Field label="Condition (optional)">
          <TextInput ariaLabel="Effect condition" disabled={disabled} value={effect.condition} placeholder="e.g. if the target is below 50% health" onChange={(x) => onChange({ ...effect, condition: x })} />
        </Field>
        <Field label="Notes">
          <TextInput ariaLabel="Effect notes" disabled={disabled} value={effect.notes} onChange={(x) => onChange({ ...effect, notes: x })} />
        </Field>
      </div>
    </div>
  );
}

export function EffectsEditor({ effects, onChange, disabled, emptyText = 'No effects yet. Add one below.' }: { effects: Effect[]; onChange: (e: Effect[]) => void; disabled?: boolean; emptyText?: string }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= effects.length) return;
    const next = [...effects];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <div aria-label="Effects">
      {effects.length === 0 && <div className="small faint" style={{ marginBottom: 6 }}>{emptyText}</div>}
      {effects.map((e, i) => {
        const def = effectDef(e.type);
        const open = !collapsed.has(e.id);
        return (
          <div key={e.id} className="effect-card" data-effect-type={e.type}>
            <div className="effect-head">
              <button className="ghost small" aria-expanded={open} onClick={() => setCollapsed((s) => { const n = new Set(s); if (open) n.add(e.id); else n.delete(e.id); return n; })}>
                {open ? '▾' : '▸'} {i + 1}. {def?.label ?? e.type}
              </button>
              {def && <Badge>{EFFECT_GROUP_LABELS[def.group]}</Badge>}
              {def?.balance === 'descriptive' && <Badge tone="warn" title="Not included in numerical estimates">descriptive</Badge>}
              <span className="small muted ellipsis" style={{ flex: 1 }} title={describeEffect(e)}>
                {describeEffect(e)}
              </span>
              {!disabled && (
                <>
                  <button className="ghost icon small" aria-label={`Move effect ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={12} />
                  </button>
                  <button className="ghost icon small" aria-label={`Move effect ${i + 1} down`} disabled={i === effects.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown size={12} />
                  </button>
                  <button className="ghost icon small" aria-label={`Duplicate effect ${i + 1}`} onClick={() => onChange([...effects.slice(0, i + 1), { ...structuredClone(e), id: newId('eff') }, ...effects.slice(i + 1)])}>
                    <Copy size={12} />
                  </button>
                  <button className="ghost icon small danger" aria-label={`Remove effect ${i + 1}`} onClick={() => onChange(effects.filter((x) => x.id !== e.id))}>
                    <Trash2 size={12} />
                  </button>
                </>
              )}
            </div>
            {open && (
              <div className="effect-body">
                <EffectBody effect={e} disabled={disabled} onChange={(n) => onChange(effects.map((x) => (x.id === e.id ? n : x)))} />
              </div>
            )}
          </div>
        );
      })}
      {!disabled && (
        <div className="row">
          <Plus size={14} className="faint" />
          <EffectTypePicker onPick={(t) => onChange([...effects, newEffect(t)])} />
        </div>
      )}
    </div>
  );
}

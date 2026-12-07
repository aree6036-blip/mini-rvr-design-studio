/** Configurable effect components editor (spec §10.2-10.3). Used by abilities, passive rules and add-effect modifiers. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { Effect, EffectTarget } from '@/domain/types';
import { EFFECT_TARGETS } from '@/domain/types';
import { EFFECT_CATALOG, EFFECT_GROUP_LABELS, EFFECT_TARGET_LABELS, effectDef, newEffect, type EffectGroup } from '@/domain/effects';
import { describeEffect } from '@/domain/descriptions';
import { newId } from '@/domain/ids';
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

export function EffectBody({ effect, onChange, disabled }: { effect: Effect; onChange: (e: Effect) => void; disabled?: boolean }) {
  const def = effectDef(effect.type);
  const set = (k: string, v: Effect['params'][string]) => onChange({ ...effect, params: { ...effect.params, [k]: v } });
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label="Applies to">
          <Select<EffectTarget> ariaLabel="Effect target" value={effect.target} disabled={disabled} onChange={(v) => onChange({ ...effect, target: v })} options={EFFECT_TARGETS.map((t) => ({ value: t, label: EFFECT_TARGET_LABELS[t] }))} />
        </Field>
        {def?.params.map((p) => {
          const v = effect.params[p.key];
          if (p.kind === 'quantity')
            return (
              <Field key={p.key} label={p.label} hint={p.help}>
                <QuantityInput ariaLabel={p.label} disabled={disabled} value={v && typeof v === 'object' ? v : { value: null, unit: p.unit, status: 'unknown' }} onChange={(q) => set(p.key, q)} />
              </Field>
            );
          if (p.kind === 'enum')
            return (
              <Field key={p.key} label={p.label}>
                <Select ariaLabel={p.label} disabled={disabled} value={typeof v === 'string' ? v : p.default} onChange={(x) => set(p.key, x)} options={p.options} />
              </Field>
            );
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

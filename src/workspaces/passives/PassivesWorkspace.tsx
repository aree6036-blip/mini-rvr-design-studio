/** Passive Designer (DS-04, spec §11): Trigger → Conditions → Effects / Ability modifiers → Restrictions. */
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { Ability, AbilityCategory, AbilityModifier, ModifierOperation, ModifierProperty, Passive, PassiveCategory, PassiveRestrictions, PassiveRule, PassiveTrigger, RefreshPolicy, StackingBehavior, TriggerAlternative, TriggerFilters, Unit } from '@/domain/types';
import { ABILITY_CATEGORIES, PASSIVE_CATEGORIES, PASSIVE_CATEGORY_LABELS, REFRESH_LABELS, REFRESH_POLICIES, STACKING_BEHAVIORS } from '@/domain/types';
import { newModifier, newPassive, newPassiveRule } from '@/domain/factories';
import { describeModifier, describeRule, generatePassiveDescription } from '@/domain/descriptions';
import { validatePassive } from '@/domain/validation';
import { analyzePassive, abilityCycle } from '@/domain/balance';
import { applyModifiers, modifierTargets } from '@/domain/modifiers';
import { MODIFIER_OP_LABELS, MODIFIER_PROP, MODIFIER_PROP_DEFS, TRIGGER_LABELS, defaultTriggerFilters, effectDurationQ, emptyWeaponFilter, modifierOperationsFor, modifierValueUnit, newTriggerAlternative, procTimeline, triggerDef } from '@/domain/mechanics';
import { effectDef, newEffect } from '@/domain/effects';
import { newId } from '@/domain/ids';
import { duplicateEntity, saveEntity } from '@/db/repo';
import { useAbilities, usePassives, useWeapons } from '@/state/data';
import { useShortcut } from '@/state/shortcuts';
import { Badge, Checkbox, ChipSelect, Field, QuantityInput, Select, TextInput } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { DesignerFrame } from '../designer/DesignerFrame';
import { ClassificationFields, DescriptionEditor, DesignerHeader, NotesFields, Section, SourceRefs, UsageList, ValidationList, pathFor } from '../designer/parts';
import { EffectBody, EffectTypePicker, EffectsEditor } from '../designer/EffectsEditor';
import { ConditionListEditor, TriggerSelect, WeaponFilterEditor } from '../designer/mechanicsEditors';
import { useEntityEditor, type EntityEditor } from '../designer/useEntityEditor';
import { MetricsTable, MODIFIER_ORDER_NOTE, ModifiedValues, ScenarioSelect, passiveNames, useBalanceContext } from '../designer/balance';

const human = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());
const CATEGORY_OPTIONS = PASSIVE_CATEGORIES.map((c) => ({ value: c, label: PASSIVE_CATEGORY_LABELS[c] }));

export { TRIGGER_LABELS } from '@/domain/mechanics';

const TEXT_PROPS = new Set<ModifierProperty>(MODIFIER_PROP_DEFS.filter((d) => d.kind === 'text').map((d) => d.key));
const STRUCT_PROPS = new Set<ModifierProperty>(MODIFIER_PROP_DEFS.filter((d) => d.kind === 'effect_struct').map((d) => d.key));

export function operationsFor(p: ModifierProperty): ModifierOperation[] {
  return modifierOperationsFor(p);
}

export function unitFor(p: ModifierProperty, op: ModifierOperation): Unit {
  return modifierValueUnit(p, op);
}

/** Keep a modifier internally consistent after a property/operation change. */
export function normalizeModifier(m: AbilityModifier): AbilityModifier {
  const ops = operationsFor(m.property);
  const op = ops.includes(m.operation) ? m.operation : ops[0]!;
  const unit = unitFor(m.property, op);
  const value = m.value.unit === unit ? m.value : { ...m.value, unit };
  return { ...m, operation: op, value };
}

export default function PassivesWorkspace() {
  const { id } = useParams();
  const nav = useNavigate();
  const passives = usePassives();
  const create = async () => {
    const p = await attempt(() => saveEntity(newPassive(), { label: 'Create passive' }));
    if (p) nav(pathFor(p));
  };
  return <DesignerFrame kind="passive" items={passives} currentId={id} categories={CATEGORY_OPTIONS} onCreate={() => void create()} renderEditor={(p) => <PassiveEditor key={p.id} passive={p} />} />;
}

function PassiveEditor({ passive }: { passive: Passive }) {
  const ed = useEntityEditor(passive);
  const d = ed.draft;
  const nav = useNavigate();
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const weaponMap = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons]);
  const abilityMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const names = useMemo(() => passiveNames(abilities, passives), [abilities, passives]);
  const { ctx, scenarios, scenarioId, setScenarioId } = useBalanceContext();
  useShortcut('mod+d', () => void attempt(() => duplicateEntity(passive)).then((c) => c && nav(pathFor(c))));
  const generated = useMemo(() => generatePassiveDescription(d, names), [d, names]);
  const warnings = useMemo(() => validatePassive(d, abilityMap, weaponMap), [d, abilityMap, weaponMap]);
  const analysis = useMemo(() => (ctx ? analyzePassive(d, ctx, (id) => { const a = abilityMap.get(id); return a ? abilityCycle(a, ctx.rules) : null; }) : null), [d, ctx, abilityMap]);
  const modified = useMemo(() => {
    const mods = d.rules.flatMap((r) => r.modifiers);
    if (!mods.length) return [];
    return abilities.filter((a) => !a.archived && mods.some((m) => modifierTargets(m, a))).slice(0, 30).map((a) => applyModifiers(a, [d]));
  }, [d, abilities]);
  const setRules = (fn: (r: PassiveRule[]) => PassiveRule[], label = 'Edit rules') => ed.update((x) => ({ ...x, rules: fn(x.rules) }), { label });
  const dis = ed.locked;
  return (
    <div className="designer" aria-label="Passive editor">
      <DesignerHeader ed={ed} />
      <div className="designer-body">
        <div className="designer-grid">
          <div>
            <Section title="Identity and classification">
              <div className="form-grid">
                <Field label="Passive category">
                  <Select<PassiveCategory> ariaLabel="Passive category" disabled={dis} value={d.category} onChange={(v) => ed.update((x) => ({ ...x, category: v }))} options={CATEGORY_OPTIONS} />
                </Field>
                <Field label="Default state">
                  <Checkbox disabled={dis} checked={d.enabledByDefault} onChange={(v) => ed.update((x) => ({ ...x, enabledByDefault: v }))} label="Enabled by default" />
                </Field>
              </div>
              <ClassificationFields ed={ed} />
            </Section>
            <Section
              title={`Rules (${d.rules.length})`}
              actions={
                !dis && (
                  <button className="small" onClick={() => setRules((r) => [...r, newPassiveRule()], 'Add rule')}>
                    <Plus size={12} /> Add rule
                  </button>
                )
              }
            >
              {d.rules.length === 0 && <div className="small faint">No rules. Add a rule to define when the passive acts and what it does.</div>}
              {d.rules.map((r, i) => (
                <RuleCard
                  key={r.id}
                  index={i}
                  count={d.rules.length}
                  rule={r}
                  abilities={abilities.filter((a) => !a.archived)}
                  abilityMap={abilityMap}
                  names={names}
                  disabled={dis}
                  onChange={(n) => setRules((rs) => rs.map((x) => (x.id === r.id ? n : x)))}
                  onMove={(dir) => setRules((rs) => { const n = [...rs]; const j = i + dir; if (j < 0 || j >= n.length) return rs; [n[i], n[j]] = [n[j]!, n[i]!]; return n; }, 'Reorder rules')}
                  onDuplicate={() => setRules((rs) => [...rs.slice(0, i + 1), cloneRule(r), ...rs.slice(i + 1)], 'Duplicate rule')}
                  onRemove={() => setRules((rs) => rs.filter((x) => x.id !== r.id), 'Remove rule')}
                />
              ))}
            </Section>
            <Section title="Description">
              <DescriptionEditor ed={ed} generated={generated} />
            </Section>
            <Section title={`Source research (${d.sourceResearchIds.length})`}>
              <SourceRefs ed={ed} />
            </Section>
            <Section title="Notes and version">
              <NotesFields ed={ed} />
            </Section>
          </div>
          <aside className="designer-side">
            <Section title="Balance estimate" actions={<ScenarioSelect scenarios={scenarios} value={scenarioId} onChange={setScenarioId} />}>
              {analysis ? (
                analysis.map((ra, i) => (
                  <div key={ra.ruleId} style={{ marginBottom: 6 }}>
                    <div className="small muted">Rule {i + 1}: {TRIGGER_LABELS[d.rules[i]!.trigger.type]}</div>
                    {d.rules[i]!.trigger.type === 'always' && ra.metrics.length === 0 ? <div className="small faint">Always active: no activation rate to estimate.</div> : <MetricsTable metrics={ra.metrics} />}
                    {ra.notes.map((n) => (
                      <div key={n} className="tiny faint">{n}</div>
                    ))}
                  </div>
                ))
              ) : (
                <div className="small faint">Combat rules not loaded.</div>
              )}
              <div className="tiny faint">Set "Estimated trigger rate" on a rule to estimate triggers the scenario does not define. Estimates, not a simulation.</div>
            </Section>
            <Section title={`Validation (${warnings.length})`}>
              <ValidationList warnings={warnings} />
            </Section>
            <Section title={`Modified abilities (${modified.length})`}>
              {modified.length === 0 ? (
                <div className="small faint">This passive does not modify any existing ability.</div>
              ) : (
                modified.map((m) => (
                  <div key={m.original.id} style={{ marginBottom: 8 }}>
                    <div className="small">
                      <strong>{m.original.name}</strong>
                    </div>
                    <ModifiedValues result={m} />
                  </div>
                ))
              )}
              <div className="tiny faint">{MODIFIER_ORDER_NOTE}</div>
            </Section>
            <Section title="Where used">
              <UsageList usage={ed.usage} />
            </Section>
          </aside>
        </div>
      </div>
    </div>
  );
}

function cloneRule(r: PassiveRule): PassiveRule {
  const c = structuredClone(r);
  return { ...c, id: newId('rul'), effects: c.effects.map((e) => ({ ...e, id: newId('eff') })), conditions: c.conditions.map((x) => ({ ...x, id: newId('cnd') })), modifiers: c.modifiers.map((m) => ({ ...m, id: newId('mod') })) };
}

function RuleCard({ index, count, rule, abilities, abilityMap, names, disabled, onChange, onMove, onDuplicate, onRemove }: {
  index: number;
  count: number;
  rule: PassiveRule;
  abilities: Ability[];
  abilityMap: Map<string, Ability>;
  names: (id: string) => string;
  disabled: boolean;
  onChange: (r: PassiveRule) => void;
  onMove: (d: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  return (
    <div className="rule-card" data-rule-index={index}>
      <div className="rule-head">
        <strong>Rule {index + 1}</strong>
        <span className="small muted ellipsis" style={{ flex: 1 }} title={describeRule(rule, names)}>
          {describeRule(rule, names)}
        </span>
        {!disabled && (
          <>
            <button className="ghost icon small" aria-label={`Move rule ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)}>
              <ArrowUp size={12} />
            </button>
            <button className="ghost icon small" aria-label={`Move rule ${index + 1} down`} disabled={index === count - 1} onClick={() => onMove(1)}>
              <ArrowDown size={12} />
            </button>
            <button className="ghost icon small" aria-label={`Duplicate rule ${index + 1}`} onClick={onDuplicate}>
              <Copy size={12} />
            </button>
            <button className="ghost icon small danger" aria-label={`Remove rule ${index + 1}`} onClick={onRemove}>
              <Trash2 size={12} />
            </button>
          </>
        )}
      </div>
      <div className="rule-body">
        <div className="flow-step trigger">
          <h4>1 · Trigger</h4>
          <TriggerEditor trigger={rule.trigger} abilities={abilities} disabled={disabled} onChange={(t) => onChange({ ...rule, trigger: t })} />
        </div>
        <div className="flow-step conditions">
          <h4>2 · Conditions</h4>
          <ConditionsEditor rule={rule} abilities={abilities} disabled={disabled} onChange={onChange} />
        </div>
        <div className="flow-step effects">
          <h4>3 · Effects</h4>
          <EffectsEditor effects={rule.effects} disabled={disabled} onChange={(effects) => onChange({ ...rule, effects })} emptyText="No direct effects." />
        </div>
        <div className="flow-step modifiers">
          <h4>3b · Ability modifiers</h4>
          <ModifiersEditor modifiers={rule.modifiers} abilities={abilities} abilityMap={abilityMap} names={names} disabled={disabled} onChange={(modifiers) => onChange({ ...rule, modifiers })} />
        </div>
        <div className="flow-step restrictions">
          <h4>4 · Restrictions</h4>
          <RestrictionsEditor r={rule.restrictions} effects={rule.effects} disabled={disabled} onChange={(restrictions) => onChange({ ...rule, restrictions })} />
        </div>
      </div>
    </div>
  );
}

function AbilityPicker({ value, abilities, onChange, disabled, label }: { value: string | null; abilities: Ability[]; onChange: (id: string | null) => void; disabled?: boolean; label: string }) {
  return <Select ariaLabel={label} disabled={disabled} value={value ?? ''} onChange={(v) => onChange(v || null)} options={[{ value: '', label: 'Choose ability…' }, ...abilities.map((a) => ({ value: a.id, label: a.name }))]} />;
}

function TriggerEditor({ trigger: t, abilities, disabled, onChange }: { trigger: PassiveTrigger; abilities: Ability[]; disabled: boolean; onChange: (t: PassiveTrigger) => void }) {
  const weapons = useWeapons();
  const set = <K extends keyof PassiveTrigger>(k: K, v: PassiveTrigger[K]) => onChange({ ...t, [k]: v });
  const def = triggerDef(t.type);
  const alts = t.alternatives ?? [];
  const setAlts = (a: TriggerAlternative[]) => {
    const { alternatives: _a, alternativesOverlap: _o, ...rest } = t;
    void _a;
    void _o;
    onChange(a.length ? { ...rest, alternatives: a, alternativesOverlap: t.alternativesOverlap ?? 'unknown' } : rest);
  };
  const setAlt = (a: TriggerAlternative) => setAlts(alts.map((x) => (x.id === a.id ? a : x)));
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label="Trigger" hint={<span data-testid="trigger-flow">{def.actor} → {def.recipient} ({def.direction})</span>}>
          <TriggerSelect ariaLabel="Trigger type" disabled={disabled} value={t.type} onChange={(v) => set('type', v)} />
          {def.legacy && (
            <Badge tone="warn" title={def.legacy}>
              legacy: {def.legacy}
            </Badge>
          )}
        </Field>
        {t.type === 'use_ability' && (
          <Field label="Abilities" className="span2">
            <ChipSelect disabled={disabled} values={t.abilityIds} options={abilities.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => set('abilityIds', v)} placeholder="Add ability…" />
          </Field>
        )}
        {t.type === 'use_ability_category' && (
          <Field label="Ability category">
            <Select<AbilityCategory | ''> ariaLabel="Trigger ability category" disabled={disabled} value={t.abilityCategory ?? ''} onChange={(v) => set('abilityCategory', v || null)} options={[{ value: '', label: 'Choose…' }, ...ABILITY_CATEGORIES.map((c) => ({ value: c, label: human(c) }))]} />
          </Field>
        )}
        {(t.type === 'health_threshold' || t.type === 'resource_threshold') && (
          <>
            <Field label="Direction">
              <Select ariaLabel="Threshold direction" disabled={disabled} value={t.thresholdDirection} onChange={(v) => set('thresholdDirection', v)} options={[{ value: 'below', label: 'Falls below' }, { value: 'above', label: 'Rises above' }]} />
            </Field>
            <Field label="Threshold">
              <QuantityInput ariaLabel="Trigger threshold" disabled={disabled} value={t.threshold} onChange={(q) => set('threshold', q)} allowNA={false} />
            </Field>
          </>
        )}
        {t.type === 'equip_weapon' && (
          <Field label="Weapon set">
            <Select ariaLabel="Trigger weapon" disabled={disabled} value={t.weaponId ?? ''} onChange={(v) => set('weaponId', v || null)} options={[{ value: '', label: weapons.length ? 'Any weapon set' : 'No weapon sets yet (any)' }, ...weapons.map((w) => ({ value: w.id, label: w.name }))]} />
          </Field>
        )}
        <Field label={t.type === 'custom' ? 'Custom trigger description' : 'Trigger detail (optional)'} className="span2">
          <TextInput ariaLabel="Trigger text" disabled={disabled} value={t.text} onChange={(v) => set('text', v)} />
        </Field>
        {t.type !== 'always' && (
          <Field label="Estimated trigger rate" hint="Designer estimate for the Balance Lab; unknown uses the scenario where possible">
            <QuantityInput ariaLabel="Estimated trigger rate" disabled={disabled} value={t.estimatedRate} onChange={(q) => set('estimatedRate', q)} />
          </Field>
        )}
      </div>
      {def.hitEvent && <EventFilters filters={t.filters} disabled={disabled} abilities={abilities} onChange={(f) => { const { filters: _f, ...rest } = t; void _f; onChange(f ? { ...rest, filters: f } : rest); }} />}
      {t.type !== 'always' && (
        <div className="col alternatives" style={{ gap: 6 }}>
          {alts.map((a, j) => {
            const ad = triggerDef(a.type);
            return (
              <div key={a.id} className="effect-card" data-alt-index={j}>
                <div className="effect-head">
                  <strong className="small">Or alternative {j + 1}</strong>
                  <span className="tiny faint" style={{ flex: 1 }}>{ad.actor} → {ad.recipient}</span>
                  {!disabled && (
                    <>
                      <button className="ghost icon small" aria-label={`Duplicate alternative ${j + 1}`} onClick={() => setAlts([...alts.slice(0, j + 1), { ...structuredClone(a), id: newId('alt'), conditions: a.conditions.map((c) => ({ ...c, id: newId('cnd') })) }, ...alts.slice(j + 1)])}>
                        <Copy size={12} />
                      </button>
                      <button className="ghost icon small danger" aria-label={`Remove alternative ${j + 1}`} onClick={() => setAlts(alts.filter((x) => x.id !== a.id))}>
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                </div>
                <div className="effect-body col" style={{ gap: 6 }}>
                  <div className="form-grid">
                    <Field label="Trigger">
                      <TriggerSelect ariaLabel={`Alternative ${j + 1} type`} disabled={disabled} value={a.type} onChange={(v) => setAlt({ ...a, type: v })} />
                      {ad.legacy && <Badge tone="warn" title={ad.legacy}>legacy trigger</Badge>}
                    </Field>
                    {a.type === 'use_ability' && (
                      <Field label="Abilities" className="span2">
                        <ChipSelect disabled={disabled} values={a.abilityIds} options={abilities.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => setAlt({ ...a, abilityIds: v })} placeholder={`Alternative ${j + 1}: add ability…`} />
                      </Field>
                    )}
                    {a.type === 'use_ability_category' && (
                      <Field label="Ability category">
                        <Select<AbilityCategory | ''> ariaLabel={`Alternative ${j + 1} ability category`} disabled={disabled} value={a.abilityCategory ?? ''} onChange={(v) => setAlt({ ...a, abilityCategory: v || null })} options={[{ value: '', label: 'Choose…' }, ...ABILITY_CATEGORIES.map((c) => ({ value: c, label: human(c) }))]} />
                      </Field>
                    )}
                    <Field label="Estimated rate">
                      <QuantityInput ariaLabel={`Alternative ${j + 1} estimated rate`} disabled={disabled} value={a.estimatedRate} onChange={(q) => setAlt({ ...a, estimatedRate: q })} />
                    </Field>
                    <Field label="Detail (optional)" className="span2">
                      <TextInput ariaLabel={`Alternative ${j + 1} text`} disabled={disabled} value={a.text} onChange={(v) => setAlt({ ...a, text: v })} />
                    </Field>
                  </div>
                  <ConditionListEditor label={`Alternative ${j + 1} condition`} addLabel="Add alternative condition" disabled={disabled} abilities={abilities} conditions={a.conditions} logic="all" onChange={(c) => setAlt({ ...a, conditions: c })} />
                </div>
              </div>
            );
          })}
          {!disabled && (
            <div>
              <button className="small" onClick={() => setAlts([...alts, newTriggerAlternative()])}>
                <Plus size={12} /> Add alternative trigger (OR)
              </button>
            </div>
          )}
          {alts.length > 0 && (
            <Field label="Overlap between alternatives" hint="The rule activates once per underlying event, even when several alternatives match it. Disjoint = different events (rates add); overlapping = the same event can match several (rates are not summed); unknown = flagged.">
              <Select ariaLabel="Overlap between alternatives" disabled={disabled} value={t.alternativesOverlap ?? 'unknown'} onChange={(v) => set('alternativesOverlap', v)} options={[{ value: 'disjoint', label: 'Disjoint (different events)' }, { value: 'overlapping', label: 'Overlapping (same event may match several)' }, { value: 'unknown', label: 'Unknown' }]} />
            </Field>
          )}
        </div>
      )}
    </div>
  );
}

function EventFilters({ filters, abilities, disabled, onChange }: { filters: TriggerFilters | undefined; abilities: Ability[]; disabled: boolean; onChange: (f: TriggerFilters | undefined) => void }) {
  const [open, setOpen] = useState(!!filters);
  const f = filters ?? defaultTriggerFilters();
  const set = <K extends keyof TriggerFilters>(k: K, v: TriggerFilters[K]) => onChange({ ...f, [k]: v });
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row">
        <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Event filters{filters ? ' (set)' : ''}
        </button>
        {!open && <span className="tiny faint">Optional: delivery, damage type, source ability or weapon.</span>}
      </div>
      {open && (
        <div className="effect-card">
          <div className="effect-body col" style={{ gap: 6 }}>
            <div className="form-grid">
              <Field label="Delivery">
                <Select ariaLabel="Event delivery" disabled={disabled} value={f.delivery} onChange={(v) => set('delivery', v)} options={[{ value: 'any', label: 'Any' }, { value: 'direct', label: 'Direct hit' }, { value: 'periodic', label: 'Periodic (over time)' }]} />
              </Field>
              <Field label="Damage type">
                <Select ariaLabel="Event damage type" disabled={disabled} value={f.damageType} onChange={(v) => set('damageType', v)} options={[{ value: 'any', label: 'Any' }, { value: 'physical', label: 'Physical' }, { value: 'magical', label: 'Magical' }]} />
              </Field>
              <Field label="Source ability category">
                <Select<AbilityCategory | ''> ariaLabel="Event source category" disabled={disabled} value={f.sourceCategory ?? ''} onChange={(v) => set('sourceCategory', v || null)} options={[{ value: '', label: 'Any category' }, ...ABILITY_CATEGORIES.map((c) => ({ value: c, label: human(c) }))]} />
              </Field>
            </div>
            <Field label="Source abilities (empty = any)">
              <ChipSelect disabled={disabled} values={f.sourceAbilityIds} options={abilities.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => set('sourceAbilityIds', v)} placeholder="Add source ability…" />
            </Field>
            <Checkbox disabled={disabled} checked={!!f.sourceWeapon} onChange={(on) => set('sourceWeapon', on ? emptyWeaponFilter() : null)} label="Filter by source weapon" />
            {f.sourceWeapon && <WeaponFilterEditor label="Source weapon filter" disabled={disabled} filter={f.sourceWeapon} onChange={(w) => set('sourceWeapon', w)} />}
            {!disabled && filters && (
              <div>
                <button type="button" className="small" onClick={() => { onChange(undefined); setOpen(false); }}>
                  Clear event filters
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ConditionsEditor({ rule, abilities, disabled, onChange }: { rule: PassiveRule; abilities: Ability[]; disabled: boolean; onChange: (r: PassiveRule) => void }) {
  return <ConditionListEditor label="Condition" abilities={abilities} disabled={disabled} conditions={rule.conditions} logic={rule.conditionLogic} emptyText="No conditions: the trigger alone activates the rule." onChange={(conditions, conditionLogic) => onChange({ ...rule, conditions, conditionLogic })} />;
}

function ModifiersEditor({ modifiers, abilities, abilityMap, names, disabled, onChange }: { modifiers: AbilityModifier[]; abilities: Ability[]; abilityMap: Map<string, Ability>; names: (id: string) => string; disabled: boolean; onChange: (m: AbilityModifier[]) => void }) {
  const setMod = (m: AbilityModifier) => onChange(modifiers.map((x) => (x.id === m.id ? normalizeModifier(m) : x)));
  return (
    <div className="col" style={{ gap: 6 }}>
      {modifiers.length === 0 && <div className="small faint">No ability modifiers.</div>}
      {modifiers.length > 0 && <div className="tiny faint">Applied in order: set → +flat → ×(1+Σ%) → ×multipliers. Disabled modifiers are kept but not applied.</div>}
      {modifiers.map((m, i) => {
        const target = m.scope === 'specific' && m.targetAbilityIds.length === 1 ? abilityMap.get(m.targetAbilityIds[0] ?? '') : undefined;
        const pdef = MODIFIER_PROP.get(m.property);
        const numeric = pdef?.kind === 'numeric_field' || pdef?.kind === 'effect_param';
        const effectOptions = (target?.effects ?? []).map((e, j) => ({ value: e.id, label: `${j + 1}. ${effectDef(e.type)?.label ?? e.type}` }));
        const enabled = m.enabled !== false;
        return (
          <div key={m.id} className="effect-card" data-modifier-index={i} style={enabled ? undefined : { opacity: 0.7 }}>
            <div className="effect-head">
              <strong className="small">Modifier {i + 1}</strong>
              {!enabled && <Badge tone="warn">disabled</Badge>}
              {m.conditions?.length ? <Badge tone="info">conditional</Badge> : null}
              <span className="small muted ellipsis" style={{ flex: 1 }}>{describeModifier(m, names)}</span>
              {!disabled && (
                <>
                  <button className="ghost icon small" aria-label={`Duplicate modifier ${i + 1}`} onClick={() => onChange([...modifiers.slice(0, i + 1), { ...structuredClone(m), id: newId('mod'), conditions: m.conditions?.map((c) => ({ ...c, id: newId('cnd') })), addedEffect: m.addedEffect ? { ...m.addedEffect, id: newId('eff') } : null, replacementEffect: m.replacementEffect ? { ...m.replacementEffect, id: newId('eff') } : m.replacementEffect }, ...modifiers.slice(i + 1)])}>
                    <Copy size={12} />
                  </button>
                  <button className="ghost icon small danger" aria-label={`Remove modifier ${i + 1}`} onClick={() => onChange(modifiers.filter((x) => x.id !== m.id))}>
                    <Trash2 size={12} />
                  </button>
                </>
              )}
            </div>
            <div className="effect-body col" style={{ gap: 6 }}>
              <div className="form-grid">
                <Field label="Applies to">
                  <Select ariaLabel={`Modifier ${i + 1} scope`} disabled={disabled} value={m.scope} onChange={(v) => setMod({ ...m, scope: v })} options={[{ value: 'specific', label: 'Specific abilities' }, { value: 'category', label: 'Ability category' }, { value: 'weapon_abilities', label: 'Weapon abilities' }, { value: 'all_abilities', label: 'All abilities' }]} />
                </Field>
                {m.scope === 'category' && (
                  <Field label="Category">
                    <Select<AbilityCategory | ''> ariaLabel={`Modifier ${i + 1} category`} disabled={disabled} value={m.targetCategory ?? ''} onChange={(v) => setMod({ ...m, targetCategory: v || null })} options={[{ value: '', label: 'Choose…' }, ...ABILITY_CATEGORIES.map((c) => ({ value: c, label: human(c) }))]} />
                  </Field>
                )}
                <Field label="Property">
                  <Select<ModifierProperty> ariaLabel={`Modifier ${i + 1} property`} disabled={disabled} value={m.property} onChange={(v) => setMod({ ...m, property: v })} options={MODIFIER_PROP_DEFS.map((p) => ({ value: p.key, label: p.label }))} />
                </Field>
                {numeric && (
                  <>
                    <Field label="Operation">
                      <Select<ModifierOperation> ariaLabel={`Modifier ${i + 1} operation`} disabled={disabled} value={m.operation} onChange={(v) => setMod({ ...m, operation: v })} options={operationsFor(m.property).map((o) => ({ value: o, label: MODIFIER_OP_LABELS[o] }))} />
                    </Field>
                    <Field label="Value" hint={m.operation === 'percent' ? 'Negative values reduce' : m.operation === 'multiply' ? 'Factor, e.g. 0.5 halves' : undefined}>
                      <QuantityInput ariaLabel={`Modifier ${i + 1} value`} disabled={disabled} value={m.value} onChange={(q) => setMod({ ...m, value: q })} allowNA={false} />
                    </Field>
                  </>
                )}
                <Field label="State">
                  <Checkbox disabled={disabled} checked={enabled} onChange={(v) => { const { enabled: _e, ...rest } = m; void _e; setMod(v ? rest : { ...rest, enabled: false }); }} label={`Enabled`} />
                </Field>
              </div>
              {m.scope === 'specific' && (
                <Field label="Target abilities">
                  <ChipSelect disabled={disabled} values={m.targetAbilityIds} options={abilities.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => setMod({ ...m, targetAbilityIds: v })} placeholder="Add ability…" />
                </Field>
              )}
              {(m.property === 'effect_magnitude' || m.property === 'remove_effect' || m.property === 'replace_effect') && (
                <Field label="Effect of the target ability" hint={!target ? 'Effect references need exactly one specific target ability' : undefined}>
                  <Select ariaLabel={`Modifier ${i + 1} effect`} disabled={disabled || !target} value={m.effectId ?? ''} onChange={(v) => setMod({ ...m, effectId: v || null })} options={[{ value: '', label: target ? 'Choose effect…' : 'Pick a single target ability first' }, ...effectOptions]} />
                </Field>
              )}
              {pdef?.kind === 'effect_param' && m.property !== 'effect_magnitude' && target && (
                <Field label="Only this effect (optional)">
                  <Select ariaLabel={`Modifier ${i + 1} only effect`} disabled={disabled} value={m.effectId ?? ''} onChange={(v) => setMod({ ...m, effectId: v || null })} options={[{ value: '', label: 'All matching effects' }, ...effectOptions]} />
                </Field>
              )}
              {m.property === 'add_effect' && (
                <div>
                  {m.addedEffect ? (
                    <div className="effect-card">
                      <div className="effect-head">
                        <span className="small">Added effect: {effectDef(m.addedEffect.type)?.label}</span>
                        <div className="spacer" />
                        {!disabled && <EffectTypePicker label="Change type…" onPick={(t) => setMod({ ...m, addedEffect: newEffect(t) })} />}
                      </div>
                      <div className="effect-body">
                        <EffectBody effect={m.addedEffect} disabled={disabled} onChange={(e) => setMod({ ...m, addedEffect: e })} />
                      </div>
                    </div>
                  ) : (
                    !disabled && <EffectTypePicker label="Choose effect to add…" onPick={(t) => setMod({ ...m, addedEffect: newEffect(t) })} />
                  )}
                </div>
              )}
              {m.property === 'replace_effect' && (
                <div>
                  {m.replacementEffect ? (
                    <div className="effect-card">
                      <div className="effect-head">
                        <span className="small">Replacement effect: {effectDef(m.replacementEffect.type)?.label}</span>
                        <div className="spacer" />
                        {!disabled && <EffectTypePicker label="Change replacement type…" onPick={(t) => setMod({ ...m, replacementEffect: newEffect(t) })} />}
                      </div>
                      <div className="effect-body">
                        <EffectBody effect={m.replacementEffect} disabled={disabled} onChange={(e) => setMod({ ...m, replacementEffect: e })} />
                      </div>
                    </div>
                  ) : (
                    !disabled && <EffectTypePicker label="Choose replacement effect…" onPick={(t) => setMod({ ...m, replacementEffect: newEffect(t) })} />
                  )}
                </div>
              )}
              {!numeric && m.property !== 'add_effect' && m.property !== 'replace_effect' && (
                <Field label={TEXT_PROPS.has(m.property) ? 'New behaviour (described, not interpreted)' : 'Note'}>
                  <TextInput ariaLabel={`Modifier ${i + 1} text`} disabled={disabled} value={m.text} onChange={(v) => setMod({ ...m, text: v })} />
                </Field>
              )}
              <div>
                <div className="tiny muted" style={{ marginBottom: 2 }}>Modifier conditions (apply only while true)</div>
                <ConditionListEditor
                  label={`Modifier ${i + 1} condition`}
                  addLabel="Add modifier condition"
                  disabled={disabled}
                  abilities={abilities}
                  conditions={m.conditions ?? []}
                  logic={m.conditionLogic ?? 'all'}
                  onChange={(c, l) => { const { conditions: _c, conditionLogic: _l, ...rest } = m; void _c; void _l; setMod(c.length ? { ...rest, conditions: c, conditionLogic: l } : rest); }}
                />
              </div>
            </div>
          </div>
        );
      })}
      {!disabled && (
        <div>
          <button className="small" onClick={() => onChange([...modifiers, newModifier()])}>
            <Plus size={12} /> Add ability modifier
          </button>
        </div>
      )}
    </div>
  );
}

function RestrictionsEditor({ r, effects, disabled, onChange }: { r: PassiveRestrictions; effects: PassiveRule['effects']; disabled: boolean; onChange: (r: PassiveRestrictions) => void }) {
  const set = <K extends keyof PassiveRestrictions>(k: K, v: PassiveRestrictions[K]) => onChange({ ...r, [k]: v });
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="form-grid">
        <Field label="Activation probability">
          <QuantityInput ariaLabel="Activation probability" disabled={disabled} value={r.probability} onChange={(q) => set('probability', q)} />
        </Field>
        <Field label="Internal cooldown">
          <QuantityInput ariaLabel="Internal cooldown" disabled={disabled} value={r.internalCooldown} onChange={(q) => set('internalCooldown', q)} />
        </Field>
        <Field label="Effect duration">
          <QuantityInput ariaLabel="Effect duration" disabled={disabled} value={r.duration} onChange={(q) => set('duration', q)} />
        </Field>
        <Field label="Maximum stacks">
          <QuantityInput ariaLabel="Maximum stacks" disabled={disabled} value={r.maxStacks} onChange={(q) => set('maxStacks', q)} />
        </Field>
        <Field label="Stacking">
          <Select<StackingBehavior> ariaLabel="Stacking behavior" disabled={disabled} value={r.stacking} onChange={(v) => set('stacking', v)} options={STACKING_BEHAVIORS.map((s) => ({ value: s, label: human(s) }))} />
        </Field>
        <Field label="Refresh policy" hint="What a new trigger does while the effect is active (separate from stacking)">
          <Select<RefreshPolicy> ariaLabel="Refresh behavior" disabled={disabled} value={r.refresh} onChange={(v) => set('refresh', v)} options={REFRESH_POLICIES.map((p) => ({ value: p, label: REFRESH_LABELS[p] }))} />
        </Field>
        <Field label="Target limit">
          <QuantityInput ariaLabel="Target limit" disabled={disabled} value={r.targetLimit} onChange={(q) => set('targetLimit', q)} />
        </Field>
      </div>
      <div className="row">
        <Checkbox disabled={disabled} checked={r.oncePerEvent} onChange={(v) => set('oncePerEvent', v)} label="Once per event" />
        <Checkbox disabled={disabled} checked={r.preventRecursion} onChange={(v) => set('preventRecursion', v)} label="Prevent recursion (effects cannot re-trigger this rule)" />
      </div>
      <Field label="Custom restriction">
        <TextInput ariaLabel="Custom restriction" disabled={disabled} value={r.custom} onChange={(v) => set('custom', v)} />
      </Field>
      <TimingCheck r={r} effects={effects} />
    </div>
  );
}

/** Pure display: runs the deterministic proc explainer for hand-typed trigger times. Nothing is saved. */
function TimingCheck({ r, effects }: { r: PassiveRestrictions; effects: PassiveRule['effects'] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('0, 1.5, 4');
  const times = text.split(/[,\s]+/).filter(Boolean).map(Number);
  const bad = times.some((x) => !Number.isFinite(x) || x < 0);
  const fx = effects.map(effectDurationQ).find((q) => q && q.status === 'set' && q.value !== null) ?? null;
  const dur = r.duration.status === 'set' && r.duration.value !== null ? r.duration.value : fx?.value ?? null;
  const icd = r.internalCooldown.status === 'set' ? r.internalCooldown.value ?? 0 : 0;
  const maxStacks = r.maxStacks.status === 'set' ? r.maxStacks.value : null;
  const rows = !bad && dur !== null ? procTimeline(times, { duration: dur, icd, refresh: r.refresh, stacking: r.stacking, maxStacks }) : [];
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="row">
        <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Timing check
        </button>
        <span className="tiny faint">Explains which trigger times are accepted. Not saved, not a simulation.</span>
      </div>
      {open && (
        <div className="effect-card">
          <div className="effect-body col" style={{ gap: 6 }}>
            <Field label="Trigger times in seconds (comma-separated)">
              <input aria-label="Timing check trigger times" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <div className="tiny faint">
              Duration {dur ?? 'unknown'} s{r.duration.status !== 'set' && fx ? ' (from the first effect)' : ''}, internal cooldown {icd} s, policy "{REFRESH_LABELS[r.refresh]}", stacking {human(r.stacking)}{maxStacks !== null ? `, max ${maxStacks}` : ''}.
            </div>
            {bad && <div className="small warn-text">Enter non-negative numbers separated by commas.</div>}
            {!bad && dur === null && <div className="small warn-text">Set an effect duration (rule restriction or first effect) to run the check.</div>}
            {rows.length > 0 && (
              <table className="dt compact" aria-label="Timing check results">
                <thead>
                  <tr>
                    <th>t (s)</th>
                    <th>Accepted</th>
                    <th>Reason</th>
                    <th>Expires at</th>
                    <th>Stacks</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x, i) => (
                    <tr key={i}>
                      <td>{x.t}</td>
                      <td>{x.accepted ? 'yes' : 'no'}</td>
                      <td>{x.reason}</td>
                      <td>{x.expiresAt === null ? '—' : x.expiresAt}</td>
                      <td>{x.stacks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

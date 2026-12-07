/** Passive Designer (DS-04, spec §11): Trigger → Conditions → Effects / Ability modifiers → Restrictions. */
import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { Ability, AbilityCategory, AbilityModifier, ConditionType, ModifierOperation, ModifierProperty, Passive, PassiveCategory, PassiveCondition, PassiveRestrictions, PassiveRule, PassiveTrigger, StackingBehavior, TriggerType, Unit } from '@/domain/types';
import { ABILITY_CATEGORIES, CONDITION_TYPES, MODIFIER_OPERATIONS, MODIFIER_PROPERTIES, PASSIVE_CATEGORIES, PASSIVE_CATEGORY_LABELS, STACKING_BEHAVIORS, TRIGGER_TYPES } from '@/domain/types';
import { newCondition, newModifier, newPassive, newPassiveRule } from '@/domain/factories';
import { describeModifier, describeRule, generatePassiveDescription } from '@/domain/descriptions';
import { validatePassive } from '@/domain/validation';
import { analyzePassive, abilityCycle } from '@/domain/balance';
import { applyModifiers, modifierTargets } from '@/domain/modifiers';
import { effectDef, newEffect } from '@/domain/effects';
import { newId } from '@/domain/ids';
import { unknownQ } from '@/domain/quantity';
import { duplicateEntity, saveEntity } from '@/db/repo';
import { useAbilities, usePassives, useWeapons } from '@/state/data';
import { useShortcut } from '@/state/shortcuts';
import { Badge, Checkbox, ChipSelect, Field, QuantityInput, Select, TextInput } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { DesignerFrame } from '../designer/DesignerFrame';
import { ClassificationFields, DescriptionEditor, DesignerHeader, NotesFields, Section, SourceRefs, UsageList, ValidationList, pathFor } from '../designer/parts';
import { EffectBody, EffectTypePicker, EffectsEditor } from '../designer/EffectsEditor';
import { useEntityEditor, type EntityEditor } from '../designer/useEntityEditor';
import { MetricsTable, MODIFIER_ORDER_NOTE, ModifiedValues, ScenarioSelect, passiveNames, useBalanceContext } from '../designer/balance';

const human = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());
const CATEGORY_OPTIONS = PASSIVE_CATEGORIES.map((c) => ({ value: c, label: PASSIVE_CATEGORY_LABELS[c] }));

export const TRIGGER_LABELS: Record<TriggerType, string> = {
  always: 'Always active',
  successful_attack: 'Successful attack',
  critical_hit: 'Critical hit',
  successful_block: 'Successful block',
  successful_parry: 'Successful parry',
  successful_dodge: 'Successful dodge',
  receive_damage: 'Receive damage',
  deal_damage: 'Deal damage',
  heal_ally: 'Heal an ally',
  receive_healing: 'Receive healing',
  interrupt_enemy: 'Interrupt an enemy',
  apply_cc: 'Apply crowd control',
  use_ability: 'Use a selected ability',
  use_ability_category: 'Use an ability category',
  enter_combat: 'Enter combat',
  leave_combat: 'Leave combat',
  defeat_enemy: 'Defeat an enemy',
  health_threshold: 'Cross a health threshold',
  resource_threshold: 'Cross a resource threshold',
  equip_weapon: 'Equip a weapon',
  custom: 'Custom trigger',
};

const CONDITION_LABELS: Record<ConditionType, string> = {
  health_threshold: 'Health threshold',
  resource_threshold: 'Resource threshold',
  weapon_equipped: 'Weapon equipped',
  ability_equipped: 'Ability equipped',
  ability_used: 'Specific ability used',
  buff_present: 'Buff present',
  debuff_present: 'Debuff present',
  ally_nearby: 'Allies nearby',
  enemy_nearby: 'Enemies nearby',
  target_type: 'Target type',
  combat_state: 'Combat state',
  positional: 'Positional relationship',
  mastery_requirement: 'Mastery requirement',
  custom: 'Custom condition',
};

const PROP_UNIT: Record<ModifierProperty, Unit> = {
  damage: 'hp',
  healing: 'hp',
  cooldown: 's',
  cast_time: 's',
  duration: 's',
  range: 'studs',
  radius: 'studs',
  max_targets: 'targets',
  resource_cost: 'resource',
  effect_magnitude: 'none',
  add_effect: 'none',
  remove_effect: 'none',
  targeting: 'none',
  behavior: 'none',
  weapon_requirements: 'none',
};
const TEXT_PROPS = new Set<ModifierProperty>(['targeting', 'behavior', 'weapon_requirements']);
const STRUCT_PROPS = new Set<ModifierProperty>(['add_effect', 'remove_effect']);

export function operationsFor(p: ModifierProperty): ModifierOperation[] {
  if (TEXT_PROPS.has(p)) return ['text'];
  if (STRUCT_PROPS.has(p)) return ['text'];
  return ['percent', 'add', 'set'];
}

export function unitFor(p: ModifierProperty, op: ModifierOperation): Unit {
  return op === 'percent' ? '%' : PROP_UNIT[p];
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
  const abilityMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const names = useMemo(() => passiveNames(abilities, passives), [abilities, passives]);
  const { ctx, scenarios, scenarioId, setScenarioId } = useBalanceContext();
  useShortcut('mod+d', () => void attempt(() => duplicateEntity(passive)).then((c) => c && nav(pathFor(c))));
  const generated = useMemo(() => generatePassiveDescription(d, names), [d, names]);
  const warnings = useMemo(() => validatePassive(d, abilityMap), [d, abilityMap]);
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
          <RestrictionsEditor r={rule.restrictions} disabled={disabled} onChange={(restrictions) => onChange({ ...rule, restrictions })} />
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
  return (
    <div className="form-grid">
      <Field label="Trigger">
        <Select<TriggerType> ariaLabel="Trigger type" disabled={disabled} value={t.type} onChange={(v) => set('type', v)} options={TRIGGER_TYPES.map((x) => ({ value: x, label: TRIGGER_LABELS[x] }))} />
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
  );
}

function conditionUnit(type: ConditionType): Unit {
  if (type === 'health_threshold' || type === 'resource_threshold') return '%';
  if (type === 'ally_nearby' || type === 'enemy_nearby') return 'count';
  return 'none';
}

function ConditionsEditor({ rule, abilities, disabled, onChange }: { rule: PassiveRule; abilities: Ability[]; disabled: boolean; onChange: (r: PassiveRule) => void }) {
  const weapons = useWeapons();
  const setCond = (c: PassiveCondition) => onChange({ ...rule, conditions: rule.conditions.map((x) => (x.id === c.id ? c : x)) });
  return (
    <div className="col" style={{ gap: 6 }}>
      {rule.conditions.length > 1 && (
        <Field label="Combine conditions">
          <Select ariaLabel="Condition logic" disabled={disabled} value={rule.conditionLogic} onChange={(v) => onChange({ ...rule, conditionLogic: v })} options={[{ value: 'all', label: 'ALL must hold (AND)' }, { value: 'any', label: 'ANY may hold (OR)' }]} />
        </Field>
      )}
      {rule.conditions.length === 0 && <div className="small faint">No conditions: the trigger alone activates the rule.</div>}
      {rule.conditions.map((c, i) => {
        const numeric = conditionUnit(c.type) !== 'none';
        const textual = !['weapon_equipped', 'ability_equipped', 'ability_used', 'health_threshold', 'resource_threshold'].includes(c.type);
        return (
          <div key={c.id} className="row nowrap condition-row" style={{ alignItems: 'end' }}>
            {i > 0 && <Badge>{rule.conditionLogic === 'all' ? 'AND' : 'OR'}</Badge>}
            <Field label="Condition">
              <Select<ConditionType> ariaLabel={`Condition ${i + 1} type`} disabled={disabled} value={c.type} onChange={(v) => setCond({ ...c, type: v, threshold: unknownQ(conditionUnit(v) === 'none' ? 'count' : conditionUnit(v)), comparison: v.endsWith('nearby') ? 'at_least' : 'below', refId: null })} options={CONDITION_TYPES.map((x) => ({ value: x, label: CONDITION_LABELS[x] }))} />
            </Field>
            <Checkbox disabled={disabled} checked={c.negate} onChange={(v) => setCond({ ...c, negate: v })} label="NOT" />
            {numeric && (
              <>
                <Field label="Comparison">
                  <Select ariaLabel={`Condition ${i + 1} comparison`} disabled={disabled} value={c.comparison} onChange={(v) => setCond({ ...c, comparison: v })} options={c.type.endsWith('nearby') ? [{ value: 'at_least', label: 'at least' }, { value: 'at_most', label: 'at most' }] : [{ value: 'below', label: 'below' }, { value: 'above', label: 'above' }]} />
                </Field>
                <Field label={c.type.endsWith('nearby') ? 'Count' : 'Threshold'}>
                  <QuantityInput ariaLabel={`Condition ${i + 1} threshold`} disabled={disabled} value={c.threshold} onChange={(q) => setCond({ ...c, threshold: q })} allowNA={false} />
                </Field>
              </>
            )}
            {c.type === 'weapon_equipped' && (
              <Field label="Weapon set">
                <Select ariaLabel={`Condition ${i + 1} weapon`} disabled={disabled} value={c.refId ?? ''} onChange={(v) => setCond({ ...c, refId: v || null })} options={[{ value: '', label: 'Any / choose…' }, ...weapons.map((w) => ({ value: w.id, label: w.name }))]} />
              </Field>
            )}
            {(c.type === 'ability_equipped' || c.type === 'ability_used') && (
              <Field label="Ability">
                <AbilityPicker label={`Condition ${i + 1} ability`} disabled={disabled} value={c.refId} abilities={abilities} onChange={(v) => setCond({ ...c, refId: v })} />
              </Field>
            )}
            {textual && (
              <Field label="Detail" className="grow">
                <TextInput ariaLabel={`Condition ${i + 1} text`} disabled={disabled} value={c.text} onChange={(v) => setCond({ ...c, text: v })} placeholder={c.type === 'buff_present' ? 'buff name' : c.type === 'positional' ? 'e.g. behind the target' : ''} />
              </Field>
            )}
            {!disabled && (
              <button className="ghost icon small danger" aria-label={`Remove condition ${i + 1}`} onClick={() => onChange({ ...rule, conditions: rule.conditions.filter((x) => x.id !== c.id) })}>
                <Trash2 size={12} />
              </button>
            )}
          </div>
        );
      })}
      {!disabled && (
        <div>
          <button className="small" onClick={() => onChange({ ...rule, conditions: [...rule.conditions, newCondition()] })}>
            <Plus size={12} /> Add condition
          </button>
        </div>
      )}
    </div>
  );
}

function ModifiersEditor({ modifiers, abilities, abilityMap, names, disabled, onChange }: { modifiers: AbilityModifier[]; abilities: Ability[]; abilityMap: Map<string, Ability>; names: (id: string) => string; disabled: boolean; onChange: (m: AbilityModifier[]) => void }) {
  const setMod = (m: AbilityModifier) => onChange(modifiers.map((x) => (x.id === m.id ? normalizeModifier(m) : x)));
  return (
    <div className="col" style={{ gap: 6 }}>
      {modifiers.length === 0 && <div className="small faint">No ability modifiers.</div>}
      {modifiers.map((m, i) => {
        const target = m.scope === 'specific' ? abilityMap.get(m.targetAbilityIds[0] ?? '') : undefined;
        return (
          <div key={m.id} className="effect-card">
            <div className="effect-head">
              <strong className="small">Modifier {i + 1}</strong>
              <span className="small muted ellipsis" style={{ flex: 1 }}>{describeModifier(m, names)}</span>
              {!disabled && (
                <button className="ghost icon small danger" aria-label={`Remove modifier ${i + 1}`} onClick={() => onChange(modifiers.filter((x) => x.id !== m.id))}>
                  <Trash2 size={12} />
                </button>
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
                  <Select<ModifierProperty> ariaLabel={`Modifier ${i + 1} property`} disabled={disabled} value={m.property} onChange={(v) => setMod({ ...m, property: v })} options={MODIFIER_PROPERTIES.map((p) => ({ value: p, label: human(p) }))} />
                </Field>
                {!TEXT_PROPS.has(m.property) && !STRUCT_PROPS.has(m.property) && (
                  <>
                    <Field label="Operation">
                      <Select<ModifierOperation> ariaLabel={`Modifier ${i + 1} operation`} disabled={disabled} value={m.operation} onChange={(v) => setMod({ ...m, operation: v })} options={MODIFIER_OPERATIONS.filter((o) => operationsFor(m.property).includes(o)).map((o) => ({ value: o, label: o === 'percent' ? 'Change by %' : o === 'add' ? 'Add / subtract' : 'Set to' }))} />
                    </Field>
                    <Field label="Value" hint={m.operation === 'percent' ? 'Negative values reduce' : undefined}>
                      <QuantityInput ariaLabel={`Modifier ${i + 1} value`} disabled={disabled} value={m.value} onChange={(q) => setMod({ ...m, value: q })} allowNA={false} />
                    </Field>
                  </>
                )}
              </div>
              {m.scope === 'specific' && (
                <Field label="Target abilities">
                  <ChipSelect disabled={disabled} values={m.targetAbilityIds} options={abilities.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => setMod({ ...m, targetAbilityIds: v })} placeholder="Add ability…" />
                </Field>
              )}
              {(m.property === 'effect_magnitude' || m.property === 'remove_effect') && (
                <Field label="Effect of the target ability" hint={m.scope !== 'specific' ? 'Effect references need a specific target ability' : undefined}>
                  <Select
                    ariaLabel={`Modifier ${i + 1} effect`}
                    disabled={disabled || !target}
                    value={m.effectId ?? ''}
                    onChange={(v) => setMod({ ...m, effectId: v || null })}
                    options={[{ value: '', label: target ? 'Choose effect…' : 'Pick a target ability first' }, ...(target?.effects ?? []).map((e, j) => ({ value: e.id, label: `${j + 1}. ${effectDef(e.type)?.label ?? e.type}` }))]}
                  />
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
              {(TEXT_PROPS.has(m.property) || STRUCT_PROPS.has(m.property)) && (
                <Field label={TEXT_PROPS.has(m.property) ? 'New behaviour (described, not interpreted)' : 'Note'}>
                  <TextInput ariaLabel={`Modifier ${i + 1} text`} disabled={disabled} value={m.text} onChange={(v) => setMod({ ...m, text: v })} />
                </Field>
              )}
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

function RestrictionsEditor({ r, disabled, onChange }: { r: PassiveRestrictions; disabled: boolean; onChange: (r: PassiveRestrictions) => void }) {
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
        <Field label="Refresh">
          <Select ariaLabel="Refresh behavior" disabled={disabled} value={r.refresh} onChange={(v) => set('refresh', v)} options={[{ value: 'refresh', label: 'Refresh duration' }, { value: 'extend', label: 'Extend duration' }, { value: 'no_refresh', label: 'No refresh' }]} />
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
    </div>
  );
}

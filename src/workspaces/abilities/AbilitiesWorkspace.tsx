/** Active Ability Designer (DS-03, spec §10). */
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Ability, AbilityCategory, ActivationType, Quantity, TargetType } from '@/domain/types';
import { ABILITY_CATEGORIES, ACTIVATION_TYPES, TARGET_TYPES } from '@/domain/types';
import { newAbility } from '@/domain/factories';
import { generateAbilityDescription } from '@/domain/descriptions';
import { validateAbility } from '@/domain/validation';
import { analyzeAbility } from '@/domain/balance';
import { applyModifiers, collectModifiers } from '@/domain/modifiers';
import { newId } from '@/domain/ids';
import { duplicateEntity, saveEntity } from '@/db/repo';
import { useAbilities, usePassives } from '@/state/data';
import { useShortcut } from '@/state/shortcuts';
import { Checkbox, Dialog, Field, QuantityInput, Select, TextInput } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { DesignerFrame } from '../designer/DesignerFrame';
import { ClassificationFields, DescriptionEditor, DesignerHeader, NotesFields, Section, SourceRefs, UsageList, ValidationList, pathFor } from '../designer/parts';
import { EffectsEditor } from '../designer/EffectsEditor';
import { useEntityEditor, type EntityEditor } from '../designer/useEntityEditor';
import { MetricsTable, MODIFIER_ORDER_NOTE, ModifiedValues, ScenarioSelect, useBalanceContext } from '../designer/balance';

const human = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());
export const ABILITY_CATEGORY_OPTIONS = ABILITY_CATEGORIES.map((c) => ({ value: c, label: `${human(c)} ability` }));

export default function AbilitiesWorkspace() {
  const { id } = useParams();
  const nav = useNavigate();
  const abilities = useAbilities();
  const create = async () => {
    const a = await attempt(() => saveEntity(newAbility(), { label: 'Create ability' }));
    if (a) nav(pathFor(a));
  };
  return <DesignerFrame kind="ability" items={abilities} currentId={id} categories={ABILITY_CATEGORY_OPTIONS} onCreate={() => void create()} renderEditor={(a) => <AbilityEditor key={a.id} ability={a} />} />;
}

type QKey = { [K in keyof Ability]-?: Ability[K] extends Quantity ? K : never }[keyof Ability];

function Q({ ed, k, label, hint }: { ed: EntityEditor<Ability>; k: QKey; label: string; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <QuantityInput ariaLabel={label} disabled={ed.locked} value={ed.draft[k]} onChange={(q) => ed.update((x) => ({ ...x, [k]: q }))} />
    </Field>
  );
}
function T({ ed, k, label, placeholder }: { ed: EntityEditor<Ability>; k: 'weaponRequirements' | 'positionalRequirements' | 'activationConditions' | 'movementRestrictions' | 'counterplay' | 'animationRequirements' | 'vfxRequirements' | 'sfxRequirements' | 'resourceType'; label: string; placeholder?: string }) {
  return (
    <Field label={label}>
      <TextInput ariaLabel={label} disabled={ed.locked} value={ed.draft[k]} placeholder={placeholder} onChange={(v) => ed.update((x) => ({ ...x, [k]: v }))} />
    </Field>
  );
}

function AbilityEditor({ ability }: { ability: Ability }) {
  const ed = useEntityEditor(ability);
  const d = ed.draft;
  const nav = useNavigate();
  const abilities = useAbilities();
  const passives = usePassives();
  const { ctx, scenarios, scenarioId, setScenarioId } = useBalanceContext();
  const [copyOpen, setCopyOpen] = useState(false);
  useShortcut('mod+d', () => void attempt(() => duplicateEntity(ability)).then((c) => c && nav(pathFor(c))));
  const generated = useMemo(() => generateAbilityDescription(d), [d]);
  const warnings = useMemo(() => validateAbility(d), [d]);
  const analysis = useMemo(() => (ctx ? analyzeAbility(d, ctx) : null), [d, ctx]);
  const modifying = useMemo(() => passives.filter((p) => !p.archived && collectModifiers(d, [p]).length > 0), [passives, d]);
  const modResult = useMemo(() => (modifying.length ? applyModifiers(d, modifying) : null), [d, modifying]);
  const dis = ed.locked;
  return (
    <div className="designer" aria-label="Ability editor">
      <DesignerHeader ed={ed} onCopyFrom={() => setCopyOpen(true)} />
      <div className="designer-body">
        <div className="designer-grid">
          <div>
            <Section title="Identity and classification">
              <div className="form-grid">
                <Field label="Ability category">
                  <Select<AbilityCategory> ariaLabel="Ability category" disabled={dis} value={d.category} onChange={(v) => ed.update((x) => ({ ...x, category: v }))} options={ABILITY_CATEGORY_OPTIONS} />
                </Field>
              </div>
              <ClassificationFields ed={ed} />
            </Section>
            <Section title="Activation and timing">
              <div className="form-grid">
                <Field label="Activation type">
                  <Select<ActivationType> ariaLabel="Activation type" disabled={dis} value={d.activation} onChange={(v) => ed.update((x) => ({ ...x, activation: v }))} options={ACTIVATION_TYPES.map((t) => ({ value: t, label: human(t) }))} />
                </Field>
                <Q ed={ed} k="cooldown" label="Cooldown" />
                <Q ed={ed} k="castTime" label="Cast time" />
                <Q ed={ed} k="channelDuration" label="Channel duration" />
                <Q ed={ed} k="charges" label="Charges" />
                <Q ed={ed} k="chargeRecovery" label="Charge recovery" />
              </div>
            </Section>
            <Section title="Targeting">
              <div className="form-grid">
                <Field label="Target type">
                  <Select<TargetType> ariaLabel="Target type" disabled={dis} value={d.targetType} onChange={(v) => ed.update((x) => ({ ...x, targetType: v }))} options={TARGET_TYPES.map((t) => ({ value: t, label: human(t) }))} />
                </Field>
                <Q ed={ed} k="range" label="Range" />
                <Q ed={ed} k="minRange" label="Minimum range" />
                <Q ed={ed} k="areaRadius" label="Area radius" />
                <Q ed={ed} k="coneAngle" label="Cone angle" />
                <Q ed={ed} k="maxTargets" label="Maximum targets" />
              </div>
            </Section>
            <Section title="Resources">
              <div className="form-grid">
                <T ed={ed} k="resourceType" label="Resource type" placeholder="e.g. Action points" />
                <Q ed={ed} k="resourceCost" label="Resource cost" />
                <Q ed={ed} k="resourceGeneration" label="Resource generation" />
              </div>
            </Section>
            <Section title={`Effects (${d.effects.length})`}>
              <EffectsEditor effects={d.effects} disabled={dis} onChange={(effects) => ed.update((x) => ({ ...x, effects }), { label: 'Edit effects' })} />
            </Section>
            <Section title="Requirements, restrictions and counterplay">
              <div className="grid2">
                <T ed={ed} k="weaponRequirements" label="Weapon requirements" />
                <T ed={ed} k="positionalRequirements" label="Positional requirements" placeholder="e.g. behind the target" />
                <T ed={ed} k="activationConditions" label="Activation conditions" />
                <T ed={ed} k="movementRestrictions" label="Movement restrictions" placeholder="e.g. cannot move while casting" />
                <T ed={ed} k="counterplay" label="Counterplay" />
              </div>
            </Section>
            <Section title="Description">
              <DescriptionEditor ed={ed} generated={generated} />
            </Section>
            <Section title="Production requirements">
              <div className="grid3">
                <T ed={ed} k="animationRequirements" label="Animation" />
                <T ed={ed} k="vfxRequirements" label="Visual FX" />
                <T ed={ed} k="sfxRequirements" label="Audio FX" />
              </div>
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
                <>
                  <MetricsTable metrics={analysis.metrics} />
                  {analysis.missing.length > 0 && <div className="tiny warn-text" style={{ marginTop: 4 }}>Unknown inputs: {analysis.missing.join(', ')}</div>}
                  {analysis.unsupported.length > 0 && <div className="tiny muted" style={{ marginTop: 4 }}>Not estimated (descriptive): {analysis.unsupported.join('; ')}</div>}
                  <div className="tiny faint" style={{ marginTop: 4 }}>Estimates under stated assumptions (hover a row). Not a combat simulation, not DPS. Global rules are provisional until approved.</div>
                </>
              ) : (
                <div className="small faint">Combat rules not loaded.</div>
              )}
            </Section>
            <Section title={`Validation (${warnings.length})`}>
              <ValidationList warnings={warnings} />
            </Section>
            <Section title="Where used">
              <UsageList usage={ed.usage} />
            </Section>
            {modResult && (
              <Section title={`Modified by passives (${modifying.length})`}>
                <div className="small muted" style={{ marginBottom: 4 }}>{modifying.map((p) => p.name).join(', ')}</div>
                <ModifiedValues result={modResult} />
                <div className="tiny faint" style={{ marginTop: 4 }}>{MODIFIER_ORDER_NOTE}</div>
              </Section>
            )}
          </aside>
        </div>
      </div>
      {copyOpen && <CopyPropertiesDialog ed={ed} abilities={abilities.filter((a) => a.id !== d.id && !a.archived)} onClose={() => setCopyOpen(false)} />}
    </div>
  );
}

const COPY_GROUPS = {
  classification: { label: 'Category, archetypes and tags', keys: ['category', 'primaryArchetype', 'secondaryArchetypes', 'mechanicTags'] },
  timing: { label: 'Activation and timing', keys: ['activation', 'cooldown', 'castTime', 'channelDuration', 'charges', 'chargeRecovery'] },
  targeting: { label: 'Targeting', keys: ['targetType', 'range', 'minRange', 'areaRadius', 'coneAngle', 'maxTargets'] },
  resources: { label: 'Resources', keys: ['resourceType', 'resourceCost', 'resourceGeneration'] },
  requirements: { label: 'Requirements and counterplay', keys: ['weaponRequirements', 'positionalRequirements', 'activationConditions', 'movementRestrictions', 'counterplay'] },
  production: { label: 'Production requirements', keys: ['animationRequirements', 'vfxRequirements', 'sfxRequirements'] },
} as const satisfies Record<string, { label: string; keys: readonly (keyof Ability)[] }>;
type CopyGroup = keyof typeof COPY_GROUPS;

/** Copy selected property groups from another ability (spec §10.3). */
export function copyAbilityProperties(target: Ability, source: Ability, groups: CopyGroup[], effects: 'none' | 'append' | 'replace'): Ability {
  const next: Ability = structuredClone(target);
  for (const g of groups) for (const k of COPY_GROUPS[g].keys) (next as unknown as Record<string, unknown>)[k] = structuredClone(source[k]);
  const copied = source.effects.map((e) => ({ ...structuredClone(e), id: newId('eff') }));
  if (effects === 'append') next.effects = [...next.effects, ...copied];
  if (effects === 'replace') next.effects = copied;
  return next;
}

function CopyPropertiesDialog({ ed, abilities, onClose }: { ed: EntityEditor<Ability>; abilities: Ability[]; onClose: () => void }) {
  const [src, setSrc] = useState(abilities[0]?.id ?? '');
  const [groups, setGroups] = useState<CopyGroup[]>(['timing', 'targeting']);
  const [effects, setEffects] = useState<'none' | 'append' | 'replace'>('none');
  const source = abilities.find((a) => a.id === src);
  return (
    <Dialog
      title="Copy properties from another ability"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={!source || (groups.length === 0 && effects === 'none')}
            onClick={() => {
              if (source) ed.update((x) => copyAbilityProperties(x, source, groups, effects), { label: `Copy properties from ${source.name}` });
              onClose();
            }}
          >
            Copy
          </button>
        </>
      }
    >
      {abilities.length === 0 ? (
        <div className="small faint">There is no other ability to copy from.</div>
      ) : (
        <div className="col">
          <Field label="Source ability">
            <Select ariaLabel="Source ability" value={src} onChange={setSrc} options={abilities.map((a) => ({ value: a.id, label: a.name }))} />
          </Field>
          {(Object.keys(COPY_GROUPS) as CopyGroup[]).map((g) => (
            <Checkbox key={g} checked={groups.includes(g)} onChange={(on) => setGroups((s) => (on ? [...s, g] : s.filter((x) => x !== g)))} label={COPY_GROUPS[g].label} />
          ))}
          <Field label={`Effects${source ? ` (${source.effects.length})` : ''}`}>
            <Select
              ariaLabel="Copy effects"
              value={effects}
              onChange={setEffects}
              options={[
                { value: 'none', label: "Don't copy effects" },
                { value: 'append', label: 'Append to current effects' },
                { value: 'replace', label: 'Replace current effects' },
              ]}
            />
          </Field>
          <div className="tiny faint">Copied values become independent; the source ability is not linked or changed. Undo with Ctrl+Z.</div>
        </div>
      )}
    </Dialog>
  );
}

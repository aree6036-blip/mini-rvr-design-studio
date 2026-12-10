/**
 * Weapon Set designer (DS-M4, spec §14): weapon library, editor with 4 ability slots (drag from
 * the library or pick), compatible classes, variants, auto-attack estimate, and a weapons ×
 * classes compatibility matrix.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, Copy, GitBranch, Lock, Plus, Trash2, Undo2 } from 'lucide-react';
import type { Ability, DesignStatus, WeaponHands, WeaponSet } from '@/domain/types';
import { DESIGN_STATUSES, DESIGN_STATUS_LABELS, SUGGESTED_WEAPON_TAGS, WEAPON_ABILITY_SLOTS, WEAPON_HANDS } from '@/domain/types';
import { newAbility, newWeapon } from '@/domain/factories';
import { validateWeapon } from '@/domain/validation';
import { analyzeWeapon } from '@/domain/balance';
import { duplicateEntity, removeEntity, restoreArchived, saveEntity } from '@/db/repo';
import { adaptIntoWeaponSlot, assignWeaponSlot, createInWeaponSlot, swapWeaponSlots, toggleCompat } from '@/db/classOps';
import { adaptResearch } from '@/db/annotations';
import { useAbilities, useAnnotations, useClasses, usePassives, useWeapon, useWeapons } from '@/state/data';
import { useResearch } from '@/state/research';
import { useViewState } from '@/state/prefs';
import { useShortcut } from '@/state/shortcuts';
import { Badge, Checkbox, Empty, Field, QuantityInput, SearchBox, Select, StatusBadge, Tabs, TextArea, TextInput, confirmAction, rowKeys } from '@/ui/components';
import { SplitLayout, SplitPane } from '@/ui/split';
import { attempt, toast } from '@/ui/toast';
import { usageCounts } from '../designer/DesignerFrame';
import { Section, ValidationList, pathFor } from '../designer/parts';
import { FreeChips } from '../designer/mechanicsEditors';
import { MetricsTable, ScenarioSelect, useBalanceContext } from '../designer/balance';
import { useAutosave } from '../designer/useAutosave';
import { BuilderDnd, SlotView, type DragData, type DropData, type LibItem } from '../classes/dnd';
import { LibraryPanel } from '../classes/LibraryPanel';
import { DefInspector, ResearchInspector } from '../classes/Inspector';
import { DefPicker } from '../classes/Picker';
import { useAdaptations } from '../research/useResearchResults';

const HANDS_LABEL: Record<WeaponHands, string> = { one_hand: 'One-handed', two_hand: 'Two-handed', main_and_off_hand: 'Main hand + off hand', dual_wield: 'Dual wield', off_hand: 'Off hand', other: 'Other' };

export default function WeaponsWorkspace() {
  const { id } = useParams();
  const nav = useNavigate();
  const weapons = useWeapons();
  const current = useWeapon(id);
  const [view, setView] = useViewState<'designer' | 'matrix'>('weapons.view', 'designer');
  const [f, setF] = useViewState<{ q: string; status: string; showArchived: boolean }>('weapons.filters', { q: '', status: '', showArchived: false });
  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return weapons
      .filter((w) => f.showArchived || !w.archived)
      .filter((w) => !q || w.name.toLowerCase().includes(q) || w.weaponCategory.toLowerCase().includes(q))
      .filter((w) => !f.status || w.status === f.status)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [weapons, f.q, f.status, f.showArchived]);
  const create = async () => {
    const w = await attempt(() => saveEntity(newWeapon(), { label: 'Create weapon set' }));
    if (w) {
      setView('designer');
      nav(`/weapons/${w.id}`);
    }
  };
  return (
    <div className="workspace flush">
      <div className="toolbar">
        <h1>Weapon sets</h1>
        <Tabs
          tabs={[
            { id: 'designer', label: 'Designer' },
            { id: 'matrix', label: 'Compatibility matrix' },
          ]}
          value={view}
          onChange={setView}
        />
        <div className="spacer" />
        <button className="small primary" onClick={() => void create()}>
          <Plus size={12} /> New weapon set
        </button>
      </div>
      {view === 'matrix' ? (
        <CompatibilityMatrix weapons={list} />
      ) : (
        <SplitLayout id="weapon-designer">
          <SplitPane id="list" defaultSize={20} minSize={12}>
            <div className="col" style={{ padding: 8, gap: 6, borderBottom: '1px solid var(--border)' }}>
              <SearchBox value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Search weapon sets…" ariaLabel="Search weapon sets" />
              <Select ariaLabel="Filter weapons by status" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: '', label: 'Any status' }, ...DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))]} />
              <Checkbox checked={f.showArchived} onChange={(v) => setF({ ...f, showArchived: v })} label="Show archived" />
            </div>
            <div className="vlist lib-list" style={{ flex: 1, overflow: 'auto' }} aria-label="Weapon set library">
              {list.length === 0 && <Empty title={weapons.length ? 'No matches' : 'No weapon sets yet'}>{weapons.length ? 'Change the filters.' : 'Create one with New weapon set.'}</Empty>}
              {list.map((w) => (
                <div key={w.id} className={`vrow ${w.id === id ? 'sel' : ''}`} onClick={() => nav(`/weapons/${w.id}`)} {...rowKeys(() => nav(`/weapons/${w.id}`))} aria-current={w.id === id ? 'true' : undefined} data-weapon-id={w.id}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ellipsis">{w.name}</div>
                    <div className="tiny faint ellipsis">
                      {HANDS_LABEL[w.hands]}
                      {w.weaponCategory ? ` · ${w.weaponCategory}` : ''} · {w.abilityIds.filter(Boolean).length}/4 · {w.compatibleClassIds.length} class(es)
                    </div>
                  </div>
                  {w.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
                  <StatusBadge status={w.status} />
                </div>
              ))}
            </div>
          </SplitPane>
          <SplitPane id="editor" defaultSize={80} minSize={40}>
            {current ? (
              <WeaponEditor key={current.id} weapon={current} />
            ) : current === null && id ? (
              <Empty title="Not found">This weapon set does not exist (it may have been deleted).</Empty>
            ) : (
              <Empty title="Select or create a weapon set" action={<button className="primary" onClick={() => void create()}><Plus size={14} /> New weapon set</button>}>
                Weapon sets provide hotbar slots 1–4. Players equip two and swap between them.
              </Empty>
            )}
          </SplitPane>
        </SplitLayout>
      )}
    </div>
  );
}

function CompatibilityMatrix({ weapons }: { weapons: WeaponSet[] }) {
  const classes = useClasses().filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  if (!weapons.length || !classes.length)
    return <Empty title="Nothing to show">The matrix needs at least one weapon set and one class.</Empty>;
  return (
    <div className="workspace">
      <table className="dt matrix" aria-label="Weapon compatibility matrix">
        <thead>
          <tr>
            <th>Weapon set</th>
            {classes.map((c) => (
              <th key={c.id} className="right">
                <Link to={`/classes/${c.id}`}>{c.name}</Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weapons.map((w) => (
            <tr key={w.id}>
              <td>
                <Link to={`/weapons/${w.id}`}>{w.name}</Link> {w.archived && <Badge tone="warn">archived</Badge>}
              </td>
              {classes.map((c) => {
                const on = w.compatibleClassIds.includes(c.id);
                return (
                  <td key={c.id} className={`cell ${on ? 'on' : ''}`}>
                    <input type="checkbox" aria-label={`${w.name} compatible with ${c.name}`} checked={on} disabled={w.status === 'approved' || w.status === 'implemented'} onChange={(e) => void attempt(() => toggleCompat(w, c.id, e.target.checked))} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="tiny faint" style={{ marginTop: 6 }}>Toggle a cell to allow or remove a weapon set for a class. Builds flag incompatible weapons as errors.</div>
    </div>
  );
}

const weaponSaver = (next: WeaponSet, opts: { label?: string; coalesce?: boolean }) => saveEntity(next, opts);

function WeaponEditor({ weapon }: { weapon: WeaponSet }) {
  const nav = useNavigate();
  const ed = useAutosave(weapon, weaponSaver);
  const w = ed.draft;
  const dis = ed.locked;
  const abilities = useAbilities();
  const passives = usePassives();
  const classes = useClasses();
  const weapons = useWeapons();
  const store = useResearch();
  const annList = useAnnotations();
  const annotations = useMemo(() => new Map(annList.map((a) => [a.id, a])), [annList]);
  const adaptations = useAdaptations(abilities, passives);
  const aMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const counts = useMemo(() => usageCounts(classes, weapons), [classes, weapons]);
  const warnings = useMemo(() => validateWeapon(w, aMap, new Set(classes.map((c) => c.id))), [w, aMap, classes]);
  const { ctx, scenarios, scenarioId, setScenarioId } = useBalanceContext();
  const metrics = useMemo(() => (ctx ? analyzeWeapon(w, ctx) : []), [w, ctx]);
  const [sel, setSel] = useState<number | null>(null);
  const [focus, setFocus] = useState<LibItem | null>(null);
  const [picker, setPicker] = useState<number | null>(null);
  useShortcut('mod+d', () => void attempt(() => duplicateEntity(w)).then((x) => x && nav(`/weapons/${x.id}`)));

  const place = async (item: LibItem, index: number) => {
    if (dis) return toast(`${w.name} is approved and read-only.`, 'warn');
    if (item.kind === 'passive') return toast('Weapon slots hold active abilities only.', 'warn');
    if (item.kind === 'research') {
      const entry = store?.byId.get(item.id);
      if (!entry) return;
      await ed.apply(async (latest) => (await adaptIntoWeaponSlot(latest, index, entry, annotations)).weapon, `Adapted ${entry.original_name} into weapon slot ${index + 1}`);
    } else ed.update((x) => assignWeaponSlot(x, index, item.id), { label: `Place ability in weapon slot ${index + 1}`, coalesce: false });
    setSel(index);
    setFocus(null);
  };
  const onDrop = (drag: DragData, drop: DropData) => {
    const to = Number(drop.slot.replace('w:', ''));
    if (drag.from) {
      const from = Number(drag.from.replace('w:', ''));
      if (from !== to) ed.update((x) => swapWeaponSlots(x, from, to), { label: 'Reorder weapon slots', coalesce: false });
      setSel(to);
      return;
    }
    if (drag.item) void place(drag.item, to);
  };
  const remove = async () => {
    if (!(await confirmAction(`Remove ${w.name}?`, 'Weapon sets used by builds or snapshots are archived instead of deleted. Undo with Ctrl+Z.', 'Remove', true))) return;
    const r = await attempt(() => removeEntity(weapon));
    if (r) toast(r === 'archived' ? `${w.name} archived` : `${w.name} deleted`, 'ok');
    if (r === 'deleted') nav('/weapons');
  };
  const slotDef = sel !== null ? aMap.get(w.abilityIds[sel] ?? '') : undefined;
  const focusDef = focus && focus.kind === 'ability' ? aMap.get(focus.id) : undefined;
  const focusEntry = focus && focus.kind === 'research' ? store?.byId.get(focus.id) : undefined;

  return (
    <div className="designer" aria-label="Weapon set editor">
      <div className="designer-head">
        <TextInput className="name-input" ariaLabel="Weapon set name" disabled={dis} value={w.name} onChange={(v) => ed.update((x) => ({ ...x, name: v }), { label: 'Rename weapon set' })} />
        <Select<DesignStatus>
          ariaLabel="Weapon status"
          value={w.status}
          onChange={(v) => {
            if (dis) void attempt(() => saveEntity({ ...weapon, status: v }));
            else ed.update((x) => ({ ...x, status: v }), { coalesce: false });
          }}
          options={DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))}
        />
        <span className="tiny faint">rev {w.revision}</span>
        {w.sample && <Badge tone="info">sample</Badge>}
        {w.archived && <Badge tone="warn">archived</Badge>}
        {w.variantOf && (
          <Link className="small" to={`/weapons/${w.variantOf}`}>
            <GitBranch size={12} /> variant of…
          </Link>
        )}
        <div className="spacer" />
        <button className="small" title="Duplicate (Ctrl+D)" onClick={() => void attempt(() => duplicateEntity(w)).then((x) => x && nav(`/weapons/${x.id}`))}>
          <Copy size={12} /> Duplicate
        </button>
        <button className="small" onClick={() => void attempt(() => duplicateEntity(w, undefined, { variant: true })).then((x) => x && nav(`/weapons/${x.id}`))}>
          <GitBranch size={12} /> Variant
        </button>
        {w.archived ? (
          <button className="small" onClick={() => void attempt(() => restoreArchived(weapon), `${w.name} restored`)}>
            <Undo2 size={12} /> Restore
          </button>
        ) : (
          <button className="small danger" onClick={() => void remove()}>
            {w.compatibleClassIds.length ? <Archive size={12} /> : <Trash2 size={12} />} Remove
          </button>
        )}
      </div>
      {dis && (
        <div className="banner ok readonly-banner">
          <Lock size={14} /> This weapon set is {DESIGN_STATUS_LABELS[w.status].toLowerCase()} and read-only.
        </div>
      )}
      <BuilderDnd onDrop={onDrop}>
        <SplitLayout id="weapon-editor">
          <SplitPane id="form" defaultSize={66} minSize={40} className="scroll-pane">
            <div style={{ padding: '10px 14px' }}>
              <Section title="Ability slots (hotbar 1–4)">
                <div className="grid2" style={{ gap: 4 }} aria-label="Weapon ability slots">
                  {Array.from({ length: WEAPON_ABILITY_SLOTS }, (_, i) => {
                    const id = w.abilityIds[i] ?? null;
                    const def = id ? aMap.get(id) : undefined;
                    return (
                      <SlotView
                        key={i}
                        slot={`w:${i}`}
                        accepts="ability"
                        def={def}
                        missing={!!id && !def}
                        label={`Weapon slot ${i + 1}`}
                        num={i + 1}
                        selected={sel === i}
                        disabled={dis}
                        onSelect={() => {
                          setSel(i);
                          setFocus(null);
                        }}
                        onClear={() => ed.update((x) => assignWeaponSlot(x, i, null), { label: `Clear weapon slot ${i + 1}`, coalesce: false })}
                        onOpen={() => (def ? nav(pathFor(def)) : setPicker(i))}
                      />
                    );
                  })}
                </div>
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="small" disabled={dis || sel === null} onClick={() => sel !== null && setPicker(sel)}>
                    Choose ability for slot {sel !== null ? sel + 1 : '…'}
                  </button>
                  <span className="tiny faint">Drag from the library, or select a slot and double-click a library item.</span>
                </div>
              </Section>
              <Section title="Weapon properties">
                <div className="form-grid">
                  <Field label="Weapon category">
                    <TextInput ariaLabel="Weapon category" disabled={dis} value={w.weaponCategory} placeholder="e.g. Sword and shield" onChange={(v) => ed.update((x) => ({ ...x, weaponCategory: v }))} />
                  </Field>
                  <Field label="Hands">
                    <Select<WeaponHands> ariaLabel="Weapon hands" disabled={dis} value={w.hands} onChange={(v) => ed.update((x) => ({ ...x, hands: v }), { coalesce: false })} options={WEAPON_HANDS.map((h) => ({ value: h, label: HANDS_LABEL[h] }))} />
                  </Field>
                  <Field label="Damage type">
                    <Select<WeaponSet['damageType']> ariaLabel="Weapon damage type" disabled={dis} value={w.damageType} onChange={(v) => ed.update((x) => ({ ...x, damageType: v }), { coalesce: false })} options={['physical', 'magical', 'mixed', 'unknown']} />
                  </Field>
                  <Field label="Base damage">
                    <QuantityInput ariaLabel="Base damage" disabled={dis} value={w.baseDamage} onChange={(q) => ed.update((x) => ({ ...x, baseDamage: q }))} />
                  </Field>
                  <Field label="Attack interval">
                    <QuantityInput ariaLabel="Attack interval" disabled={dis} value={w.attackInterval} onChange={(q) => ed.update((x) => ({ ...x, attackInterval: q }))} />
                  </Field>
                  <Field label="Attack range">
                    <QuantityInput ariaLabel="Attack range" disabled={dis} value={w.attackRange} onChange={(q) => ed.update((x) => ({ ...x, attackRange: q }))} />
                  </Field>
                </div>
                <div className="form-grid" style={{ marginTop: 8 }}>
                  <Field label="Weapon tags" className="span2" hint="Used by weapon conditions, e.g. great_weapon. Suggestions or free text.">
                    <FreeChips label="Weapon tags" placeholder="Add tag…" disabled={dis} values={w.weaponTags ?? []} suggestions={SUGGESTED_WEAPON_TAGS} onChange={(v) => ed.update((x) => ({ ...x, weaponTags: v }), { coalesce: false })} />
                  </Field>
                  <Field label="Main-hand type">
                    <TextInput ariaLabel="Main-hand type" disabled={dis} value={w.mainHandType ?? ''} placeholder="e.g. sword" onChange={(v) => ed.update((x) => ({ ...x, mainHandType: v }))} />
                  </Field>
                  <Field label="Off-hand type">
                    <TextInput ariaLabel="Off-hand type" disabled={dis} value={w.offHandType ?? ''} placeholder="e.g. shield" onChange={(v) => ed.update((x) => ({ ...x, offHandType: v }))} />
                  </Field>
                </div>
                <div className="grid2" style={{ marginTop: 8 }}>
                  <Field label="Auto-attack behaviour">
                    <TextArea ariaLabel="Auto-attack behaviour" disabled={dis} value={w.autoAttackBehavior} onChange={(v) => ed.update((x) => ({ ...x, autoAttackBehavior: v }))} />
                  </Field>
                  <Field label="Description">
                    <TextArea ariaLabel="Weapon description" disabled={dis} value={w.description} onChange={(v) => ed.update((x) => ({ ...x, description: v }))} />
                  </Field>
                </div>
                <Field label="Design notes">
                  <TextArea ariaLabel="Weapon design notes" disabled={dis} value={w.designNotes} onChange={(v) => ed.update((x) => ({ ...x, designNotes: v }))} />
                </Field>
              </Section>
              <Section title={`Compatible classes (${w.compatibleClassIds.length})`}>
                {classes.filter((c) => !c.archived).length === 0 ? (
                  <div className="small faint">
                    No classes yet. Create one in the <Link to="/classes">Class Builder</Link>.
                  </div>
                ) : (
                  <div className="grid3" role="group" aria-label="Compatible classes">
                    {classes
                      .filter((c) => !c.archived)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((c) => (
                        <Checkbox
                          key={c.id}
                          disabled={dis}
                          checked={w.compatibleClassIds.includes(c.id)}
                          onChange={(on) => ed.update((x) => ({ ...x, compatibleClassIds: on ? [...x.compatibleClassIds, c.id] : x.compatibleClassIds.filter((y) => y !== c.id) }), { label: 'Change weapon compatibility', coalesce: false })}
                          label={c.name}
                        />
                      ))}
                  </div>
                )}
              </Section>
              <Section title="Auto-attack estimate" actions={<ScenarioSelect scenarios={scenarios} value={scenarioId} onChange={setScenarioId} />}>
                <MetricsTable metrics={metrics} />
                <div className="tiny faint" style={{ marginTop: 4 }}>Estimate under stated assumptions; not a combat simulation. Global rules are provisional.</div>
              </Section>
              <Section title={`Validation (${warnings.length})`}>
                <ValidationList warnings={warnings} />
              </Section>
            </div>
          </SplitPane>
          <SplitPane id="library" defaultSize={34} minSize={20}>
            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ flex: '1 1 55%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <LibraryPanel
                  abilities={abilities}
                  passives={passives}
                  counts={counts}
                  onlyKinds={['ability', 'research']}
                  selected={focus}
                  onSelect={(item) => setFocus(item)}
                  onActivate={(item) => (sel === null ? (setFocus(item), toast('Select a weapon slot first.', 'info')) : void place(item, sel))}
                  onCreate={() =>
                    void attempt(() => saveEntity(newAbility({ category: 'weapon' }), { label: 'Create ability' })).then((a) => a && setFocus({ kind: 'ability', id: a.id }))
                  }
                />
              </div>
              <div style={{ flex: '1 1 45%', minHeight: 0, overflow: 'auto', borderTop: '1px solid var(--border)' }}>
                {focusEntry ? (
                  <ResearchInspector
                    entry={focusEntry}
                    annotation={annotations.get(focusEntry.id)}
                    adapted={adaptations.get(focusEntry.id) ?? []}
                    slotLabel={sel !== null && !dis && focusEntry.kind !== 'passive' ? `weapon slot ${sel + 1}` : null}
                    onAdapt={(mode) => (mode === 'slot' && sel !== null ? void place({ kind: 'research', id: focusEntry.id }, sel) : void attempt(() => adaptResearch([focusEntry], annotations, 'ability'), 'Adapted to the library'))}
                  />
                ) : focusDef ?? slotDef ? (
                  <DefInspector key={(focusDef ?? slotDef)!.id} def={(focusDef ?? slotDef)!} abilities={abilities} passives={passives} />
                ) : (
                  <Empty title="Nothing selected">Select a weapon slot or a library item.</Empty>
                )}
              </div>
            </div>
          </SplitPane>
        </SplitLayout>
      </BuilderDnd>
      {picker !== null && (
        <DefPicker<Ability>
          title={`Choose ability for weapon slot ${picker + 1}`}
          items={abilities}
          onClose={() => setPicker(null)}
          onPick={(a) => {
            const i = picker;
            setPicker(null);
            void place({ kind: 'ability', id: a.id }, i);
          }}
          onCreate={(name) => {
            const i = picker;
            setPicker(null);
            void ed.apply((latest) => createInWeaponSlot(latest, i, newAbility({ name: name || 'New weapon ability', category: 'weapon' })), `Created ability in weapon slot ${i + 1}`);
          }}
        />
      )}
    </div>
  );
}

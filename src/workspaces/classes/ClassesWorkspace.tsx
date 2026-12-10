/**
 * Class Builder and Mastery Builder (DS-04/05, spec §12-13).
 *   /classes              class list + create from archetype templates
 *   /classes/:id          three-panel builder: library | class structure | inspector
 *   /classes/:id/mastery  expanded mastery workspace (design mode + player preview)
 */
import { useCallback, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Archive, Camera, FlaskConical, Copy, GitBranch, Lock, Plus, Trash2, Undo2 } from 'lucide-react';
import { newId } from '@/domain/ids';
import type { Ability, Archetype, ClassDesign, ClassStatOverrides, DesignStatus, Passive, PlayerBuild } from '@/domain/types';
import { ARCHETYPES, DESIGN_STATUSES, DESIGN_STATUS_LABELS } from '@/domain/types';
import { assignToSlot, classFromTemplate, clearPath, clearSlot, duplicatePathInto, moveSlot, setClassIcon, setPathIcon, parseSlotKey, slotAccepts, slotKey, slotLabel, slotRefId, swapPaths, updatePath, CLASS_TEMPLATES, type SlotRef } from '@/domain/classEdit';
import { newAbility, newBuild, newPassive } from '@/domain/factories';
import { validateClass } from '@/domain/validation';
import { resolvedStats } from '@/domain/balance';
import { duplicateEntity, removeEntity, restoreArchived, saveEntity } from '@/db/repo';
import { adaptIntoSlot, createInSlot, saveBuild, saveClass, toggleCompat } from '@/db/classOps';
import { adaptResearch } from '@/db/annotations';
import { fillSampleSlots, setClassSample } from '@/db/sampleOps';
import { createNamedSnapshot, describeStatusResult, setClassStatus } from '@/db/versionOps';
import { useAbilities, useAnnotations, useBuilds, useClass, useClasses, usePassives, useRules, useWeapons } from '@/state/data';
import { useResearch } from '@/state/research';
import { useViewState } from '@/state/prefs';
import { useShortcut } from '@/state/shortcuts';
import { Badge, Checkbox, ChipSelect, Empty, Field, NumberInput, Select, StatusBadge, Tabs, TextArea, TextInput, confirmAction, useContextMenu } from '@/ui/components';
import { SplitLayout, SplitPane } from '@/ui/split';
import { ClassIcon } from '@/ui/EntityIconTile';
import { IconPickerButton } from '@/ui/IconPicker';
import { resolveClassIcon, resolveMasteryIcon, suggestedClassIcon, suggestedMasteryIcon } from '@/domain/entityIcons';
import { attempt, toast } from '@/ui/toast';
import { usageCounts } from '../designer/DesignerFrame';
import { Section, ValidationList, pathFor } from '../designer/parts';
import { useAutosave } from '../designer/useAutosave';
import { BuilderDnd, SlotView, type DragData, type DropData, type LibItem } from './dnd';
import { LibraryPanel } from './LibraryPanel';
import { DefInspector, NothingSelected, ResearchInspector, SlotHint } from './Inspector';
import { DefPicker } from './Picker';
import { MasteryColumns } from './MasteryColumns';
import { PlayerPreviewPanel } from '../builds/PreviewPanel';
import { useAdaptations } from '../research/useResearchResults';

export default function ClassesWorkspace() {
  const { id } = useParams();
  const loc = useLocation();
  const cls = useClass(id);
  if (!id) return <ClassList />;
  if (cls === undefined) return <div className="workspace muted">Loading class…</div>;
  if (cls === null)
    return (
      <div className="workspace">
        <Empty title="Class not found" action={<Link to="/classes">Back to classes</Link>}>This class does not exist (it may have been deleted).</Empty>
      </div>
    );
  return <ClassBuilder key={cls.id} cls={cls} mastery={loc.pathname.endsWith('/mastery')} />;
}

// ---------------------------------------------------------------------------------------------
// Class list
// ---------------------------------------------------------------------------------------------

function ClassList() {
  const classes = useClasses();
  const weapons = useWeapons();
  const nav = useNavigate();
  const [showArchived, setShowArchived] = useViewState('classes.showArchived', false);
  const list = classes.filter((c) => showArchived || !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  const create = async (a: Archetype) => {
    const c = await attempt(() => saveEntity(classFromTemplate(a, classes.map((x) => x.name)), { label: `Create ${a} class` }));
    if (c) nav(`/classes/${c.id}`);
  };
  const remove = async (c: ClassDesign) => {
    if (!(await confirmAction(`Remove ${c.name}?`, 'Classes with builds, snapshots or an approved status are archived instead of deleted. Undo with Ctrl+Z.', 'Remove', true))) return;
    const r = await attempt(() => removeEntity(c));
    if (r) toast(r === 'archived' ? `${c.name} archived` : `${c.name} deleted`, 'ok');
  };
  return (
    <div className="workspace">
      <div className="page-head">
        <h1>Classes</h1>
        <span className="muted small">{classes.filter((c) => !c.archived).length} classes</span>
        <div className="spacer" />
        <Checkbox checked={showArchived} onChange={setShowArchived} label="Show archived" />
      </div>
      <Section title="New class from archetype template">
        <div className="row">
          {CLASS_TEMPLATES.map((t) => (
            <button key={t.archetype} onClick={() => void create(t.archetype)} title={t.hint}>
              <Plus size={12} /> {t.archetype}
            </button>
          ))}
        </div>
        <div className="tiny faint" style={{ marginTop: 4 }}>Templates create an empty, correctly structured class (10 base slots, 3 mastery paths × 5 nodes). No abilities are invented.</div>
      </Section>
      {list.length === 0 ? (
        <Empty title="No classes yet">Pick an archetype template above to start a class.</Empty>
      ) : (
        <table className="dt" aria-label="Classes">
          <thead>
            <tr>
              <th>Name</th>
              <th>Archetype</th>
              <th>Status</th>
              <th className="right">Base</th>
              <th className="right">Mastery nodes</th>
              <th className="right">Weapons</th>
              <th>Updated</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((c) => {
              const nodes = c.masteryPaths.flatMap((p) => p.nodes);
              return (
                <tr key={c.id} data-class-id={c.id}>
                  <td>
                    <ClassIcon cls={c} size={20} decorative /> <Link to={`/classes/${c.id}`}>{c.name}</Link> {c.sample && <Badge tone="info">sample</Badge>} {c.archived && <Badge tone="warn">archived</Badge>}
                    {c.variantOf && <span className="tiny faint"> · variant</span>}
                  </td>
                  <td>{c.archetype}</td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="right mono">{c.baseAbilityIds.filter(Boolean).length}/10</td>
                  <td className="right mono">{nodes.filter((n) => n.refId).length}/{nodes.length}</td>
                  <td className="right mono">{weapons.filter((w) => !w.archived && w.compatibleClassIds.includes(c.id)).length}</td>
                  <td className="tiny muted">{new Date(c.updatedAt).toLocaleString()}</td>
                  <td className="nowrap">
                    <Link className="small" to={`/classes/${c.id}/mastery`}>Mastery</Link>{' '}
                    <button className="small" aria-label={`Duplicate ${c.name}`} onClick={() => void attempt(() => duplicateEntity(c)).then((x) => x && nav(`/classes/${x.id}`))}>
                      <Copy size={12} />
                    </button>{' '}
                    {c.archived ? (
                      <button className="small" aria-label={`Restore ${c.name}`} onClick={() => void attempt(() => restoreArchived(c), `${c.name} restored`)}>
                        <Undo2 size={12} />
                      </button>
                    ) : (
                      <button className="small danger" aria-label={`Remove ${c.name}`} onClick={() => void remove(c)}>
                        <Trash2 size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------------------------

type Focus = { type: 'slot'; key: string } | { type: 'lib'; item: LibItem } | null;

const STAT_FIELDS: [keyof ClassStatOverrides, string][] = [
  ['maxHealth', 'Max health'],
  ['armor', 'Armor'],
  ['resistance', 'Resistance'],
  ['critChance', 'Crit chance %'],
  ['critDamage', 'Crit damage %'],
  ['blockChance', 'Block chance %'],
  ['parryChance', 'Parry chance %'],
  ['dodgeChance', 'Dodge chance %'],
  ['movementSpeed', 'Movement speed'],
  ['resourceCapacity', 'Resource capacity'],
  ['resourceRegen', 'Resource regen /s'],
];

const saver = (next: ClassDesign, opts: { label?: string; coalesce?: boolean }) => saveClass(next, opts);

function ClassBuilder({ cls, mastery }: { cls: ClassDesign; mastery: boolean }) {
  const nav = useNavigate();
  const ed = useAutosave(cls, saver);
  const c = ed.draft;
  const dis = ed.locked;
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const classes = useClasses();
  const rules = useRules();
  const store = useResearch();
  const annList = useAnnotations();
  const annotations = useMemo(() => new Map(annList.map((a) => [a.id, a])), [annList]);
  const adaptations = useAdaptations(abilities, passives);
  const aMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const pMap = useMemo(() => new Map(passives.map((p) => [p.id, p])), [passives]);
  const counts = useMemo(() => usageCounts(classes, weapons), [classes, weapons]);
  const warnings = useMemo(() => validateClass(c, aMap, pMap, weapons), [c, aMap, pMap, weapons]);
  const [focus, setFocus] = useState<Focus>(null);
  const [slotSel, setSlotSel] = useState<string | null>(null);
  const [picker, setPicker] = useState<SlotRef | null>(null);
  const [masteryMode, setMasteryMode] = useViewState<'design' | 'preview'>('classes.masteryMode', 'design');
  const menu = useContextMenu();

  const defFor = (id: string | null, kind: 'ability' | 'passive') => (id ? (kind === 'ability' ? aMap.get(id) : pMap.get(id)) : undefined);
  const selectSlot = (r: SlotRef) => {
    const k = slotKey(r);
    setSlotSel(k);
    setFocus({ type: 'slot', key: k });
  };

  const place = useCallback(
    async (item: LibItem, r: SlotRef) => {
      if (ed.locked) return toast(`${c.name} is approved and read-only.`, 'warn');
      if (item.kind === 'research') {
        const entry = store?.byId.get(item.id);
        if (!entry) return toast('Research record not loaded.', 'warn');
        const res = await ed.apply(async (latest) => (await adaptIntoSlot(latest, r, entry, annotations)).cls, `Adapted ${entry.original_name} into ${slotLabel(c, r)}`);
        if (res) setFocus({ type: 'slot', key: slotKey(r) });
        return;
      }
      const res = assignToSlot(c, r, item);
      if (!res.ok) return toast(res.reason, 'warn');
      const name = (item.kind === 'ability' ? aMap.get(item.id) : pMap.get(item.id))?.name ?? 'definition';
      ed.update(() => res.cls, { label: `Place ${name} in ${slotLabel(c, r)}`, coalesce: false });
      setFocus({ type: 'slot', key: slotKey(r) });
    },
    [c, ed, store, annotations, aMap, pMap],
  );

  const onDrop = (drag: DragData, drop: DropData) => {
    const to = parseSlotKey(drop.slot);
    if (!to) return;
    if (drag.from) {
      const from = parseSlotKey(drag.from);
      if (!from) return;
      const res = moveSlot(c, from, to);
      if (!res.ok) return toast(res.reason, 'warn');
      ed.update(() => res.cls, { label: 'Move slot', coalesce: false });
      selectSlot(to);
      return;
    }
    if (drag.item) void place(drag.item, to);
  };

  const activate = (item: LibItem) => {
    const r = slotSel ? parseSlotKey(slotSel) : null;
    if (!r) {
      setFocus({ type: 'lib', item });
      return toast('Select a slot first, then double-click a library item to place it.', 'info');
    }
    void place(item, r);
  };

  const clear = (r: SlotRef) => ed.update((x) => clearSlot(x, r), { label: `Clear ${slotLabel(c, r)}`, coalesce: false });

  const createHere = async (r: SlotRef, name?: string) => {
    const kind = slotAccepts(c, r);
    const def = kind === 'ability' ? newAbility({ name: name || 'New ability', category: r.area === 'base' ? 'class' : 'mastery', primaryArchetype: c.archetype }) : newPassive({ name: name || 'New passive', primaryArchetype: c.archetype });
    const next = await ed.apply((latest) => createInSlot(latest, r, def), `Created ${def.name} in ${slotLabel(c, r)}`);
    if (next) selectSlot(r);
  };

  const createInLibrary = async (kind: 'ability' | 'passive') => {
    const def = kind === 'ability' ? newAbility({ primaryArchetype: c.archetype }) : newPassive({ primaryArchetype: c.archetype });
    const saved = await attempt(() => saveEntity(def, { label: `Create ${kind}` }));
    if (saved) setFocus({ type: 'lib', item: { kind, id: saved.id } as LibItem });
  };

  const snapshotNow = () => {
    (document.activeElement as HTMLElement | null)?.blur?.(); // commit a field being edited
    return ed.apply(async (latest) => {
      const snap = await createNamedSnapshot(latest.id);
      toast(`Snapshot "${snap.name}" created. See it in Versions.`, 'ok');
      return latest;
    });
  };
  useShortcut('mod+shift+s', () => void snapshotNow());
  useShortcut('mod+d', () => void attempt(() => duplicateEntity(c)).then((x) => x && nav(`/classes/${x.id}`)));
  useShortcut('delete', () => {
    const r = slotSel ? parseSlotKey(slotSel) : null;
    if (r && slotRefId(c, r) && !dis) clear(r);
  }, !!slotSel);

  const slot = (r: SlotRef, num?: React.ReactNode, compact?: boolean) => {
    const k = slotKey(r);
    const accepts = slotAccepts(c, r);
    const id = slotRefId(c, r);
    const def = defFor(id, accepts);
    return (
      <SlotView
        key={k}
        slot={k}
        accepts={accepts}
        def={def}
        missing={!!id && !def}
        label={slotLabel(c, r)}
        num={num}
        compact={compact}
        selected={slotSel === k}
        disabled={dis}
        onSelect={() => selectSlot(r)}
        onClear={() => clear(r)}
        onOpen={() => (def ? nav(pathFor(def)) : setPicker(r))}
      />
    );
  };

  // Inspector content
  let inspector: React.ReactNode = <NothingSelected />;
  if (focus?.type === 'slot') {
    const r = parseSlotKey(focus.key);
    if (r) {
      const accepts = slotAccepts(c, r);
      const id = slotRefId(c, r);
      const def = defFor(id, accepts);
      inspector = def ? <DefInspector key={def.id} def={def} abilities={abilities} passives={passives} classId={c.id} /> : <SlotHint label={slotLabel(c, r)} accepts={accepts} disabled={dis} onPick={() => setPicker(r)} onCreate={() => void createHere(r)} />;
    }
  } else if (focus?.type === 'lib') {
    const it = focus.item;
    if (it.kind === 'research') {
      const entry = store?.byId.get(it.id);
      const r = slotSel ? parseSlotKey(slotSel) : null;
      if (entry)
        inspector = (
          <ResearchInspector
            entry={entry}
            annotation={annotations.get(entry.id)}
            adapted={adaptations.get(entry.id) ?? []}
            slotLabel={r && !dis ? slotLabel(c, r) : null}
            onAdapt={(mode) => {
              if (mode === 'slot' && r) void place(it, r);
              else void attempt(() => adaptResearch([entry], annotations), `Adapted ${entry.original_name} to the library`);
            }}
          />
        );
    } else {
      const def = it.kind === 'ability' ? aMap.get(it.id) : pMap.get(it.id);
      if (def) inspector = <DefInspector key={def.id} def={def} abilities={abilities} passives={passives} classId={c.id} />;
    }
  }

  const pickerRef = picker;
  const pathActions = (pi: number) => (e: React.MouseEvent) => {
    menu.open(e, [
      ...[0, 1, 2].filter((x) => x !== pi).map((x) => ({ label: `Copy this path over path ${x + 1} (${c.masteryPaths[x]!.name})`, disabled: dis, onSelect: () => ed.update((y) => duplicatePathInto(y, pi, x), { label: 'Duplicate mastery path', coalesce: false }) })),
      { label: 'Move path left', disabled: dis || pi === 0, onSelect: () => ed.update((y) => swapPaths(y, pi, pi - 1), { label: 'Reorder mastery paths', coalesce: false }) },
      { label: 'Move path right', disabled: dis || pi === 2, onSelect: () => ed.update((y) => swapPaths(y, pi, pi + 1), { label: 'Reorder mastery paths', coalesce: false }) },
      { label: 'Clear all nodes', danger: true, disabled: dis, onSelect: () => ed.update((y) => clearPath(y, pi), { label: 'Clear mastery path', coalesce: false }) },
    ]);
  };

  const masteryDesign = (compact: boolean) => (
    <MasteryColumns
      cls={c}
      header={(pi) => (
        <div className="col" style={{ gap: 3, marginBottom: 4 }}>
          <div className="row nowrap" style={{ gap: 4 }}>
            <IconPickerButton
              kind="mastery"
              entityName={c.masteryPaths[pi]!.name}
              current={resolveMasteryIcon(c, pi)}
              suggestedKey={suggestedMasteryIcon(c, pi)}
              locked={dis}
              size={compact ? 24 : 32}
              label={`Path ${pi + 1} icon: ${c.masteryPaths[pi]!.name}`}
              onSelect={(id) => ed.update((x) => setPathIcon(x, pi, id), { label: 'Change mastery path icon', coalesce: false })}
              onReset={() => ed.update((x) => setPathIcon(x, pi, null), { label: 'Reset mastery path icon', coalesce: false })}
            />
            <TextInput className="grow" ariaLabel={`Path ${pi + 1} name`} disabled={dis} value={c.masteryPaths[pi]!.name} onChange={(v) => ed.update((x) => updatePath(x, pi, { name: v }), { label: 'Rename mastery path' })} />
            <button className="small" aria-label={`Path ${pi + 1} actions`} onClick={pathActions(pi)} title="Path actions">
              ⋯
            </button>
          </div>
          {!compact && <TextArea ariaLabel={`Path ${pi + 1} description`} rows={2} disabled={dis} value={c.masteryPaths[pi]!.description} placeholder="Path theme and identity" onChange={(v) => ed.update((x) => updatePath(x, pi, { description: v }), { label: 'Edit mastery path description' })} />}
        </div>
      )}
      renderNode={(pi, ni) => slot({ area: 'node', pathIndex: pi, nodeIndex: ni }, undefined, true)}
    />
  );

  return (
    <div className="workspace flush">
      <div className="toolbar">
        <Link to="/classes" className="small" aria-label="All classes">
          Classes
        </Link>
        <span className="faint">/</span>
        <IconPickerButton
          kind="class"
          entityName={c.name}
          current={resolveClassIcon(c)}
          suggestedKey={suggestedClassIcon(c)}
          locked={dis}
          size={32}
          label={`Class icon: ${c.name}`}
          onSelect={(id) => ed.update((x) => setClassIcon(x, id), { label: 'Change class icon', coalesce: false })}
          onReset={() => ed.update((x) => setClassIcon(x, null), { label: 'Reset class icon', coalesce: false })}
        />
        <TextInput className="name-input" ariaLabel="Class name" disabled={dis} value={c.name} onChange={(v) => ed.update((x) => ({ ...x, name: v }), { label: 'Rename class' })} />
        <Select<DesignStatus>
          ariaLabel="Class status"
          value={c.status}
          onChange={(v) => {
            // Single status path: approving/implementing also creates a locked snapshot + approval backup.
            void ed.apply(async (latest) => {
              const r = await setClassStatus(latest, v);
              const d = describeStatusResult(r);
              toast(d.text, d.tone);
              return r.class;
            });
          }}
          options={DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))}
        />
        <span className="tiny faint">rev {c.revision}</span>
        <button className="small" title="Create a named snapshot of this class (Ctrl+Shift+S)" onClick={() => void snapshotNow()}>
          <Camera size={12} /> Snapshot
        </button>
        {c.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
        {c.archived && <Badge tone="warn">archived</Badge>}
        {!c.sample ? (
          <button
            className="small"
            title="Flag this class, its own abilities, passives, weapon sets and builds as removable sample content"
            disabled={dis}
            onClick={() =>
              void attempt(async () => {
                const r = await setClassSample(cls.id, true);
                const m = r.marked;
                toast(`Marked as sample: ${m.classes} class, ${m.abilities} abilities, ${m.passives} passives, ${m.weapons} weapon sets, ${m.builds} builds.${r.skipped.length ? ` Skipped (shared with your own designs): ${r.skipped.join(', ')}.` : ''}`, 'ok');
              })
            }
          >
            <FlaskConical size={12} /> Mark as sample
          </button>
        ) : (
          <>
            <button
              className="small"
              title="Fill the empty slots of this sample class (and its sample weapon sets) with original sample abilities and passives. Hand-made content is never replaced."
              disabled={dis}
              onClick={() =>
                void attempt(async () => {
                  const r = await fillSampleSlots(cls.id);
                  toast(r.abilities + r.passives + r.weaponAbilities === 0 ? 'No empty slots to fill.' : `Filled empty slots with sample content: ${r.abilities} class abilities, ${r.passives} passives, ${r.weaponAbilities} weapon abilities.`, 'ok');
                })
              }
            >
              <FlaskConical size={12} /> Fill empty slots with sample content
            </button>
            <button
              className="small"
              title="Re-apply the sample flag to everything that belongs to this class, or remove it (adopt as your own design)"
              disabled={dis}
              onClick={() => void attempt(async () => { await setClassSample(cls.id, true); toast('Sample flags refreshed.', 'ok'); })}
            >
              Refresh sample marks
            </button>
            <button
              className="small"
              disabled={dis}
              onClick={() =>
                void confirmAction('Unmark sample?', 'This class and its own content become normal designs and will no longer be removed by "Remove sample content".', 'Unmark').then(async (ok) => {
                  if (ok) await attempt(async () => { await setClassSample(cls.id, false); toast('Sample flags removed.', 'ok'); });
                })
              }
            >
              Unmark sample
            </button>
          </>
        )}
        <Tabs
          tabs={[
            { id: 'class', label: 'Class structure' },
            { id: 'mastery', label: 'Mastery builder' },
          ]}
          value={mastery ? 'mastery' : 'class'}
          onChange={(t) => nav(t === 'mastery' ? `/classes/${c.id}/mastery` : `/classes/${c.id}`)}
        />
        <div className="spacer" />
        <button className="small" title="Duplicate class (Ctrl+D)" onClick={() => void attempt(() => duplicateEntity(c)).then((x) => x && nav(`/classes/${x.id}`))}>
          <Copy size={12} /> Duplicate
        </button>
        <button className="small" title="Create an independent variant of this class" onClick={() => void attempt(() => duplicateEntity(c, undefined, { variant: true })).then((x) => x && nav(`/classes/${x.id}`))}>
          <GitBranch size={12} /> Variant
        </button>
        {c.archived ? (
          <button className="small" onClick={() => void attempt(() => restoreArchived(cls), `${c.name} restored`)}>
            <Undo2 size={12} /> Restore
          </button>
        ) : (
          <button
            className="small danger"
            onClick={() =>
              void confirmAction(`Remove ${c.name}?`, 'Classes with builds, snapshots or an approved status are archived instead of deleted. Undo with Ctrl+Z.', 'Remove', true).then(async (ok) => {
                if (!ok) return;
                const r = await attempt(() => removeEntity(cls));
                if (r) {
                  toast(r === 'archived' ? `${c.name} archived` : `${c.name} deleted`, 'ok');
                  if (r === 'deleted') nav('/classes');
                }
              })
            }
          >
            <Archive size={12} /> Remove
          </button>
        )}
      </div>
      {dis && (
        <div className="banner ok readonly-banner">
          <Lock size={14} /> This class is {DESIGN_STATUS_LABELS[c.status].toLowerCase()} and read-only. Set the status back to draft (or duplicate it) to change it.
        </div>
      )}
      <BuilderDnd onDrop={onDrop}>
        <SplitLayout id={mastery ? 'mastery-builder' : 'class-builder'}>
          <SplitPane id="library" defaultSize={24} minSize={14}>
            <LibraryPanel abilities={abilities} passives={passives} counts={counts} selected={focus?.type === 'lib' ? focus.item : null} onSelect={(item) => setFocus({ type: 'lib', item })} onActivate={activate} onCreate={(k) => void createInLibrary(k)} />
          </SplitPane>
          <SplitPane id="structure" defaultSize={48} minSize={30} className="scroll-pane">
            {mastery ? (
              <div style={{ padding: '10px 12px' }}>
                <div className="row" style={{ marginBottom: 8 }}>
                  <Tabs
                    tabs={[
                      { id: 'design', label: 'Design mode' },
                      { id: 'preview', label: 'Player preview' },
                    ]}
                    value={masteryMode}
                    onChange={setMasteryMode}
                  />
                  <span className="tiny faint">{masteryMode === 'design' ? 'Drag passives into rank 2/6/8 nodes and actives into rank 4/10 nodes.' : 'Spend 12 points across the three paths (max 10 per path).'}</span>
                </div>
                {masteryMode === 'design' ? masteryDesign(false) : <MasteryPreview cls={c} abilities={aMap} passives={pMap} />}
              </div>
            ) : (
              <div style={{ padding: '10px 12px' }} aria-label="Class structure">
                <Section title="Identity">
                  <div className="form-grid">
                    <Field label="Primary archetype">
                      <Select<Archetype> ariaLabel="Class archetype" disabled={dis} value={c.archetype} onChange={(v) => ed.update((x) => ({ ...x, archetype: v }), { label: 'Change archetype', coalesce: false })} options={ARCHETYPES} />
                    </Field>
                    <Field label="Resource type">
                      <TextInput ariaLabel="Class resource type" disabled={dis} value={c.resourceType} onChange={(v) => ed.update((x) => ({ ...x, resourceType: v }))} />
                    </Field>
                  </div>
                  <Field label="Secondary archetypes">
                    <ChipSelect disabled={dis} values={c.secondaryArchetypes} options={ARCHETYPES.filter((a) => a !== c.archetype)} onChange={(v) => ed.update((x) => ({ ...x, secondaryArchetypes: v as Archetype[] }), { coalesce: false })} />
                  </Field>
                  <div className="grid2">
                    <Field label="Description">
                      <TextArea ariaLabel="Class description" disabled={dis} value={c.description} onChange={(v) => ed.update((x) => ({ ...x, description: v }))} />
                    </Field>
                    <Field label="Identity notes">
                      <TextArea ariaLabel="Class identity notes" disabled={dis} value={c.identityNotes} placeholder="Fantasy, role in the warband, strengths and weaknesses" onChange={(v) => ed.update((x) => ({ ...x, identityNotes: v }))} />
                    </Field>
                  </div>
                </Section>
                <Section title={`Base class abilities (${c.baseAbilityIds.filter(Boolean).length} of 10)`}>
                  <div className="grid2" style={{ gap: 4 }} aria-label="Base ability slots">
                    {c.baseAbilityIds.map((_, i) => slot({ area: 'base', index: i }, i + 1))}
                  </div>
                  <div className="tiny faint" style={{ marginTop: 4 }}>Players pick any 4 of these 10 (CA-01/02). Drag slots to reorder; Delete clears the selected slot.</div>
                </Section>
                <Section title="Mastery paths" actions={<Link className="small" to={`/classes/${c.id}/mastery`}>Open mastery builder</Link>}>
                  {masteryDesign(true)}
                </Section>
                <Section title="Weapon compatibility">
                  {weapons.filter((w) => !w.archived).length === 0 ? (
                    <div className="small faint">
                      No weapon sets yet. Create them in the <Link to="/weapons">Weapon designer</Link>.
                    </div>
                  ) : (
                    <div className="grid3" role="group" aria-label="Compatible weapon sets">
                      {weapons
                        .filter((w) => !w.archived)
                        .sort((a, b) => a.name.localeCompare(b.name))
                        .map((w) => (
                          <Checkbox key={w.id} disabled={dis} checked={w.compatibleClassIds.includes(c.id)} onChange={(on) => void attempt(() => toggleCompat(w, c.id, on))} label={w.name} />
                        ))}
                    </div>
                  )}
                </Section>
                <Section title="Class stat overrides">
                  <div className="form-grid">
                    {STAT_FIELDS.map(([k, label]) => {
                      const base = rules ? resolvedStats(rules, {}) : null;
                      const inherited = base ? (base as unknown as Record<string, number | null>)[k] : null;
                      return (
                        <Field key={k} label={label} hint={c.statOverrides[k] === undefined ? `inherits ${inherited ?? 'global rule'}` : 'overridden'}>
                          <NumberInput
                            ariaLabel={`Override ${label}`}
                            disabled={dis}
                            value={c.statOverrides[k] ?? null}
                            placeholder={inherited !== null && inherited !== undefined ? String(inherited) : 'inherit'}
                            onChange={(v) =>
                              ed.update((x) => {
                                const o = { ...x.statOverrides };
                                if (v === null) delete o[k];
                                else o[k] = v;
                                return { ...x, statOverrides: o };
                              }, { label: `Override ${label}` })
                            }
                          />
                        </Field>
                      );
                    })}
                  </div>
                  <div className="tiny faint" style={{ marginTop: 4 }}>Empty fields inherit the provisional global combat rules.</div>
                </Section>
                <Section title={`Validation (${warnings.length})`}>
                  <ValidationList warnings={warnings} />
                </Section>
              </div>
            )}
          </SplitPane>
          <SplitPane id="inspector" defaultSize={28} minSize={18} className="scroll-pane">
            {inspector}
          </SplitPane>
        </SplitLayout>
      </BuilderDnd>
      {pickerRef && (
        <DefPicker<Ability | Passive>
          title={`Choose for ${slotLabel(c, pickerRef)}`}
          items={slotAccepts(c, pickerRef) === 'ability' ? abilities : passives}
          onClose={() => setPicker(null)}
          onPick={(x) => {
            setPicker(null);
            void place({ kind: x.kind, id: x.id } as LibItem, pickerRef);
          }}
          onCreate={(name) => {
            setPicker(null);
            void createHere(pickerRef, name);
          }}
        />
      )}
      {menu.element}
    </div>
  );
}

/** Mastery player preview inside the class: an unsaved sandbox build with "Save as build". */
function MasteryPreview({ cls, abilities, passives }: { cls: ClassDesign; abilities: Map<string, Ability>; passives: Map<string, Passive> }) {
  const weapons = useWeapons();
  const builds = useBuilds();
  const [build, setBuild] = useState<PlayerBuild>(() => newBuild(cls.id, { name: `${cls.name} build` }));
  const mine = builds.filter((b) => b.classId === cls.id && !b.archived);
  return (
    <PlayerPreviewPanel
      build={build}
      cls={cls}
      abilities={abilities}
      passives={passives}
      weapons={weapons}
      onChange={(b) => setBuild(b)}
      showWeapons={false}
      extra={
        <div className="row">
          <TextInput ariaLabel="Sandbox build name" value={build.name} onChange={(v) => setBuild((b) => ({ ...b, name: v }))} />
          <button
            className="small primary"
            onClick={() => void attempt(() => saveBuild({ ...build, id: newId('bld') }, cls, { label: 'Save build', coalesce: false }), `Saved build "${build.name}"`)}
          >
            Save as build
          </button>
          <Select
            ariaLabel="Load build"
            value=""
            onChange={(id) => {
              const b = mine.find((x) => x.id === id);
              if (b) setBuild({ ...structuredClone(b), id: newId('bld') });
            }}
            options={[{ value: '', label: mine.length ? 'Load a saved build…' : 'No saved builds' }, ...mine.map((b) => ({ value: b.id, label: b.name }))]}
          />
          {mine.length > 0 && (
            <Link className="small" to={`/builds/${mine[0]!.id}`}>
              Open Player Preview
            </Link>
          )}
          <span className="tiny faint">Changes here are a sandbox until saved.</span>
        </div>
      }
    />
  );
}


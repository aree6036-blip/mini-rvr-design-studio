/**
 * Player Preview (spec §13-14): pick 4 of 10 class abilities, spend 12 mastery points, equip up to
 * 2 unlocked mastery actives, toggle unlocked passives, choose two weapon sets and swap them.
 * Purely a build sandbox: no combat simulation, no optimisation.
 */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus, RotateCcw, Repeat } from 'lucide-react';
import type { Ability, ClassDesign, Passive, PlayerBuild, WeaponSet } from '@/domain/types';
import { EQUIPPED_MASTERY_ACTIVES, MASTERY_MAX_RANK, MASTERY_POINTS, SELECTED_BASE_ABILITIES } from '@/domain/types';
import { buildIssues, canIncrease, computeUnlocks, hotbar, isPassiveEnabled, reconcileBuild, totalPoints } from '@/domain/mastery';
import { Badge, Checkbox, Select } from '@/ui/components';
import { AbilityIcon, EntityIcon } from '@/ui/icons';
import { ClassIcon, MasteryIcon } from '@/ui/EntityIconTile';
import { MasteryColumns } from '../classes/MasteryColumns';
import { MechanicsPreview } from './MechanicsPreview';
import { Section } from '../designer/parts';

export function PlayerPreviewPanel({ build, cls, abilities, passives, weapons, onChange, disabled, showWeapons = true, showMechanics = showWeapons, extra }: {
  build: PlayerBuild;
  cls: ClassDesign;
  abilities: Map<string, Ability>;
  passives: Map<string, Passive>;
  weapons: WeaponSet[];
  onChange: (b: PlayerBuild, label: string) => void;
  disabled?: boolean;
  showWeapons?: boolean;
  /** Defaults to showWeapons (the saved-build view). Passive states, modified values, derived attributes and follow-up preview (not saved). */
  showMechanics?: boolean;
  extra?: ReactNode;
}) {
  const weaponMap = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons]);
  const set = (b: PlayerBuild, label: string) => onChange(reconcileBuild(b, cls), label);
  const spent = totalPoints(build.masteryPoints);
  const unlocks = useMemo(() => computeUnlocks(cls, build.masteryPoints), [cls, build.masteryPoints]);
  const issues = useMemo(() => buildIssues(build, cls, weaponMap), [build, cls, weaponMap]);
  const bar = useMemo(() => hotbar(build, weaponMap), [build, weaponMap]);
  const baseIds = cls.baseAbilityIds;
  const toggleBase = (id: string) => {
    const has = build.selectedBaseAbilityIds.includes(id);
    if (!has && build.selectedBaseAbilityIds.length >= SELECTED_BASE_ABILITIES) return;
    set({ ...build, selectedBaseAbilityIds: has ? build.selectedBaseAbilityIds.filter((x) => x !== id) : [...build.selectedBaseAbilityIds, id] }, has ? 'Deselect class ability' : 'Select class ability');
  };
  const addPoint = (pi: number, d: 1 | -1) => {
    const pts = [...build.masteryPoints];
    if (d === 1 && !canIncrease(pts, pi)) return;
    pts[pi] = Math.max(0, (pts[pi] ?? 0) + d);
    set({ ...build, masteryPoints: pts }, d === 1 ? 'Add mastery point' : 'Remove mastery point');
  };
  const toggleEquip = (id: string) => {
    const has = build.equippedMasteryActiveIds.includes(id);
    if (!has && build.equippedMasteryActiveIds.length >= EQUIPPED_MASTERY_ACTIVES) return;
    set({ ...build, equippedMasteryActiveIds: has ? build.equippedMasteryActiveIds.filter((x) => x !== id) : [...build.equippedMasteryActiveIds, id] }, has ? 'Unequip mastery active' : 'Equip mastery active');
  };
  const togglePassive = (id: string, on: boolean) => set({ ...build, passiveToggles: { ...build.passiveToggles, [id]: on } }, on ? 'Enable passive' : 'Disable passive');
  const compatible = weapons.filter((w) => !w.archived && w.compatibleClassIds.includes(cls.id));
  const weaponOptions = (current: string | null) => [
    { value: '', label: '— empty —' },
    ...compatible.map((w) => ({ value: w.id, label: w.name })),
    ...(current && !compatible.some((w) => w.id === current) ? [{ value: current, label: `${weaponMap.get(current)?.name ?? 'Missing weapon'} (not compatible)` }] : []),
  ];
  const nameOf = (id: string | null) => (id ? (abilities.get(id)?.name ?? 'Missing ability') : '');
  return (
    <div className="col" aria-label="Player preview">
      <div className="row nowrap" data-testid="preview-class-head"><ClassIcon cls={cls} size={24} /> <strong className="ellipsis">{cls.name}</strong></div>
      {extra}
      <Section title={`Class abilities (${build.selectedBaseAbilityIds.length} of ${SELECTED_BASE_ABILITIES} selected)`}>
        <div className="grid2" style={{ gap: 4 }} role="group" aria-label="Select class abilities">
          {baseIds.map((id, i) => {
            const a = id ? abilities.get(id) : undefined;
            const on = !!id && build.selectedBaseAbilityIds.includes(id);
            const full = build.selectedBaseAbilityIds.length >= SELECTED_BASE_ABILITIES;
            return (
              <button
                key={i}
                className={`slot ${a ? 'filled' : ''} ${on ? 'selected' : ''}`}
                aria-pressed={on}
                aria-label={`Class ability ${i + 1}: ${a?.name ?? 'empty'}`}
                disabled={disabled || !a || (!on && full)}
                onClick={() => id && toggleBase(id)}
                title={!a ? 'Empty base slot' : !on && full ? `Only ${SELECTED_BASE_ABILITIES} class abilities can be selected` : undefined}
              >
                <span className="slot-num">{i + 1}</span>
                {a ? <EntityIcon entity={a} size={20} /> : null}
                <span className="ellipsis">{a?.name ?? 'Empty'}</span>
              </button>
            );
          })}
        </div>
      </Section>
      <Section
        title={`Mastery (${spent} of ${MASTERY_POINTS} points spent)`}
        actions={
          <button className="small" disabled={disabled || spent === 0} onClick={() => set({ ...build, masteryPoints: [0, 0, 0], equippedMasteryActiveIds: [] }, 'Reset mastery points')}>
            <RotateCcw size={12} /> Reset
          </button>
        }
      >
        <MasteryColumns
          cls={cls}
          points={build.masteryPoints}
          header={(pi) => (
            <div className="row nowrap" style={{ marginBottom: 4 }}>
              <MasteryIcon cls={cls} pathIndex={pi} size={20} />
              <strong className="ellipsis grow" title={cls.masteryPaths[pi]!.name}>{cls.masteryPaths[pi]!.name}</strong>
              <button className="small icon" aria-label={`Remove point from path ${pi + 1}`} disabled={disabled || (build.masteryPoints[pi] ?? 0) <= 0} onClick={() => addPoint(pi, -1)}>
                <Minus size={12} />
              </button>
              <span className="mono" aria-label={`Path ${pi + 1} rank`}>
                {build.masteryPoints[pi] ?? 0}/{MASTERY_MAX_RANK}
              </span>
              <button className="small icon" aria-label={`Add point to path ${pi + 1}`} disabled={disabled || !canIncrease(build.masteryPoints, pi)} onClick={() => addPoint(pi, 1)}>
                <Plus size={12} />
              </button>
            </div>
          )}
          renderNode={(pi, _ni, node, unlocked) => {
            const def = node.refId ? (node.slotType === 'active' ? abilities.get(node.refId) : passives.get(node.refId)) : undefined;
            const label = `${cls.masteryPaths[pi]!.name} rank ${node.rank}`;
            return (
              <div className={`slot ${def ? 'filled' : ''} ${unlocked ? '' : 'locked'}`} style={{ minHeight: 30, padding: '3px 6px', cursor: 'default' }} aria-label={`${label}: ${def?.name ?? 'empty'}${unlocked ? ' (unlocked)' : ' (locked)'}`}>
                {def ? <EntityIcon entity={def} size={18} /> : <span className={`aicon ${node.slotType === 'passive' ? 'passive' : ''}`} style={{ width: 18, height: 18, opacity: 0.3 }} />}
                <span className="ellipsis grow small">{def?.name ?? `Empty ${node.slotType}`}</span>
                {unlocked && def && node.slotType === 'active' && (
                  <Checkbox
                    checked={build.equippedMasteryActiveIds.includes(def.id)}
                    disabled={disabled || (!build.equippedMasteryActiveIds.includes(def.id) && build.equippedMasteryActiveIds.length >= EQUIPPED_MASTERY_ACTIVES)}
                    onChange={() => toggleEquip(def.id)}
                    label={<span className="tiny">equip</span>}
                  />
                )}
                {unlocked && def && node.slotType === 'passive' && (
                  <Checkbox checked={isPassiveEnabled(build, def.id, def as Passive)} disabled={disabled} onChange={(on) => togglePassive(def.id, on)} label={<span className="tiny">on</span>} />
                )}
              </div>
            );
          }}
        />
        <div className="row small muted" style={{ marginTop: 6 }}>
          <span>
            Unlocked: {unlocks.activeSlotsUnlocked} active node(s), {unlocks.passiveSlotsUnlocked} passive node(s).
          </span>
          <span>
            Equipped mastery actives: {build.equippedMasteryActiveIds.length} of {EQUIPPED_MASTERY_ACTIVES}.
          </span>
          <span className="faint">Removing points unequips actives that become locked; passive toggles are kept.</span>
        </div>
      </Section>
      {showWeapons && (
        <Section title="Weapon sets">
          <div className="grid2">
            {[0, 1].map((i) => (
              <div key={i} className="row nowrap">
                <span className="small muted nowrap">Set {i + 1}</span>
                <Select
                  ariaLabel={`Weapon set ${i + 1}`}
                  disabled={disabled}
                  value={build.weaponSetIds[i] ?? ''}
                  onChange={(v) => {
                    const ids = [...build.weaponSetIds];
                    ids[i] = v || null;
                    set({ ...build, weaponSetIds: ids }, 'Change weapon set');
                  }}
                  options={weaponOptions(build.weaponSetIds[i] ?? null)}
                />
                <button className={`small ${build.activeWeaponIndex === i ? 'primary' : ''}`} aria-pressed={build.activeWeaponIndex === i} disabled={disabled} onClick={() => set({ ...build, activeWeaponIndex: i as 0 | 1 }, 'Select active weapon set')}>
                  {build.activeWeaponIndex === i ? 'Active' : 'Use'}
                </button>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="small" disabled={disabled} onClick={() => set({ ...build, activeWeaponIndex: build.activeWeaponIndex === 0 ? 1 : 0 }, 'Swap weapon sets')}>
              <Repeat size={12} /> Swap weapons
            </button>
            <span className="tiny faint">Swapping changes hotbar slots 1–4 only.</span>
            {compatible.length === 0 && (
              <span className="tiny warn-text">
                No compatible weapon sets. Mark some in the <Link to="/weapons">Weapon designer</Link>.
              </span>
            )}
          </div>
        </Section>
      )}
      <Section title="Hotbar">
        <div className="hotbar" aria-label="Hotbar">
          {bar.map((s) => {
            const a = s.abilityId ? abilities.get(s.abilityId) : undefined;
            return (
              <div key={s.key} className="hotkey" data-key={s.key} title={a ? `${a.name} (${s.source})` : `Empty (${s.source})`} aria-label={`Hotbar ${s.key}: ${a?.name ?? 'empty'}`}>
                <span className="key">{s.key}</span>
                {a ? <EntityIcon entity={a} size={22} /> : <AbilityIcon kind={s.source === 'weapon' ? 'weapon' : s.source === 'class' ? 'class' : 'mastery'} size={22} title="Empty" />}
                <div className="ellipsis tiny" style={{ marginTop: 2 }}>{a?.name ?? (s.abilityId ? nameOf(s.abilityId) : '—')}</div>
              </div>
            );
          })}
        </div>
        <div className="tiny faint" style={{ marginTop: 4 }}>1–4 active weapon set · 5–8 selected class abilities · 9–0 equipped mastery actives.</div>
      </Section>
      <Section title={`Build check (${issues.length})`}>
        {issues.length === 0 ? (
          <div className="small ok-text">Build is complete and legal.</div>
        ) : (
          <div className="warn-list" aria-label="Build issues">
            {issues.map((i, k) => (
              <div key={k} className={`warn-item ${i.severity}`}>
                <Badge tone={i.severity === 'error' ? 'danger' : 'warn'}>{i.severity}</Badge> <span>{i.message}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
      {showMechanics && <MechanicsPreview build={build} cls={cls} abilities={abilities} passives={passives} weapons={weapons} />}
    </div>
  );
}

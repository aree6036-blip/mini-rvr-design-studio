import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { freshDb } from './helpers';
import { newAbility, newClass, newModifier, newWeapon } from '@/domain/factories';
import { newEffect } from '@/domain/effects';
import { q } from '@/domain/quantity';
import { saveEntity } from '@/db/repo';
import { copyAbilityProperties } from '@/workspaces/abilities/AbilitiesWorkspace';
import { normalizeModifier, operationsFor, unitFor } from '@/workspaces/passives/PassivesWorkspace';
import { usageCounts } from '@/workspaces/designer/DesignerFrame';
import { useEntityEditor } from '@/workspaces/designer/useEntityEditor';
import type { Ability } from '@/domain/types';

describe('designer helpers', () => {
  it('copies selected property groups and re-ids copied effects', () => {
    const src = newAbility({ name: 'Src', cooldown: q(10, 's'), range: q(30, 'studs'), resourceCost: q(20, 'resource'), effects: [newEffect('stun')] });
    const dst = newAbility({ name: 'Dst', effects: [newEffect('direct_damage')] });
    const r = copyAbilityProperties(dst, src, ['timing'], 'append');
    expect(r.name).toBe('Dst');
    expect(r.cooldown.value).toBe(10);
    expect(r.range.status).toBe('unknown'); // targeting not selected
    expect(r.resourceCost.status).toBe('unknown');
    expect(r.effects.map((e) => e.type)).toEqual(['direct_damage', 'stun']);
    expect(r.effects[1]!.id).not.toBe(src.effects[0]!.id);
    expect(copyAbilityProperties(dst, src, [], 'replace').effects.map((e) => e.type)).toEqual(['stun']);
    expect(src.cooldown.value).toBe(10); // source untouched
  });

  it('keeps modifiers consistent: operations and units follow property', () => {
    expect(operationsFor('targeting')).toEqual(['text']);
    expect(operationsFor('cooldown')).toContain('percent');
    expect(unitFor('cooldown', 'add')).toBe('s');
    expect(unitFor('cooldown', 'percent')).toBe('%');
    expect(unitFor('range', 'set')).toBe('studs');
    const m = normalizeModifier({ ...newModifier({ property: 'cooldown', operation: 'add' }) });
    expect(m.value.unit).toBe('s');
    const t = normalizeModifier({ ...newModifier({ property: 'behavior', operation: 'percent' }) });
    expect(t.operation).toBe('text');
  });

  it('counts distinct classes and weapon sets using each definition', () => {
    const c1 = newClass('Tank');
    const c2 = newClass('Healer');
    c1.baseAbilityIds[0] = 'a';
    c1.baseAbilityIds[1] = 'a';
    c2.masteryPaths[0]!.nodes[1]!.refId = 'a';
    const w = newWeapon({ abilityIds: ['a', 'b', null, null] });
    const n = usageCounts([c1, c2], [w]);
    expect(n.get('a')).toBe(3);
    expect(n.get('b')).toBe(1);
  });
});

describe('shared edit rule (spec §12)', () => {
  async function seed() {
    const db = await freshDb();
    const a = await saveEntity(newAbility({ name: 'Bash', cooldown: q(10, 's') }), { db });
    const c1 = newClass('Tank', { name: 'Knight' });
    const c2 = newClass('Melee DPS', { name: 'Raider' });
    c1.baseAbilityIds[0] = a.id;
    c2.baseAbilityIds[0] = a.id;
    await saveEntity(c1, { db });
    await saveEntity(c2, { db });
    return { db, a, c1, c2 };
  }

  it('edits a shared ability as a draft and can update it everywhere', async () => {
    const { db, a } = await seed();
    const { result } = renderHook(({ e }) => useEntityEditor<Ability>(e), { initialProps: { e: a } });
    await waitFor(() => expect(result.current.shared).toBe(true));
    expect(result.current.sharedBy).toBe(2);
    act(() => result.current.update((x) => ({ ...x, cooldown: q(6, 's') })));
    expect(result.current.dirty).toBe(true);
    expect(result.current.draft.cooldown.value).toBe(6);
    expect((await db.abilities.get(a.id))!.cooldown.value).toBe(10); // not saved yet
    await act(async () => {
      await result.current.saveShared('shared');
    });
    expect((await db.abilities.get(a.id))!.cooldown.value).toBe(6);
  });

  it('creates an independent variant used only in the chosen class', async () => {
    const { db, a, c1, c2 } = await seed();
    const { result } = renderHook(({ e }) => useEntityEditor<Ability>(e), { initialProps: { e: a } });
    await waitFor(() => expect(result.current.shared).toBe(true));
    act(() => result.current.update((x) => ({ ...x, cooldown: q(4, 's') })));
    let v: Ability | undefined;
    await act(async () => {
      v = await result.current.saveShared('variant', { kind: 'class', id: c1.id });
    });
    expect(v).toBeTruthy();
    expect(v!.variantOf).toBe(a.id);
    expect(v!.cooldown.value).toBe(4);
    expect((await db.abilities.get(a.id))!.cooldown.value).toBe(10);
    expect((await db.classes.get(c1.id))!.baseAbilityIds[0]).toBe(v!.id);
    expect((await db.classes.get(c2.id))!.baseAbilityIds[0]).toBe(a.id);
    expect(result.current.dirty).toBe(false);
  });

  it('approved definitions are read-only in the editor', async () => {
    const db = await freshDb();
    const a = await saveEntity(newAbility({ name: 'Locked', status: 'approved' }), { db });
    const { result } = renderHook(() => useEntityEditor<Ability>(a));
    expect(result.current.locked).toBe(true);
    act(() => result.current.update((x) => ({ ...x, name: 'Changed' })));
    expect(result.current.draft.name).toBe('Locked');
  });
});

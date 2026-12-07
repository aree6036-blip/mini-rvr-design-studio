import { describe, expect, it } from 'vitest';
import { applyModifiers } from '@/domain/modifiers';
import { newAbility, newModifier, newPassive, newPassiveRule } from '@/domain/factories';
import { newEffect, effectQuantity } from '@/domain/effects';
import { q } from '@/domain/quantity';
import { validatePassive, modifierConflicts } from '@/domain/validation';

function passiveWith(mods: ReturnType<typeof newModifier>[], always = true) {
  const r = newPassiveRule({ modifiers: mods });
  if (!always) r.trigger.type = 'successful_block';
  return newPassive({ rules: [r] });
}

describe('ability modifiers', () => {
  const dmg = newEffect('direct_damage');
  dmg.params.amount = q(1000, 'hp');
  const a = newAbility({ category: 'weapon', cooldown: q(20, 's'), effects: [dmg] });
  it('order: set, then add, then summed percent', () => {
    const p = passiveWith([
      newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'percent', value: q(-25, '%') }),
      newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'add', value: q(4, 's') }),
      newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'percent', value: q(-25, '%') }),
    ]);
    const r = applyModifiers(a, [p]);
    // (20 + 4) * (1 - 0.5) = 12
    expect(r.modified.cooldown.value).toBe(12);
    expect(r.original.cooldown.value).toBe(20);
    expect(a.cooldown.value).toBe(20); // input untouched
  });
  it('damage percent modifies damage effects', () => {
    const r = applyModifiers(a, [passiveWith([newModifier({ scope: 'weapon_abilities', property: 'damage', operation: 'percent', value: q(10, '%') })])]);
    expect(effectQuantity(r.modified.effects[0]!, 'amount')!.value).toBeCloseTo(1100);
  });
  it('conflicting set modifiers are flagged', () => {
    const r = applyModifiers(a, [
      passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'set', value: q(10, 's') })]),
      passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'set', value: q(15, 's') })]),
    ]);
    expect(r.conflicts.length).toBeGreaterThan(0);
    expect(modifierConflicts([passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'set', value: q(10, 's') })]), passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'set', value: q(15, 's') })])]).length).toBeGreaterThan(0);
  });
  it('clamps below zero and flags it', () => {
    const r = applyModifiers(a, [passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'add', value: q(-50, 's') })])]);
    expect(r.modified.cooldown.value).toBe(0);
    expect(r.conflicts.join()).toContain('below zero');
  });
  it('unknown base stays unknown', () => {
    const b = newAbility({ effects: [] });
    const r = applyModifiers(b, [passiveWith([newModifier({ targetAbilityIds: [b.id], property: 'cooldown', operation: 'percent', value: q(-10, '%') })])]);
    expect(r.modified.cooldown.status).toBe('unknown');
  });
  it('conditional modifiers can be excluded', () => {
    const r = applyModifiers(a, [passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'add', value: q(-5, 's') })], false)], false);
    expect(r.modified.cooldown.value).toBe(20);
  });
  it('add and remove effects', () => {
    const added = newEffect('stun');
    const r = applyModifiers(a, [passiveWith([newModifier({ targetAbilityIds: [a.id], property: 'add_effect', operation: 'text', addedEffect: added }), newModifier({ targetAbilityIds: [a.id], property: 'remove_effect', operation: 'text', effectId: dmg.id })])]);
    expect(r.modified.effects.map((e) => e.type)).toEqual(['stun']);
  });
});

describe('passive validation (11.6)', () => {
  it('flags missing refs, invalid probability, unbounded stacking, loops and permanent immunity', () => {
    const r = newPassiveRule();
    r.trigger.type = 'deal_damage';
    r.restrictions.probability = q(150, '%');
    r.restrictions.stacking = 'unbounded';
    r.restrictions.preventRecursion = false;
    r.restrictions.internalCooldown = q(0, 's');
    const d = newEffect('direct_damage');
    d.params.amount = q(10, 'hp');
    r.effects = [d, newEffect('invulnerability')];
    r.modifiers = [newModifier({ targetAbilityIds: ['abl_missing'] })];
    const codes = validatePassive(newPassive({ rules: [r] }), new Map()).map((w) => w.code);
    for (const c of ['missing_ability_ref', 'invalid_probability', 'unbounded_stacking', 'trigger_loop', 'permanent_immunity', 'missing_effect_value']) expect(codes).toContain(c);
  });
});

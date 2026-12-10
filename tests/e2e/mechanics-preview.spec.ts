/**
 * Player Preview + Balance Lab surface the structured mechanics (CME-02/03/08/12/13):
 * weapon-conditional passives, derived attributes, modified ability values, follow-up preview.
 * Data is seeded straight into IndexedDB (same stores the app's write path uses), then the app is reloaded.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { defaultRules, newAbility, newBuild, newClass, newCondition, newModifier, newPassive, newPassiveRule, newWeapon } from '../../src/domain/factories';
import { newEffect } from '../../src/domain/effects';
import { emptyWeaponFilter, newFollowUp, newTriggerAlternative, triggerDef } from '../../src/domain/mechanics';
import { q } from '../../src/domain/quantity';
import type { Effect } from '../../src/domain/types';
import { open } from './helpers';

const SHOTS = '/mnt/project-files/design-studio/cme-icons/screenshots';

function attr(attribute: string, operation: string, value: number, lifetime: Effect['lifetime'] = 'while_enabled'): Effect {
  const e = newEffect('attribute_modifier');
  e.params.attribute = attribute;
  e.params.operation = operation;
  e.params.value = q(value, 'none');
  return { ...e, lifetime };
}

async function put(page: Page, store: string, rows: unknown[]) {
  await page.evaluate(
    ([s, r]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('mini-rvr-design-studio');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(s as string, 'readwrite');
          for (const row of r as unknown[]) tx.objectStore(s as string).put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [store, rows] as const,
  );
}

function seed() {
  const dmg = newEffect('direct_damage');
  dmg.params.amount = q(100, 'hp');
  const bash = newAbility({ name: 'Bash', cooldown: q(20, 's'), castTime: q(0, 's'), effects: [dmg] });
  const riposte = newAbility({ name: 'Riposte', cooldown: q(8, 's'), effects: [{ ...dmg, id: 'eff_riposte' }] });
  const guard = newAbility({ name: 'Guard', cooldown: q(12, 's'), followUp: newFollowUp({ abilityId: riposte.id, unlockEvent: 'successful_block', initialStateDuration: q(3, 's'), window: q(3, 's') }) });
  const great = newWeapon({ name: 'Great Hammer', weaponCategory: 'Great Hammer', hands: 'two_hand', weaponTags: ['great_weapon'] });
  const sword = newWeapon({ name: 'Sword and Shield', weaponCategory: 'Sword and Shield', hands: 'main_and_off_hand', weaponTags: ['shield'] });
  const wield = () => newCondition({ type: 'weapon_wielded', weaponFilter: emptyWeaponFilter({ tags: ['great_weapon'] }) });

  const might = newPassive({ name: 'Great Might', rules: [newPassiveRule({ conditions: [wield()], effects: [attr('parry_chance', 'percentage_points', 5, 'while_weapon_wielded'), attr('damage_dealt', 'percent', 10, 'while_weapon_wielded')] })] });
  const skin = newPassive({ name: 'Iron Skin', rules: [newPassiveRule({ effects: [attr('armor', 'percent', 15)] })] });
  const cc = newEffect('cc_duration_modifier');
  cc.params.value = q(-50, '%');
  cc.lifetime = 'while_enabled';
  const slow = newEffect('slow');
  slow.params.percent = q(30, '%');
  slow.params.duration = q(3, 's');
  const tactician = newPassive({
    name: 'Tactician',
    rules: [
      newPassiveRule({
        effects: [cc],
        modifiers: [
          newModifier({ targetAbilityIds: [bash.id], property: 'cooldown', operation: 'percent', value: q(-50, '%') }),
          newModifier({ targetAbilityIds: [bash.id], property: 'add_effect', operation: 'set', addedEffect: slow, conditions: [wield()] }),
        ],
      }),
    ],
  });
  const barrier = newEffect('barrier');
  barrier.params.amount = q(300, 'hp');
  barrier.params.duration = q(4, 's');
  const base = newPassiveRule();
  const ward = newPassive({
    name: 'Reactive Ward',
    category: 'reactive',
    rules: [
      newPassiveRule({
        trigger: { ...base.trigger, type: 'successful_parry', estimatedRate: q(0.1, 'per_s'), alternatives: [{ ...newTriggerAlternative('successful_block'), estimatedRate: q(0.1, 'per_s') }] },
        effects: [{ ...barrier, lifetime: 'fixed' }],
        restrictions: { ...base.restrictions, duration: q(4, 's'), internalCooldown: q(2, 's'), refresh: 'refresh' },
      }),
    ],
  });
  const cls = newClass('Tank', { name: 'Vanguard' });
  cls.baseAbilityIds = [bash.id, guard.id, ...cls.baseAbilityIds.slice(2)];
  cls.masteryPaths[0]!.nodes[0]!.refId = might.id;
  cls.masteryPaths[0]!.nodes[2]!.refId = skin.id;
  cls.masteryPaths[0]!.nodes[3]!.refId = tactician.id;
  cls.masteryPaths[1]!.nodes[0]!.refId = ward.id;
  great.compatibleClassIds = [cls.id];
  sword.compatibleClassIds = [cls.id];
  const build = newBuild(cls.id, { name: 'Hammer or board', selectedBaseAbilityIds: [bash.id, guard.id], masteryPoints: [8, 2, 0], weaponSetIds: [great.id, sword.id], activeWeaponIndex: 0 });
  return { bash, riposte, guard, great, sword, might, skin, tactician, ward, cls, build };
}

test('player preview and balance lab show structured mechanics', async ({ page }) => {
  test.setTimeout(240000);
  mkdirSync(SHOTS, { recursive: true });
  const errors: string[] = [];
  await open(page, '#/builds', errors);
  const d = seed();
  await put(page, 'abilities', [d.bash, d.riposte, d.guard]);
  await put(page, 'passives', [d.might, d.skin, d.tactician, d.ward]);
  await put(page, 'weapons', [d.great, d.sword]);
  await put(page, 'classes', [d.cls]);
  await put(page, 'builds', [d.build]);
  const r = defaultRules();
  expect([r.damageModel, r.armorConstant, r.baseArmor]).toEqual(['armor_rating', 1000, 500]);

  await page.goto(`/#/builds/${d.build.id}`);
  await page.reload();
  await expect(page.getByLabel('Build editor')).toBeVisible({ timeout: 30000 });
  const derived = page.locator('section[aria-label="Derived attributes"]');
  const row = (key: string) => derived.locator(`[data-row="${key}"]`);
  const orig = (key: string) => row(key).locator('[data-cell="original"]');
  const mod = (key: string) => row(key).locator('[data-cell="modified"]');

  // --- great weapon wielded (saved active set) ---
  const mightState = page.locator(`[data-passive-state="${d.might.id}"]`);
  await expect(mightState.locator('[data-rule-state]').first()).toHaveAttribute('data-rule-state', 'active');
  await expect(mightState.getByText('Active', { exact: true }).first()).toBeVisible();
  await expect(orig('armor')).toHaveText('500');
  await expect(mod('armor')).toHaveText('575');
  await expect(orig('mitigation_armor')).toHaveText('33.33%');
  await expect(mod('mitigation_armor')).toHaveText('36.51%');
  await expect(mod('damage_dealt')).toHaveText('110%');
  await expect(mod('parry_chance')).toHaveText('5%');
  await expect(orig('cc_slow')).toHaveText('5 s');
  await expect(mod('cc_slow')).toHaveText('2.5 s');
  const bashCard = page.locator(`[data-modified-ability="${d.bash.id}"]`);
  const cd = bashCard.locator('tr', { hasText: 'Cooldown' });
  await expect(cd).toContainText('20');
  await expect(cd).toContainText('10');
  await expect(bashCard).toContainText('Added effect');
  await page.waitForTimeout(300);
  await derived.screenshot({ path: `${SHOTS}/cme-preview-derived.png` });

  // --- swap the preview weapon: bonus flips, passive toggle stays on, nothing saved ---
  await page.getByRole('button', { name: /Wield set 2/ }).click();
  await expect(mightState.locator('[data-rule-state]').first()).toHaveAttribute('data-rule-state', 'inactive');
  const reason = mightState.getByTestId('rule-reason').first();
  await expect(reason).toContainText('requires wielding');
  await expect(reason).toContainText('Sword and Shield');
  await expect(mightState.getByText('toggle on')).toBeVisible();
  await expect(page.locator('[aria-label^="Mastery path 1 rank 2"]').getByRole('checkbox')).toBeChecked();
  await expect(mod('damage_dealt')).toHaveText('100%');
  await expect(mod('parry_chance')).toHaveText('0%');
  await expect(mod('armor')).toHaveText('575');
  await expect(bashCard).not.toContainText('Added effect');
  await expect(bashCard.locator('[data-inactive-modifier]')).toContainText('requires wielding');
  await expect(page.getByRole('button', { name: /Wield set 1/ })).toHaveAttribute('aria-pressed', 'false');
  await page.locator('section[aria-label="Passive effects in this state"]').screenshot({ path: `${SHOTS}/cme-preview-weapon-swap.png` });
  // not persisted: the saved active set is still set 1
  await page.reload();
  await expect(mod('damage_dealt')).toHaveText('110%');

  // --- follow-up preview ---
  const fu = page.getByLabel('Follow-up preview Guard');
  const slotName = fu.getByTestId('followup-slot');
  const phase = fu.getByTestId('followup-phase');
  await expect(slotName).toHaveText('Guard');
  await fu.getByRole('button', { name: 'Use Guard' }).click();
  await expect(phase).toHaveText('Initial state active');
  await fu.getByRole('button', { name: triggerDef('successful_block').label }).click();
  await expect(slotName).toHaveText('Riposte');
  await expect(phase).toHaveText('Follow-up available');
  await fu.screenshot({ path: `${SHOTS}/cme-preview-followup.png` });
  await fu.getByRole('button', { name: 'Use Riposte' }).click();
  await expect(slotName).toHaveText('Guard');
  await fu.getByRole('button', { name: 'Reset' }).click();
  await fu.getByRole('button', { name: 'Use Guard' }).click();
  await fu.getByRole('button', { name: triggerDef('successful_block').label }).click();
  await expect(slotName).toHaveText('Riposte');
  await fu.getByRole('button', { name: 'Expire' }).click();
  await expect(slotName).toHaveText('Guard');
  await expect(phase).toHaveText('Expired');

  // --- Balance Lab ---
  await page.goto(`/#/balance?build=${d.build.id}&tab=derived`);
  await expect(page.locator('[data-row="armor"]')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-row="armor"] [data-cell="original"]')).toHaveText('500');
  await expect(page.locator('[data-row="armor"] [data-cell="modified"]')).toHaveText('575');
  await expect(page.locator('[data-row="mitigation_armor"] [data-cell="original"]')).toHaveText('33.33%');
  await expect(page.locator('[data-row="mitigation_armor"] [data-cell="modified"]')).toHaveText('36.51%');
  await expect(page.locator('[data-row="cc_slow"] [data-cell="modified"]')).toHaveText('2.5 s');
  await expect(page.getByLabel('Unsupported calculations')).toContainText('Barrier absorbed');
  await page.locator('.bal-body').screenshot({ path: `${SHOTS}/cme-balance-derived.png` });
  // weapon override in the lab flips the weapon-conditional values without saving
  await page.getByLabel('Active weapon set override').selectOption('1');
  await expect(page.locator('[data-row="damage_dealt"] [data-cell="modified"]')).toHaveText('100%');
  await page.getByLabel('Active weapon set override').selectOption('0');
  await expect(page.locator('[data-row="damage_dealt"] [data-cell="modified"]')).toHaveText('110%');

  await page.getByRole('tab', { name: 'Passives' }).click();
  const ward = page.locator(`[data-passive-id="${d.ward.id}"]`);
  await expect(ward.locator('[data-metric^="barrier_absorbed"]')).toHaveText('unsupported');
  await expect(ward.locator('[data-metric^="barrier_potential"]')).not.toHaveText(/^0/);
  await expect(ward.locator('[data-metric="passive_uptime"]')).toBeVisible();
  await expect(ward.getByTestId('rule-trigger-notes')).toContainText('Refresh policy');
  await page.locator('.bal-body').screenshot({ path: `${SHOTS}/cme-balance-passives.png` });

  await page.getByRole('tab', { name: 'Abilities' }).click();
  const follow = page.getByLabel('Conditional follow-ups');
  await expect(follow.getByLabel('Follow-up Riposte')).toContainText('not added');
  await follow.screenshot({ path: `${SHOTS}/cme-balance-followups.png` });
  expect(errors).toEqual([]);
});

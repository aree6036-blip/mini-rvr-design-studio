# Schema migrations

`APP_SCHEMA_VERSION` (`src/domain/types.ts`) is the workspace data version. Migrations live in
`MIGRATIONS` in `src/db/workspace.ts` and run at startup (`migrateWorkspaceIfNeeded`), on restore
(`restoreWorkspace`) and on import of older envelopes. A "Before migration" backup is written to
disk first; if it fails, nothing is migrated.

## 1 → 2 (2026-12-10, combat mechanics + icons)

**Data transform: none (identity).** Every schema-2 field is optional, so a schema-1 record is a
valid schema-2 record with the same value. Old data is never reinterpreted:

- Legacy `critical_hit` trigger stays as is (flagged "legacy": direction unspecified).
- Barriers without `reapplication` read as "unspecified (legacy)".
- Effects without `lifetime` read as fixed duration (as before).
- Text-only conditions ("Must be using a Great Weapon") remain text and are flagged as discrepancies
  with a suggested structured replacement; nothing is converted automatically.
- Classes and mastery paths without `icon` show a suggested icon at display time only; nothing is written.

New optional fields: `Effect.lifetime/conditions/conditionLogic/recipients`; `Ability.followUp`;
`PassiveTrigger.filters/alternatives/alternativesOverlap`; condition `weaponFilter`;
`restrictions.refresh` values `no_refresh`, `ignore_while_active`, `replace`, `after_expiry`;
`AbilityModifier.enabled/conditions/conditionLogic/replacementEffect`, op `multiply`;
`WeaponSet.weaponTags/mainHandType/offHandType`; `ClassDesign.icon`, `MasteryPath.icon`; units `pp`,
`studs_per_s`; effect types `attribute_modifier`, `cc_duration_modifier`; barrier params.

## Verification (2026-12-10)
- Owner's live backup (2026-12-08 04:09, schema 1): checksum match, validates, `migrateData` output
  byte-identical (stable stringify) to input, restore + re-export gives the same records in every
  table (owner-private `tests/unit/private/soldierFixture.test.ts`).
- Soldier v46.0 package (schema 1): every record parses under schema 2 to the identical value;
  import keeps ids, slots and numbers; snapshot hashes verify after a backup/restore.
- A tampered backup is rejected and the workspace is unchanged.

Not verified: the startup migration on the owner's real browser profile (happens on first start of
the upgraded app; the pre-migration backup protects it).

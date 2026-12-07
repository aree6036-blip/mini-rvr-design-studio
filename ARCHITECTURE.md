# Architecture

## Overview
```
Browser (http://127.0.0.1:47820, stable origin)
 ├─ React 19 + TypeScript (strict) + Vite 8, HashRouter
 ├─ IndexedDB via Dexie 4  ← single authoritative WORKING store (all design data + research copy)
 └─ fetch /api/*  ──►  Local Node service (server/src, loopback only)
                        ├─ serves dist/ (built app)
                        ├─ durable backups  <data>/backups/*.json  (atomic, checksummed, retention)
                        ├─ research archive <data>/research/research-<sha>.zip (for recovery)
                        └─ exports          <data>/exports/
```
Data folder default: `%USERPROFILE%\MiniRvRDesignStudio` (override `MRVR_DATA_DIR`), outside OneDrive Documents and separate from the code folder. Port 47820 (override `MRVR_PORT`).

**Why this split (DS-01 + DS-14):** there is exactly one writable database (IndexedDB). The service never edits design data; it only stores validated, immutable checkpoint files written from the browser. Restores replace the IndexedDB contents in one transaction after a pre-restore checkpoint. So the two stores cannot silently diverge.

## Source layout
| Path | Purpose |
|---|---|
| `src/domain/types.ts` | Data model (entities, Quantity, constants like MASTERY_NODE_LAYOUT) |
| `src/domain/effects.ts` | Effect component catalog (params, units, dimensions, coverage tags) |
| `src/domain/factories.ts` | Constructors + provisional default rules/scenarios/targets |
| `src/domain/quantity.ts` | Unknown-aware number helpers and formatting |
| `src/domain/mastery.ts` | CA-04 unlock logic, build reconciliation, hotbar |
| `src/domain/modifiers.ts` | Passive ability-modifier application (ordering documented in file) |
| `src/domain/balance.ts` | Analytical calculators (no NaN/Infinity; units + assumptions) |
| `src/domain/validation.ts` | Design validation, balance-target checks, warning acknowledgement, hashing |
| `src/domain/loadout.ts` | What is evaluated: class potential, saved build (+ temporary `BuildOverrides`, never saved), snapshot (own copies), weapon set, hand-picked abilities → `Loadout` |
| `src/domain/lab.ts` | `analyzeLoadout`: per ability original vs modified (enabled passives) analysis, target checks on modified values, passives, weapons, survivability, de-duplicated warnings |
| `src/domain/dimensions.ts` | Nine comparison dimensions (effect polarity aware); no overall score; sums are upper bounds and unknown if any part is unknown |
| `src/domain/coverage.ts` | Coverage matrix derived from assigned abilities, passive effects/added effects and tags; CSV export |
| `src/db/balanceOps.ts` | Rules/scenario/target writes, warning acknowledgements, rule and scenario validation |
| `src/domain/descriptions.ts` | Generated readable descriptions |
| `src/domain/snapshot.ts` | Snapshot capture (deep copies), SHA-256 content hash, diffs |
| `src/domain/schemas.ts` | zod schemas for every entity (import/backup validation, JSON Schema export) |
| `src/db/db.ts` | Dexie schema v1, snapshot immutability hooks |
| `src/db/repo.ts` | ALL design writes: revisions, approval locking, undo/redo, variants, archival, usage |
| `src/db/research.ts` | Safe ZIP parsing, research validation, diff, transactional import (annotations untouched, removed → `_retired`) |
| `src/db/annotations.ts` | Research annotation writes, shortlists, custom families, Adapt (builds ability/passive from research without copying source numbers) |
| `src/domain/researchFilter.ts` | Research filters (effective values), facet counts, sorting, source value extraction (unknown never 0, WvW/history) |
| `src/ui/split.tsx` | Resizable multi-panel layout with remembered sizes |
| `src/workspaces/research/` | Research Library: filters, table/cards/families/shortlists/compare views, inspector + annotation editor |
| `src/workspaces/designer/` | Shared designer kit: `useEntityEditor` (autosave / shared-draft / locked model), `DesignerFrame` (library + persisted editor tabs), effects editor, header/classification/sources/description/validation/usage parts, balance panels |
| `src/workspaces/abilities/`, `src/workspaces/passives/` | Ability and Passive designers |
| `src/domain/classEdit.ts` | Pure class-structure operations: slot keys, active/passive type rules, assign/clear/move, path copy/clear/swap, structure repair, archetype templates, weapon compatibility |
| `src/db/classOps.ts` | Multi-record class/weapon/build writes as single undo steps: `saveClass` (keeps builds legal), `adaptIntoSlot`, `createInSlot`, weapon slot ops, `toggleCompat`, `saveBuild` |
| `src/workspaces/designer/useAutosave.ts` | Optimistic autosave for classes/weapons/builds; `apply()` runs multi-record writes behind pending saves |
| `src/workspaces/classes/` | Class Builder + Mastery Builder: `dnd.tsx` (BuilderDnd, SlotView), `LibraryPanel` (abilities/passives/research drag sources), `Inspector`, `Picker`, `MasteryColumns` |
| `src/workspaces/weapons/` | Weapon set designer + compatibility matrix |
| `src/workspaces/rules/`, `balance/`, `compare/` | Combat Rules, Balance Lab, Compare & Coverage (UI only; all math in the domain modules above) |
| `src/db/versionOps.ts` + `src/workspaces/versions/` | Snapshots, approval path (`setClassStatus`), restore as draft, experiments, diffs (`docs/VERSIONS.md`) |
| `src/domain/export/` + `src/db/transferImport.ts` + `src/workspaces/transfer/` | Pure exporters (JSON/MD/CSV/PDF/ZIP package/prompt/balance update) over `ExportInput` from a live class or snapshot; validated transactional imports (`docs/IMPORT_EXPORT.md`) |
| `src/workspaces/builds/` | Player Preview workspace and the shared `PlayerPreviewPanel` (also used in the Mastery Builder) |
| `src/db/workspace.ts` | Workspace init, backup payload export/validate/restore, migrations |
| `src/services/api.ts` | Service client |
| `src/services/backup.ts` | Auto backup scheduler + status store |
| `src/services/bootstrap.ts` | Startup: migrate, auto-import research from stored archive, recovery detection |
| `src/state/data.ts` | `useLiveQuery` hooks |
| `src/state/research.ts` | In-memory research cache + MiniSearch index; effective (annotated) values |
| `src/state/prefs.ts` | Theme/text size/sidebar + `useViewState` persisted view/filter state |
| `src/state/shortcuts.ts` | Global shortcut dispatcher + `useShortcut` |
| `src/ui/*` | Theme CSS, shared components (QuantityInput, Dialog, confirm/choice hosts, context menu), icons, toasts |
| `src/workspaces/registry.tsx` | Route + nav registry (only finished workspaces) and route contracts |
| `src/workspaces/<name>/` | One folder per workspace |
| `server/src/` | Local service: `main.ts` (HTTP, security), `storage.ts` (atomic files), `retention.ts` (pure policy) |
| `launcher/` + `*.cmd` | Windows setup/launch/stop scripts |

## Data model and integrity
- Entities: Ability, Passive (rules: trigger/conditions/effects/modifiers/restrictions), ClassDesign (10 base slots, 3 paths × 5 nodes), WeaponSet (4 slots, compatibleClassIds), PlayerBuild, CombatRules (singleton 'global'), ScenarioProfile, BalanceTarget, WarningAcknowledgement, Snapshot, Experiment, ResearchAnnotation, Shortlist, MechanicFamily (origin research|custom), Preference, WorkspaceMeta, ImportExportRecord.
- Stable ids `<prefix>_<time36><rand>`; names are labels only.
- Weapon compatibility has a single source of truth: `WeaponSet.compatibleClassIds`.
- `revision` increments on content change (`saveEntity`). Approved/implemented entities reject content changes (`LockedDesignError`).
- Snapshot = deep copies of class + every dependency (base/mastery abilities & passives, compatible + build weapons and their abilities, abilities referenced by passive triggers/modifiers, builds, rules, scenarios, targets) + SHA-256 `contentHash`. Dexie hooks refuse content changes and deletion of locked snapshots.
- Deleting a referenced definition archives it instead (`removeEntity`).
- Unknown numbers: `Quantity.status` ∈ set | unknown | not_applicable.

## Designer editing model (DS-03/04)
- Unshared definitions autosave on each committed field change. Edits are applied to an optimistic in-memory copy and saved in order per entity, so rapid edits are never lost; typing bursts coalesce into one undo step.
- Definitions used by more than one class or weapon set are edited as a session draft ("Shared by N designs" banner). Save offers "Update shared" or "Create independent variant" (optionally replacing the original only in one chosen class or weapon set via `createVariant(..., { replaceIn })`).
- Approved/implemented definitions are read-only; "Create new draft" makes an editable variant. Status can still change.
- Adapt never copies source-game numbers into Mini RvR values; it carries name, effective classification/tags, source ids and a "Source:" note.

## Modifier ordering (DS-04 §11.5)
`final = (base_or_last_set + Σadd) × (1 + Σpercent/100)`; multiple differing `set`s → conflict; < 0 clamped and flagged; unknown base stays unknown; text changes are listed, multiple replacements flagged. Conditional rules (non-`always` trigger or with conditions) are labelled conditional.

## Balance assumptions (DS-09)
See `src/domain/balance.ts` header. Key: EHP = H/(1−m), invalid at m ≥ 1; expected damage = base × (1−target mitigation) × hit × (1 + crit% × critDmg%); area = per-target × min(nearby, effect cap, global cap); uptime = duration / cycle (cycle = max(cooldown, cast+channel, GCD)) capped 100%; hard-CC uptime limited by CC immunity; reactive passives rate = r/(1 + r·ICD) (Poisson, non-extending ICD). "Damage per cooldown second" is explicitly not DPS. Comparison sums ("combined ... per cooldown second") assume every ability on its own cooldown with no GCD/resource competition (upper bound); any unknown contributor makes the sum unknown and the note reports the known part. Class-potential loadouts enable every default-enabled passive in all three paths at once, which no legal build can do (stated in the UI).

## Backups (DS-14)
- Payload: `{format, formatVersion, appSchemaVersion, createdAt, workspaceId, kind, research{contentHash…}, counts, payloadHash (sha256 of stable JSON of data), data{tables…}}`.
- Service validates checksum, writes temp+fsync+rename, re-reads and verifies, skips unchanged auto backups, applies retention (`planRetention`: 48h recovery, 14 daily, 8 weekly, 12 monthly; manual + approved kept; pre-* 90 days; all configurable).
- Browser schedules auto backups every 15 min while changes are pending; Ctrl+S writes now; status indicator never claims protection after a failure.
- Restore: validate (format, checksum, zod schemas, migration) → pre-restore backup (or browser download if service down) → single transaction.

## Service security
Loopback bind; Host allow-list (DNS rebinding); state-changing requests require same-origin + `X-MRVR-Client` header + JSON content type; size limits; strict file-name regexes; no arbitrary paths (backup location validated: absolute, not system/app folder, not drive root); CSP and no-sniff headers; nothing executed.

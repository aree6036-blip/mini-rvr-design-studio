# HANDOFF — continue here

## Where things are
- Code: GitHub `aree6036-blip/mini-rvr-design-studio` (private). `main` = accepted app (2e9f515). The combat-mechanics/icon upgrade is on local branch `claude/project-thread-5l23pk` and is **not pushed** (needs the owner's OK); a git bundle of it is in project files `/mnt/project-files/design-studio/cme-icons/`.
- Research archive for tests: copy `/mnt/project-files/combat-research/mini-rvr-research.zip` to `research-data/` (gitignored). Never commit it.
- Owner spec: project thread root message `cmsg_01YK9TZ7PdzH6RiAvgMtQ5gTHHeTwdLQ5tdXdEqx74f3GA`. Condensed checklists: `DEVELOPMENT_PLAN.md`.
- Project memory note: `/channel_private/design-studio.md`.

## Start of a new session
```
npm ci
cp /mnt/project-files/combat-research/mini-rvr-research.zip research-data/   # mkdir research-data first
npm run typecheck && npm test && npm run build && npm run test:e2e
```
Read `AGENTS.md`, `ARCHITECTURE.md`, then the files you will build on: `src/domain/types.ts`, `src/domain/effects.ts`, `src/db/repo.ts`, `src/state/data.ts`, `src/state/research.ts`, `src/ui/components.tsx`, `src/workspaces/registry.tsx`.

## Conventions for workspace work
- One folder per workspace under `src/workspaces/<name>/` with a default-exported `<Name>Workspace.tsx`; add ONE registry line in `registry.tsx` when the workspace is complete (nav is generated from it; route contracts are listed there).
- Reads: hooks in `src/state/data.ts`. Writes: `saveEntity` / `write` / `createVariant` / `removeEntity` / `duplicateEntity` from `src/db/repo.ts` (use `{ coalesce: true }` for field edits so typing makes one undo step).
- Numbers: `QuantityInput` + `fmtQ`; never coerce unknown to 0.
- Dialogs: `Dialog`, `confirmAction`, `chooseAction` (shared-ability "Update shared / Create variant"), `toast`/`attempt`.
- Persisted filters/view modes: `useViewState(key, initial)`.
- Shortcuts: `useShortcut('mod+d', ...)` etc. (Ctrl+S/Ctrl+Z/Ctrl+K already global).
- Icons: `AbilityIcon` / `EntityIcon` (colour + shape by kind).
- Layout: `.workspace` (padded scroll) or `.workspace.flush` + react-resizable-panels (`Group`/`Panel`/`Separator` in v4 — check the installed API) for multi-panel.
- Add a Playwright spec per workspace in `tests/e2e/` that clicks every visible control.

## Done 2026-12-10: combat mechanics (CME-01..13) + class/mastery icons (ICON-01..06)
- Read `docs/COMBAT_MECHANICS_REFERENCE.md` first. Registry and math: `src/domain/mechanics.ts`; validator: `mechanicsValidation.ts`; derived preview: `derived.ts`; editors: `src/workspaces/designer/mechanicsEditors.tsx`; preview: `src/workspaces/builds/MechanicsPreview.tsx`, `FollowUpPreview.tsx`; balance: `src/workspaces/balance/DerivedTab.tsx`; icons: `src/domain/entityIcons.ts`, `src/ui/EntityIconTile.tsx`, `IconPicker.tsx`, `npm run build:icons`.
- Adding a mechanic: add the type in `types.ts`, the optional zod field in `schemas.ts` (zod strips unknown keys!), the registry entry + math in `mechanics.ts`, then editor, description, validation and export rows.
- Modules reachable from `src/domain/export` must not use JSON imports or `import.meta.glob` (E2E specs import them under Playwright's Node loader).
- Soldier v46 + live backup fixtures are private in `research-data/` (gitignored). Owner review doc, delivery report and the Soldier tests (`soldierFixture.test.ts`, `support/soldierProposal.ts`) are owner-private: kept out of GitHub (gitignored `docs/private/`, `tests/unit/private/`), copies in project files `design-studio/cme-icons/`. Do not apply the proposal without the owner.
- Next (owner): review the proposal, answer its decisions, OK the push + PC update. Snapshot export scope question still open.

## Done in checkpoint 5 (DS-M6 part 2, DS-M7)
Versions & Experiments `/versions` (`src/workspaces/versions/`, `src/db/versionOps.ts`, `?tab=versions|experiments&class=&snapshot=&experiment=`) and Import & Export `/transfer` (`src/workspaces/transfer/`, `src/domain/export/`, `src/db/transferImport.ts`, `?tab=export|import|history`). Details and APIs: `docs/VERSIONS.md`, `docs/IMPORT_EXPORT.md`. Reuse in later threads:
- Any status change of a class must go through `setClassStatus` (approval → locked snapshot + approved-snapshot backup).
- `createNamedSnapshot`, `restoreSnapshotAsDraft`, `createExperiment`/`compareExperiment`/`saveExperiment` for the Tank fixture workflow (DS-M9 steps: snapshot, experiment, compare, approve).
- `snapshotInput`/`liveInput` → `buildPackage` (14-file ZIP), `buildBalanceUpdatePackage(from, to)`; `parseImportFile` → `buildImportPreview` → `applyImport` for import round-trip tests.
- Open questions for the owner (not blocking): approved scope of an approved snapshot currently = all its frozen definitions (see KNOWN_LIMITATIONS); a live export of an approved class warns about drift.

## Done in checkpoint 4 (DS-M5, DS-M6 part 1)
Combat Rules `/rules` (`src/workspaces/rules/`, `?tab=rules|scenarios|targets|classes`), Balance Lab `/balance` (`src/workspaces/balance/`, deep links `?class=`, `?build=`, `?weapon=`), Compare & Coverage `/compare` (`src/workspaces/compare/`, `?tab=compare|coverage`). Reuse in later threads:
- `resolveSubject` / `Loadout` (`src/domain/loadout.ts`) + `analyzeLoadout` (`lab.ts`) + `dimensionProfiles` + `coverageMatrix`: use these for exports/handoff (e.g. balance summary in IMPLEMENTATION_PROMPT.md, version comparison of two snapshots via `snapshotLoadout`).
- Compare already accepts snapshot columns: once Versions creates snapshots they show up there.
- `acknowledgeWarning` / `reopenWarning` / `partitionWarnings` for any other warning list.
- Screenshots: `/mnt/project-files/design-studio/screenshots/` (balance-*.png, compare.png, coverage.png).
- Parallel work pattern that worked (again in checkpoint 5: two Sonnet workers in worktrees, then one Opus review pass that found 4 real bugs): `git worktree add ../wt-x -b ws/x`, symlink node_modules, copy research-data, give each worker its own `MRVR_E2E_PORT`; merge conflicts only in registry.tsx.

## Done in checkpoint 3 (DS-M3, DS-M4)
Class Builder `/classes`, `/classes/:id`, `/classes/:id/mastery` (`src/workspaces/classes/`), Weapon sets `/weapons/:id` + compatibility matrix (`src/workspaces/weapons/`), Player Preview `/builds/:id` (`src/workspaces/builds/`). Reuse in later threads:
- `PlayerPreviewPanel` and saved `PlayerBuild`s for the Balance Lab (build's `scenarioId`, enabled passives via `activePassiveIds`).
- `classEdit.ts` / `classOps.ts` for any class mutation (keeps builds legal, single undo step).
- `useAutosave(entity, saver)` + `apply()` for any other non-shared entity editor.
- `BuilderDnd` + `SlotView` + `LibraryPanel` if another workspace needs drag and drop from the library.
- E2E drag helper in `tests/e2e/classes.spec.ts` (`drag()` waits 150 ms after drop because dnd-kit swallows the next click).
- Screenshots: `/mnt/project-files/design-studio/screenshots/`.

## Done in checkpoint 2 (DS-M1, DS-M2)
Research Library (`src/workspaces/research/`), Ability and Passive designers (`src/workspaces/abilities/`, `src/workspaces/passives/`) built on the shared designer kit in `src/workspaces/designer/`. Reuse these in the Class Builder:
- `useEntityEditor(entity)` for any ability/passive quick edit (handles autosave, shared drafts, locking).
- `EffectsEditor` / `EffectBody`, `ModifiedValues`, `MetricsTable`, `useBalanceContext` (scenario remembered as `designer.scenario`).
- `SplitLayout`/`SplitPane` (`src/ui/split.tsx`) for the three-panel Class Builder; `FiltersPanel` + `useResearchResults` for its research library panel; `buildAdaptation`/`adaptResearch` for Adapt.
- `usageCounts(classes, weapons)` in `designer/DesignerFrame.tsx`.
- E2E helpers in `tests/e2e/helpers.ts` (`open` dismisses the restore prompt; `setInput` commits fields).

## Next tasks
1-4. Done. DS-M8 hardening and DS-M9 Tank fixture done (checkpoint 6, see CHANGELOG; 196 unit + 28 E2E pass).
5. Done 2026-12-07: installed on TexasLenovo at `C:\Users\reeda\dev\mini-rvr-design-studio` (data `%USERPROFILE%\MiniRvRDesignStudio`). The PC clone has a local commit 3a55114 with the same setup.ps1 fix as on GitHub; on the next update there, `git fetch && git reset --hard origin/main` (after checking `git status` is clean) then rerun Setup.

Next: owner manual review; answer the open question on approved-snapshot export scope (`docs/DELIVERY_REPORT.md` section 18).

## Owner asks outstanding
- Manual walkthrough; open question above.

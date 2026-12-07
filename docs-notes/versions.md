# Versions and Experiments (DS-M6 part 2)

Route `/versions` (`src/workspaces/versions/VersionsWorkspace.tsx`, `DiffView.tsx`). Query params: `?tab=versions|experiments&class=<id>&snapshot=<id>&experiment=<id>`; `?new=1` opens the create-snapshot dialog.

## APIs to reuse (all in `src/db/versionOps.ts`, writes via repo `write`)
- `createNamedSnapshot(classId, {name?, note?, status?, experimentId?, unlocked?})` - locked snapshots are written outside the undo stack (undo would have to delete them, which the Dexie hook forbids).
- `setClassStatus(cls, status, {backup?})` - THE single status path (Class Builder and Versions page). approved/implemented create a locked snapshot and request an `approved-snapshot` backup; result `{class, snapshot, backup: written|skipped|failed|not-requested}`; `describeStatusResult` gives honest toast text.
- `setSnapshotArchived`, `updateSnapshotMeta` (name/note only), `deleteSnapshot` (refuses locked snapshots and active experiment baselines), `verify` (= `verifySnapshot`).
- `restoreSnapshotAsDraft(snapshotId, {name?, status?})` - new draft class, changed/missing/archived deps recreated as variants (`variantOf` = original), unchanged reused, weapon compat, builds restored, `derivedFromSnapshotId` set. Returns `RestoreResult` (variants list).
- `versionDiff(before, after)` (= `diffContent` with Quantities as leaves), `groupChanges`, `fmtDiffValue` (fmtQ; unknown never 0), `liveContent(classId)`.
- Experiments: `createExperiment({kind:'class'|'snapshot'}, {name, hypothesis, notes})`, `updateExperiment`, `compareExperiment` (baseline snapshot vs working class), `saveExperiment`, `archiveExperiment`/`unarchiveExperiment` (working class archived too, one undo step, never deletes).
- `src/domain/snapshot.ts`: `deepDiff`/`diffContent` gained an optional `quantityLeaf` flag (default off, old behaviour unchanged).
- Compare deep link: Versions writes `view.compare.columns` through `useViewState('compare.columns')` then navigates to `/compare?tab=compare` (no change to Compare).

## Shortcuts
Ctrl+Shift+S: Class Builder (snapshots the open class immediately, auto name), `/versions` (opens dialog), elsewhere (`App.tsx` Shell) navigates to `/versions?new=1`.

## Limitations
- Approved/implemented live weapon sets are never edited by restore or experiment creation: when the new class needs to be compatible with one, an independent weapon variant is created instead (reason `locked`).
- Experiment baseline snapshots are unlocked (so creation stays undoable) even for approved classes.
- Restore does not recreate global rules/targets (they are global); missing scenarios used by restored builds are re-added.
- Text fields (hypothesis/notes/snapshot note) save on blur, like other TextArea fields.
- Undoing an approval status change leaves the locked approval snapshot in place (it is a permanent record).
- No branch merging by design.

# DS-M9 Experimental Tank demonstration workflow

Everything below is **validation content**: original Mini RvR names and descriptions (no source-game names), clearly provisional numbers, every entity flagged `sample: true`, never approved. The test is `tests/e2e/tank-workflow.spec.ts`; run it with `MRVR_E2E_PORT=<port> MRVR_SHOTS=<dir> npx playwright test tests/e2e/tank-workflow.spec.ts` (screenshots `tank-NN-*.png` per workspace).

Shortcut used by the test (and stated in it): the adapted ability, two abilities, two passives, three base slots, two mastery passives and the first ability of each weapon set are made by hand; the remaining empty class slots (7 base, 6 mastery actives, 7 passives) and empty weapon slots are filled with the in-app action **Fill empty slots with sample content** (Class Builder header, sample classes only). Hand-made content is never replaced.

| # | Step | Where in the UI | What the test asserts |
|---|---|---|---|
| 1 | Research browsing | Research Library: kind filter, search "guard", inspector | 3,280 records, results list, inspector shows source values (cooldown) |
| 2 | Source adaptation | Inspector "Adapt as ability" -> Ability Designer | name/ref kept, source numbers not copied (cooldown empty), reference region survives rename to "Bastion Guard" |
| 3 | Original active abilities | Abilities -> New ability (Bulwark Strike, Ironhide Brace) | balance metrics show 90 HP |
| 4 | Original passives | Passives -> Layered Plating (effect), Braced Stance (cooldown modifier on Bulwark Strike) | "Modified abilities" lists Bulwark Strike |
| 5 | Ten base abilities | Class Builder: Tank template, library dblclick/drag, Mark as sample, Fill empty slots | 10 of 10 base slots filled, hand-made ones kept |
| 6 | 15 mastery nodes | same page + Mastery builder tab | 15 of 15 nodes filled (3 paths x 2 actives + 3 passives) |
| 7 | Compatible weapon sets | Weapon Sets: two sets, picker-created abilities, compatible class, matrix; "Refresh sample marks" + fill | both matrix cells checked, 6 weapon abilities filled |
| 8 | Player build | Player Preview: 4 of 10 abilities, mastery 8/4/0 (12 points), two equipped mastery actives, two weapon sets, swap | caps enforced, hotbar content, no build issues, build is labelled sample |
| 9 | Balance evaluation | build editor "Open in Balance Lab" | ability metrics (no DPS/NaN/Infinity), passives, effective health, dimensions note |
| 10 | Experimental variant | Versions -> Create experiment; working class gets Max health override | working class opened, override stored |
| 11 | Compare versions | Experiment "Compare with original", Open in Compare | diff shows the change, Compare table lists the classes |
| 12 | Snapshot | Versions -> New snapshot "Tank sample v1" | integrity verified, snapshot labelled sample, class not approved |
| 13 | Implementation package | Import & Export -> package ZIP (browser download) | 14 files, manifest sha-256 and sizes match, `sample: true`, abilities/passives/weapons present, sample banner in README/prompt/design doc, adapted ability keeps research id |
| 14 | Backup | Backup & Recovery -> Create backup now, Validate, Export entire project | toast, checksum valid |
| 15 | Restore | new browser context (empty IndexedDB), Backup preview -> Restore | class absent before, "Workspace restored" |
| 16 | Reopen | new page in same context | classes/builds/snapshots/experiments/weapons intact after reload |
| + | Removal | Settings -> Remove sample content | counts become "none", class gone |

Second test: Settings -> **Load sample Tank fixture** (24 abilities, 9 passives, 2 weapon sets, 1 build, one class), sample badges in class/ability/passive/weapon/build lists, removal blocked by an owner class that uses a sample ability, then succeeds, then undo.

## Sample design rules
- Fixture: `src/domain/sampleTank.ts` (pure), operations `src/db/sampleOps.ts` (all writes through `repo.write`).
- Content created or adapted inside a sample class, and builds of a sample class, inherit `sample: true`. **Mark as sample** flags a class and what belongs only to it (its abilities/passives, weapon sets compatible only with sample classes, its builds); definitions shared with owner designs are skipped and reported.
- **Remove sample content** deletes sample classes, abilities, passives, weapon sets, plus the builds, snapshots (even locked) and experiments tied to a removed sample class, and the acknowledgements of removed entities. One undoable step.
- **Policy for owner references:** if any non-sample class, weapon set, passive or build references a sample ability/passive/weapon set, removal is **blocked as a whole**, nothing changes, and the dialog lists the owner designs. Owner weapon sets only lose the removed sample class from their compatibility list. A surviving class keeps its snapshots (unmarking a class never deletes its history).
- Two mastery actives need 8/4/0 (or 10/2/0); 8/2/2 unlocks only one active (CA-04), so the build uses 8/4/0.
- Exports of a sample class carry `sample: true` in the manifest and a SAMPLE / EXPERIMENTAL FIXTURE banner in README, IMPLEMENTATION_PROMPT and CLASS_DESIGN.

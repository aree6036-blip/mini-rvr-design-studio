# Testing

| Command | What |
|---|---|
| `npm run typecheck` | Strict TS for app + service |
| `npm test` | Vitest unit/integration tests (jsdom + fake-indexeddb) |
| `npm run test:e2e` | Playwright browser tests against the built app + service |

Research acceptance tests (`tests/unit/research.test.ts`) need the archive at `research-data/mini-rvr-research.zip` (gitignored) or `MRVR_RESEARCH_ZIP=<path>`; they are skipped (and reported as skipped) otherwise.

## Suites
- `mastery.test.ts` — CA-04 unlocks (8/2/2, 10/2/0, 8/4/0, 6/6/0, 4/4/4), limits, reconciliation, passive toggles, 4-of-10, hotbar/weapon swap, compatibility.
- `balance.test.ts` — formulas against hand-computed examples + edge cases (zero, missing, invalid, caps, mitigation ≥100%, no NaN/Infinity).
- `modifiers.test.ts` — ordering, conflicts, clamping, unknowns, conditional, add/remove effects; passive validation codes.
- `research.test.ts` — ZIP safety; 3,280 records, 53 families, 138 tags, unique ids, references resolve, no unknown-as-zero, conflicts visible, annotations preserved across updates, retired records.
- `workspace.test.ts` — revisions, undo/redo, usage + variants, archival, approval lock, class duplication, snapshot dependency capture + immutability + tamper detection + diffs, backup round trip, corrupt backup rejection, migrations.
- `retention.test.ts` — GFS retention policy.
- `researchLibrary.test.ts` — filters against real archive totals (game/kind/content type, AND/OR, effective annotated values, maintenance, expansion), sorting, source values never unknown-as-zero, WvW history, annotation writes (research untouched, blank annotations removed, undo), shortlist/family deletion cleanup, Adapt.
- `lab.test.ts` — loadouts (all subject kinds, temporary build overrides, missing refs), lab report (modified values by hand, conditional toggle, targets on modified values, capstone/archetype scope, dedupe), dimension polarity, unknown-propagating sums, no NaN/Infinity edge cases, coverage filters/CSV, rules/scenario/target/ack writes incl. re-open on input change.
- E2E `rules.spec.ts`, `balance.spec.ts`, `compare.spec.ts` — every control of Combat Rules, Balance Lab (incl. acknowledge → edit ability → warning re-opens) and Compare & Coverage (incl. CSV download). Set `MRVR_SHOTS=<dir>` to save screenshots; `MRVR_E2E_PORT` changes the port.
- `designers.test.ts` — copy properties, modifier normalization, usage counts, shared-edit rule (draft, update shared, variant replaced in one class only), approved read-only.
- E2E `research.spec.ts` — search, filters + reset + counts, inspector values, annotations, shortlist, custom family, favorites filter, compare, cards, Adapt → designer.
- Unit `classBuilder.test.ts` — templates, slot type rules, reorder/swap, path copy/clear/swap, structure repair, slot keys, weapon compatibility, adapt-into-slot (one undo step, no numbers copied), create-in-slot + lock, builds reconciled on class edits, class duplicate/variant keeps weapon compatibility, hotbar swap.
- E2E `classes.spec.ts` — templates, create-in-slot, quick edit, library create, drag library→slot, type-rule rejection, slot select + double-click, picker create, slot reorder by drag, clear + undo, research drag-adapt (and passive rejection), path rename + copy-over menu, stat override, mastery preview (12-point cap, unlock/unequip, equip, save build), variant, approval lock; weapon designer (properties, auto-attack estimate, drag, picker create, slot swap, compatibility, duplicate), compatibility matrix, Player Preview (4-of-10 limit, weapon sets, hotbar, swap, issues, rename, duplicate, reload persistence).
- E2E `designers.spec.ts` — ability properties, effects add/edit/duplicate/reorder/remove, description modes, balance estimate + scenario, validation, duplicate, copy properties, variant, approval lock + new draft, delete + undo; passive triggers, AND/OR/NOT conditions, effects, modifiers (original vs modified values), add-effect, restrictions + validation, rule duplicate/reorder/remove, generated description, research references, "Modified by passives" on the ability.
- `versions.test.ts` — snapshot immutability (shared edit after snapshot, hooks, hash), approval creates locked snapshot, restore as draft (variants only for changed deps, locked weapons), experiments, diffs.
- `transfer.test.ts` — JSON envelope round trip + schema, 14-file package + manifest hashes + determinism, exported values = snapshot values (unknown stays unknown), prompt instructions + status sections, approved scope, balance update, import preview/choices/variant remap/stale preview/transaction rollback, malicious ZIPs.
- E2E `versions.spec.ts`, `transfer.spec.ts` — every control of Versions & Experiments and Import & Export (incl. research zip drop).

- `sample.test.ts` — fixture shape (10 base, 15 nodes, 2 weapon sets, all sample, not approved, no unknown-as-zero, validates), load/remove, owner data untouched, owner references block removal, compat cleanup, unmark keeps snapshots, mark exclusivity, inheritance, fill.
- E2E `tank-workflow.spec.ts` — the 16-step Experimental Tank workflow (see `docs/DEMO_WORKFLOW.md`) plus Settings load/remove/blocker/undo. `MRVR_SHOTS=<dir>` saves screenshots.

## Latest results
See `DEVELOPMENT_STATUS.md`.

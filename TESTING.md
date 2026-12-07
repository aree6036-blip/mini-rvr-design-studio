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

## Latest results
See `DEVELOPMENT_STATUS.md`.

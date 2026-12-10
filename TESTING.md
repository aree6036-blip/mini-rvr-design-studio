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

## DS-M8 suites
| Command | What |
|---|---|
| `npm run perf` | Only `tests/e2e/perf.spec.ts` (needs `npm run build` and the research archive); writes `test-results/perf.json` and prints it. |
| `npm run test:a11y` | Only the axe/1366x768 spec. |

- Unit `server.test.ts` — starts the real service (via tsx) on a random port with a temp data dir: loopback-only bind, foreign/missing Host (DNS rebinding), cross-origin/cross-site reads and writes, client header, content types, no CORS headers, CSP/no-sniff, static and data-endpoint path traversal, export name rules, backup location rules, size limits, malformed JSON/ZIP; durable backups: verified write, unchanged auto skip, corrupt payload rejection, truncated/flipped files on disk fail validation, approved-snapshot backups undeletable, failed write detection (`lastBackupError`, no partial files), temp-file cleanup, retention.
- Unit `recovery.test.ts` — pre-migration backup holds the OLD data and precedes migration, no migration when the backup fails, failed migration leaves data intact, restore rolls back completely on a mid-transaction failure, empty-store detection + restore after storage removal.
- Unit `offline.test.ts` — scans `dist/` (skipped when not built): no external script/stylesheet references, every URL string is an allow-listed inert string (namespaces, licence/docs text, jsPDF's unused pdfobject URL), no font/analytics/CDN hosts.
- E2E `recovery.spec.ts` — Ctrl+S backup on disk, IndexedDB deletion + new browser profile offered restore (research comes back via the service archive), corrupt newest backups skipped/flagged/unrestorable, failed (500) and unreachable service backups shown as failures and recovered, restore writes "Before restore" and keeps later work in it, schema-0 workspace gets a pre-migration backup and stays intact.
- E2E `offline.spec.ts` — seeds a design, tours every workspace and tab, exports ZIP/PDF and creates a backup with every non-127.0.0.1 request aborted and recorded: asserts none were made.
- E2E `a11y.spec.ts` — axe (`@axe-core/playwright` 4.14.1, WCAG 2.0/2.1 A and AA) on every workspace view, dark and light, failing on serious/critical (reports unique offending nodes, also written to `test-results/a11y-<theme>.txt`); 1366x768 tour: no horizontal page overflow, shell inside the viewport, heading/title visible on every view.
- E2E `keyboard.spec.ts` — `?` dialog, toolbar button, Settings list, all G-then-letter chords, chords/`?` ignored while typing; audit that no clickable (cursor:pointer) element in `main` lacks keyboard access; visible focus ring while tabbing; create/duplicate/switch editor tabs/slot select/Ctrl+F/arrow keys by keyboard.
- E2E `perf.spec.ts` — see DEVELOPMENT_STATUS.md for results and environment.

Run E2E with `MRVR_E2E_PORT=<port>` when another run uses the default port. A killed Playwright run can leave its service process behind; kill `server/dist/main.js --port <port>` before re-running.
- `sample.test.ts` — fixture shape (10 base, 15 nodes, 2 weapon sets, all sample, not approved, no unknown-as-zero, validates), load/remove, owner data untouched, owner references block removal, compat cleanup, unmark keeps snapshots, mark exclusivity, inheritance, fill.
- E2E `tank-workflow.spec.ts` — the 16-step Experimental Tank workflow (see `docs/DEMO_WORKFLOW.md`) plus Settings load/remove/blocker/undo. `MRVR_SHOTS=<dir>` saves screenshots.

## Latest results
See `DEVELOPMENT_STATUS.md`.

## Combat mechanics and icons (2026-12-10)
- Unit `mechanics.test.ts` — CME-01..13 acceptance math (armor 575/36.51%, weapon swap, Repel 10 s/Juggernaut 15 s, crit 142.5 vs 127.5, crit chance pp vs relative, alternatives/ICD, follow-up state machine + cycles + snapshot closure, recipients, barrier policies, refresh/uptime formulas, CC 5 → 2.5 s) + validator regressions.
- Unit `entityIcons.test.ts`, `entityIconTile.test.tsx` — registry, SVG byte checksums (`tests/unit/fixtures/entity-icons.sha256`), suggestions, fallbacks, tile rendering.
- Unit `tests/unit/private/soldierFixture.test.ts` (owner-private, gitignored; copy in project files `design-studio/cme-icons/`) — needs the PRIVATE fixtures in `research-data/soldier-v46/` and `research-data/live-backup-2026-12-08.json` (gitignored; skipped when absent): 33 slots, schema-2 parse identity, import/export round trip, unchanged re-import, snapshot hash after restore, discrepancy flags, live backup 1→2 identity + restore + re-export, tampered backup rejected; structured proposal on a separate copy (new ids) with all CME numbers. `MRVR_WRITE_PROPOSAL=1` writes the importable proposal to `research-data/`.
- E2E `mechanics-editors.spec.ts`, `mechanics-preview.spec.ts`, `icons.spec.ts` — every new control, weapon swap, derived panel, follow-up stepper, icon picker by keyboard, themes, axe, approved read-only.
- `npm run build:icons -- --check` verifies the generated icon modules match the SVGs.

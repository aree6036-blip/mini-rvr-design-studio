# Development status

**Accepted by the owner (Aaron) on 2026-12-10.** Open question still pending: approved-snapshot export scope (DELIVERY_REPORT section 18).

_Last updated: 2026-12-10 (combat mechanics + icon upgrade, CME-01..13 / ICON-01..06; schema 2)._

## 2026-12-10 combat mechanics and icon upgrade
| Item | Status |
|---|---|
| CME-01..13 | **Done**: registry, schema 2, editors, descriptions, validation, Player Preview, Balance Lab, Compare, exports, snapshots, backup/restore. Unsupported analysis (Strength/Toughness/Willpower, disrupt, absorbed barrier, parry/disrupt rates) is labelled, not estimated. See `docs/COMBAT_MECHANICS_REFERENCE.md` |
| ICON-01..06 | **Done**: 24 bundled SVGs, registry, picker, display in Classes, Mastery headers, Preview, Compare, Dashboard, Versions; dark/light tokens; fallbacks; package export/import |
| Schema migration 1→2 | **Done** (identity), verified on the owner's live backup and the Soldier v46 package |
| Soldier v46 | **Unchanged** (verified). Structured-correction proposal for owner review (owner-private, not in git; project files `design-studio/cme-icons/`) |
| Owner's PC | **Not updated yet** (upgrade not pushed; needs owner OK) |


| Phase | Status |
|---|---|
| DS-M0 Foundation | **Done**: domain, storage, service, launcher scripts (not yet run on Windows), shell, Backup & Recovery, Settings, Dashboard |
| DS-M1 Research Library | **Done**: `/research` filters, 5 views, inspector, annotations, shortlists, custom families, bulk actions, Adapt |
| DS-M2 Ability & Passive Designers | **Done**: `/abilities/:id`, `/passives/:id` with shared-edit rule, approval lock, live estimates, original vs modified values |
| DS-M3 Class & Mastery Builder | **Done**: `/classes` list + 6 archetype templates; `/classes/:id` three-panel builder (library with research tab, structure, inspector with quick edit), drag and drop with type rules, picker, create-in-slot, adapt-into-slot, path rename/copy/reorder/clear, stat overrides, weapon compatibility, validation; `/classes/:id/mastery` Warhammer-style columns with design mode and player preview |
| DS-M4 Weapons & Player Preview | **Done**: `/weapons/:id` designer (4 slots with drag and drop, properties, compatible classes, variants, auto-attack estimate) + compatibility matrix; `/builds/:id` Player Preview (4 of 10, 12-point allocation, 2 mastery actives, passive toggles, two weapon sets, swap, hotbar, build check) |
| DS-M5 Rules & Balance Lab | **Done**: `/rules` (global rules, scenarios, balance targets, class override matrix), `/balance` (Balance Lab: abilities, side-by-side, passives, survivability & weapons, dimensions, warnings with acknowledgements) |
| DS-M6 Comparisons & Versioning | **Done**: `/compare` + coverage (part 1); `/versions` named snapshots with change notes, archive, approval locking (locked snapshot + approved-snapshot backup), restore as new draft (variants only for changed deps, locked weapons get variants), version diff, experiments (from class or snapshot, hypothesis, compare with original, save, archive), Ctrl+Shift+S. See `docs/VERSIONS.md` |
| DS-M7 Handoff & import/export | **Done**: `/transfer` exports (JSON envelope + JSON Schemas, Markdown, CSV, PDF, 14-file ZIP implementation package with manifest hashes and exact dependency revisions, IMPLEMENTATION_PROMPT.md, targeted balance update between two versions), imports (abilities, passives, weapons, classes, balance configs, backups, research) with preview, per-record skip/update/variant/compare, one transaction, pre-import backup, safety limits; history. See `docs/IMPORT_EXPORT.md` |
| DS-M8 Recovery and hardening | **Done in the sandbox** (backup/recovery E2E + unit tests for spec 24.7, service security tests, axe accessibility in both themes, 1366x768 tour, shortcut help + G-chords, offline verification, measured performance report, flaky test fixed). Not yet verified on the owner's Windows PC (see below) |
| DS-M9 E2E Tank fixture + PC install | **Fixture + E2E done** (Experimental Tank (sample): load/remove/mark/fill, 16-step UI workflow test, `docs/DEMO_WORKFLOW.md`); **PC install done** 2026-12-07 on TexasLenovo (setup, start, already-running, stop, shortcut restart all pass; one setup.ps1 bug fixed) |

## Verified results (cloud sandbox, Linux, Node 22.23, Chromium 147 headless)
- `npm run typecheck` clean; `npm test`: 196/196 passing (16 files); `npm run test:e2e`: 28/28 passing in one full run (checkpoint 6, DS-M8 + DS-M9 merged, 7.0 min).
- Research Library (sandbox Chromium): search over 3,280 records → results ≈70 ms; adding a filter ≈80 ms (includes facet recount).
- Research archive: 3,280 records (GW2 1,766 / RoR 1,514), 53 families, 138 tags, 0 duplicate ids, 0 unresolved archetype/family/tag references, 0 unknown-as-zero values, 12 conflicts preserved.
- Measured (sandbox, not owner hardware): research auto-import from service archive ≈1.2 s on first start; app boot to dashboard ≈1.6 s including import.

## Not yet verified
- The app's screens were not driven by automation on Windows (launcher, service and files were). Full E2E suite runs on Linux only.

## Performance (DS-M8, spec section 25)
Measured with `npm run perf` (`tests/e2e/perf.spec.ts`, results in `test-results/perf.json`) against the built app and a fresh service data directory. Environment: Linux 6.18 x64 sandbox VM, Intel Xeon 2.1 GHz x4, 17 GB RAM, Node 22.23, headless Chromium (Playwright 1.63), viewport 1920x1080. **These are sandbox numbers, not the owner's PC.** Times are wall-clock from the test unless marked "in-page" (in-page clock, DOM settled; no Playwright latency).

| Spec item | Measured | What exactly |
|---|---|---|
| Initial import | 2.1 s | empty browser store, 3,280-record archive fetched from the service, parsed and written to IndexedDB, until the dashboard shows 3,280 (includes page load) |
| Startup (data present) | 0.88 s median (0.87-0.88 s over 5 reloads) | reload until the dashboard shows data |
| Search response | 22-44 ms (max 44 ms over 5 queries: shield, heal, knockback, bleed, "a") | in-page: input event to settled results list over 3,280 records |
| Class editing responsiveness | 33 ms median/p95 per keystroke (two animation frames at 60 Hz, so frame-bound) | typing in the class name of a six-ability class open in the builder |
| Balance recalculation | 7.8 ms median, 9.9 ms max for a scenario change; tab switches 45-56 ms | in-page, six-ability class, 10 scenario changes that altered the output (2 changes did not alter visible text and are not counted) |
| Backup creation | 0.93 s (18.6 KB file) | click to confirmation: export, POST, atomic write with fsync, read-back verification |
| Export duration | JSON 60 ms, Markdown 88 ms, 14-file ZIP package 76 ms, PDF 189 ms | six-ability class, saved through the service |

Not measured: a large design workspace (hundreds of classes/abilities), backup/export of such a workspace, the very first browser launch, anything on Windows or on slower hardware. The spec lists no numeric targets; the test only enforces generous sanity ceilings (import 90 s, startup 20 s, search/balance 5 s, keystroke p95 1 s, backup 30 s, export 60 s).

## DS-M8 verification summary (sandbox)
- Recovery (spec 24.7): automatic/manual durable backups on disk, failed-backup detection (500 and unreachable service, status never claims protection), corrupt/truncated/tampered backup rejection (service validate, preview, restore from file, and skipped by the start-up recovery offer), restore never touches the working store on failure (single transaction, rollback test) and writes a "Before restore" backup that can be restored again, recovery after IndexedDB deletion and in a brand-new browser profile, pre-migration backup (and no migration when the backup fails), interrupted temp-file writes cleaned up, retention keeps manual/approved/newest.
- Service security: loopback bind, Host allow-list, cross-origin/cross-site reads and writes refused, no CORS headers, path traversal on static and data endpoints, size limits, strict names (`tests/unit/server.test.ts`).
- Offline: a full tour with every non-127.0.0.1 request aborted and recorded: 0 external requests; `dist/` contains no external resource references (inert strings only; see TESTING.md).
- Accessibility: axe WCAG 2.0/2.1 A+AA, no serious/critical violations on 40+ views (every workspace and tab, deep links) in dark and light theme (one rule intentionally not enforced, see KNOWN_LIMITATIONS); 1366x768 shows no horizontal overflow.

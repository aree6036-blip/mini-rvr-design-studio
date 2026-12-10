# Mini RvR Design Studio — Final Delivery Report (spec §30)

_Date: 2026-12-07. **ACCEPTED by the owner 2026-12-10.** Status: **implementation complete; verified in the cloud sandbox and installed and launcher-tested on the owner's Windows PC (TexasLenovo).**_

## 1. Application overview
A local, offline, single-user web application for researching, building, balancing, comparing, versioning and exporting Mini RvR class designs. React + Vite front end, IndexedDB (Dexie) working store, and a small loopback-only Node service that serves the app, holds the research archive and writes durable backups and exports. It is a design laboratory: no combat simulation, no Roblox integration, no cloud, accounts or AI services.

Workspaces (14): Dashboard, Research Library, Ability Designer, Passive Designer, Class Builder (+ Mastery Builder), Weapon Sets (+ compatibility matrix), Player Preview (builds), Combat Rules (rules, scenarios, targets, class overrides), Balance Lab, Compare & Coverage, Versions & Experiments, Import & Export (handoff packages), Backup & Recovery, Settings. Global search (Ctrl+K), undo/redo, Ctrl+S backup, `?` shortcut reference, G-then-letter navigation, dark and light themes.

## 2. Installation and launch
1. Install Node.js LTS (20.19+): `winget install OpenJS.NodeJS.LTS`.
2. Put the code outside OneDrive: `C:\Users\reeda\dev\mini-rvr-design-studio`.
3. Double-click `Setup Design Studio.cmd` (installs pinned dependencies once, builds, copies `mini-rvr-research.zip` from `RvR Planning`, creates a desktop shortcut).
4. Launch with `Start Design Studio.cmd` or the shortcut (opens http://127.0.0.1:47820/). Stop with `Stop Design Studio.cmd`.

**Windows status: tested 2026-12-07 on TexasLenovo** (Node 26.14.0, npm 11.21.3, git 2.56.1), cloned from GitHub at 4860d63:
| Step | Result |
|---|---|
| Setup, first run | Failed after the build: copying the research zip broke when exactly one zip was found (PowerShell unwrapped the list). Fixed in `launcher/setup.ps1` |
| Setup after fix | Pass, 24.6 s; research zip copied (checksum matches), desktop shortcut created |
| Start | Pass; HTTP 200 after 4.9 s; listens on 127.0.0.1 only |
| `/api/health`, `/api/status`, `/api/research/archive` | Pass; served zip matches the original |
| Second Start | Detected "Already running", still one process |
| Stop, then Start from the desktop shortcut | Port freed; back in 5.9 s; left running |
| Logs | No errors |
| `npm run typecheck` / `npm test` on Windows | Pass / 183 passed, 13 service tests could not start on Windows (spawned `node_modules/.bin/tsx` directly); fixed in `tests/unit/server.test.ts`, the 13 pass with the fix on that PC |
npm warned that `core-js` and `esbuild` install scripts are not on its approved list; build and tests worked.

## 3. Local workspace location
- Code: `C:\Users\reeda\dev\mini-rvr-design-studio`.
- Data: `%USERPROFILE%\MiniRvRDesignStudio\` (`backups\`, `research\`, `exports\`, `settings\`, `logs\`) plus the browser's IndexedDB for `http://127.0.0.1:47820`.

## 4. Repository location
Private GitHub repository https://github.com/aree6036-blip/mini-rvr-design-studio (branch `main`). The research dataset is not in the repository. PC clone: `C:\Users\reeda\dev\mini-rvr-design-studio`.

## 5. Git commit
See the commit this file was delivered in (`git log -1`); checkpoint 6 merge is `7fadd39`.

## 6. Completed feature checklist (spec §29)
| Requirement | Status |
|---|---|
| Functional Windows launcher | Done — tested on the owner's PC (one setup bug found and fixed) |
| Reliable local operation | Done (sandbox) |
| Complete research import | Done — 3,280 records |
| Searchable, filterable research library | Done |
| Protected original research + editable annotations | Done |
| Active ability designer / Passive designer / Ability modifiers | Done |
| Class Builder / Mastery Builder / Weapon Designer / Player Preview | Done |
| Global combat rules + scenario profiles | Done (default values are provisional placeholders) |
| Numerical Balance Lab | Done (analytical, not simulation) |
| Manual comparison tools + coverage | Done |
| Versioning + experiments | Done |
| Developer handoff packages + import/export | Done |
| Durable backups + validated recovery | Done (sandbox) |
| Automated tests | Done — 196 unit/integration, 28 browser E2E |
| Documentation | Done (AGENTS, ARCHITECTURE, DESIGN_DECISIONS, DEVELOPMENT_PLAN/STATUS, KNOWN_LIMITATIONS, TESTING, CHANGELOG, HANDOFF, docs/) |

## 7. The 15 approved Design Studio decisions
| | Decision | Status |
|---|---|---|
| DS-01 | A — Local web application | Implemented (loopback service, port 47820) |
| DS-02 | C — Protected research + annotations | Implemented |
| DS-03 | C — Hybrid active ability editor | Implemented |
| DS-04 | C — Hybrid passive editor | Implemented |
| DS-05 | C — Three-panel Class Builder | Implemented |
| DS-06 | B — Mastery editor + manual preview | Implemented (no automatic analysis, per §27) |
| DS-07 | C — Integrated weapon builder | Implemented |
| DS-08 | C — Global rules + scenarios | Implemented |
| DS-09 | B — Advanced analytical balancing | Implemented |
| DS-10 | B — Manual build comparisons | Implemented (no overall power score) |
| DS-11 | C — Versioning and experiments | Implemented |
| DS-12 | C — Comprehensive developer handoff | Implemented (JSON, Markdown, CSV, PDF, 14-file ZIP, implementation prompt, targeted balance update) |
| DS-13 | C — Professional design workspace | Implemented (dark + light, dense layout, shortcuts) |
| DS-14 | C — Local storage + durable backups | Implemented |
| DS-15 | A — Complete implementation before review | Followed |

All ten class-architecture decisions (CA-01..10) are enforced by the domain layer and covered by `mastery.test.ts` (8/2/2, 10/2/0, 4/4/4 cases etc.).

## 8. Research import results
3,280 records (RoR 1,514 / GW2 1,766), 53 mechanic families, 138 canonical tags; 0 duplicate ids; 0 unresolved archetype/family/tag references; 0 unknown values turned into zero; 12 verification conflicts preserved and visible; annotations survive re-import. The archive's nine acceptance checks are re-verified in `tests/unit/research.test.ts`. Archive quirk handled: `mechanic_families.json` list fields are Python-repr strings.

## 9. Automated test results
`npm run typecheck` clean. `npm test`: **196/196 passed** (16 files). Linux sandbox, Node 22.23.

## 10. Browser end-to-end results
`npm run test:e2e`: **28/28 passed** in one full run (7.0 min, headless Chromium 147). Suites: smoke, research, designers, classes, rules, balance, compare, versions, transfer, recovery, offline, a11y (axe, dark + light, 1366x768), keyboard, perf, tank-workflow (16 steps).

## 11. Performance (sandbox VM, Xeon 2.1 GHz ×4, headless Chromium — not the owner's PC)
| Item | Measured |
|---|---|
| Initial research import | 2.1 s |
| Startup with data | 0.88 s median |
| Search over 3,280 records | 22–44 ms |
| Class edit keystroke | 33 ms (frame-bound) |
| Balance recalculation | 7.8 ms median, 9.9 ms max |
| Backup creation | 0.93 s |
| Export | JSON 60 ms, Markdown 88 ms, ZIP 76 ms, PDF 189 ms |
Not measured: Windows hardware, very large design workspaces.

## 12. Backup and restoration
Verified: automatic and Ctrl+S backups written atomically and read back; failed backups (service error or unreachable) reported, never claimed as protected; corrupt/truncated/tampered backups rejected and skipped by the start-up recovery offer; restore is one transaction and rolls back on failure; every restore first writes a "Before restore" backup; recovery after IndexedDB deletion and in a new browser profile; pre-migration backup; retention keeps manual, approved and newest backups. The Tank workflow test restores a full project into an empty browser and reopens it intact.

## 13. Security and offline operation
Service binds to 127.0.0.1 only; Host allow-list (DNS rebinding); cross-origin and cross-site reads and writes refused; no CORS headers; CSP + nosniff; path traversal refused on static and data endpoints; size limits. Offline tour of every workspace with all non-127.0.0.1 requests aborted: **0 external requests**. Built bundle contains no external resource references.

## 14. Screenshots
`design-studio/screenshots/` in the project files: `tank-01-research.png` … `tank-21-settings-sample.png` (research, adaptation, ability and passive designers, class builder, mastery, weapon set and matrix, build, Balance Lab, experiment, version compare, compare workspace, snapshot, export, backup, restore, reopened app, sample settings), plus earlier `balance-*`, `compare`, `coverage`, `class-builder`, `mastery-preview`.

## 15. Demonstration workflow
`docs/DEMO_WORKFLOW.md` and `tests/e2e/tank-workflow.spec.ts`: the "Experimental Tank (sample)" fixture runs all 16 steps through the UI. Hand-made: research search, adaptation, 2 actives, 2 passives, 3 base slots, 2 mastery passives, 2 weapon sets, a build (4 of 10, 8/4/0 points, 2 mastery actives, 2 weapon sets). The in-app "Fill empty slots with sample content" fills the remaining slots. It is never approved. Settings has "Load sample Tank fixture" and "Remove sample content" (blocked if your own designs use sample content; undoable).

## 16. Known limitations
See `KNOWN_LIMITATIONS.md`. Most relevant: default combat rules are provisional placeholders; Balance Lab is closed-form, custom effects are not quantified; data lives in the browser profile for `127.0.0.1:47820` (backups cover it); unsaved shared-definition drafts are lost on tab close; diminishing-return steps are not applied in CC uptime; axe rule 2.5.3 (label in name) not enforced.

## 17. Explicitly untested
- The app's screens on Windows were not clicked through by automation (service, files, launcher and shortcut were); the owner's first manual walkthrough covers this.
- The full browser E2E suite ran on Linux only.
- Performance on the owner's hardware and with large workspaces.
- Real screen readers; Firefox/Edge (only Chromium was automated).
- Owner's manual usability review.

## 18. Architectural decisions and deviations
- The Tank build uses 8/4/0 rather than 8/2/2, because 8/2/2 unlocks one mastery active (CA-04) and the demo equips two.
- Sample content reuses the domain's `sample` flag; owner builds on a sample class are removed with the sample.
- **Open question for the owner:** exporting a locked approved snapshot currently treats every frozen definition as approved scope, even if that ability itself is still a draft. Alternative: use each definition's own status inside an approved snapshot.

## 19. Owner manual review still required
Walk through the workflow by hand on the PC (try the Tank sample from Settings); review provisional combat rule defaults; decide the open question above.

## 20. Recommendation
Recommend acceptance after a short manual walkthrough by the owner. Every approved feature is implemented and tested, the app is installed and running on the owner's PC, and the remaining items are manual review, the provisional rule defaults and one open question.

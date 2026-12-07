# Development status

_Last updated: 2026-12-07 (thread "Build Design Studio class builder", checkpoint 3)._

| Phase | Status |
|---|---|
| DS-M0 Foundation | **Done**: domain, storage, service, launcher scripts (not yet run on Windows), shell, Backup & Recovery, Settings, Dashboard |
| DS-M1 Research Library | **Done**: `/research` filters, 5 views, inspector, annotations, shortlists, custom families, bulk actions, Adapt |
| DS-M2 Ability & Passive Designers | **Done**: `/abilities/:id`, `/passives/:id` with shared-edit rule, approval lock, live estimates, original vs modified values |
| DS-M3 Class & Mastery Builder | **Done**: `/classes` list + 6 archetype templates; `/classes/:id` three-panel builder (library with research tab, structure, inspector with quick edit), drag and drop with type rules, picker, create-in-slot, adapt-into-slot, path rename/copy/reorder/clear, stat overrides, weapon compatibility, validation; `/classes/:id/mastery` Warhammer-style columns with design mode and player preview |
| DS-M4 Weapons & Player Preview | **Done**: `/weapons/:id` designer (4 slots with drag and drop, properties, compatible classes, variants, auto-attack estimate) + compatibility matrix; `/builds/:id` Player Preview (4 of 10, 12-point allocation, 2 mastery actives, passive toggles, two weapon sets, swap, hotbar, build check) |
| DS-M5 Rules & Balance Lab | Calculators + defaults done. **UI not started** |
| DS-M6 Comparisons & Versioning | Snapshot capture/immutability/diff done. **UI not started** |
| DS-M7 Handoff & import/export | Backup import/export done; research import UI done. **Packages/entity imports not started** |
| DS-M8 Hardening | Partial (service security tests, backup tests) |
| DS-M9 E2E Tank fixture + PC install | Not started |

## Verified results (cloud sandbox, Linux, Node 22.23, Chromium 147 headless)
- `npm run typecheck` clean; `npm test`: 93/93 passing (9 files); `npm run test:e2e`: 7/7 passing.
- Research Library (sandbox Chromium): search over 3,280 records → results ≈70 ms; adding a filter ≈80 ms (includes facet recount).
- Research archive: 3,280 records (GW2 1,766 / RoR 1,514), 53 families, 138 tags, 0 duplicate ids, 0 unresolved archetype/family/tag references, 0 unknown-as-zero values, 12 conflicts preserved.
- Measured (sandbox, not owner hardware): research auto-import from service archive ≈1.2 s on first start; app boot to dashboard ≈1.6 s including import.

## Not yet verified
- Windows launcher scripts (`launcher/*.ps1`) have not run on Windows yet.

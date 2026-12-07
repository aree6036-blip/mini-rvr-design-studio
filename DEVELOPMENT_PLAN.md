# Development plan (internal phases DS-M0..M9)

Condensed requirement checklists from the owner specification (§§8-25). Status per item lives in `DEVELOPMENT_STATUS.md`.

## DS-M0 Foundation — DONE
Archive inspected; repo; React/TS/Vite; Dexie store; local service (backups, research archive, exports); Windows launcher; schemas; tests; docs; autosave/backup safeguards.

## DS-M1 Research Library (`/research`) — spec §9
- Load all 3,280 records from IndexedDB via `useResearch()` (MiniSearch index already built: name, description, source_description).
- Filters (combinable, with reset + result counts): name/description text, source game, career/profession (`available_to`), specialization, primary archetype, secondary archetype, active/passive (`kind`), content type, mechanic tag, mechanic family, verification status, WvW balance status, expansion dependency (`expansion_flag`), favorites, shortlists, applicability, review status. Use **effective** archetypes/tags (annotation overrides) via `effectiveArchetypes/effectiveTags`.
- Views: compact virtualized table (@tanstack/react-virtual), card view (paged/virtualized), mechanic family view (53 families + custom), shortlist view, side-by-side source comparison (2–4 records). Remember view + filters with `useViewState`.
- Source inspector: original name/game/profession/specialization, source description, all numeric properties with units and status (unknown shown as "unknown", never 0), WvW values from `mode_values.WvW` labelled "WvW (wiki)", historical values flagged historical, verification warnings/notes, source links, related mechanics (families/tags), existing Mini RvR adaptations (abilities/passives whose `sourceResearchIds` include the id).
- Annotation editor: corrected primary/secondary archetypes, add/remove tags, custom families (create in `families` with origin 'custom'), favorite, shortlists (CRUD), notes, review status, relevance, applicability (7 classes).
- Adapt action → creates a Mini RvR ability (active kinds) or passive (passive kinds) with `sourceResearchIds:[id]`, name from original, description copied into design notes as "Source:", numbers NOT copied as values (source numbers are not Mini RvR values); opens the designer. Never modify the research record.
- Maintenance indicators: records lacking families/tags, conflicts, unverified, retired records.

## DS-M2 Ability & Passive Designers (`/abilities/:id?`, `/passives/:id?`) — spec §10-11
- Library list (search, filters, usage counts, status) + editor. Multiple editor tabs (persisted).
- Ability: all standard properties of `Ability` type with `QuantityInput`; effects list from `EFFECT_CATALOG` (add/remove/reorder/duplicate/edit params by kind); copy properties from another ability; duplicate; create independent variant; generated description (`generateAbilityDescription`) + manual override mode; live balance estimate panel (`analyzeAbility` with selected scenario); validation (`validateAbility`).
- Passive: category; rules list; each rule: trigger (TRIGGER_TYPES with type-specific inputs), conditions with AND/OR + negate, effects, ability modifiers (scope/specific ability picker/property/operation/value/effect picker/added effect/text), restrictions. Generated description; validation (`validatePassive`); shows original vs modified values for modified abilities (`applyModifiers`).
- Shared edit rule: if an ability/passive is used by >1 class/weapon (`whereUsed`/`sharedCount`), saving offers "Update shared" or "Create independent variant" (variant replaces only in the chosen context). Show usage indicators.
- Approved entities read-only with "Create new draft".

## DS-M3 Class & Mastery Builder (`/classes/:id?`, `/classes/:id/mastery`) — spec §12-13
- Class list + create from six archetype templates (empty structured classes named by archetype; do not invent abilities).
- Three resizable panels (react-resizable-panels): Library (research + Mini RvR abilities/passives, search, archetype/active-passive filters, favorites, shortlists, families, drag source, click-to-assign, Adapt) | Class structure (name, archetype, description, identity notes, status, 10 base slots, all three mastery paths with 5 nodes each visible together, weapon compatibility, class stat overrides, validation) | Inspector (selected item details, numbers, effects, sources, notes, warnings, quick edit, Open full editor).
- @dnd-kit drag and drop + click a slot then pick; replace, remove, reorder base slots; duplicate/rename paths; copy class; undo/redo (repo); autosave; variants. Type rules: passives only in passive nodes, actives only in active nodes (reject with feedback).
- Mastery Builder vertical WAR-style columns (ranks 1-10, nodes at 2/4/6/8/10). Design mode + Player Preview (12 points, +/- per path, reset, unlocked lists, equip ≤2 actives, passive toggles, save build). Uses `computeUnlocks`, `reconcileBuild`, `canIncrease`.

## DS-M4 Weapons & Player Preview (`/weapons/:id?`) — spec §14
- Weapon library: all `WeaponSet` fields, 4 ability slots (assign from Mini RvR library), compatible classes, variants, compatibility matrix (weapons × classes, toggle cells).
- Player Preview: pick class, 4 of 10 base abilities, mastery allocation, mastery actives, passive toggles, two weapon sets (compatibility validated), weapon swap toggles hotbar 1-4 only (`hotbar()`), save/load builds (`PlayerBuild`).

## DS-M5 Rules & Balance Lab (`/rules`, `/balance`) — spec §15-16
- Global rules editor (`CombatRules`, provisional flag banner), class stat overrides (in Class Builder), scenario profiles (5 built-in editable + custom CRUD), balance targets CRUD (metric, scope, min/max).
- Balance Lab: pick class/build/abilities + scenario; per-ability metrics (`analyzeAbility`), passive estimates (`analyzePassive`), survivability (`survivability`), weapon auto-attack (`analyzeWeapon`), original vs modified values (`applyModifiers` with build's enabled passives), multi-ability side-by-side comparison (no mixed-unit single chart/score), warnings (`validate*`, `checkTargets`) with acknowledge/dismiss + justification (`acks` table, re-open when `inputsHash` changes).

## DS-M6 Comparisons & Versioning (`/compare`, `/versions`) — spec §17-18 — DONE
- Compare classes / versions / snapshots / builds / weapons / allocations / passive toggles / scenarios side by side by dimension (offense, survivability, healing, ally protection, CC, mobility, group support, enemy suppression, siege utility); no overall score.
- Coverage matrix: mechanics (effect types + tags) × classes, derived from actual assignments; filters base / mastery / weapon / current build.
- Snapshots (`createSnapshot`; Ctrl+Shift+S), named versions with change notes, archive, approved locking (approving a class → locked snapshot + 'approved-snapshot' backup), restore snapshot as new draft (recreate changed deps as variants), version diff (`diffContent`), experiments (duplicate class/snapshot → working class, hypothesis, compare with original, save/archive).

## DS-M7 Handoff, import/export (`/transfer`) — spec §19 — DONE
- Exports: JSON (versioned, zod-valid, JSON Schema via `jsonSchemaFor`), Markdown, CSV, PDF (jspdf + autotable), ZIP (fflate) class implementation package exactly as spec §19.4 file list, manifest with versions + hashes, generated IMPLEMENTATION_PROMPT.md (§19.5: approved vs provisional vs unresolved), targeted balance update diff between two versions (§19.6).
- Imports: research (done: `ResearchImportButton`), abilities, passives, weapons, classes, balance configs, full backups; preview new/changed/conflicts/missing deps/invalid; conflict choices skip/update/variant/compare; transactional; pre-import backup.

## DS-M8 Hardening
Backups complete (done in M0), restore/migration tests, performance measurement (import, startup, search, class edit, balance recalculation, backup, export), accessibility pass, keyboard shortcuts in every workspace, offline verification, service security tests, all-controls audit.

## DS-M9 End-to-end validation
Experimental Tank fixture (sample, removable) driving the 16-step workflow in a Playwright test; PC install + launcher test; final delivery report (§30).

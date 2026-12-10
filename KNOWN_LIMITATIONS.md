# Known limitations

## Research data (inherited from the archive; not fixed by guessing)
- Some automated archetype classifications and tags are misleading → corrected through annotations, never in the source records.
- ~377 records lack mechanic families; 17 lack tags; 12 verification conflicts; 2 unverified records.
- Source numbers are incomplete; GW2 cast times mostly unavailable; historical WvW changes are not structured current values.
- Some actives are dependent skills (chains, pets, transforms, follow-ups) → applicability annotation "Dependent active ability".
- Descriptions are mostly cleaned source tooltips; adapted Mini RvR abilities must be rewritten by the designer.
- `mechanic_families.json` stores list fields as Python-repr strings; the importer parses them.

## Application
- Default combat rules and scenario values are provisional placeholders (flagged in the UI), not approved balance values.
- Balance Lab is analytical (closed-form estimates), not a simulation; custom/free-text effects are listed but not quantified.
- Data lives in the browser profile at http://127.0.0.1:47820; a different browser/profile sees an empty workspace (recovery from backups is offered).
- Designer drafts for shared definitions live in memory for the session; closing the browser tab discards an unsaved shared draft (unshared edits autosave).
- Copy properties copies whole groups (timing, targeting, ...), not individual fields.
- Multi-record Adapt is capped at 12 source records per definition.
- The archive's "472 RoR tactics" count = 256 career tactics + 216 mastery tactics; the "passive" kind for RoR additionally includes 24 career mechanics and 22 renown abilities (518).
- Pressing Ctrl+Z within a fraction of a second of an edit can undo the previous step instead, because the newest edit is still saving (the Undo button tooltip names the step it will undo).
- The Mastery Builder's player preview is a sandbox; it is only stored when you press "Save as build" (saved builds live in Player Preview).
- Swapping mastery path order keeps builds' points per position, so a saved build's allocation follows the position, not the path.
- Changing a build's class clears its class abilities, mastery actives and weapon sets.
- Passive effects that change stats (e.g. an always-on block or armor buff) are counted in dimensions and coverage but are not folded into survivability numbers (EHP/avoidance use global rules + class overrides only).
- Snapshot comparison columns work, but snapshots can only be created once the Versions workspace exists (DS-M6 part 2).
- Rules editor fields build on the last rendered value; two edits faster than the live refresh can overwrite each other (not reachable by normal typing).
- Diminishing-return steps are stored and editable but not yet applied in CC uptime estimates (CC immunity is).
- Versions: undoing an approval status change keeps the locked snapshot (permanent record); locked snapshots are written outside the undo stack. Approving and creating the locked snapshot are two writes. An experiment's baseline snapshot is unlocked even for approved classes. Restore does not recreate global rules or balance targets.
- Exports: a locked approved snapshot treats all its frozen definitions as approved scope (unknown values still unresolved); a live export uses each definition's own status. Balance-update regression tests are generic per change; passive rule metrics are not in balance_report.csv; balance-update packages cannot be imported back.
- Imports: an imported class variant is not added to the compatibility lists of local weapon sets outside the import.

## DS-M8 (hardening)
- Accessibility: axe's `label-content-name-mismatch` (WCAG 2.5.3 label in name) is not enforced. Slots, list rows and the unknown/n-a toggles have stable descriptive accessible names ("Base slot 1: Smash", "Class Bastion") that differ from their visible text; speech-control users may need to say the accessible name. All other serious/critical axe rules pass in dark and light on the views covered by the tour; views reachable only after unusual data states (e.g. dialogs with errors) were not scanned.
- Accessibility semantics were simplified where ARIA patterns were invalid: the research table is a labelled group of rows (no grid role), editor tabs are buttons in a group, class slots are focusable groups. Screen reader testing with a real reader was not done.
- Keyboard: moving a slot by keyboard uses dnd-kit's Space/Arrow/Space pattern; there is no dedicated "move slot up/down" shortcut. The reachability audit is heuristic (cursor:pointer elements), not a proof.
- Performance numbers are from a sandbox VM with a six-ability class and the 3,280-record research set; large design workspaces and Windows hardware are unmeasured.
- A workspace stored with an older schema for which no migration is registered writes a "Before migration" backup on every start while the migration stays postponed (schema is now 2; the 1→2 migration is registered and is an identity transform).
- The service validates backup checksums and structure but not entity schemas (the browser does that before any restore); a backup with a valid checksum and invalid entities is offered but refused on restore.
- jsPDF's bundle contains a dead reference to a CDN URL (never fetched; blocked by the service CSP); documented in `tests/unit/offline.test.ts`.
- Verified on Windows (owner's PC): launcher, service on port 47820, research copy, shortcut. Not verified on Windows: Windows path handling of the backup-location checks, and the browser E2E suite.
- Sample fixture: removal is all-or-nothing and blocked while owner designs use sample content; an owner build on a sample class is treated as sample content and removed with it. Marking skips definitions shared with owner designs. The E2E test uses the in-app fill action for bulk slots instead of hand-typing every definition.

## Combat mechanics and icons (2026-12-10)
- Strength, Toughness and Willpower are stored and shown but **unsupported** in numbers: the combat rules define no conversion. Disrupt chance has no base value. Both are labelled "unsupported".
- Barrier: only potential (capacity × activations) is computed; the absorbed amount needs a damage timeline and is reported as unsupported.
- Scenario profiles have no parry or disrupt frequency, so rates for those triggers are unknown unless the passive sets its own estimated rate.
- Alternative triggers marked "overlapping" or "unknown" give an approximate (upper-bound) rate.
- Refresh or extend with an ICD shorter than the duration gives an approximate upper-bound uptime.
- Class potential has no active weapon, so weapon-wielded rules are shown as conditional there; use a saved build in Player Preview for active/inactive.
- Conditions other than weapon conditions (health threshold, buff present, ...) cannot be evaluated without a simulation and stay conditional.
- Follow-ups: the stepper is a rule explainer, not a timeline simulation; kick window, cooldown sharing and swap/interrupt behaviour are only as defined by the designer.
- Description-vs-structure discrepancy detection is a text heuristic (keywords and numbers); it can miss mismatches or flag false positives; flags can be acknowledged.
- Recipients: the group total is unknown unless the cap/count is known.
- Legacy `critical_hit` triggers (no direction) are flagged and not reinterpreted.
- Icons: 24 fixed SVGs; no custom icon upload. The other five classes' icon suggestions are provisional, like their masteries.
- The Soldier structured proposal is review material only; applying any of it is an owner decision. The review doc, delivery report and Soldier tests stay out of GitHub (owner decision 2026-12-10); they live in gitignored `docs/private/` and `tests/unit/private/` with copies in project files `design-studio/cme-icons/`.
- Open owner question (unchanged): approved-snapshot export scope.

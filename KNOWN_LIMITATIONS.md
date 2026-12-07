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
- GitHub repository could not be created from the cloud session (owner must create it).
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

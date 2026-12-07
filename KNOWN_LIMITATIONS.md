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

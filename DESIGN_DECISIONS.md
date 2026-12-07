# Approved design decisions (authoritative)

Source: owner specification of 2026-12-07 (project thread root message; condensed in DEVELOPMENT_PLAN.md). These are approved and must not be changed without owner approval.

## Mini RvR class architecture
| ID | Decision |
|---|---|
| CA-01 | Each class has exactly 10 base active class abilities. |
| CA-02 | Players select any 4 of the 10; none mandatory. |
| CA-03 | 3 mastery paths per class; points may be spread across paths. |
| CA-04 | 12 mastery points; 10 ranks max per path; each path has 2 actives + 3 passives. Unlocks: rank 2 passive/ability modifier, 4 active, 6 passive, 8 passive, 10 capstone active. Nodes unlock automatically. Up to 2 unlocked mastery actives equipped; max 5 unlocked passives. Slots may stay empty. |
| CA-05 | Ranks only unlock nodes (no per-rank stat gains). Passives may modify class/weapon abilities. New unlocks enabled by default; individually disableable without refunds; builds preserve toggles. |
| CA-06 | All 12 points available immediately. |
| CA-07 | Classes have compatible weapons (shared or exclusive). Shared weapons keep identical base abilities. Each weapon set has 4 actives; players equip 2 weapon sets. |
| CA-08 | Class permanent; weapon swap in combat (cooldown TBD); abilities/mastery actives/passive toggles changeable out of combat; weapon sets/equipment/allocation/loadouts need a safe location. (Game rules, documented in exports; the studio itself is unrestricted.) |
| CA-09 | Flexible roles; archetypes: Tank, Melee DPS, Ranged DPS, Mage DPS, Healer, Utility. |
| CA-10 | Game strategy: research → shared architecture → Tank reference class → review → basic versions of the other five → complete each → cross-class balance. Context only. |

Hotbar: 1–4 weapon abilities, 5–8 selected class abilities, 9–0 up to two mastery actives. Auto-attack, dodge, weapon swap are separate universal actions. Up to 14 distinct actives across two weapon sets, 10 visible at once.

Totals per class: 10 base actives, 6 mastery actives, 9 mastery passives, 3 paths, plus weapon sets. Bots/NPC kits are out of scope.

## Design Studio decisions
| ID | Decision | Implementation |
|---|---|---|
| DS-01 | A — Local web application | React + Vite app served by a loopback Node service at http://127.0.0.1:47820 |
| DS-02 | C — Protected research + editable annotations | Research table immutable; `annotations` table keyed by research id |
| DS-03 | C — Hybrid active ability editor | Standard properties + effect components (catalog) + custom effects |
| DS-04 | C — Hybrid passive editor | Trigger → Conditions (AND/OR) → Effects/Modifiers → Restrictions |
| DS-05 | C — Hybrid three-panel Class Builder | Library / class structure / inspector |
| DS-06 | B — Mastery editor + manual preview | Design mode + Player Preview; no automatic analysis |
| DS-07 | C — Integrated weapon builder | Reusable weapon library, compatibility matrix, two equipped sets |
| DS-08 | C — Global rules + scenario profiles | Named calculation models; class overrides; 5 built-in + custom scenarios |
| DS-09 | B — Advanced analytical balancing | Calculators with units/assumptions; targets; warnings with acknowledgement |
| DS-10 | B — Manual build comparisons | Side-by-side dimensions, coverage matrix; no overall power score |
| DS-11 | C — Hybrid versioning and experiments | Autosaved drafts, immutable snapshots, experiments, diffs, approval locking |
| DS-12 | C — Comprehensive developer handoff | JSON/Markdown/CSV/PDF/ZIP packages, generated prompts, targeted diffs |
| DS-13 | C — Professional design workspace | Dark charcoal + light theme, dense layout, shortcuts |
| DS-14 | C — Hybrid local storage + backups | IndexedDB working store + validated atomic file checkpoints via service |
| DS-15 | A — Complete implementation before owner review | Agents proceed through all phases without milestone approvals |

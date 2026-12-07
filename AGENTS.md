# AGENTS.md — operating rules for coding agents

Read this first, then `HANDOFF.md` (current state and next tasks) and `ARCHITECTURE.md`.

## Scope
- Build **Mini RvR Design Studio**: a local, offline, single-user web app for designing and balancing MMORPG classes (owner spec: project thread root message `cmsg_01YK9TZ7PdzH6RiAvgMtQ5gTHHeTwdLQ5tdXdEqx74f3GA` (read with read_messages_by_id, full_bodies); condensed requirements in `DEVELOPMENT_PLAN.md`; approved decisions: `DESIGN_DECISIONS.md`).
- It is a design laboratory, **not** a combat engine and **not** part of the Roblox game. No Roblox integration, no simulation, no automatic balancing/optimal builds/mastery analysis, no cloud, accounts or AI APIs (spec §27).
- Never finalize or approve real Mini RvR class designs. Demo content (the experimental Tank fixture) must be marked `sample: true` and be removable.
- Do not modify other repositories (`mini-rvr-roblox`, `mini-rvr-poc`).
- Never commit the research dataset (`research-data/`, any `mini-rvr-research*.zip`) or personal design files to GitHub without the owner's explicit OK.

## Approval still required (spec §26)
Changing the approved class architecture (CA-01..10), fundamentally changing the app architecture, major out-of-scope features, paid services, external data transmission, deleting owner data, publishing research/project data, modifying unrelated repos, destructive system operations.

## Engineering rules
- TypeScript strict. `npm run typecheck && npm test` must pass before every commit. E2E: `npm run test:e2e`.
- All design-data writes go through `src/db/repo.ts` (`write`, `saveEntity`, `createVariant`, `removeEntity`) so revisions, locking, undo and backup tracking work. Never write design tables directly from UI code.
- Unknown numbers are `Quantity { status: 'unknown', value: null }` — never 0. Use `QuantityInput` for editing and `fmtQ`/`qv` for display/math.
- Research records are immutable. Designer edits go to `annotations` keyed by research id.
- Relationships use stable ids, never names.
- Snapshots are immutable (DB hook enforces). Approved/implemented entities are locked (repo enforces).
- No placeholder pages, fake buttons or dead links. Only register finished workspaces in `src/workspaces/registry.tsx`.
- Balance outputs never show NaN/Infinity; every metric states unit, kind (theoretical/expected) and assumptions. Never call damage/cooldown "DPS".
- Do not read the full research JSON into model context; use scripts/samples.
- Keep docs current at checkpoints: `DEVELOPMENT_STATUS.md`, `CHANGELOG.md`, `HANDOFF.md`, `KNOWN_LIMITATIONS.md`, `TESTING.md`.
- Commits: meaningful messages; end with the attribution lines your session requires.

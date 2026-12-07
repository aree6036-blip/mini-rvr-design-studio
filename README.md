# Mini RvR Design Studio

Local Windows-friendly web application for researching, constructing, balancing, comparing and exporting MMORPG class designs for **Mini RvR** (a three-realm Roblox RvR game). It is a design laboratory, not part of the game and not a combat simulator. It runs fully offline on your PC; no accounts, cloud services or AI APIs.

## Install (Windows)
1. Install **Node.js LTS** (20.19+): `winget install OpenJS.NodeJS.LTS` or https://nodejs.org/.
2. Put this folder outside OneDrive, e.g. `C:\Users\<you>\dev\mini-rvr-design-studio`.
3. Double-click **`Setup Design Studio.cmd`**. It installs the pinned dependencies (internet needed once), builds the app, copies `mini-rvr-research.zip` from `RvR Planning` into the data folder if found, and creates a desktop shortcut.

## Launch / stop
- **`Start Design Studio.cmd`** (or the desktop shortcut): starts the local service in the background and opens http://127.0.0.1:47820/. If it is already running it just opens the browser.
- **`Stop Design Studio.cmd`**: stops the service cleanly.
- Normal use works offline.

## Update
Replace or `git pull` the code folder, then run `Setup Design Studio.cmd` again. Your data is not in the code folder and is not touched.

## Where your data lives
- Working data: the browser's IndexedDB for http://127.0.0.1:47820 (always use the launcher's address).
- Durable data folder: `%USERPROFILE%\MiniRvRDesignStudio\` → `backups\`, `research\`, `exports\`, `settings\`, `logs\`. Override with `MRVR_DATA_DIR`. Port override: `MRVR_PORT`.
- Automatic recovery backups every 15 minutes while you change things, plus daily/weekly/monthly retention; Ctrl+S writes a backup immediately.

## Recovery
If the browser data is cleared, the studio detects the empty workspace on start and offers to restore the latest backup. Otherwise open **Backup & Recovery**, preview any backup and restore it. Every restore first backs up the current workspace.

## Development
```
npm ci
npm run dev:server   # service on 127.0.0.1:47820 (data in ~/MiniRvRDesignStudio unless --data)
npm run dev          # Vite on 127.0.0.1:47821, proxies /api
npm run typecheck && npm test && npm run build && npm run test:e2e
```
See `AGENTS.md`, `ARCHITECTURE.md`, `DEVELOPMENT_PLAN.md`, `DEVELOPMENT_STATUS.md`, `TESTING.md`, `KNOWN_LIMITATIONS.md`, `HANDOFF.md`.

## Licensing note
The research dataset (RoR / Guild Wars 2 source material) is not part of this repository and must not be published without the owner's confirmation.

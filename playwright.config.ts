import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.MRVR_E2E_PORT ?? 47830);
const DATA = path.join(os.tmpdir(), `mrvr-e2e-${Date.now()}`);
process.env.MRVR_E2E_DATA = DATA;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120000,
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1920, height: 1080 }, trace: 'off' },
  webServer: {
    command: `node server/dist/main.js --port ${PORT} --data "${DATA}"`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 30000,
  },
});

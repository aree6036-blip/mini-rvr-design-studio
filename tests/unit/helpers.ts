import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { StudioDB, setDb } from '@/db/db';
import { ensureWorkspace } from '@/db/workspace';
import { clearUndo } from '@/db/repo';

export const RESEARCH_ZIP = process.env.MRVR_RESEARCH_ZIP ?? path.resolve(import.meta.dirname, '../../research-data/mini-rvr-research.zip');
export const hasResearch = existsSync(RESEARCH_ZIP);
export const researchBytes = () => new Uint8Array(readFileSync(RESEARCH_ZIP));

let n = 0;
export async function freshDb(): Promise<StudioDB> {
  const db = new StudioDB(`test-${Date.now()}-${n++}`);
  setDb(db);
  clearUndo();
  await ensureWorkspace(db);
  return db;
}

import { describe, expect, it } from 'vitest';
import { planRetention, DEFAULT_RETENTION } from '../../server/src/retention';

const now = new Date('2026-12-07T12:00:00Z');
const at = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();
const H = 3600000, D = 24 * H;

describe('backup retention policy', () => {
  it('keeps recent recovery backups, one per day/week/month, and all manual/approved', () => {
    const backups = [] as { name: string; kind: string; createdAt: string }[];
    // auto backups every 6h for 400 days
    for (let i = 0; i < 400 * 4; i++) backups.push({ name: `auto${i}`, kind: 'auto', createdAt: at(i * 6 * H) });
    backups.push({ name: 'manual-old', kind: 'manual', createdAt: at(500 * D) });
    backups.push({ name: 'approved-old', kind: 'approved-snapshot', createdAt: at(900 * D) });
    backups.push({ name: 'pre-import-old', kind: 'pre-import', createdAt: at(200 * D) });
    backups.push({ name: 'pre-import-new', kind: 'pre-import', createdAt: at(2 * D) });
    const plan = planRetention(backups, now, DEFAULT_RETENTION);
    const keep = new Set(plan.keep);
    expect(keep.has('manual-old')).toBe(true);
    expect(keep.has('approved-old')).toBe(true);
    expect(keep.has('pre-import-new')).toBe(true);
    expect(keep.has('pre-import-old')).toBe(false);
    // 48h of recovery backups at 6h interval = 9
    for (let i = 0; i <= 8; i++) expect(keep.has(`auto${i}`)).toBe(true);
    const autosKept = plan.keep.filter((n) => n.startsWith('auto')).length;
    // ~9 recent + ~12 extra daily + few weekly + monthly; bounded well below 1600
    expect(autosKept).toBeGreaterThan(20);
    expect(autosKept).toBeLessThan(45);
    // nothing older than ~12 months kept among autos
    for (const n of plan.keep.filter((x) => x.startsWith('auto'))) {
      const i = Number(n.slice(4));
      expect(i * 6 * H).toBeLessThanOrEqual(12 * 31 * D);
    }
  });
  it('never deletes the newest backup', () => {
    const plan = planRetention([{ name: 'a', kind: 'auto', createdAt: at(800 * D) }], now, { ...DEFAULT_RETENTION, dailyDays: 0, weeklyWeeks: 0, monthlyMonths: 0 });
    expect(plan.keep).toEqual(['a']);
  });
});

/**
 * Backup retention (DS-14 §21.2). Pure function: given backups and a policy, decide which
 * automatic backups to delete. Manual, approved-snapshot and pre-* safety backups follow their
 * own rules; the newest backup is never deleted.
 */
export interface RetentionPolicy {
  /** Keep every recovery (auto) backup younger than this many hours. */
  recoveryHours: number;
  dailyDays: number;
  weeklyWeeks: number;
  monthlyMonths: number;
  /** Days to keep pre-import / pre-migration / pre-restore safety backups (0 = forever). */
  safetyDays: number;
  /** Minutes between automatic recovery backups while changes occur. */
  intervalMinutes: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = {
  recoveryHours: 48,
  dailyDays: 14,
  weeklyWeeks: 8,
  monthlyMonths: 12,
  safetyDays: 90,
  intervalMinutes: 15,
};

export interface BackupInfo {
  name: string;
  kind: string;
  createdAt: string; // ISO
}

const DAY = 86400000;

function isoWeekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / DAY + 1) / 7);
  return `${y}-W${week}`;
}

export function planRetention(backups: BackupInfo[], now: Date, policy: RetentionPolicy = DEFAULT_RETENTION): { keep: string[]; remove: string[]; reasons: Record<string, string> } {
  const reasons: Record<string, string> = {};
  const keep = new Set<string>();
  const sorted = [...backups].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
  if (sorted[0]) {
    keep.add(sorted[0].name);
    reasons[sorted[0].name] = 'newest backup';
  }
  const autos: BackupInfo[] = [];
  for (const b of sorted) {
    const age = now.getTime() - Date.parse(b.createdAt);
    if (b.kind === 'manual' || b.kind === 'approved-snapshot' || b.kind === 'export') {
      keep.add(b.name);
      reasons[b.name] ??= b.kind === 'manual' ? 'manual backups are kept until deleted' : 'approved snapshots are kept indefinitely';
    } else if (b.kind.startsWith('pre-')) {
      if (policy.safetyDays === 0 || age <= policy.safetyDays * DAY) {
        keep.add(b.name);
        reasons[b.name] ??= 'safety backup within retention';
      }
    } else autos.push(b);
  }
  const daily = new Set<string>();
  const weekly = new Set<string>();
  const monthly = new Set<string>();
  for (const b of autos) {
    const d = new Date(b.createdAt);
    const age = now.getTime() - d.getTime();
    if (age <= policy.recoveryHours * 3600000) {
      keep.add(b.name);
      reasons[b.name] ??= 'recent recovery backup';
      continue;
    }
    const dayKey = b.createdAt.slice(0, 10);
    const weekKey = isoWeekKey(d);
    const monthKey = b.createdAt.slice(0, 7);
    // Newest-first iteration: the first backup seen for a period is that period's latest.
    if (age <= policy.dailyDays * DAY && !daily.has(dayKey)) {
      daily.add(dayKey);
      keep.add(b.name);
      reasons[b.name] ??= `daily (${dayKey})`;
    }
    if (age <= policy.weeklyWeeks * 7 * DAY && !weekly.has(weekKey)) {
      weekly.add(weekKey);
      keep.add(b.name);
      reasons[b.name] ??= `weekly (${weekKey})`;
    }
    if (age <= policy.monthlyMonths * 31 * DAY && !monthly.has(monthKey)) {
      monthly.add(monthKey);
      keep.add(b.name);
      reasons[b.name] ??= `monthly (${monthKey})`;
    }
  }
  const remove = backups.map((b) => b.name).filter((n) => !keep.has(n));
  return { keep: [...keep], remove, reasons };
}

export function validatePolicy(p: Partial<RetentionPolicy>): RetentionPolicy {
  const n = (v: unknown, d: number, min: number, max: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : d;
  };
  return {
    recoveryHours: n(p.recoveryHours, DEFAULT_RETENTION.recoveryHours, 1, 24 * 30),
    dailyDays: n(p.dailyDays, DEFAULT_RETENTION.dailyDays, 0, 365),
    weeklyWeeks: n(p.weeklyWeeks, DEFAULT_RETENTION.weeklyWeeks, 0, 104),
    monthlyMonths: n(p.monthlyMonths, DEFAULT_RETENTION.monthlyMonths, 0, 120),
    safetyDays: n(p.safetyDays, DEFAULT_RETENTION.safetyDays, 0, 3650),
    intervalMinutes: n(p.intervalMinutes, DEFAULT_RETENTION.intervalMinutes, 1, 24 * 60),
  };
}

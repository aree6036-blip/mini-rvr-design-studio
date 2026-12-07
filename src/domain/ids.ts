/** Stable, sortable, collision-resistant ids: `<prefix>_<time36><random>` */
export function newId(prefix: string): string {
  const t = Date.now().toString(36).padStart(9, '0');
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  const r = Array.from(bytes, (b) => (b % 36).toString(36)).join('');
  return `${prefix}_${t}${r}`;
}

export const ID_PREFIX = {
  ability: 'abl',
  passive: 'psv',
  class: 'cls',
  weapon: 'wpn',
  build: 'bld',
  snapshot: 'snp',
  experiment: 'exp',
  scenario: 'scn',
  effect: 'eff',
  rule: 'rul',
  condition: 'cnd',
  modifier: 'mod',
  path: 'mpt',
  shortlist: 'shl',
  family: 'cfm',
  target: 'tgt',
  record: 'rec',
} as const;

export const nowIso = (): string => new Date().toISOString();

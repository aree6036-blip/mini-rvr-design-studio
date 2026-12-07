import { describe, expect, it, beforeAll } from 'vitest';
import { hasResearch, researchBytes, freshDb } from './helpers';
import { parseResearchArchive, applyResearchImport, type ParsedResearch } from '@/db/research';
import { EMPTY_FILTERS, activeFilterCount, facetCounts, filterResearch, modeValues, sourceQuantities, appliedStatuses, sortResearch, type ResearchFilters } from '@/domain/researchFilter';
import { adaptResearch, annotate, buildAdaptation, createCustomFamily, createShortlist, deleteCustomFamily, deleteShortlist, tagPatch } from '@/db/annotations';
import { undo } from '@/db/repo';
import type { ResearchAnnotation, ResearchEntry } from '@/domain/types';

const F = (p: Partial<ResearchFilters>): ResearchFilters => ({ ...EMPTY_FILTERS, ...p });
const noAnn = { annotations: new Map<string, ResearchAnnotation>() };

describe.skipIf(!hasResearch)('research library filters (real archive)', () => {
  let parsed: ParsedResearch;
  let entries: ResearchEntry[];
  beforeAll(() => {
    parsed = parseResearchArchive(researchBytes(), 'mini-rvr-research.zip');
    entries = parsed.master.entries;
  });

  it('no filters returns all 3,280 records', () => {
    expect(filterResearch(entries, EMPTY_FILTERS, noAnn)).toHaveLength(3280);
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  });

  it('filters by game, kind and content type and matches archive totals', () => {
    expect(filterResearch(entries, F({ games: ['RoR'] }), noAnn)).toHaveLength(1514);
    expect(filterResearch(entries, F({ games: ['GW2'] }), noAnn)).toHaveLength(1766);
    expect(filterResearch(entries, F({ games: ['RoR'], contentTypes: ['tactic', 'mastery_tactic'] }), noAnn)).toHaveLength(472);
    expect(filterResearch(entries, F({ games: ['GW2'], contentTypes: ['trait'] }), noAnn)).toHaveLength(540);
    const gw2 = facetCounts(entries, F({ games: ['GW2'] }), noAnn, 'games');
    expect(gw2.get('RoR')).toBe(1514); // facet ignores its own selection
  });

  it('combines filters with AND across dimensions, OR within', () => {
    const tanks = filterResearch(entries, F({ primaryArchetypes: ['Tank'] }), noAnn);
    const tankOrHeal = filterResearch(entries, F({ primaryArchetypes: ['Tank', 'Healer'] }), noAnn);
    const tankRoR = filterResearch(entries, F({ primaryArchetypes: ['Tank'], games: ['RoR'] }), noAnn);
    expect(tankOrHeal.length).toBeGreaterThan(tanks.length);
    expect(tankRoR.length).toBeLessThan(tanks.length);
    expect(tankRoR.every((e) => e.source_game === 'RoR' && e.primary_archetype === 'Tank')).toBe(true);
  });

  it('maintenance filters find records lacking families/tags and conflicts', () => {
    expect(filterResearch(entries, F({ maintenance: ['conflict'] }), noAnn)).toHaveLength(12);
    const noFam = filterResearch(entries, F({ maintenance: ['no_family'] }), noAnn);
    expect(noFam.length).toBeGreaterThan(0);
    expect(noFam.every((e) => e.mechanic_families.length === 0)).toBe(true);
    const noTags = filterResearch(entries, F({ maintenance: ['no_tags'] }), noAnn);
    expect(noTags.every((e) => e.mechanic_tags.length === 0)).toBe(true);
  });

  it('uses effective (annotated) archetypes and tags', () => {
    const e = entries.find((x) => x.primary_archetype !== 'Healer')!;
    const ann: ResearchAnnotation = { id: e.id, primaryArchetype: 'Healer', secondaryArchetypes: null, addedTags: ['zz-custom'], removedTags: [], customFamilyIds: [], favorite: true, shortlistIds: ['s1'], notes: '', reviewStatus: 'reviewed', relevance: 'high', applicability: 'passive', updatedAt: '' };
    const ctx = { annotations: new Map([[e.id, ann]]) };
    const r = filterResearch(entries, F({ primaryArchetypes: ['Healer'], tags: ['zz-custom'], favoritesOnly: true, shortlistIds: ['s1'], review: ['reviewed'], applicability: ['passive'] }), ctx);
    expect(r.map((x) => x.id)).toEqual([e.id]);
  });

  it('expansion filter separates flagged records', () => {
    const flagged = filterResearch(entries, F({ expansion: 'flagged' }), noAnn);
    const core = filterResearch(entries, F({ expansion: 'core' }), noAnn);
    expect(flagged.length + core.length).toBe(3280);
    expect(flagged.every((e) => !!e.expansion_flag)).toBe(true);
  });

  it('sorts by name', () => {
    const s = sortResearch(entries.slice(0, 50), 'name', 'asc', noAnn);
    for (let i = 1; i < s.length; i++) expect(s[i - 1]!.original_name.toLowerCase() <= s[i]!.original_name.toLowerCase()).toBe(true);
  });

  it('source quantities never show unknown as zero', () => {
    let unknown = 0;
    for (const e of entries) {
      for (const r of sourceQuantities(e)) {
        if (r.value === null) {
          unknown++;
          expect(r.display).toMatch(/unknown|not applicable/);
        }
      }
    }
    expect(unknown).toBeGreaterThan(0);
    const ror = entries.find((e) => e.id === 'ror:archmage:core:active:walk-between-worlds');
    if (ror) {
      const cd = sourceQuantities(ror).find((r) => r.path === 'active.cooldown')!;
      expect(cd.value).toBe(30);
      expect(cd.display).toBe('30 s');
      const cast = sourceQuantities(ror).find((r) => r.path === 'active.cast_time')!;
      expect(cast.value).toBe(0); // a documented zero stays zero
      expect(cast.status).toBe('source_wiki');
    }
  });

  it('extracts WvW mode values with history and applied statuses', () => {
    const withHistory = entries.find((e) => modeValues(e).some((m) => m.mode === 'WvW' && m.history.length));
    expect(withHistory).toBeTruthy();
    const withBuffs = entries.find((e) => appliedStatuses(e).length > 0);
    expect(withBuffs).toBeTruthy();
  });
});

describe.skipIf(!hasResearch)('annotations, shortlists, families and adaptation', () => {
  let entries: ResearchEntry[];
  beforeAll(() => {
    entries = parseResearchArchive(researchBytes(), 'mini-rvr-research.zip').master.entries;
  });

  it('annotates without touching research, removes blank annotations, and is undoable', async () => {
    const db = await freshDb();
    await applyResearchImport(parseResearchArchive(researchBytes(), 'mini-rvr-research.zip'), db);
    const e = entries[10]!;
    const before = JSON.stringify(await db.research.get(e.id));
    await annotate([e.id], () => ({ favorite: true, notes: 'look at this' }), 'fav', { db });
    expect((await db.annotations.get(e.id))?.favorite).toBe(true);
    expect(JSON.stringify(await db.research.get(e.id))).toBe(before);
    await annotate([e.id], () => ({ favorite: false, notes: '' }), 'unfav', { db });
    expect(await db.annotations.get(e.id)).toBeUndefined();
    await undo(db);
    expect((await db.annotations.get(e.id))?.notes).toBe('look at this');
  });

  it('tag patches add custom tags and remove source tags relative to the source', () => {
    const e = entries.find((x) => x.mechanic_tags.length > 0)!;
    const a: ResearchAnnotation = { id: e.id, primaryArchetype: null, secondaryArchetypes: null, addedTags: [], removedTags: [], customFamilyIds: [], favorite: false, shortlistIds: [], notes: '', reviewStatus: 'unreviewed', relevance: 'unrated', applicability: null, updatedAt: '' };
    expect(tagPatch(e, a, e.mechanic_tags[0]!, false).removedTags).toEqual([e.mechanic_tags[0]]);
    expect(tagPatch(e, a, 'new-tag', true).addedTags).toEqual(['new-tag']);
    expect(tagPatch(e, { ...a, removedTags: [e.mechanic_tags[0]!] }, e.mechanic_tags[0]!, true).removedTags).toEqual([]);
  });

  it('shortlist and custom family deletion clean up memberships', async () => {
    const db = await freshDb();
    const s = await createShortlist('Tank ideas', '', db);
    const f = await createCustomFamily('Guard swaps', '', db);
    await annotate(['r1', 'r2'], (a) => ({ shortlistIds: [...a.shortlistIds, s.id], customFamilyIds: [f.id] }), 'add', { db });
    await annotate(['r2'], () => ({ favorite: true }), 'fav', { db });
    await deleteShortlist(s.id, db);
    expect((await db.annotations.get('r2'))?.shortlistIds).toEqual([]);
    await deleteCustomFamily(f.id, db);
    expect(await db.annotations.get('r1')).toBeUndefined();
    expect((await db.annotations.get('r2'))?.favorite).toBe(true);
    expect(await db.families.get(f.id)).toBeUndefined();
  });

  it('adapt creates an ability or passive with source refs and no source numbers', async () => {
    const db = await freshDb();
    const act = entries.find((e) => e.id === 'ror:archmage:core:active:walk-between-worlds') ?? entries.find((e) => e.kind === 'active')!;
    const pas = entries.find((e) => e.kind === 'passive')!;
    const a = await adaptResearch([act], new Map(), undefined, db);
    expect(a.kind).toBe('ability');
    expect(a.sourceResearchIds).toEqual([act.id]);
    expect(a.name).toBe(act.original_name);
    if (a.kind === 'ability') {
      expect(a.cooldown.status).toBe('unknown');
      expect(a.cooldown.value).toBeNull();
    }
    expect(a.designNotes).toContain('Source:');
    expect((await db.abilities.get(a.id))?.id).toBe(a.id);
    const p = buildAdaptation([pas], new Map());
    expect(p.kind).toBe('passive');
    const multi = buildAdaptation([act, pas], new Map(), 'ability');
    expect(multi.sourceResearchIds).toEqual([act.id, pas.id]);
  });
});

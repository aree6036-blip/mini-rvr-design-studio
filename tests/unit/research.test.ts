import { describe, expect, it, beforeAll } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { hasResearch, researchBytes, freshDb } from './helpers';
import { applyResearchImport, diffResearch, isUnsafeZipPath, parseListish, parseResearchArchive, ResearchImportError, validateResearch, type ParsedResearch } from '@/db/research';
import { write } from '@/db/repo';
import type { ResearchAnnotation } from '@/domain/types';

describe('zip safety', () => {
  it('rejects unsafe paths', () => {
    for (const p of ['../x.json', '/etc/passwd', 'C:/Windows/x', 'a/../../b', 'a\\..\\b']) expect(isUnsafeZipPath(p)).toBe(true);
    expect(isUnsafeZipPath('mini-rvr-research/data/master_research_library.json')).toBe(false);
  });
  it('ignores unsafe and executable entries and refuses archives without the master file', () => {
    const z = zipSync({ '../evil.json': strToU8('{}'), 'run.ps1': strToU8('Remove-Item'), 'x/data/other.json': strToU8('{}') });
    expect(() => parseResearchArchive(z, 'bad.zip')).toThrow(ResearchImportError);
  });
  it('rejects malformed master JSON', () => {
    const z = zipSync({ 'data/master_research_library.json': strToU8('{not json') });
    expect(() => parseResearchArchive(z, 'bad.zip')).toThrow(/not valid JSON/);
  });
  it('parses python-repr list strings', () => {
    expect(parseListish("['Tank', 'Healer']")).toEqual(['Tank', 'Healer']);
    expect(parseListish(['a'])).toEqual(['a']);
    expect(parseListish("['it\\'s']")).toEqual(["it's"]);
  });
});

describe.skipIf(!hasResearch)('research archive acceptance (24.1)', () => {
  let parsed: ParsedResearch;
  beforeAll(() => {
    parsed = parseResearchArchive(researchBytes(), 'mini-rvr-research.zip');
  });
  it('imports all 3,280 records with unique ids', () => {
    const v = validateResearch(parsed);
    expect(v.errors).toEqual([]);
    expect(v.recordCount).toBe(3280);
    expect(v.duplicateIds).toEqual([]);
    expect(v.bySource).toEqual({ GW2: 1766, RoR: 1514 });
  });
  it('imports 53 mechanic families and 138 canonical tags', () => {
    expect(parsed.families).toHaveLength(53);
    expect(parsed.tags).toHaveLength(138);
    expect(parsed.families.every((f) => Array.isArray(f.related_research_ids) && f.related_research_ids.length === f.member_count)).toBe(true);
  });
  it('archetype indexes and family members resolve to master ids; tags/families referenced by entries exist', () => {
    const v = validateResearch(parsed);
    expect(v.unresolvedArchetypeRefs).toBe(0);
    expect(v.unknownTagRefs).toBe(0);
    expect(v.unknownFamilyRefs).toBe(0);
  });
  it('source references are present and unknown values are never zero', () => {
    expect(parsed.master.entries.every((e) => e.source_urls.length > 0)).toBe(true);
    expect(validateResearch(parsed).unknownNumbersAsZero).toBe(0);
  });
  it('verification conflicts remain visible', () => {
    expect(validateResearch(parsed).conflicts).toBe(12);
  });
  it('stores records unchanged and preserves annotations across a research update', async () => {
    const db = await freshDb();
    await applyResearchImport(parsed, db);
    expect(await db.research.count()).toBe(3280);
    const sample = parsed.master.entries[123]!;
    expect(await db.research.get(sample.id)).toEqual(sample);
    const ann: ResearchAnnotation = { id: sample.id, primaryArchetype: 'Tank', secondaryArchetypes: null, addedTags: ['block'], removedTags: [], customFamilyIds: [], favorite: true, shortlistIds: [], notes: 'keep', reviewStatus: 'reviewed', relevance: 'high', applicability: 'passive', updatedAt: new Date().toISOString() };
    await write('annotate', (w) => w.put('annotations', ann), { db });
    // Simulated update: one record changed, one removed, one added
    const entries = structuredClone(parsed.master.entries);
    const removed = entries.splice(5, 1)[0]!;
    entries[0] = { ...entries[0]!, description: entries[0]!.description + ' (updated)' };
    entries.push({ ...structuredClone(entries[1]!), id: 'gw2:test:skill:new-thing' });
    const updated: ParsedResearch = { ...parsed, master: { ...parsed.master, entries }, masterText: JSON.stringify({ meta: parsed.master.meta, entries }) };
    const d = await diffResearch(updated, db);
    expect(d.added).toEqual(['gw2:test:skill:new-thing']);
    expect(d.removed).toEqual([removed.id]);
    expect(d.changed).toEqual([entries[0]!.id]);
    await applyResearchImport(updated, db);
    expect(await db.annotations.get(sample.id)).toEqual(ann);
    const retired = await db.research.get(removed.id);
    expect(retired?._retired).toBe(true);
    // original record untouched by annotation
    expect((await db.research.get(sample.id))!.primary_archetype).toBe(sample.primary_archetype);
  });
});

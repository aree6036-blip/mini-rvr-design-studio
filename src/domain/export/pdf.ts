/** PDF design review document (jspdf + autotable). Standard fonts: text is reduced to Latin-1. */
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DESIGN_STATUS_LABELS } from '../types';
import { fmtQ } from '../quantity';
import { describeEffect } from '../descriptions';
import type { DesignModel } from './model';
import { APPROVAL_LABEL } from './markdown';

/** Replace characters outside the standard PDF font range. */
export function pdfText(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[^\n\t\x20-\x7e\xa0-\xff]/g, '?');
}

export function classPdf(m: DesignModel): Uint8Array {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const c = m.input.content;
  const margin = 40;
  let y = margin;
  const W = doc.internal.pageSize.getWidth();
  const heading = (t: string, size = 14) => {
    if (y > 740) {
      doc.addPage();
      y = margin;
    }
    doc.setFont('helvetica', 'bold').setFontSize(size).text(pdfText(t), margin, y);
    y += size + 8;
  };
  const para = (t: string, size = 9) => {
    doc.setFont('helvetica', 'normal').setFontSize(size);
    const lines = doc.splitTextToSize(pdfText(t), W - margin * 2) as string[];
    for (const l of lines) {
      if (y > 790) {
        doc.addPage();
        y = margin;
      }
      doc.text(l, margin, y);
      y += size + 3;
    }
    y += 4;
  };
  const table = (head: string[], body: string[][], widths?: number[]) => {
    autoTable(doc, {
      startY: y,
      head: [head.map(pdfText)],
      body: body.map((r) => r.map(pdfText)),
      styles: { fontSize: 8, cellPadding: 3, overflow: 'linebreak' },
      headStyles: { fillColor: [40, 60, 90] },
      margin: { left: margin, right: margin },
      columnStyles: widths ? Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w }])) : undefined,
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 14;
  };

  heading(`${m.cls.name} - design review`, 20);
  para(`Source: ${m.input.source.snapshotId ? `snapshot "${m.input.source.label}"` : 'current working design'}. Content hash ${m.input.source.contentHash}. Exported ${m.input.exportedAt}. Version ${m.input.version}.`);
  para('Unknown values are shown as "unknown" and are never zero. Markers: APPROVED = approved/implemented without unknown values; PROVISIONAL = may change; UNRESOLVED = unknown values or empty slots.');

  heading('Class summary');
  table(['Field', 'Value'], [
    ['Class id', m.cls.id],
    ['Archetype', `${m.cls.archetype}${m.cls.secondaryArchetypes.length ? ` (+ ${m.cls.secondaryArchetypes.join(', ')})` : ''}`],
    ['Status', `${DESIGN_STATUS_LABELS[m.cls.status]} (revision ${m.cls.revision}) [${APPROVAL_LABEL[m.classApproval]}]`],
    ['Resource', m.cls.resourceType || 'unspecified'],
    ['Description', m.cls.description || 'unspecified'],
    ['Identity notes', m.cls.identityNotes || 'unspecified'],
    ['Combat rules', c.rules.provisional ? `revision ${c.rules.revision}, PROVISIONAL placeholders` : `revision ${c.rules.revision}`],
  ], [110, W - margin * 2 - 110]);

  const abilityRow = (id: string | null, where: string) => {
    const it = id ? m.abilities.get(id) : null;
    if (!it) return [where, id ? 'MISSING' : 'EMPTY', '', 'UNRESOLVED', 'unknown', 'unknown', '', ''];
    const a = it.entity;
    return [where, a.name, a.activation, APPROVAL_LABEL[it.approval], fmtQ(a.cooldown), fmtQ(a.castTime), `${a.targetType}, range ${fmtQ(a.range)}`, a.effects.map(describeEffect).join(' ') || 'no effects'];
  };
  heading('Abilities');
  const rows = m.baseSlots.map((s) => abilityRow(s.id, `Base ${s.slot}`));
  for (const p of m.paths) for (const n of p.nodes) if (n.slotType === 'active') rows.push(abilityRow(n.id, `${p.name} r${n.rank}`));
  table(['Slot', 'Ability', 'Activation', 'Marker', 'Cooldown', 'Cast', 'Targeting', 'Effects'], rows);

  heading('Mastery paths');
  const mrows: string[][] = [];
  for (const p of m.paths)
    for (const n of p.nodes) {
      const it = n.ability ?? n.passive;
      mrows.push([p.name, `Rank ${n.rank}`, n.slotType, it ? it.entity.name : n.missing ? 'MISSING' : 'EMPTY', it ? APPROVAL_LABEL[it.approval] : 'UNRESOLVED']);
    }
  table(['Path', 'Rank', 'Type', 'Name', 'Marker'], mrows);

  heading('Weapons');
  table(['Weapon set', 'Marker', 'Damage', 'Interval', 'Range', 'Compatible'], [...m.weapons.values()].map((w) => [w.entity.name, APPROVAL_LABEL[w.approval], fmtQ(w.entity.baseDamage), fmtQ(w.entity.attackInterval), fmtQ(w.entity.attackRange), w.entity.compatibleClassIds.includes(m.cls.id) ? 'yes' : 'no']));

  heading('Validation warnings');
  if (!m.warnings.length) para('No validation warnings.');
  else table(['Severity', 'Entity', 'Message'], m.warnings.map((w) => [w.severity, m.nameOf(w.entityId), w.message]));

  heading('Unresolved design questions');
  if (!m.unresolved.length) para('None recorded.');
  for (const u of m.unresolved) para(`- ${u}`);

  return new Uint8Array(doc.output('arraybuffer'));
}

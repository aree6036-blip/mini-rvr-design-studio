/** Save an export through the local service (exports folder) with a browser-download fallback. */
import { api, downloadBlob } from '@/services/api';
import { recordExport } from '@/db/transferImport';
import { safeName } from '@/domain/export';

export interface SavedExport {
  fileName: string;
  where: 'service' | 'download';
  path: string | null;
  note?: string;
}

const MIME: Record<string, string> = { json: 'application/json', md: 'text/markdown', csv: 'text/csv', pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain' };

export function exportFileName(base: string, ext: string): string {
  const b = safeName(base).replace(/[^A-Za-z0-9 ._()-]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 120) || 'export';
  return `${b}.${ext}`;
}

export async function saveExport(fileName: string, data: Uint8Array | string, opts: { downloadOnly?: boolean; kind: string; label: string; summary: string; counts?: Record<string, number> }): Promise<SavedExport> {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  let out: SavedExport;
  if (!opts.downloadOnly) {
    try {
      const r = await api.saveExport(fileName, data);
      out = { fileName, where: 'service', path: r.path };
    } catch (e) {
      downloadBlob(data, fileName, MIME[ext]);
      out = { fileName, where: 'download', path: null, note: `The local service could not save the file (${(e as Error).message}); it was downloaded by the browser instead.` };
    }
  } else {
    downloadBlob(data, fileName, MIME[ext]);
    out = { fileName, where: 'download', path: null };
  }
  await recordExport(opts.kind, opts.label, `${opts.summary} -> ${out.where === 'service' ? out.path : 'browser download'}`, opts.counts);
  return out;
}

export const ASSET_DIR: string;
export const OUT_FILE: string;
export const SOURCES_FILE: string;
export function parseSvg(text: string, file: string): { tag: string; attrs: Record<string, string> }[];
export function generate(root?: string): string;
export function generateSources(root?: string): string;

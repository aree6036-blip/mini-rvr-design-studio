/**
 * Keyboard shortcuts (DS-13 §20.3). One global listener; workspaces register handlers with
 * `useShortcut`. Handlers registered later (deeper/more recent) win. Shortcuts never fire while
 * typing in a text field, except Ctrl+S, Ctrl+K and Escape. Ctrl+Z / Ctrl+Shift+Z inside text
 * fields keep the browser's native text undo.
 */
import { useEffect, useRef } from 'react';

export type Combo = 'mod+s' | 'mod+z' | 'mod+shift+z' | 'mod+y' | 'mod+k' | 'mod+d' | 'mod+f' | 'mod+shift+s' | 'escape' | 'delete';

type Handler = (e: KeyboardEvent) => boolean | void; // return false to let the event continue
const stacks = new Map<Combo, { id: number; fn: Handler }[]>();
let seq = 0;

function comboOf(e: KeyboardEvent): Combo | null {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (k === 'escape') return 'escape';
  if (k === 'delete' && !mod) return 'delete';
  if (!mod || e.altKey) return null;
  if (k === 's') return e.shiftKey ? 'mod+shift+s' : 'mod+s';
  if (k === 'z') return e.shiftKey ? 'mod+shift+z' : 'mod+z';
  if (k === 'y') return 'mod+y';
  if (k === 'k') return 'mod+k';
  if (k === 'd' && !e.shiftKey) return 'mod+d';
  if (k === 'f' && !e.shiftKey) return 'mod+f';
  return null;
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

const ALWAYS = new Set<Combo>(['mod+s', 'mod+k', 'escape', 'mod+shift+s']);

export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    const c = comboOf(e);
    if (!c) return;
    if (isTyping(e) && !ALWAYS.has(c)) return;
    const st = stacks.get(c);
    if (!st?.length) {
      // Prevent the browser's "save page" dialog even if nothing handles it.
      if (c === 'mod+s' || c === 'mod+shift+s') e.preventDefault();
      return;
    }
    for (let i = st.length - 1; i >= 0; i--) {
      const r = st[i]!.fn(e);
      if (r !== false) {
        e.preventDefault();
        return;
      }
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

export function useShortcut(combo: Combo, fn: Handler, enabled = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const id = ++seq;
    const list = stacks.get(combo) ?? [];
    list.push({ id, fn: (e) => ref.current(e) });
    stacks.set(combo, list);
    return () => {
      const l = stacks.get(combo);
      if (l) stacks.set(combo, l.filter((x) => x.id !== id));
    };
  }, [combo, enabled]);
}

export const SHORTCUT_HELP: [string, string][] = [
  ['Ctrl+S', 'Save now (writes a durable backup)'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Shift+Z / Ctrl+Y', 'Redo'],
  ['Ctrl+K', 'Global search'],
  ['Ctrl+D', 'Duplicate the selected item'],
  ['Ctrl+F', 'Search the current workspace'],
  ['Ctrl+Shift+S', 'Create a snapshot of the current class'],
  ['Escape', 'Close the active dialog'],
];

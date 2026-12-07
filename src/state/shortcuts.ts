/**
 * Keyboard shortcuts (DS-13 §20.3). One global listener; workspaces register handlers with
 * `useShortcut`. Handlers registered later (deeper/more recent) win. Shortcuts never fire while
 * typing in a text field, except Ctrl+S, Ctrl+K and Escape. Ctrl+Z / Ctrl+Shift+Z inside text
 * fields keep the browser's native text undo.
 */
import { useEffect, useRef } from 'react';

export type Combo = '?' | 'mod+s' | 'mod+z' | 'mod+shift+z' | 'mod+y' | 'mod+k' | 'mod+d' | 'mod+f' | 'mod+shift+s' | 'escape' | 'delete';

type Handler = (e: KeyboardEvent) => boolean | void; // return false to let the event continue
const stacks = new Map<Combo, { id: number; fn: Handler }[]>();
let seq = 0;

function comboOf(e: KeyboardEvent): Combo | null {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (k === 'escape') return 'escape';
  if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) return '?';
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

/** "Go to" chords: press G, then one of these keys (within 1.5 s, not while typing). */
export const NAV_SHORTCUTS: { key: string; path: string; label: string }[] = [
  { key: 'd', path: '/', label: 'Dashboard' },
  { key: 'r', path: '/research', label: 'Research Library' },
  { key: 'a', path: '/abilities', label: 'Abilities' },
  { key: 'p', path: '/passives', label: 'Passives' },
  { key: 'c', path: '/classes', label: 'Class Builder' },
  { key: 'w', path: '/weapons', label: 'Weapon Sets' },
  { key: 'b', path: '/builds', label: 'Player Preview' },
  { key: 'l', path: '/balance', label: 'Balance Lab' },
  { key: 'o', path: '/compare', label: 'Compare & Coverage' },
  { key: 'v', path: '/versions', label: 'Versions & Experiments' },
  { key: 'u', path: '/rules', label: 'Combat Rules' },
  { key: 't', path: '/transfer', label: 'Import & Export' },
  { key: 'k', path: '/backup', label: 'Backup & Recovery' },
  { key: 's', path: '/settings', label: 'Settings' },
];
let navigator_: ((path: string) => void) | null = null;
export function setShortcutNavigator(fn: ((path: string) => void) | null) {
  navigator_ = fn;
}
let goPending = 0;

export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e) && !document.querySelector('[role="dialog"]')) {
      const k = e.key.toLowerCase();
      if (goPending && Date.now() - goPending < 1500) {
        goPending = 0;
        const hit = NAV_SHORTCUTS.find((n) => n.key === k);
        if (hit && navigator_) {
          e.preventDefault();
          navigator_(hit.path);
          return;
        }
      } else if (k === 'g' && !e.shiftKey) {
        goPending = Date.now();
        return;
      }
    }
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

export const SHORTCUT_GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: 'Everywhere',
    items: [
      ['?', 'Show this list of keyboard shortcuts'],
      ['Ctrl+K', 'Search designs and research'],
      ['Ctrl+S', 'Save now (writes a durable backup)'],
      ['Ctrl+Z', 'Undo'],
      ['Ctrl+Shift+Z / Ctrl+Y', 'Redo'],
      ['Ctrl+Shift+S', 'Create a snapshot of the current class'],
      ['Escape', 'Close the active dialog'],
      ['Tab / Shift+Tab', 'Move between controls (focus is always outlined)'],
    ],
  },
  {
    title: 'Go to a workspace (press G, then the letter)',
    items: NAV_SHORTCUTS.map((n) => [`G ${n.key.toUpperCase()}`, n.label] as [string, string]),
  },
  {
    title: 'Inside workspaces',
    items: [
      ['Ctrl+F', 'Research Library: focus the search box'],
      ['Arrow Up / Down, Space', 'Research table: move the selection, tick the selected row'],
      ['Ctrl+D', 'Abilities, Passives, Class Builder, Weapon Sets: duplicate the open item'],
      ['Enter on a slot', 'Class Builder: select the slot'],
      ['Delete / Backspace on a slot', 'Class Builder: clear the selected slot'],
      ['Space, then Arrow keys, then Space', 'Class Builder: pick up a slot or library item, move it over a slot and drop it (Escape cancels)'],
      ['Enter / Space on a list row', 'Versions, Scenarios and similar lists: open the row'],
    ],
  },
];
export const SHORTCUT_HELP: [string, string][] = SHORTCUT_GROUPS.flatMap((g) => g.items);

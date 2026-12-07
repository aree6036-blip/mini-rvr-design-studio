/** Ctrl+K global search across designs and research. */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, SearchBox } from '@/ui/components';
import { AbilityIcon, EntityIcon } from '@/ui/icons';
import { useAbilities, useClasses, usePassives, useWeapons } from '@/state/data';
import { useResearch } from '@/state/research';
import { hasRoute } from '../registry';

interface Hit {
  key: string;
  label: string;
  sub: string;
  icon: React.ReactNode;
  to: string;
}

export function GlobalSearch({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const abilities = useAbilities();
  const passives = usePassives();
  const classes = useClasses();
  const weapons = useWeapons();
  const research = useResearch();
  const hits = useMemo<Hit[]>(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const m = (n: string) => n.toLowerCase().includes(s);
    const out: Hit[] = [];
    for (const c of classes) if (m(c.name)) out.push({ key: c.id, label: c.name, sub: `Class · ${c.archetype}`, icon: <AbilityIcon kind="mechanic" glyph="crown" size={20} />, to: `/classes/${c.id}` });
    for (const a of abilities) if (m(a.name)) out.push({ key: a.id, label: a.name, sub: `Ability · ${a.category}`, icon: <EntityIcon entity={a} size={20} />, to: `/abilities/${a.id}` });
    for (const p of passives) if (m(p.name)) out.push({ key: p.id, label: p.name, sub: 'Passive', icon: <EntityIcon entity={p} size={20} />, to: `/passives/${p.id}` });
    for (const w of weapons) if (m(w.name)) out.push({ key: w.id, label: w.name, sub: `Weapon set · ${w.weaponCategory}`, icon: <AbilityIcon kind="weapon" glyph="swords" size={20} />, to: `/weapons/${w.id}` });
    if (research && s.length >= 2) {
      const r = research.index.search(q, { prefix: true, fuzzy: 0.1 }).slice(0, 30);
      for (const x of r) {
        const e = research.byId.get(String(x.id));
        if (e) out.push({ key: e.id, label: e.original_name, sub: `Research · ${e.source_game} ${e.profession}${e.specialization ? ` / ${e.specialization}` : ''}`, icon: <AbilityIcon kind="research" size={20} />, to: `/research?id=${encodeURIComponent(e.id)}` });
      }
    }
    return out.filter((h) => hasRoute(h.to)).slice(0, 60);
  }, [q, abilities, passives, classes, weapons, research]);
  const go = (h: Hit | undefined) => {
    if (!h) return;
    nav(h.to);
    onClose();
  };
  return (
    <Dialog title="Search" onClose={onClose}>
      <div
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            setSel((x) => Math.min(hits.length - 1, x + 1));
            e.preventDefault();
          }
          if (e.key === 'ArrowUp') {
            setSel((x) => Math.max(0, x - 1));
            e.preventDefault();
          }
          if (e.key === 'Enter') go(hits[sel]);
        }}
      >
        <SearchBox
          autoFocus
          value={q}
          onChange={(v) => {
            setQ(v);
            setSel(0);
          }}
          placeholder="Classes, abilities, passives, weapons, research…"
        />
        <div className="col" style={{ gap: 0, marginTop: 8, maxHeight: '55vh', overflow: 'auto' }} role="listbox">
          {hits.map((h, i) => (
            <div key={h.key} role="option" aria-selected={i === sel} className={`vrow ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
              {h.icon}
              <div className="col" style={{ gap: 0, minWidth: 0 }}>
                <span className="ellipsis">{h.label}</span>
                <span className="tiny muted ellipsis">{h.sub}</span>
              </div>
            </div>
          ))}
          {q && hits.length === 0 && <div className="muted small" style={{ padding: 8 }}>No matches.</div>}
        </div>
      </div>
    </Dialog>
  );
}

import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { useAbilities, useAnnotations, useBuilds, useClasses, usePassives, useResearchInfo, useSnapshots, useWeapons } from '@/state/data';
import { Empty, Panel, StatusBadge } from '@/ui/components';
import { ClassIcon } from '@/ui/EntityIconTile';
import { ResearchImportButton } from '../transfer/ResearchImport';
import { ageText, useBackupStatus } from '@/services/backup';
import { hasRoute } from '../registry';
import { ARCHETYPES } from '@/domain/types';

function Stat({ n, label, to }: { n: number; label: string; to?: string }) {
  const body = (
    <div className="stat">
      <span className="v">{n.toLocaleString()}</span>
      <span className="tiny muted">{label}</span>
    </div>
  );
  return to && hasRoute(to) ? (
    <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}>
      {body}
    </Link>
  ) : (
    body
  );
}

export default function DashboardWorkspace() {
  const info = useResearchInfo();
  const classes = useClasses().filter((c) => !c.archived);
  const abilities = useAbilities().filter((a) => !a.archived);
  const passives = usePassives().filter((p) => !p.archived);
  const weapons = useWeapons().filter((w) => !w.archived);
  const builds = useBuilds();
  const snaps = useSnapshots();
  const anns = useAnnotations();
  const bs = useBackupStatus();
  const recent = [...classes, ...abilities, ...passives, ...weapons].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 12);
  const linkFor = (e: (typeof recent)[number]) => (e.kind === 'class' ? `/classes/${e.id}` : e.kind === 'ability' ? `/abilities/${e.id}` : e.kind === 'passive' ? `/passives/${e.id}` : `/weapons/${e.id}`);
  return (
    <div className="workspace">
      <div className="page-head">
        <h1>Dashboard</h1>
        <div className="spacer" />
        <span className="muted small">Last durable backup: {ageText(bs.lastSuccessAt)}</span>
      </div>

      {info === null && (
        <div className="banner warn" style={{ marginBottom: 12 }}>
          <BookOpen size={16} />
          <span>
            No research dataset is loaded. Import <code>mini-rvr-research.zip</code> to browse the 3,280 research records.
          </span>
          <div className="spacer" />
          <ResearchImportButton primary />
        </div>
      )}

      <div className="row" style={{ marginBottom: 12 }}>
        <Stat n={info?.recordCount ?? 0} label="Research records" to="/research" />
        <Stat n={anns.length} label="Annotated records" to="/research" />
        <Stat n={classes.length} label="Classes" to="/classes" />
        <Stat n={abilities.length} label="Abilities" to="/abilities" />
        <Stat n={passives.length} label="Passives" to="/passives" />
        <Stat n={weapons.length} label="Weapon sets" to="/weapons" />
        <Stat n={builds.length} label="Player builds" to="/classes" />
        <Stat n={snaps.length} label="Snapshots" to="/versions" />
      </div>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <Panel title="Classes by archetype">
          {classes.length === 0 ? (
            <Empty title="No classes yet">Classes you create in the Class Builder appear here.</Empty>
          ) : (
            <table className="dt">
              <tbody>
                {ARCHETYPES.map((a) => {
                  const cs = classes.filter((c) => c.archetype === a);
                  return (
                    <tr key={a}>
                      <td className="nowrap">{a}</td>
                      <td>
                        {cs.length === 0 ? (
                          <span className="faint">—</span>
                        ) : (
                          cs.map((c) => (
                            <span key={c.id} className="row nowrap" style={{ display: 'inline-flex', marginRight: 10 }}>
                              <ClassIcon cls={c} size={16} decorative /> {hasRoute(`/classes/${c.id}`) ? <Link to={`/classes/${c.id}`}>{c.name}</Link> : c.name} <StatusBadge status={c.status} />
                              {c.sample && <span className="badge info">sample</span>}
                            </span>
                          ))
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Recently edited">
          {recent.length === 0 ? (
            <Empty title="Nothing edited yet" />
          ) : (
            <table className="dt">
              <tbody>
                {recent.map((e) => (
                  <tr key={e.id}>
                    <td>{hasRoute(linkFor(e)) ? <Link to={linkFor(e)}>{e.name}</Link> : e.name}</td>
                    <td className="muted">{e.kind}</td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                    <td className="faint nowrap">{ageText(e.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}

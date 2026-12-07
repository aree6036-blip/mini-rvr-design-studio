/**
 * Workspace registry. ONLY implemented workspaces are listed: the navigation is generated from
 * this list, so no placeholder pages or dead links are ever shown (DS-13 §20.4).
 * To add a workspace: create `src/workspaces/<name>/<Name>Workspace.tsx` with a default export
 * and add an entry here (paths below are the agreed route contracts).
 *
 * Route contracts (keep stable; other workspaces link to them):
 *   /                      Dashboard
 *   /research?id=<rid>     Research Library (optional record selection)
 *   /abilities/:id?        Ability Designer
 *   /passives/:id?         Passive Designer
 *   /classes/:id?          Class Builder; /classes/:id/mastery expanded mastery workspace
 *   /weapons/:id?          Weapon Designer
 *   /builds/:id?           Player Preview (saved player builds)
 *   /balance               Balance Lab
 *   /compare               Comparisons
 *   /versions              Versions and Experiments
 *   /transfer              Import and Export
 *   /rules                 Global Combat Rules (+ scenarios, balance targets)
 *   /backup                Backup and Recovery
 *   /settings              Settings
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { ArrowLeftRight, BookOpen, CircleDot, Columns3, FlaskConical, Gamepad2, History, LayoutDashboard, Shield, SlidersHorizontal, Swords, LifeBuoy, Settings, Sword, type LucideIcon } from 'lucide-react';

export interface WorkspaceDef {
  path: string;
  label: string;
  icon: LucideIcon;
  section: 'home' | 'research' | 'design' | 'analysis' | 'data';
  element: LazyExoticComponent<ComponentType> | ComponentType;
  subroutes?: string[];
  nav?: boolean;
}

export const WORKSPACES: WorkspaceDef[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, section: 'home', element: lazy(() => import('./dashboard/DashboardWorkspace')) },
  { path: '/research', label: 'Research Library', icon: BookOpen, section: 'research', element: lazy(() => import('./research/ResearchWorkspace')) },
  { path: '/abilities', label: 'Abilities', icon: Swords, section: 'design', element: lazy(() => import('./abilities/AbilitiesWorkspace')), subroutes: ['/abilities/:id'] },
  { path: '/passives', label: 'Passives', icon: CircleDot, section: 'design', element: lazy(() => import('./passives/PassivesWorkspace')), subroutes: ['/passives/:id'] },
  { path: '/classes', label: 'Class Builder', icon: Shield, section: 'design', element: lazy(() => import('./classes/ClassesWorkspace')), subroutes: ['/classes/:id', '/classes/:id/mastery'] },
  { path: '/weapons', label: 'Weapon Sets', icon: Sword, section: 'design', element: lazy(() => import('./weapons/WeaponsWorkspace')), subroutes: ['/weapons/:id'] },
  { path: '/builds', label: 'Player Preview', icon: Gamepad2, section: 'design', element: lazy(() => import('./builds/BuildsWorkspace')), subroutes: ['/builds/:id'] },
  { path: '/balance', label: 'Balance Lab', icon: FlaskConical, section: 'analysis', element: lazy(() => import('./balance/BalanceWorkspace')) },
  { path: '/compare', label: 'Compare & Coverage', icon: Columns3, section: 'analysis', element: lazy(() => import('./compare/CompareWorkspace')) },
  { path: '/versions', label: 'Versions & Experiments', icon: History, section: 'analysis', element: lazy(() => import('./versions/VersionsWorkspace')) },
  { path: '/rules', label: 'Combat Rules', icon: SlidersHorizontal, section: 'analysis', element: lazy(() => import('./rules/RulesWorkspace')) },
  { path: '/transfer', label: 'Import & Export', icon: ArrowLeftRight, section: 'data', element: lazy(() => import('./transfer/TransferWorkspace')) },
  { path: '/backup', label: 'Backup & Recovery', icon: LifeBuoy, section: 'data', element: lazy(() => import('./backup/BackupWorkspace')) },
  { path: '/settings', label: 'Settings', icon: Settings, section: 'data', element: lazy(() => import('./settings/SettingsWorkspace')) },
];

/** True if a link target (path with optional query) is served by an implemented workspace. */
export function hasRoute(to: string): boolean {
  const p = to.split('?')[0]!;
  return WORKSPACES.some((w) => {
    const pats = [w.path, ...(w.subroutes ?? [])];
    return pats.some((pat) => {
      const re = new RegExp(`^${pat.replace(/:[a-zA-Z]+\?/g, '[^/]*').replace(/\/\[\^\/\]\*$/, '(/[^/]*)?').replace(/:[a-zA-Z]+/g, '[^/]+')}$`);
      return re.test(p);
    });
  });
}

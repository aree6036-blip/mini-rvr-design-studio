import { Suspense, useEffect, useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, Redo2, Undo2, Moon, Sun, Search, Keyboard, ShieldCheck, ShieldAlert, ShieldQuestion, Gem } from 'lucide-react';
import { WORKSPACES } from './workspaces/registry';
import { ConfirmHost, ChoiceHost } from './ui/components';
import { ToastHost, toast } from './ui/toast';
import { installShortcuts, setShortcutNavigator, useShortcut } from './state/shortcuts';
import { ShortcutHelp } from './ui/ShortcutHelp';
import { onUndoChange, redo, undo, undoState } from './db/repo';
import { ageText, startAutoBackup, useBackupStatus, writeBackup } from './services/backup';
import { bootstrap, type BootResult } from './services/bootstrap';
import { usePrefs, setPrefValue } from './state/prefs';
import { GlobalSearch } from './workspaces/search/GlobalSearch';
import { RecoveryPrompt } from './workspaces/backup/RecoveryPrompt';

function UndoButtons() {
  const [s, setS] = useState(undoState());
  useEffect(() => onUndoChange(() => setS(undoState())), []);
  const doUndo = async () => {
    const l = await undo();
    if (l) toast(`Undid: ${l}`);
  };
  const doRedo = async () => {
    const l = await redo();
    if (l) toast(`Redid: ${l}`);
  };
  useShortcut('mod+z', () => void doUndo());
  useShortcut('mod+shift+z', () => void doRedo());
  useShortcut('mod+y', () => void doRedo());
  return (
    <>
      <button className="ghost icon" aria-label="Undo" title={s.undoLabel ? `Undo: ${s.undoLabel} (Ctrl+Z)` : 'Nothing to undo'} disabled={!s.canUndo} onClick={() => void doUndo()}>
        <Undo2 size={16} />
      </button>
      <button className="ghost icon" aria-label="Redo" title={s.redoLabel ? `Redo: ${s.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo'} disabled={!s.canRedo} onClick={() => void doRedo()}>
        <Redo2 size={16} />
      </button>
    </>
  );
}

function BackupIndicator() {
  const s = useBackupStatus();
  const nav = useNavigate();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const save = async () => {
    try {
      const r = await writeBackup('manual', 'Saved with Ctrl+S');
      toast(r.skipped ? 'No changes since the last backup.' : 'Durable backup written.', 'ok');
    } catch (e) {
      toast(`Backup failed: ${(e as Error).message}`, 'danger');
    }
  };
  useShortcut('mod+s', () => void save());
  let icon = <ShieldQuestion size={15} />;
  let text = 'Backup status unknown';
  let cls = '';
  if (s.serviceOnline === false) {
    icon = <ShieldAlert size={15} />;
    text = 'Backups unavailable: service offline';
    cls = 'danger';
  } else if (s.lastError && (!s.lastSuccessAt || (s.lastAttemptAt && s.lastAttemptAt > s.lastSuccessAt))) {
    icon = <ShieldAlert size={15} />;
    text = `Last backup failed · last good ${ageText(s.lastSuccessAt)}`;
    cls = 'danger';
  } else if (s.lastSuccessAt) {
    icon = <ShieldCheck size={15} />;
    text = `Backed up ${ageText(s.lastSuccessAt)}${s.pendingChanges ? ' · changes pending' : ''}`;
    cls = s.pendingChanges ? 'warn' : 'ok';
  } else if (s.serviceOnline) {
    text = 'No durable backup yet';
    cls = 'warn';
  }
  return (
    <button className={`ghost small badge ${cls}`} onClick={() => nav('/backup')} title="Open Backup and Recovery (Ctrl+S saves a backup now)">
      {icon} {s.inProgress ? 'Backing up…' : text}
    </button>
  );
}

function Shell({ boot }: { boot: BootResult }) {
  const prefs = usePrefs();
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [recovery, setRecovery] = useState(boot.recoveryAvailable);
  useShortcut('mod+k', () => setSearchOpen(true));
  useShortcut('?', () => setHelpOpen((o) => !o));
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => {
    setShortcutNavigator(nav);
    return () => setShortcutNavigator(null);
  }, [nav]);
  // Ctrl+Shift+S: the class builder and the Versions page handle it themselves; elsewhere open the create dialog in /versions.
  useShortcut('mod+shift+s', () => {
    if (loc.pathname.startsWith('/classes/') || loc.pathname.startsWith('/versions')) return false;
    nav('/versions?tab=versions&new=1');
  });
  useEffect(() => {
    for (const w of boot.warnings) toast(w, 'warn');
  }, [boot]);
  const collapsed = prefs.sidebarCollapsed;
  let lastSection = '';
  return (
    <div className="app">
      <header className="topbar">
        <button className="ghost icon" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setPrefValue('sidebarCollapsed', !collapsed)}>
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <div className="brand">
          <Gem size={16} className="sigil" /> Mini RvR Design Studio
        </div>
        <button className="ghost" style={{ minWidth: 260, justifyContent: 'flex-start', color: 'var(--text-3)' }} onClick={() => setSearchOpen(true)} aria-label="Search everything… Ctrl K">
          <Search size={14} /> Search everything… <span className="spacer" /> <kbd>Ctrl K</kbd>
        </button>
        <div className="spacer" />
        <UndoButtons />
        <BackupIndicator />
        <button className="ghost icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setHelpOpen(true)}>
          <Keyboard size={16} />
        </button>
        <button className="ghost icon" aria-label="Toggle theme" title="Toggle dark / light theme" onClick={() => setPrefValue('theme', prefs.theme === 'dark' ? 'light' : 'dark')}>
          {prefs.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>
      <nav className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Workspaces">
        {WORKSPACES.filter((w) => w.nav !== false).map((w) => {
          const sep = w.section !== lastSection && lastSection !== '';
          lastSection = w.section;
          const Icon = w.icon;
          return (
            <div key={w.path}>
              {sep && <div className="nav-sep" />}
              <NavLink to={w.path} end={w.path === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={w.label}>
                <Icon size={16} />
                <span className="nav-label">{w.label}</span>
              </NavLink>
            </div>
          );
        })}
      </nav>
      <main className="main">
        <Suspense fallback={<div className="workspace muted">Loading…</div>}>
          <Routes>
            {WORKSPACES.flatMap((w) => [<Route key={w.path} path={w.path} element={<w.element />} />, ...(w.subroutes ?? []).map((s) => <Route key={s} path={s} element={<w.element />} />)])}
            <Route path="*" element={<div className="workspace">Page not found.</div>} />
          </Routes>
        </Suspense>
      </main>
      {searchOpen && <GlobalSearch onClose={() => setSearchOpen(false)} />}
      {helpOpen && <ShortcutHelp onClose={() => setHelpOpen(false)} />}
      {recovery && <RecoveryPrompt candidate={recovery} onClose={() => setRecovery(null)} />}
      <ConfirmHost />
      <ChoiceHost />
      <ToastHost />
    </div>
  );
}

export function App() {
  const [boot, setBoot] = useState<BootResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => installShortcuts(), []);
  useEffect(() => {
    bootstrap()
      .then((b) => {
        setBoot(b);
        (window as unknown as { __mrvrBoot?: BootResult }).__mrvrBoot = b;
        startAutoBackup();
      })
      .catch((e: Error) => setErr(e.message));
  }, []);
  if (err)
    return (
      <div className="empty" style={{ height: '100vh', justifyContent: 'center' }}>
        <strong>The workspace database could not be opened.</strong>
        <div className="small">{err}</div>
        <div className="small muted">Close other Design Studio tabs and reload. Your file backups are not affected.</div>
      </div>
    );
  if (!boot)
    return (
      <div className="empty" style={{ height: '100vh', justifyContent: 'center' }}>
        <Gem size={28} />
        <strong>Opening Mini RvR Design Studio…</strong>
      </div>
    );
  return (
    <HashRouter>
      <Shell boot={boot} />
    </HashRouter>
  );
}

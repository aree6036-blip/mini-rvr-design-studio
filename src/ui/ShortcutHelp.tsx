/** Keyboard shortcut reference: dialog (press ?) and the same list in Settings. */
import { Dialog } from './components';
import { SHORTCUT_GROUPS } from '@/state/shortcuts';

export function ShortcutList() {
  return (
    <div className="col" style={{ gap: 10 }}>
      {SHORTCUT_GROUPS.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h4 style={{ marginBottom: 4 }}>{g.title}</h4>
          <table className="dt compact">
            <tbody>
              {g.items.map(([k, d]) => (
                <tr key={k}>
                  <td className="nowrap">
                    <kbd>{k}</kbd>
                  </td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className="tiny faint">Shortcuts other than Ctrl+S, Ctrl+K and Escape are ignored while typing in a text field, so text editing keeps working normally.</p>
    </div>
  );
}

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide footer={<button onClick={onClose}>Close</button>}>
      <ShortcutList />
    </Dialog>
  );
}

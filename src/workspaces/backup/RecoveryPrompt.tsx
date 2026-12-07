import { useState } from 'react';
import { Dialog } from '@/ui/components';
import { toast } from '@/ui/toast';
import { api } from '@/services/api';
import { restoreFromPayload } from './restore';

/** Shown at startup when the browser store is empty but durable backups exist. */
export function RecoveryPrompt({ candidate, onClose }: { candidate: { name: string; createdAt: string; kind: string }; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    try {
      const payload = await api.readBackup(candidate.name);
      if (await restoreFromPayload(payload, candidate.name)) {
        toast('Workspace restored from the durable backup.', 'ok');
        onClose();
      }
    } catch (e) {
      toast(`Restore failed; nothing was changed: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Restore your workspace?"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Start with an empty workspace</button>
          <button className="primary" disabled={busy} onClick={() => void restore()}>
            {busy ? 'Restoring…' : 'Restore latest backup'}
          </button>
        </>
      }
    >
      <p>The browser workspace is empty, but a durable backup exists. This usually means browser data was cleared or a different browser profile is in use.</p>
      <div className="kv">
        <span className="k">Latest backup</span>
        <span className="mono small">{candidate.name}</span>
        <span className="k">Created</span>
        <span>{new Date(candidate.createdAt).toLocaleString()}</span>
        <span className="k">Type</span>
        <span>{candidate.kind}</span>
      </div>
      <p className="small muted" style={{ marginTop: 8 }}>
        You can also pick another backup later under Backup and Recovery.
      </p>
    </Dialog>
  );
}

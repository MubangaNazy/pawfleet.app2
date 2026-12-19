import { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { unblockUser, useBlocks } from '../../lib/safety';

/** The people I blocked, each with Unblock. Shows nothing when the list is empty. */
export default function BlockedPeople() {
  const { currentUser, data, refreshData } = useApp();
  const blocks = useBlocks();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!currentUser || blocks.size === 0) return null;

  const undo = async (id: string) => {
    setBusy(id); setError('');
    const err = await unblockUser(currentUser.id, id);
    setBusy('');
    if (err) setError(err); else refreshData();
  };

  return (
    <div className="bg-white border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-border">
      <p className="px-4 py-3 text-xs font-bold text-ink-muted uppercase tracking-wide">Blocked people</p>
      {[...blocks].map(id => {
        const u = data.users.find(x => x.id === id);
        return (
          <div key={id} className="flex items-center gap-3 px-4 py-3">
            <p className="flex-1 min-w-0 text-sm font-semibold text-ink truncate">{u?.businessName || u?.name || 'Unknown person'}</p>
            <button onClick={() => undo(id)} disabled={busy === id} className="h-10 px-4 rounded-xl border border-surface-border text-xs font-bold text-primary disabled:opacity-40">
              {busy === id ? 'Unblocking…' : 'Unblock'}
            </button>
          </div>
        );
      })}
      {error && <p role="alert" className="px-4 py-3 text-sm text-danger">{error}</p>}
    </div>
  );
}

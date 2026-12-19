import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Ban, ChevronRight, Phone, Search, Shield, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SAFETY_EMAIL, SAFETY_PHONE, SAFETY_TEL, useBlocks } from '../../lib/safety';
import { useDirectInbox } from '../../lib/directMessages';
import SafetySheet, { type SafetyTarget } from './SafetySheet';
import BlockedPeople from './BlockedPeople';

/** Emergency contact, report, block and blocked list. Shared by the owner and walker Privacy & Safety screens. */
export default function SafetyCentre() {
  const { currentUser, data } = useApp();
  const navigate = useNavigate();
  const blocks = useBlocks();
  const inbox = useDirectInbox(currentUser?.id);
  const [picking, setPicking] = useState<'report' | 'block' | null>(null);
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<{ t: SafetyTarget; start: 'report' | 'block' } | null>(null);

  // People you booked or messaged come first, so you rarely need to search.
  const people = useMemo(() => {
    const known = new Set<string>(inbox.conversations.map(c => c.otherId));
    data.walks.forEach(w => {
      if (w.ownerId === currentUser?.id && w.walkerId) known.add(w.walkerId);
      if (w.walkerId === currentUser?.id && w.ownerId) known.add(w.ownerId);
    });
    const q = search.trim().toLowerCase();
    return data.users
      .filter(u => u.id !== currentUser?.id && u.role !== 'admin' && !(picking === 'block' && blocks.has(u.id)))
      .filter(u => (q ? `${u.name ?? ''} ${u.businessName ?? ''}`.toLowerCase().includes(q) : known.has(u.id)))
      .sort((a, b) => Number(known.has(b.id)) - Number(known.has(a.id)))
      .slice(0, 30);
  }, [data.users, data.walks, inbox.conversations, currentUser?.id, search, picking, blocks]);

  const open = (p: 'report' | 'block') => { setSearch(''); setPicking(p); };
  const rows = [
    { label: 'Report someone', icon: AlertTriangle, danger: true, go: () => open('report') },
    { label: 'Block someone', icon: Ban, danger: false, go: () => open('block') },
    { label: 'Privacy policy', icon: Shield, danger: false, go: () => navigate('/privacy-policy') },
  ];

  return (
    <>
      <div className="bg-white border-2 border-red-200 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center shrink-0"><Phone className="w-5 h-5 text-red-500" /></div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-ink text-sm">PawFleet safety line</p>
            <p className="text-xs text-ink-muted">{SAFETY_PHONE} · call or WhatsApp</p>
          </div>
          <a href={SAFETY_TEL} className="text-sm font-bold text-white px-4 h-11 flex items-center rounded-xl bg-red-500">Call</a>
        </div>
        <p className="text-xs text-ink-secondary leading-relaxed">In immediate danger? Call the police on <strong>991</strong> or <strong>999</strong>, or <strong>112</strong> from a mobile.</p>
      </div>

      <div className="bg-white border border-surface-border rounded-2xl overflow-hidden divide-y divide-surface-border">
        {rows.map(i => (
          <button key={i.label} onClick={i.go} className="w-full flex items-center gap-4 px-4 py-4 hover:bg-surface-hover text-left">
            <i.icon className={`w-5 h-5 shrink-0 ${i.danger ? 'text-danger' : 'text-ink-secondary'}`} />
            <span className={`flex-1 text-sm font-semibold ${i.danger ? 'text-danger' : 'text-ink'}`}>{i.label}</span>
            <ChevronRight className="w-4 h-4 text-ink-muted" />
          </button>
        ))}
      </div>

      <BlockedPeople />
      <p className="text-center text-xs text-ink-muted">You can also email {SAFETY_EMAIL}</p>

      {picking && createPortal(
        <div className="fixed inset-0 z-[2990] flex items-end justify-center bg-black/50" onClick={e => { if (e.target === e.currentTarget) setPicking(null); }}>
          <div role="dialog" aria-modal="true" aria-label={`Who do you want to ${picking}?`} className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-4 pb-8 shadow-2xl space-y-3 max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-ink">Who do you want to {picking}?</h2>
              <button onClick={() => setPicking(null)} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-full text-ink-muted"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex items-center gap-2 border border-surface-border rounded-xl px-3">
              <Search className="w-4 h-4 text-ink-muted" />
              <input value={search} onChange={e => setSearch(e.target.value)} aria-label="Search by name" placeholder="Search by name" className="flex-1 h-11 text-sm focus:outline-none bg-transparent" />
            </div>
            <div className="overflow-y-auto space-y-1">
              {people.map(u => (
                <button key={u.id} className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-surface-hover text-left"
                  onClick={() => { setTarget({ t: { type: 'person', userId: u.id, name: u.businessName || u.name }, start: picking }); setPicking(null); }}>
                  <span className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-bold shrink-0 bg-primary">
                    {u.imageUrl ? <img src={u.imageUrl} alt="" className="w-full h-full object-cover" /> : u.name?.[0]?.toUpperCase() || '?'}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-bold text-ink truncate">{u.businessName || u.name}</span>
                    <span className="block text-xs text-ink-muted capitalize">{u.role === 'shopowner' ? 'shop' : u.role}</span>
                  </span>
                </button>
              ))}
              {people.length === 0 && <p className="text-sm text-ink-muted text-center py-8">{search ? 'Nobody found with that name.' : 'Search for the person by name.'}</p>}
            </div>
          </div>
        </div>,
        document.body,
      )}
      {target && <SafetySheet target={target.t} start={target.start} onClose={() => setTarget(null)} />}
    </>
  );
}

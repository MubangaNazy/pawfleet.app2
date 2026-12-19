import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, Loader2, MoreVertical, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AI_REASONS, REPORT_REASONS, blockUser, sendReport, unblockUser, useBlocks, type ReportType } from '../../lib/safety';

export interface SafetyTarget {
  type: ReportType;
  /** The person being reported or blocked. Empty for AI answers. */
  userId?: string;
  name?: string;
  contentId?: string;
  text?: string;
}
type Step = 'menu' | 'report' | 'block' | 'done';

const WHAT: Partial<Record<ReportType, string>> = {
  direct_chat: 'this chat', walk_chat: 'this chat', post: 'this post', comment: 'this comment',
  listing: 'this listing', ai_answer: 'this AI answer',
};

/** Bottom sheet to report content or a person, and to block them. Says "done" only once it is really saved. */
export default function SafetySheet({ target, start = 'menu', onClose }: { target: SafetyTarget; start?: 'menu' | 'report' | 'block'; onClose: () => void }) {
  const { currentUser, data, sendNotification, refreshData } = useApp();
  const blocks = useBlocks();
  const [step, setStep] = useState<Step>(start);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [doneText, setDoneText] = useState({ title: '', body: '' });

  if (!currentUser) return null;
  const me = currentUser;
  const name = target.name || 'this person';
  const what = WHAT[target.type] ?? name;
  const person = data.users.find(u => u.id === target.userId);
  const canBlock = !!target.userId && target.userId !== me.id && me.role !== 'admin' && person?.role !== 'admin';
  const already = !!target.userId && blocks.has(target.userId);
  const isChat = target.type === 'direct_chat' || target.type === 'walk_chat';
  const openBooking = data.walks.some(w => ['pending', 'assigned', 'active'].includes(w.status) &&
    ((w.ownerId === me.id && w.walkerId === target.userId) || (w.walkerId === me.id && w.ownerId === target.userId)));

  const submitReport = async () => {
    if (!reason || busy) return;
    setBusy(true); setError('');
    const err = await sendReport(me.id, { type: target.type, reason, details, userId: target.userId, contentId: target.contentId, text: target.text });
    if (err) { setBusy(false); setError(err); return; }
    data.users.filter(u => u.role === 'admin').forEach(a =>
      sendNotification(a.id, 'user_report', 'New safety report 🚩', `${reason}. Open Reports to review it.`, { url: '/admin/reports' }));
    const wantBlock = alsoBlock && canBlock && !already;
    const blockErr = wantBlock ? await blockUser(me.id, target.userId!) : null;
    if (wantBlock && !blockErr) refreshData();
    setBusy(false);
    setDoneText({
      title: 'Report sent',
      body: blockErr ? `Our team has your report, but ${name} was not blocked. ${blockErr}`
        : `Our team will review it. ${target.userId ? "We don't tell them who reported them." : 'Thank you for helping us improve.'}${wantBlock ? ` ${name} is blocked.` : ''}`,
    });
    setStep('done');
  };

  const submitBlock = async () => {
    if (!target.userId || busy) return;
    setBusy(true); setError('');
    const err = already ? await unblockUser(me.id, target.userId) : await blockUser(me.id, target.userId);
    setBusy(false);
    if (err) { setError(err); return; }
    refreshData();
    setDoneText(already
      ? { title: `${name} is unblocked`, body: 'You can message and book each other again.' }
      : { title: `${name} is blocked`, body: 'You can undo this in Messages, under Find People.' });
    setStep('done');
  };

  return createPortal(
    <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-black/50" onClick={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Safety options" className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-4 shadow-2xl space-y-4 max-h-[88vh] overflow-y-auto"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <div className="w-10 h-1 rounded-full bg-surface-border mx-auto" />
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-ink">
            {step === 'report' ? `Report ${what}` : step === 'block' ? `${already ? 'Unblock' : 'Block'} ${name}?` : step === 'done' ? '' : 'Safety options'}
          </h2>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-surface-hover text-ink-muted shrink-0"><X className="w-4 h-4" /></button>
        </div>

        {step === 'menu' && (
          <div className="rounded-2xl border border-surface-border divide-y divide-surface-border overflow-hidden">
            <button onClick={() => setStep('report')} className="w-full flex items-center gap-3 px-4 py-4 text-left hover:bg-surface-hover">
              <AlertTriangle className="w-5 h-5 text-danger" /><span className="flex-1 text-sm font-semibold text-danger">Report {what}</span><ChevronRight className="w-4 h-4 text-ink-muted" />
            </button>
            {canBlock && (
              <button onClick={() => setStep('block')} className="w-full flex items-center gap-3 px-4 py-4 text-left hover:bg-surface-hover">
                <Ban className="w-5 h-5 text-ink-secondary" /><span className="flex-1 text-sm font-semibold text-ink">{already ? 'Unblock' : 'Block'} {name}</span><ChevronRight className="w-4 h-4 text-ink-muted" />
              </button>
            )}
          </div>
        )}

        {step === 'report' && (
          <>
            <p className="text-sm text-ink-muted">
              {isChat ? 'The last 20 messages in this chat are sent to our team with your report.' : 'Your report goes to the PawFleet team.'}
              {target.userId ? ` We don't tell ${name} who sent it.` : ''}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(target.type === 'ai_answer' ? AI_REASONS : REPORT_REASONS).map(r => (
                <button key={r} onClick={() => setReason(r)} aria-pressed={reason === r}
                  className={`min-h-[44px] px-2 py-2 rounded-xl text-xs font-semibold border-2 ${reason === r ? 'border-danger bg-danger/10 text-danger' : 'border-surface-border text-ink-secondary'}`}>{r}</button>
              ))}
            </div>
            <textarea rows={3} value={details} onChange={e => setDetails(e.target.value)} maxLength={2000} aria-label="What happened"
              placeholder="What happened? (optional)"
              className="w-full border border-surface-border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-primary resize-none" />
            {canBlock && !already && (
              <label className="flex items-center gap-3 text-sm text-ink">
                <input type="checkbox" checked={alsoBlock} onChange={e => setAlsoBlock(e.target.checked)} className="w-5 h-5 accent-[#2B8A50]" /> Also block {name}
              </label>
            )}
            {error && <p role="alert" className="text-sm text-danger bg-red-50 rounded-xl p-3">{error}</p>}
            <button onClick={submitReport} disabled={!reason || busy}
              className="w-full h-12 rounded-2xl font-bold text-sm text-white disabled:opacity-40 flex items-center justify-center gap-2 bg-danger">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Send report
            </button>
          </>
        )}

        {step === 'block' && (
          <>
            <p className="text-sm text-ink-secondary leading-relaxed">
              {already ? 'You will be able to message and book each other again.'
                : "You won't be able to message or book each other, and you won't see each other's posts. We don't tell them."}
            </p>
            {!already && openBooking && (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                You have an open booking with {name}. Blocking does not cancel it, and its chat stays open until it ends. Cancel the booking if you don't want it to go ahead.
              </p>
            )}
            {error && <p role="alert" className="text-sm text-danger bg-red-50 rounded-xl p-3">{error}</p>}
            <div className="flex gap-3">
              <button onClick={onClose} disabled={busy} className="flex-1 h-12 rounded-2xl border border-surface-border text-sm font-semibold text-ink-secondary">Cancel</button>
              <button onClick={submitBlock} disabled={busy} className={`flex-1 h-12 rounded-2xl font-bold text-sm text-white disabled:opacity-40 flex items-center justify-center gap-2 ${already ? 'bg-primary' : 'bg-danger'}`}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} {already ? 'Unblock' : 'Block'}
              </button>
            </div>
          </>
        )}

        {step === 'done' && (
          <div className="pb-4 text-center space-y-3" role="status">
            <CheckCircle2 className="w-12 h-12 mx-auto text-primary" />
            <p className="font-bold text-ink">{doneText.title}</p>
            <p className="text-sm text-ink-muted">{doneText.body}</p>
            <button onClick={onClose} className="w-full h-12 rounded-2xl font-bold text-sm text-white bg-primary">Done</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// The sheet opened by a three-dot button lives at the top of the app (SafetyHost), not next to the button:
// blocking someone removes their post from the screen, and the confirmation must not vanish with it.
let current: SafetyTarget | null = null;
const listeners = new Set<() => void>();
const show = (t: SafetyTarget | null) => { current = t; listeners.forEach(f => f()); };
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function SafetyHost() {
  const target = useSyncExternalStore(subscribe, () => current);
  return target ? <SafetySheet target={target} onClose={() => show(null)} /> : null;
}

/** Three-dot button that opens the sheet. */
export function SafetyButton({ target, small }: { target: SafetyTarget; small?: boolean }) {
  return (
    <button type="button" onClick={() => show(target)} aria-label={`Report or block ${target.name || 'this person'}`}
      className={`${small ? 'w-7 h-7' : 'w-9 h-9'} flex items-center justify-center rounded-full text-ink-muted hover:bg-surface-hover shrink-0`}>
      <MoreVertical className={small ? 'w-3.5 h-3.5' : 'w-5 h-5'} />
    </button>
  );
}

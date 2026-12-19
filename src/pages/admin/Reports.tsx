import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Ban, Check, Loader2, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';
import { deleteListing } from '../../lib/adoption';
import type { ReportType } from '../../lib/safety';

interface Msg { from?: string; text?: string; at?: string }
interface Report {
  id: string; reporter_id: string | null; reported_user_id: string | null; content_type: ReportType; content_id: string | null;
  reason: string; details: string | null; evidence: Msg[] | { text?: string; image?: string } | null;
  status: 'open' | 'resolved'; admin_note: string | null; resolved_at: string | null; created_at: string;
}

const LABEL: Record<ReportType, string> = {
  person: 'Person', direct_chat: 'Private chat', walk_chat: 'Booking chat', post: 'Community post',
  comment: 'Community comment', listing: 'Adoption listing', ai_answer: 'AI answer',
};
const isPhoto = (t?: string) => !!t && /^https:.*\.(jpe?g|png|webp)(\?|$)/i.test(t);

export default function AdminReports() {
  const { data, currentUser } = useApp();
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [reports, setReports] = useState<Report[]>([]);
  const [restricted, setRestricted] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = async () => {
    setLoading(true);
    const [r, x] = await Promise.all([
      supabase.from('user_reports').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('user_restrictions').select('user_id'),
    ]);
    setLoading(false);
    const err = r.error ?? x.error;
    if (err) {
      setError(err.code === '42P01' || err.code === 'PGRST205'
        ? 'The reports tables are missing. Run supabase/migrations/20261219_reports_and_blocks.sql in the Supabase SQL Editor.'
        : `Couldn't load reports: ${err.message}`);
      return;
    }
    setError('');
    setReports((r.data ?? []) as Report[]);
    setRestricted(new Set((x.data ?? []).map(u => u.user_id as string)));
  };
  useEffect(() => { load(); }, []);

  const nameOf = (id?: string | null) => {
    const u = data.users.find(x => x.id === id);
    return u ? (u.businessName || u.name) : 'Deleted account';
  };
  const run = async (id: string, fn: () => Promise<string | null>) => {
    setBusy(id); setError('');
    const err = await fn();
    setBusy('');
    if (err) setError(err);
    return !err;
  };

  const resolve = (r: Report) => {
    const note = prompt('What did you do about it? (only admins see this)');
    if (note === null) return;
    run(r.id, async () => {
      const change = { status: 'resolved' as const, admin_note: note.trim() || null, resolved_by: currentUser?.id, resolved_at: new Date().toISOString() };
      const { error: e } = await supabase.from('user_reports').update(change).eq('id', r.id);
      if (e) return e.message;
      setReports(prev => prev.map(x => (x.id === r.id ? { ...x, ...change } : x)));
      return null;
    });
  };

  const removeContent = async (r: Report) => {
    if (!r.content_id || !confirm(`Delete this ${LABEL[r.content_type].toLowerCase()} for everyone?`)) return;
    const contentId = r.content_id;
    const ok = await run(r.id, async () => {
      if (r.content_type === 'listing') return (await deleteListing(contentId)) || null;
      if (r.content_type === 'post') return (await supabase.from('community_posts').delete().eq('id', contentId)).error?.message ?? null;
      const [postId, commentId] = contentId.split(':');
      const { data: post, error: e } = await supabase.from('community_posts').select('comments').eq('id', postId).maybeSingle();
      if (e) return e.message;
      if (!post) return null; // the whole post is already gone
      const comments = ((post.comments ?? []) as { id: string }[]).filter(c => c.id !== commentId);
      return (await supabase.from('community_posts').update({ comments }).eq('id', postId)).error?.message ?? null;
    });
    if (ok) setReports(prev => prev.map(x => (x.id === r.id ? { ...x, content_id: null } : x)));
  };

  const toggleRestrict = (r: Report) => {
    const id = r.reported_user_id;
    if (!id) return;
    const on = restricted.has(id);
    if (!confirm(on ? `Let ${nameOf(id)} message, post and book again?`
      : `Restrict ${nameOf(id)}? They can't send private messages, post, comment, make bookings or take new jobs. Bookings already accepted still go ahead.`)) return;
    run(r.id, async () => {
      const { error: e } = on
        ? await supabase.from('user_restrictions').delete().eq('user_id', id)
        : await supabase.from('user_restrictions').insert({ user_id: id, reason: r.reason });
      if (e && e.code !== '23505') return e.message;
      setRestricted(prev => { const n = new Set(prev); if (on) n.delete(id); else n.add(id); return n; });
      return null;
    });
  };

  const shown = reports.filter(r => r.status === tab);
  const btn = 'h-10 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40';

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4 pb-28">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-ink">Reports</h1>
          <p className="text-sm text-ink-muted">Safety reports from users. Aim to answer within 24 hours.</p>
        </div>
        <button onClick={load} aria-label="Refresh" className="w-10 h-10 rounded-xl border border-surface-border flex items-center justify-center">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <div className="flex gap-2">
        {(['open', 'resolved'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} className={`px-4 h-10 rounded-full text-sm font-semibold ${tab === t ? 'text-white bg-primary' : 'bg-white border border-surface-border text-ink'}`}>
            {t === 'open' ? 'Open' : 'Resolved'} ({reports.filter(r => r.status === t).length})
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-danger bg-red-50 rounded-xl p-3">{error}</p>}
      {!loading && !error && shown.length === 0 && <p className="text-sm text-ink-muted py-10 text-center">{tab === 'open' ? 'No open reports.' : 'No resolved reports yet.'}</p>}

      {shown.map(r => {
        const id = r.reported_user_id;
        const user = data.users.find(u => u.id === id);
        const removable = !!r.content_id && ['post', 'comment', 'listing'].includes(r.content_type);
        const ev = r.evidence;
        return (
          <div key={r.id} className="bg-white border border-surface-border rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-danger">{r.reason}</p>
                <p className="text-sm text-ink">{id ? <>About <strong>{nameOf(id)}</strong>{user ? ` (${user.role})` : ''}</> : LABEL[r.content_type]}</p>
                <p className="text-xs text-ink-muted">{LABEL[r.content_type]} · from {nameOf(r.reporter_id)} · {format(new Date(r.created_at), 'd MMM yyyy, HH:mm')}</p>
              </div>
              {id && restricted.has(id) && <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-red-50 text-danger shrink-0">Restricted</span>}
            </div>
            {r.details && <p className="text-sm text-ink-secondary whitespace-pre-wrap break-words">{r.details}</p>}
            {Array.isArray(ev) ? (
              <div className="rounded-xl bg-surface-secondary p-3 space-y-1.5 max-h-60 overflow-y-auto">
                {ev.map((m, i) => (
                  <p key={i} className="text-xs text-ink break-words">
                    <strong>{nameOf(m.from)}:</strong> {isPhoto(m.text) ? <a href={m.text} target="_blank" rel="noopener noreferrer" className="text-primary underline">photo</a> : m.text}
                  </p>
                ))}
              </div>
            ) : ev && (ev.text || ev.image) ? (
              <div className="rounded-xl bg-surface-secondary p-3 space-y-2">
                {ev.text && <p className="text-xs text-ink whitespace-pre-wrap break-words">{ev.text}</p>}
                {isPhoto(ev.image) && <img src={ev.image} alt="Reported content" className="max-h-48 rounded-lg" />}
              </div>
            ) : null}
            {r.admin_note && <p className="text-xs text-ink-muted">Admin note: {r.admin_note}</p>}
            <div className="flex flex-wrap gap-2">
              {r.status === 'open' && (
                <button onClick={() => resolve(r)} disabled={busy === r.id} className={`${btn} text-white bg-primary`}>
                  {busy === r.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Mark resolved
                </button>
              )}
              {removable && <button onClick={() => removeContent(r)} disabled={busy === r.id} className={`${btn} text-danger border border-red-200`}><Trash2 className="w-4 h-4" /> Delete content</button>}
              {id && user && user.role !== 'admin' && (
                <button onClick={() => toggleRestrict(r)} disabled={busy === r.id} className={`${btn} text-ink border border-surface-border`}>
                  <Ban className="w-4 h-4" /> {restricted.has(id) ? 'Remove restriction' : 'Restrict account'}
                </button>
              )}
              {r.reporter_id && <Link to={`/admin/dm/${r.reporter_id}`} className={`${btn} text-ink border border-surface-border`}><MessageCircle className="w-4 h-4" /> Message reporter</Link>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

import { useState } from 'react';
import { Mic, Square, RotateCcw, X, Loader2 } from 'lucide-react';
import { useVoiceRecorder, MAX_MEMO_SECONDS, mmss } from '../../lib/voiceMemo';

/** Record a voice memo, listen back, add a title, save it to the chosen day. */
export default function VoiceMemoSheet({ dogName, dayLabel, onClose, onSave }: {
  dogName: string;
  dayLabel: string;
  onClose: () => void;
  onSave: (memo: { blob: Blob; ext: string; seconds: number; title: string }) => Promise<string | null>;
}) {
  const r = useVoiceRecorder();
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const save = async () => {
    if (!r.blob) return;
    setSaving(true); setErr('');
    const e = await onSave({ blob: r.blob, ext: r.ext, seconds: r.seconds, title: title.trim() });
    setSaving(false);
    if (e) setErr(e);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center" onClick={e => { if (e.target === e.currentTarget && r.state !== 'recording' && !saving) onClose(); }}>
      <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-4 space-y-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-lg font-extrabold text-ink">Voice memo</p>
            <p className="text-xs text-ink-muted">About {dogName} · saved to {dayLabel}</p>
          </div>
          <button type="button" onClick={onClose} disabled={r.state === 'recording' || saving} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-surface-hover disabled:opacity-40"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex flex-col items-center gap-3 py-2">
          <button type="button"
            onClick={() => (r.state === 'recording' ? r.stop() : r.state === 'idle' ? r.start() : undefined)}
            disabled={r.state === 'done'}
            aria-label={r.state === 'recording' ? 'Stop recording' : 'Start recording'}
            className="relative w-24 h-24 rounded-full flex items-center justify-center text-white shadow-lg disabled:opacity-40 active:scale-95 transition-transform"
            style={{ background: r.state === 'recording' ? '#DC2626' : 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
            {r.state === 'recording' && <span className="absolute inset-0 rounded-full animate-ping bg-red-400 opacity-40" />}
            {r.state === 'recording' ? <Square className="w-8 h-8 relative" fill="white" /> : <Mic className="w-10 h-10" />}
          </button>
          <p className="text-2xl font-extrabold tabular-nums" style={{ color: r.state === 'recording' ? '#DC2626' : '#1B4332' }}>{mmss(r.seconds)}</p>
          <p className="text-xs text-ink-muted">
            {r.state === 'idle' ? 'Tap to start recording' : r.state === 'recording' ? `Recording… tap to stop (max ${MAX_MEMO_SECONDS / 60} min)` : 'Listen back, then save'}
          </p>
          {r.error && <p className="text-xs text-red-600 text-center">{r.error}</p>}
        </div>

        {r.state === 'done' && r.url && (
          <>
            <audio src={r.url} controls className="w-full" />
            <input value={title} onChange={e => setTitle(e.target.value.slice(0, 60))} placeholder="Title (optional), e.g. Coughing after dinner"
              className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm" />
            {err && <p className="text-xs text-red-600">{err}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={r.reset} disabled={saving} className="h-12 px-4 rounded-2xl border-2 border-[#DDE9E2] text-sm font-bold flex items-center gap-1.5"><RotateCcw className="w-4 h-4" /> Redo</button>
              <button type="button" onClick={save} disabled={saving} className="flex-1 h-12 rounded-2xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: '#1B4332' }}>
                {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save memo
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

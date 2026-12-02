import { useMemo, useState } from 'react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, subMonths, isSameMonth, isToday } from 'date-fns';
import { ChevronLeft, ChevronRight, Plus, Mic, HeartPulse, CalendarDays } from 'lucide-react';
import type { JournalEntryLite } from './JournalOverview';

// The journal's own month calendar: each day shows what was logged (coloured dots) and that day's mood.
// Tapping a day selects it; everything added while a day is selected is saved on that day.

const DOT: Record<string, string> = {
  memory: '#2B8A50', note: '#6B7280', symptom: '#D97706', vet_visit: '#2563EB', medication: '#059669',
  grooming: '#0D9488', vaccination: '#DB2777', weight: '#7C3AED', voice: '#9333EA',
};
const MOOD_EMOJI: Record<string, string> = { Playful: '😄', Calm: '😌', Low: '😔', Anxious: '😟' };
const MOOD_TINT: Record<string, string> = { Playful: '#FCE7F3', Calm: '#DCFCE7', Low: '#E0E7FF', Anxious: '#FEF3C7' };
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function JournalCalendar({ entries, selected, onSelect, onAdd, onVoice, onBehaviour }: {
  entries: JournalEntryLite[];
  selected: string | null;
  onSelect: (day: string | null) => void;
  onAdd: () => void;
  onVoice: () => void;
  onBehaviour: () => void;
}) {
  const [month, setMonth] = useState(() => (selected ? new Date(`${selected}T12:00:00`) : new Date()));
  const byDay = useMemo(() => {
    const m = new Map<string, JournalEntryLite[]>();
    entries.forEach(e => { const k = dayKey(new Date(e.createdAt)); m.set(k, [...(m.get(k) ?? []), e]); });
    return m;
  }, [entries]);

  const days = eachDayOfInterval({ start: startOfMonth(month), end: endOfMonth(month) });
  const pad = startOfMonth(month).getDay();
  const todayK = dayKey(new Date());
  const sel = selected ?? todayK;
  const selEntries = byDay.get(sel) ?? [];
  const selBehaviour = selEntries.find(e => e.type === 'behaviour');
  const future = sel > todayK;

  return (
    <div className="bg-white rounded-2xl overflow-hidden shadow-[0_8px_24px_rgba(27,67,50,0.10)]">
      <div className="flex items-center justify-between px-4 py-3" style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
        <p className="text-[15px] font-extrabold flex items-center gap-2 text-white">
          <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center"><CalendarDays className="w-[18px] h-[18px]" /></span> Journal calendar
        </p>
        <div className="flex items-center gap-1 text-white">
          <button type="button" onClick={() => setMonth(m => subMonths(m, 1))} aria-label="Previous month" className="w-8 h-8 rounded-lg flex items-center justify-center bg-white/10 hover:bg-white/20"><ChevronLeft className="w-4 h-4" /></button>
          <span className="text-sm font-bold w-28 text-center">{format(month, 'MMMM yyyy')}</span>
          <button type="button" onClick={() => setMonth(m => addMonths(m, 1))} aria-label="Next month" className="w-8 h-8 rounded-lg flex items-center justify-center bg-white/10 hover:bg-white/20"><ChevronRight className="w-4 h-4" /></button>
        </div>
      </div>

      <div className="grid grid-cols-7 px-2 pt-2">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i} className="text-center text-[10px] font-bold text-ink-muted py-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-0.5 px-2 pb-3">
        {Array.from({ length: pad }).map((_, i) => <div key={`p${i}`} className="h-12" />)}
        {days.map(d => {
          const k = dayKey(d);
          const list = byDay.get(k) ?? [];
          const mood = list.find(e => e.type === 'behaviour')?.details?.mood;
          const types = [...new Set(list.filter(e => e.type !== 'behaviour').map(e => e.type))].slice(0, 3);
          const isSel = k === sel;
          return (
            <button key={k} type="button" onClick={() => onSelect(selected === k ? null : k)}
              className={`relative h-12 rounded-xl flex flex-col items-center justify-center transition-all ${isSel ? 'text-white shadow-md scale-105' : 'hover:brightness-95'} ${isToday(d) && !isSel ? 'ring-2 ring-[#52B788]' : ''} ${isSameMonth(d, month) ? '' : 'opacity-40'}`}
              style={isSel ? { background: 'linear-gradient(135deg,#1B4332,#2B8A50)' } : mood ? { background: MOOD_TINT[mood] ?? '#F0FDF4' } : list.length ? { background: '#F4F9F6' } : undefined}>
              {mood && <span className="absolute -top-0.5 -right-0.5 text-[11px] pf-card-in">{MOOD_EMOJI[mood] ?? '🐾'}</span>}
              <span className={`text-sm font-bold ${isSel ? 'text-white' : isToday(d) ? 'text-primary' : 'text-ink'}`}>{d.getDate()}</span>
              <span className="flex gap-0.5 h-1.5 mt-0.5">
                {types.map(t => <span key={t} className="w-1.5 h-1.5 rounded-full" style={{ background: isSel ? 'rgba(255,255,255,0.85)' : DOT[t] ?? '#9CA3AF' }} />)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected day */}
      <div className="px-4 py-3" style={{ background: 'linear-gradient(180deg,#F0FAF3,#FFFFFF)' }}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-extrabold" style={{ color: '#1B4332' }}>
            {sel === todayK ? 'Today' : format(new Date(`${sel}T12:00:00`), 'EEEE d MMMM')}
            <span className="font-medium text-ink-muted"> · {selEntries.length} entr{selEntries.length === 1 ? 'y' : 'ies'}</span>
          </p>
          {selected && <button type="button" onClick={() => onSelect(null)} className="text-xs font-bold text-primary">Show all</button>}
        </div>
        {selBehaviour && (
          <p className="text-xs text-ink-secondary mt-1">{MOOD_EMOJI[selBehaviour.details?.mood ?? ''] ?? '🐾'} {selBehaviour.content}</p>
        )}
        {future ? (
          <p className="text-xs text-ink-muted mt-2">You can add entries for today or earlier days.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 mt-2.5">
            <button type="button" onClick={onAdd} className="h-10 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1" style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}><Plus className="w-3.5 h-3.5" /> Entry</button>
            <button type="button" onClick={onVoice} className="h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1 text-white" style={{ background: 'linear-gradient(135deg,#7E22CE,#A855F7)' }}><Mic className="w-3.5 h-3.5" /> Voice memo</button>
            <button type="button" onClick={onBehaviour} className="h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1 text-white" style={{ background: 'linear-gradient(135deg,#DB2777,#F472B6)' }}><HeartPulse className="w-3.5 h-3.5" /> {selBehaviour ? 'Edit mood' : 'Behaviour'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

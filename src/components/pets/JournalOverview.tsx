import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { CalendarDays, HeartPulse, Syringe, BookHeart, ChevronRight, Check, CalendarCheck, Info, BarChart3, Zap, Utensils, Smile, BedDouble, Camera, Plus, X, PawPrint, AlertTriangle, Mic } from 'lucide-react';
import type { Dog, Walk } from '../../types';

// The top of "My Pets Journal": the pet's card, four quick tiles, the next vet appointment, today's
// behaviour and the latest memories. Everything comes from real data (journal entries, vet bookings,
// care reminders); nothing is made up.

export interface JournalEntryLite {
  id: string; type: string; content: string; title?: string; photoUrl?: string;
  details?: Record<string, string>; createdAt: string; dueDate?: string; audioUrl?: string;
}
export interface ReminderLite { key: string; label: string; status: 'never' | 'overdue' | 'due' | 'ok'; daysUntilDue: number | null }
export type Behaviour = { energy: string; appetite: string; mood: string; sleep: string };

const GREEN = '#1B4332';
const BEHAVIOUR_FIELDS: { key: keyof Behaviour; label: string; icon: typeof Zap; options: string[]; good: string[] }[] = [
  { key: 'energy',   label: 'Energy',   icon: Zap,       options: ['Low', 'Normal', 'High'],             good: ['Normal', 'High'] },
  { key: 'appetite', label: 'Appetite', icon: Utensils,  options: ['Poor', 'Normal', 'Hungry'],          good: ['Normal', 'Hungry'] },
  { key: 'mood',     label: 'Mood',     icon: Smile,     options: ['Low', 'Calm', 'Playful', 'Anxious'], good: ['Calm', 'Playful'] },
  { key: 'sleep',    label: 'Sleep',    icon: BedDouble, options: ['Poor', 'Okay', 'Good'],              good: ['Okay', 'Good'] },
];
/** "Good" when every answer is a good one, "Okay" with one off, "Watch" otherwise. */
export const behaviourScore = (b?: Partial<Behaviour>) => {
  if (!b) return null;
  const off = BEHAVIOUR_FIELDS.filter(f => b[f.key] && !f.good.includes(b[f.key]!)).length;
  return off === 0 ? 'Good' : off === 1 ? 'Okay' : 'Watch';
};

const ageText = (age?: number) => (age == null ? '' : age < 1 ? `${Math.max(1, Math.round(age * 12))} months old` : `${Math.round(age)} year${Math.round(age) === 1 ? '' : 's'} old`);
const dayText = (iso: string) => {
  const d = new Date(iso), t = new Date();
  const diff = Math.floor((new Date(t.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : format(d, 'd MMM');
};

export default function JournalOverview({ dog, entries, reminders, walks, onAdd, onSaveBehaviour, onSeeAll, onSeeReminders }: {
  dog: Dog;
  entries: JournalEntryLite[];
  reminders: ReminderLite[];
  walks: Walk[];
  onAdd: (type: string) => void;
  onSaveBehaviour: (b: Behaviour) => Promise<string | null>;
  onSeeAll: () => void;
  onSeeReminders: () => void;
}) {
  const navigate = useNavigate();
  const [showBehaviour, setShowBehaviour] = useState(false);

  // ── Derived, all from real data ──
  const now = Date.now();
  const vetBooking = walks
    .filter(w => /^VET BOOKING:/.test(w.notes ?? '') && (w.status === 'pending' || w.status === 'assigned') && new Date(w.scheduledDate).getTime() > now - 3600000)
    .sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime())[0];
  const vetReminder = reminders.find(r => r.key === 'vet');
  const vetDueDate = vetReminder?.daysUntilDue != null ? new Date(now + vetReminder.daysUntilDue * 86400000) : null;
  const nextVet = vetBooking ? new Date(vetBooking.scheduledDate) : vetDueDate;

  const lastBehaviour = entries.find(e => e.type === 'behaviour');
  const behaviour = lastBehaviour?.details as Partial<Behaviour> | undefined;
  const score = behaviourScore(behaviour);
  const upcomingReminders = reminders.filter(r => r.status === 'due' || r.status === 'overdue').length
    + entries.filter(e => e.dueDate && new Date(e.dueDate).getTime() > now && e.type !== 'vaccination').length;

  const recentSymptom = entries.find(e => e.type === 'symptom' && now - new Date(e.createdAt).getTime() < 7 * 86400000);
  const overdue = reminders.some(r => (r.key === 'vet' || r.key === 'vaccination') && r.status === 'overdue');
  const health = recentSymptom ? { label: 'Keep an eye on', color: '#B45309', bg: '#FEF3C7', icon: AlertTriangle }
    : overdue ? { label: 'Check-up due', color: '#B45309', bg: '#FEF3C7', icon: AlertTriangle }
    : score === 'Watch' ? { label: 'Not quite themselves', color: '#B45309', bg: '#FEF3C7', icon: AlertTriangle }
    : { label: 'Healthy', color: '#166534', bg: '#DCFCE7', icon: Check };

  const memories = entries.filter(e => e.type !== 'behaviour' && e.type !== 'weight').slice(0, 2);
  const tagline = dog.notes?.split('\n')[0]?.slice(0, 60);
  const vetLines = (vetBooking?.notes ?? '').split('\n');
  const vetService = vetLines[0]?.replace('VET BOOKING: ', '') || 'Vet appointment';
  const vetClinic = vetLines.find(l => l.startsWith('📍 Clinic:'))?.replace('📍 Clinic: ', '');

  const tile = 'bg-white rounded-2xl p-3.5 flex items-center gap-3 text-left border border-[#E3EEE7] shadow-[0_2px_10px_rgba(27,67,50,0.05)] active:scale-[0.98] transition-transform';

  return (
    <div className="space-y-3.5">
      {/* Pet card */}
      <div className="relative bg-white rounded-[28px] p-4 flex items-center gap-4 border border-[#E3EEE7] shadow-[0_6px_24px_rgba(27,67,50,0.08)] pf-card-in">
        <div className="relative shrink-0">
          <div className="w-[104px] h-[104px] rounded-full overflow-hidden bg-[#EBF5EF] flex items-center justify-center ring-4 ring-white shadow-md">
            {dog.imageUrl ? <img src={dog.imageUrl} alt={dog.name} className="w-full h-full object-cover" /> : <PawPrint className="w-10 h-10 text-primary/40" />}
          </div>
          <span className="absolute bottom-1 right-1 w-7 h-7 rounded-full flex items-center justify-center border-2 border-white" style={{ background: health.label === 'Healthy' ? '#2B8A50' : '#D97706' }}>
            <health.icon className="w-3.5 h-3.5 text-white" strokeWidth={3} />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[26px] font-extrabold leading-tight flex items-center gap-1.5 truncate" style={{ color: '#13301F' }}>{dog.name} <PawPrint className="w-5 h-5 text-ink/70 shrink-0" /></p>
          <p className="text-sm text-ink-secondary truncate">{[dog.breed, ageText(dog.age)].filter(Boolean).join(' • ') || 'Add breed and age in My Pets'}</p>
          {tagline && <p className="text-[15px] italic text-ink mt-1 truncate" style={{ fontFamily: "'Source Serif 4', Georgia, serif" }}>{tagline} ❤️</p>}
          <span className="inline-flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full text-sm font-bold" style={{ background: health.bg, color: health.color }}>
            <health.icon className="w-3.5 h-3.5" strokeWidth={3} /> {health.label}
          </span>
        </div>
      </div>

      {/* Four tiles */}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className={tile} onClick={() => navigate(`/owner/vet-booking?dog=${dog.id}`)}>
          <CalendarDays className="w-9 h-9 shrink-0" style={{ color: GREEN }} strokeWidth={1.6} />
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold text-ink leading-tight">{nextVet ? format(nextVet, 'd MMM') : 'Book'}</span><span className="block text-xs text-ink-muted">{vetBooking ? 'Next vet visit' : nextVet ? 'Vet check due' : 'No vet visit yet'}</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} onClick={() => setShowBehaviour(true)}>
          <HeartPulse className="w-9 h-9 shrink-0" style={{ color: GREEN }} strokeWidth={1.6} />
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold text-ink leading-tight">{score ?? 'Log'}</span><span className="block text-xs text-ink-muted">Recent behaviour</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} onClick={onSeeReminders}>
          <Syringe className="w-9 h-9 shrink-0" style={{ color: GREEN }} strokeWidth={1.6} />
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold text-ink leading-tight">{upcomingReminders}</span><span className="block text-xs text-ink-muted">Upcoming reminders</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} onClick={onSeeAll}>
          <BookHeart className="w-9 h-9 shrink-0" style={{ color: GREEN }} strokeWidth={1.6} />
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold text-ink leading-tight">{entries.length}</span><span className="block text-xs text-ink-muted">Journal entries</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
      </div>

      {/* Upcoming vet appointment */}
      <div className="bg-white rounded-2xl overflow-hidden border border-[#E3EEE7]">
        <div className="flex items-center gap-2.5 px-4 py-3 bg-[#EBF5EF]">
          <CalendarCheck className="w-5 h-5" style={{ color: GREEN }} />
          <p className="text-[15px] font-extrabold" style={{ color: GREEN }}>Upcoming vet appointment</p>
        </div>
        {vetBooking ? (
          <div className="px-4 py-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-extrabold text-ink truncate">{vetService}</p>
                <p className="text-sm text-ink-secondary">{format(new Date(vetBooking.scheduledDate), 'd MMMM • h:mm a')}{vetClinic ? ` • ${vetClinic}` : ''}</p>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold shrink-0" style={{ background: '#DCFCE7', color: '#166534' }}>{vetBooking.status === 'assigned' ? 'Confirmed' : 'Upcoming'}</span>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-ink-muted border-t border-[#E3EEE7] mt-3 pt-2.5"><Info className="w-3.5 h-3.5 shrink-0" /> Don't forget! Bring any questions about {dog.name}'s health.</p>
          </div>
        ) : (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <p className="text-sm text-ink-secondary">{vetDueDate ? `Next check-up due around ${format(vetDueDate, 'd MMMM')}.` : `No vet visit booked for ${dog.name}.`}</p>
            <button type="button" onClick={() => navigate(`/owner/vet-booking?dog=${dog.id}${vetDueDate && vetDueDate.getTime() > now ? `&date=${format(vetDueDate, 'yyyy-MM-dd')}` : ''}`)}
              className="px-3.5 h-9 rounded-xl text-xs font-bold text-white shrink-0" style={{ background: GREEN }}>Book</button>
          </div>
        )}
      </div>

      {/* Daily behaviour */}
      <div className="bg-white rounded-2xl p-4 border border-[#E3EEE7]">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[15px] font-extrabold flex items-center gap-2" style={{ color: GREEN }}><BarChart3 className="w-5 h-5" /> {dog.name}'s daily behaviour</p>
          <button type="button" onClick={() => setShowBehaviour(true)} className="text-xs font-bold text-primary">{lastBehaviour && dayText(lastBehaviour.createdAt) === 'Today' ? 'Update' : 'Log today'}</button>
        </div>
        <div className="grid grid-cols-4 divide-x divide-[#E3EEE7]">
          {BEHAVIOUR_FIELDS.map(f => (
            <button key={f.key} type="button" onClick={() => setShowBehaviour(true)} className="flex flex-col items-center gap-1 px-1">
              <f.icon className="w-6 h-6" style={{ color: GREEN }} />
              <span className="text-[11px] text-primary">{f.label}</span>
              <span className="text-sm font-bold text-ink">{behaviour?.[f.key] ?? '—'}</span>
            </button>
          ))}
        </div>
        {lastBehaviour && <p className="text-[10px] text-ink-muted text-center mt-2">Last logged {dayText(lastBehaviour.createdAt).toLowerCase()}</p>}
      </div>

      {/* Recent journal entries */}
      <div className="bg-white rounded-2xl p-4 border border-[#E3EEE7]">
        <div className="flex items-center justify-between mb-2">
          <p className="text-lg font-extrabold" style={{ color: GREEN }}>Recent journal entries</p>
          {entries.length > 0 && <button type="button" onClick={onSeeAll} className="text-sm font-bold text-primary">See all →</button>}
        </div>
        {memories.length === 0 ? (
          <p className="text-sm text-ink-muted py-2">No entries yet. Add a memory, a vet visit or a note below.</p>
        ) : (
          <div className="divide-y divide-[#E3EEE7]">
            {memories.map(m => (
              <button key={m.id} type="button" onClick={onSeeAll} className="w-full flex items-center gap-3 py-2.5 text-left">
                <div className="w-[92px] h-[64px] rounded-xl overflow-hidden bg-[#EBF5EF] shrink-0 flex items-center justify-center">
                  {m.type === 'voice' ? <Mic className="w-7 h-7 text-purple-600" />
                    : m.photoUrl ? <img src={m.photoUrl} alt="" className="w-full h-full object-cover" />
                    : dog.imageUrl ? <img src={dog.imageUrl} alt="" className="w-full h-full object-cover opacity-80" /> : <PawPrint className="w-6 h-6 text-primary/40" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-extrabold text-ink truncate">{m.title || (m.type === 'voice' ? 'Voice memo' : m.content.split('\n')[0].slice(0, 40))}</p>
                  <p className="text-xs text-ink-muted">{dayText(m.createdAt)} • {TYPE_NAME[m.type] ?? 'Note'}</p>
                  {m.title && <p className="text-sm text-ink-secondary truncate">{m.content}</p>}
                </div>
                <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Create a new memory */}
      <div className="rounded-2xl p-4 flex items-center gap-3 border border-[#D5E8DC]" style={{ background: 'linear-gradient(135deg,#EBF5EF,#F4F9F6)' }}>
        <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shrink-0"><Camera className="w-6 h-6" style={{ color: GREEN }} /></div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-extrabold" style={{ color: GREEN }}>Create a new memory ❤️</p>
          <p className="text-[11px] text-ink-muted leading-snug">Capture {dog.name}'s daily moments, behaviour and health updates.</p>
        </div>
        <button type="button" onClick={() => onAdd('memory')} className="px-4 h-11 rounded-full text-sm font-bold text-white flex items-center gap-1 shrink-0" style={{ background: GREEN }}>
          <Plus className="w-4 h-4" /> Add entry
        </button>
      </div>

      {showBehaviour && (
        <BehaviourSheet dogName={dog.name} initial={dayText(lastBehaviour?.createdAt ?? '1970-01-01') === 'Today' ? behaviour : undefined}
          onClose={() => setShowBehaviour(false)}
          onSave={async b => { const e = await onSaveBehaviour(b); if (!e) setShowBehaviour(false); return e; }} />
      )}
    </div>
  );
}

const TYPE_NAME: Record<string, string> = {
  memory: 'Memory', note: 'Note', symptom: 'Symptom', vet_visit: 'Vet visit', medication: 'Medication',
  grooming: 'Wash / groom', vaccination: 'Vaccination', weight: 'Weight', behaviour: 'Behaviour', voice: 'Voice memo',
};

export function BehaviourSheet({ dogName, initial, onClose, onSave, dayLabel = 'today' }: {
  dogName: string; initial?: Partial<Behaviour>; onClose: () => void; onSave: (b: Behaviour) => Promise<string | null>; dayLabel?: string;
}) {
  const [b, setB] = useState<Partial<Behaviour>>(initial ?? {});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const complete = BEHAVIOUR_FIELDS.every(f => b[f.key]);
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-4 space-y-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
        <div className="flex items-center justify-between">
          <p className="text-lg font-extrabold text-ink">How {dayLabel === 'today' ? 'is' : 'was'} {dogName} {dayLabel}?</p>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-surface-hover"><X className="w-4 h-4" /></button>
        </div>
        {BEHAVIOUR_FIELDS.map(f => (
          <div key={f.key}>
            <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-1.5 flex items-center gap-1.5"><f.icon className="w-3.5 h-3.5" /> {f.label}</p>
            <div className="flex gap-2">
              {f.options.map(o => (
                <button key={o} type="button" onClick={() => setB(prev => ({ ...prev, [f.key]: o }))}
                  className={`flex-1 h-10 rounded-xl text-sm font-bold border-2 ${b[f.key] === o ? 'text-white border-transparent' : 'bg-white text-ink border-[#DDE9E2]'}`}
                  style={b[f.key] === o ? { background: GREEN } : undefined}>{o}</button>
              ))}
            </div>
          </div>
        ))}
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button type="button" disabled={!complete || saving}
          onClick={async () => { setSaving(true); setErr(''); const e = await onSave(b as Behaviour); setSaving(false); if (e) setErr(e); }}
          className="w-full h-12 rounded-2xl text-white font-bold text-sm disabled:opacity-50" style={{ background: GREEN }}>
          {saving ? 'Saving…' : initial && Object.keys(initial).length ? 'Update check-in' : 'Save check-in'}
        </button>
      </div>
    </div>
  );
}

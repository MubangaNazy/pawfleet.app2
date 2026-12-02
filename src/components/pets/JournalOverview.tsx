import { useState, type ReactNode } from 'react';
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
const BEHAVIOUR_FIELDS: { key: keyof Behaviour; label: string; icon: typeof Zap; options: string[]; good: string[]; color: string; bg: string }[] = [
  { key: 'energy',   label: 'Energy',   icon: Zap,       options: ['Low', 'Normal', 'High'],             good: ['Normal', 'High'], color: '#D97706', bg: '#FEF3C7' },
  { key: 'appetite', label: 'Appetite', icon: Utensils,  options: ['Poor', 'Normal', 'Hungry'],          good: ['Normal', 'Hungry'], color: '#EA580C', bg: '#FFEDD5' },
  { key: 'mood',     label: 'Mood',     icon: Smile,     options: ['Low', 'Calm', 'Playful', 'Anxious'], good: ['Calm', 'Playful'], color: '#DB2777', bg: '#FCE7F3' },
  { key: 'sleep',    label: 'Sleep',    icon: BedDouble, options: ['Poor', 'Okay', 'Good'],              good: ['Okay', 'Good'], color: '#4F46E5', bg: '#E0E7FF' },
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

export default function JournalOverview({ dog, entries, reminders, walks, onAdd, onSaveBehaviour, onSeeAll, onSeeReminders, afterPetCard }: {
  dog: Dog;
  entries: JournalEntryLite[];
  reminders: ReminderLite[];
  walks: Walk[];
  onAdd: (type: string) => void;
  onSaveBehaviour: (b: Behaviour) => Promise<string | null>;
  onSeeAll: () => void;
  onSeeReminders: () => void;
  /** Shown right under the pet card (the AI assistant), so it is visible without scrolling. */
  afterPetCard?: ReactNode;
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

  const tile = 'rounded-2xl p-3 flex items-center gap-2.5 text-left border border-white shadow-[0_4px_14px_rgba(27,67,50,0.08)] active:scale-[0.98] transition-transform';
  const chip = (bg: string) => ({ background: bg });

  return (
    <div className="space-y-3.5">
      {/* Pet card */}
      <div className="relative overflow-hidden rounded-[28px] p-4 flex items-center gap-4 border border-white shadow-[0_10px_30px_rgba(27,67,50,0.12)] pf-card-in"
        style={{ background: 'linear-gradient(135deg, #FFFFFF 0%, #F0FAF3 55%, #DDF3E5 100%)' }}>
        <PawPrint className="absolute -right-4 -bottom-5 w-28 h-28 rotate-[-18deg] pointer-events-none" style={{ color: '#2B8A50', opacity: 0.08 }} />
        <PawPrint className="absolute right-16 -top-3 w-12 h-12 rotate-12 pointer-events-none" style={{ color: '#2B8A50', opacity: 0.07 }} />
        <div className="relative shrink-0">
          <div className="w-[104px] h-[104px] rounded-full overflow-hidden bg-[#EBF5EF] flex items-center justify-center ring-4 ring-white shadow-lg" style={{ boxShadow: '0 0 0 4px #fff, 0 0 0 7px #BBE5CB, 0 10px 24px rgba(27,67,50,0.25)' }}>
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

      {afterPetCard}

      {/* Four tiles */}
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className={tile} style={{ background: 'linear-gradient(135deg,#EFF6FF,#FFFFFF)' }} onClick={() => navigate(`/owner/vet-booking?dog=${dog.id}`)}>
          <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={chip('#DBEAFE')}><CalendarDays className="w-6 h-6" style={{ color: '#2563EB' }} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold leading-tight" style={{ color: '#1E3A8A' }}>{nextVet ? format(nextVet, 'd MMM') : 'Book'}</span><span className="block text-xs text-ink-muted">{vetBooking ? 'Next vet visit' : nextVet ? 'Vet check due' : 'No vet visit yet'}</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} style={{ background: 'linear-gradient(135deg,#FDF2F8,#FFFFFF)' }} onClick={() => setShowBehaviour(true)}>
          <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={chip('#FCE7F3')}><HeartPulse className="w-6 h-6" style={{ color: '#DB2777' }} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold leading-tight" style={{ color: '#9D174D' }}>{score ?? 'Log'}</span><span className="block text-xs text-ink-muted">Recent behaviour</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} style={{ background: 'linear-gradient(135deg,#FFFBEB,#FFFFFF)' }} onClick={onSeeReminders}>
          <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={chip('#FEF3C7')}><Syringe className="w-6 h-6" style={{ color: '#D97706' }} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold leading-tight" style={{ color: '#92400E' }}>{upcomingReminders}</span><span className="block text-xs text-ink-muted">Upcoming reminders</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
        <button type="button" className={tile} style={{ background: 'linear-gradient(135deg,#ECFDF5,#FFFFFF)' }} onClick={onSeeAll}>
          <span className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={chip('#D1FAE5')}><BookHeart className="w-6 h-6" style={{ color: '#059669' }} /></span>
          <span className="min-w-0 flex-1"><span className="block text-lg font-extrabold leading-tight" style={{ color: '#065F46' }}>{entries.length}</span><span className="block text-xs text-ink-muted">Journal entries</span></span>
          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
        </button>
      </div>

      {/* Upcoming vet appointment */}
      <div className="bg-white rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(27,67,50,0.10)]">
        <div className="flex items-center gap-2.5 px-4 py-3" style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
          <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center"><CalendarCheck className="w-[18px] h-[18px] text-white" /></span>
          <p className="text-[15px] font-extrabold text-white">Upcoming vet appointment</p>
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
      <div className="bg-white rounded-2xl p-4 shadow-[0_6px_20px_rgba(27,67,50,0.08)]">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[15px] font-extrabold flex items-center gap-2" style={{ color: GREEN }}><span className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: '#EBF5EF' }}><BarChart3 className="w-[18px] h-[18px]" /></span> {dog.name}'s daily behaviour</p>
          <button type="button" onClick={() => setShowBehaviour(true)} className="text-xs font-bold text-primary">{lastBehaviour && dayText(lastBehaviour.createdAt) === 'Today' ? 'Update' : 'Log today'}</button>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {BEHAVIOUR_FIELDS.map(f => (
            <button key={f.key} type="button" onClick={() => setShowBehaviour(true)}
              className="flex flex-col items-center gap-1 py-2.5 rounded-2xl active:scale-95 transition-transform" style={{ background: f.bg }}>
              <span className="w-9 h-9 rounded-full bg-white flex items-center justify-center shadow-sm"><f.icon className="w-5 h-5" style={{ color: f.color }} /></span>
              <span className="text-[10px] font-semibold" style={{ color: f.color }}>{f.label}</span>
              <span className="text-[13px] font-extrabold text-ink">{behaviour?.[f.key] ?? '—'}</span>
            </button>
          ))}
        </div>
        {lastBehaviour && <p className="text-[10px] text-ink-muted text-center mt-2">Last logged {dayText(lastBehaviour.createdAt).toLowerCase()}</p>}
      </div>

      {/* Recent journal entries */}
      <div className="bg-white rounded-2xl p-4 shadow-[0_6px_20px_rgba(27,67,50,0.08)]">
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
                  <p className="text-xs text-ink-muted flex items-center gap-1.5">{dayText(m.createdAt)} <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold" style={{ background: (TYPE_TINT[m.type] ?? TYPE_TINT.note).bg, color: (TYPE_TINT[m.type] ?? TYPE_TINT.note).color }}>{TYPE_NAME[m.type] ?? 'Note'}</span></p>
                  {m.title && <p className="text-sm text-ink-secondary truncate">{m.content}</p>}
                </div>
                <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Create a new memory */}
      <div className="relative overflow-hidden rounded-2xl p-4 flex items-center gap-3 shadow-[0_10px_26px_rgba(27,67,50,0.30)]" style={{ background: 'linear-gradient(135deg,#0E2A1C,#1B4332 55%,#2B8A50)' }}>
        <PawPrint className="absolute -right-3 -top-4 w-20 h-20 rotate-12 pointer-events-none text-white" style={{ opacity: 0.07 }} />
        <div className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center shrink-0"><Camera className="w-6 h-6 text-white" /></div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-extrabold text-white">Create a new memory ❤️</p>
          <p className="text-[11px] text-white/70 leading-snug">Capture {dog.name}'s daily moments, behaviour and health updates.</p>
        </div>
        <button type="button" onClick={() => onAdd('memory')} className="relative px-4 h-11 rounded-full text-sm font-extrabold flex items-center gap-1 shrink-0 bg-white" style={{ color: GREEN }}>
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

const TYPE_TINT: Record<string, { bg: string; color: string }> = {
  memory: { bg: '#DCFCE7', color: '#166534' }, note: { bg: '#F3F4F6', color: '#374151' }, symptom: { bg: '#FEF3C7', color: '#B45309' },
  vet_visit: { bg: '#DBEAFE', color: '#1D4ED8' }, medication: { bg: '#D1FAE5', color: '#065F46' }, grooming: { bg: '#CCFBF1', color: '#0F766E' },
  vaccination: { bg: '#FCE7F3', color: '#BE185D' }, weight: { bg: '#EDE9FE', color: '#6D28D9' }, voice: { bg: '#F3E8FF', color: '#7E22CE' },
};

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
            <p className="text-xs font-bold uppercase tracking-wider mb-1.5 flex items-center gap-1.5" style={{ color: f.color }}><f.icon className="w-3.5 h-3.5" /> {f.label}</p>
            <div className="flex gap-2">
              {f.options.map(o => (
                <button key={o} type="button" onClick={() => setB(prev => ({ ...prev, [f.key]: o }))}
                  className={`flex-1 h-10 rounded-xl text-sm font-bold border-2 transition-all ${b[f.key] === o ? 'text-white border-transparent scale-[1.03]' : 'text-ink border-transparent'}`}
                  style={b[f.key] === o ? { background: f.color } : { background: f.bg }}>{o}</button>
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

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { format } from 'date-fns';
import { Baby, Droplet, Heart, Trash2, Loader2, ChevronDown, ChevronUp, AlertTriangle, Pencil } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Dog } from '../../types';
import SexFields from './SexFields';
import {
  cycleStatus, fetchCycleEvents, addCycleEvent, deleteCycleEvent, canTrackCycle, isIntactMale, nextMilestone,
  PREGNANCY_MILESTONES, HEAT_TIPS, INTACT_MALE_TIPS, GESTATION_DAYS, HEAT_LENGTH_DAYS, FERTILE_FROM_DAY, FERTILE_TO_DAY,
  parseDay, today, firstHeatAgeYears, type CycleEvent,
} from '../../lib/reproduction';

const PINK = '#BE185D';
const nice = (d: string) => format(parseDay(d), 'd MMM yyyy');

/** Animated progress ring (fills in on first render). */
export function Ring({ pct, color, size = 92, children }: { pct: number; color: string; size?: number; children?: ReactNode }) {
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = requestAnimationFrame(() => setShown(Math.max(0, Math.min(100, pct)))); return () => cancelAnimationFrame(t); }, [pct]);
  const r = size / 2 - 7, c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#F1F5F3" strokeWidth={8} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={8} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} style={{ transition: 'stroke-dashoffset 1.1s cubic-bezier(.22,1,.36,1)' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/**
 * The pet's sex, and for an intact female her heat cycles and pregnancy; for an intact male, behaviour notes.
 * Owners log everything themselves; every screen reminds them to follow their vet.
 */
export default function CycleCard({ dog }: { dog: Dog }) {
  const { updateDog, currentUser } = useApp();
  const [events, setEvents] = useState<CycleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [editSex, setEditSex] = useState(!dog.sex);
  const [form, setForm] = useState<null | 'heat' | 'pregnancy' | 'birth'>(null);
  const [date, setDate] = useState(today());
  const [puppies, setPuppies] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [showTips, setShowTips] = useState(false);

  useEffect(() => {
    let off = false;
    fetchCycleEvents([dog.id]).then(r => { if (off) return; setEvents(r.events); setSetupNeeded(r.error === 'setup'); setLoading(false); });
    return () => { off = true; };
  }, [dog.id]);

  const status = useMemo(() => cycleStatus(dog, events), [dog, events]);
  const isOwner = currentUser?.id === dog.ownerId;
  const tooYoung = dog.age != null && dog.age < firstHeatAgeYears(dog.breed);

  const save = async () => {
    if (!form || saving) return;
    if (date > today()) { setErr('Pick today or an earlier date.'); return; }
    setSaving(true); setErr('');
    const details = form === 'birth' && puppies ? { puppies: Number(puppies) } : {};
    const r = await addCycleEvent(dog.id, form, date, details);
    setSaving(false);
    if (r.error) { setErr(r.error); return; }
    setEvents(prev => [r.event!, ...prev]);
    setForm(null); setPuppies(''); setDate(today());
  };
  const remove = async (id: string) => {
    if (!confirm('Delete this entry?')) return;
    const e = await deleteCycleEvent(id);
    if (!e) setEvents(prev => prev.filter(x => x.id !== id));
  };
  const endPregnancy = async () => {
    if (!confirm('Mark this pregnancy as ended without puppies?')) return;
    const r = await addCycleEvent(dog.id, 'pregnancy_end', today());
    if (r.event) setEvents(prev => [r.event!, ...prev]);
  };

  const card = 'bg-white rounded-2xl p-4 space-y-3';
  const shadow = { boxShadow: '0 2px 12px rgba(0,0,0,0.06)' };

  // ── No sex yet, or editing it ──
  if (editSex || !dog.sex) {
    return (
      <div className={card} style={shadow}>
        <p className="text-xs font-bold text-ink-muted uppercase tracking-wider">{dog.sex ? 'Edit sex' : `Tell us about ${dog.name}`}</p>
        {!dog.sex && <p className="text-xs text-ink-muted -mt-1">Needed for heat and pregnancy tracking, and so walkers know how to keep {dog.name} safe.</p>}
        <SexFields sex={dog.sex} sterilised={dog.sterilised}
          onChange={v => { if (!isOwner) return; updateDog(dog.id, { sex: v.sex, sterilised: v.sterilised }); if (v.sex && v.sterilised) setEditSex(false); }} />
      </div>
    );
  }

  const sexLine = (
    <div className="flex items-center justify-between">
      <p className="text-xs font-bold uppercase tracking-wider" style={{ color: dog.sex === 'female' ? PINK : '#1D4ED8' }}>
        {dog.sex === 'female' ? '♀ Female' : '♂ Male'} · {dog.sterilised === 'yes' ? (dog.sex === 'female' ? 'spayed' : 'neutered') : dog.sterilised === 'no' ? 'intact' : 'not sure if ' + (dog.sex === 'female' ? 'spayed' : 'neutered')}
      </p>
      {isOwner && <button type="button" onClick={() => setEditSex(true)} className="text-[11px] font-bold text-ink-muted flex items-center gap-1"><Pencil className="w-3 h-3" /> Edit</button>}
    </div>
  );

  // ── Intact male ──
  if (isIntactMale(dog)) {
    return (
      <div className={card} style={shadow}>
        {sexLine}
        <p className="text-sm text-ink">Walkers see that {dog.name} is an intact male, and are warned if a female in heat is on the same walk.</p>
        <Tips title="Living with an intact male" tips={INTACT_MALE_TIPS} open={showTips} onToggle={() => setShowTips(s => !s)} />
      </div>
    );
  }

  // ── Spayed / neutered ──
  if (!canTrackCycle(dog)) {
    return <div className={card} style={shadow}>{sexLine}<p className="text-sm text-ink-muted">Nothing extra to track.</p></div>;
  }

  // ── Intact female ──
  const { pregnancy, heat, nextHeat, lastBirth } = status;
  const ms = pregnancy ? nextMilestone(pregnancy.day) : undefined;

  return (
    <div className={card} style={shadow}>
      {sexLine}
      {setupNeeded && <p className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Cycle tracking is being set up. Try again shortly.</p>}
      {loading ? <p className="text-sm text-ink-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p> : (
        <>
          {pregnancy ? (
            <div className="rounded-2xl p-4 flex items-center gap-4" style={{ background: 'linear-gradient(135deg, #ECFDF5, #F0FDF4)' }}>
              <Ring pct={(pregnancy.day / GESTATION_DAYS) * 100} color="#2B8A50">
                <span className="text-[10px] font-bold text-ink-muted leading-none">DAY</span>
                <span className="text-2xl font-extrabold leading-none mt-0.5" style={{ color: '#1B4332' }}>{pregnancy.day}</span>
                <span className="text-[9px] text-ink-muted">of {GESTATION_DAYS}</span>
              </Ring>
              <div className="min-w-0">
                <p className="text-base font-extrabold text-ink flex items-center gap-1.5"><Baby className="w-4 h-4 text-primary" /> Pregnant</p>
                <p className="text-sm text-ink">
                  {pregnancy.overdue ? <b className="text-red-600">Overdue: call your vet</b>
                    : pregnancy.daysLeft > 0 ? <>About <b>{pregnancy.daysLeft} days</b> to go</> : <b>Due now</b>}
                </p>
                <p className="text-[11px] text-ink-muted">Due {nice(pregnancy.dueDate)} (usually {format(parseDay(pregnancy.dueFrom), 'd MMM')} – {format(parseDay(pregnancy.dueTo), 'd MMM')})</p>
              </div>
            </div>
          ) : heat ? (
            <div className="rounded-2xl p-4 flex items-center gap-4" style={{ background: 'linear-gradient(135deg, #FDF2F8, #FFF1F2)' }}>
              <Ring pct={(heat.day / HEAT_LENGTH_DAYS) * 100} color={heat.fertile ? '#DB2777' : '#F472B6'}>
                <span className="text-[10px] font-bold text-ink-muted leading-none">DAY</span>
                <span className="text-2xl font-extrabold leading-none mt-0.5" style={{ color: PINK }}>{heat.day}</span>
                <span className="text-[9px] text-ink-muted">of ~{HEAT_LENGTH_DAYS}</span>
              </Ring>
              <div className="min-w-0">
                <p className="text-base font-extrabold flex items-center gap-1.5" style={{ color: PINK }}><Droplet className="w-4 h-4" /> In heat</p>
                <p className="text-sm text-ink">{heat.fertile ? <b className="text-pink-700">Fertile days: she can get pregnant now</b> : heat.day < FERTILE_FROM_DAY ? `Fertile days start in about ${FERTILE_FROM_DAY - heat.day} days` : 'Fertile days are over'}</p>
                <p className="text-[11px] text-ink-muted">Usually over by {nice(heat.endsOn)}. Walkers are warned.</p>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl p-4 flex items-center gap-3 bg-[#FDF2F8]">
              <Heart className="w-8 h-8 shrink-0" style={{ color: '#F472B6' }} />
              <div className="min-w-0">
                {nextHeat ? (
                  <>
                    <p className="text-sm font-extrabold text-ink">Next heat {nextHeat.inDays === 0 ? 'may start any day' : `expected in about ${nextHeat.inDays} days`}</p>
                    <p className="text-[11px] text-ink-muted">Around {format(parseDay(nextHeat.from), 'd MMM')} – {format(parseDay(nextHeat.to), 'd MMM')} · {nextHeat.basedOn === 'history' ? 'based on her past cycles' : 'typical for her size; log heats to improve this'}</p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-extrabold text-ink">{tooYoung ? `${dog.name} is probably too young for her first heat` : 'No heat logged yet'}</p>
                    <p className="text-[11px] text-ink-muted">When you notice bleeding or swelling, tap "Heat started". We'll mark her fertile days and predict the next one.</p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Pregnancy milestones */}
          {pregnancy && (
            <div className="space-y-2">
              {ms && (
                <div className={`rounded-xl px-3 py-2.5 ${ms.urgent ? 'bg-amber-50 border border-amber-200' : 'bg-surface-secondary'}`}>
                  <p className={`text-xs font-extrabold ${ms.urgent ? 'text-amber-800' : 'text-ink'} flex items-center gap-1.5`}>
                    {ms.urgent && <AlertTriangle className="w-3.5 h-3.5" />} Day {ms.day}: {ms.title}{ms.day === pregnancy.day ? ' (today)' : ` · in ${ms.day - pregnancy.day} days`}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{ms.body}</p>
                </div>
              )}
              <div className="flex gap-1">
                {PREGNANCY_MILESTONES.filter(m => m.day <= GESTATION_DAYS).map(m => (
                  <div key={m.day} title={`Day ${m.day}: ${m.title}`} className="flex-1 h-1.5 rounded-full"
                    style={{ background: m.day <= pregnancy.day ? '#2B8A50' : '#E5E7EB' }} />
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          {isOwner && !form && (
            <div className="flex flex-wrap gap-2">
              {!pregnancy && !heat && <Action color={PINK} onClick={() => setForm('heat')}><Droplet className="w-3.5 h-3.5" /> Heat started</Action>}
              {!pregnancy && <Action color="#2B8A50" onClick={() => setForm('pregnancy')}><Baby className="w-3.5 h-3.5" /> Pregnancy</Action>}
              {pregnancy && <Action color="#2B8A50" onClick={() => setForm('birth')}><Baby className="w-3.5 h-3.5" /> Puppies born</Action>}
              {pregnancy && <button type="button" onClick={endPregnancy} className="px-3 h-9 rounded-xl text-xs font-bold text-ink-muted border border-surface-border">Not pregnant after all</button>}
            </div>
          )}

          {form && (
            <div className="rounded-xl border border-surface-border p-3 space-y-2.5">
              <p className="text-sm font-bold text-ink">
                {form === 'heat' ? 'First day of bleeding or swelling' : form === 'pregnancy' ? 'Mating date (or your best guess)' : 'Date the puppies were born'}
              </p>
              <input type="date" value={date} max={today()} onChange={e => setDate(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-surface-border text-sm" />
              {form === 'birth' && (
                <input type="number" min={0} max={20} value={puppies} onChange={e => setPuppies(e.target.value)} placeholder="How many puppies?"
                  className="w-full h-11 px-3 rounded-xl border border-surface-border text-sm" />
              )}
              {form === 'pregnancy' && <p className="text-[11px] text-ink-muted">We'll count about {GESTATION_DAYS} days from this date and remind you of each step. Please also have your vet confirm it.</p>}
              {err && <p className="text-xs text-red-600">{err}</p>}
              <div className="flex gap-2">
                <button type="button" onClick={() => { setForm(null); setErr(''); }} className="flex-1 h-10 rounded-xl border border-surface-border text-sm font-bold">Cancel</button>
                <button type="button" onClick={save} disabled={saving} className="flex-1 h-10 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: '#1B4332' }}>
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save
                </button>
              </div>
            </div>
          )}

          {lastBirth && !pregnancy && (
            <p className="text-[11px] text-ink-muted">Last litter: {nice(lastBirth.startDate)}{lastBirth.details?.puppies ? ` · ${lastBirth.details.puppies} puppies` : ''}</p>
          )}

          <Tips title={pregnancy ? 'Caring for her during pregnancy' : 'During her heat'} open={showTips} onToggle={() => setShowTips(s => !s)}
            tips={pregnancy ? PREGNANCY_MILESTONES.map(m => `Day ${m.day}: ${m.body}`) : [...HEAT_TIPS, `Fertile window: days ${FERTILE_FROM_DAY}-${FERTILE_TO_DAY} of her heat.`]} />

          {events.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowHistory(s => !s)} className="text-xs font-bold text-ink-muted flex items-center gap-1">
                History ({events.length}) {showHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showHistory && (
                <div className="mt-2 divide-y divide-surface-border">
                  {events.map(e => (
                    <div key={e.id} className="flex items-center justify-between py-2 text-xs">
                      <span className="text-ink">
                        {{ heat: '🩸 Heat started', pregnancy: '🤰 Pregnancy (mating)', birth: '🍼 Puppies born', pregnancy_end: '— Pregnancy ended' }[e.kind]} · {nice(e.startDate)}
                        {e.details?.puppies ? ` · ${e.details.puppies} puppies` : ''}
                      </span>
                      {isOwner && <button type="button" onClick={() => remove(e.id)} aria-label="Delete" className="text-ink-muted p-1"><Trash2 className="w-3.5 h-3.5" /></button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <p className="text-[10px] text-ink-muted">General guidance only. Always follow your vet's advice.</p>
        </>
      )}
    </div>
  );
}

function Action({ color, onClick, children }: { color: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="px-3.5 h-9 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 active:scale-95 transition-transform" style={{ background: color }}>
      {children}
    </button>
  );
}

function Tips({ title, tips, open, onToggle }: { title: string; tips: string[]; open: boolean; onToggle: () => void }) {
  return (
    <div className="rounded-xl bg-surface-secondary px-3 py-2">
      <button type="button" onClick={onToggle} className="w-full flex items-center justify-between text-xs font-bold text-ink">
        {title} {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {open && <ul className="mt-2 space-y-1.5">{tips.map(t => <li key={t} className="text-[11px] text-ink-secondary leading-relaxed flex gap-1.5"><span className="text-primary">•</span>{t}</li>)}</ul>}
    </div>
  );
}

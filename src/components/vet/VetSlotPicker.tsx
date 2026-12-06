import { useEffect, useMemo, useState } from 'react';
import { Loader2, CalendarDays, Clock, Sun, Sunset } from 'lucide-react';
import type { User } from '../../types';
import { vetHours, slotsForDay, fetchBusy, nextFreeSlots, dayKeyOf, DEFAULT_HOURS, type Slot } from '../../lib/vetSchedule';

const TEAL = '#0F766E';

/**
 * "Choose a day & time" for a vet visit: a strip of the next three weeks, then the times for that day.
 * Clinic on PawFleet: only its free times inside its opening hours can be picked; taken ones are crossed out
 * (never says who booked). The database also refuses a second booking for the same slot.
 * Other clinics: the usual opening times, confirmed by phone.
 */
export default function VetSlotPicker({ vet, clinicName, date, time, minDate, onDate, onTime, refresh = 0 }: {
  vet?: User;
  clinicName?: string;
  date: string;
  time: string;
  minDate: string;
  onDate: (d: string) => void;
  onTime: (t: string) => void;
  refresh?: number;
}) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [suggest, setSuggest] = useState<{ day: string; time: string }[]>([]);
  const hours = vet ? vetHours(vet) : DEFAULT_HOURS;

  // Next 21 days, starting at minDate.
  const days = useMemo(() => {
    const start = new Date(`${minDate}T12:00:00`);
    return Array.from({ length: 21 }, (_, i) => {
      const d = new Date(start.getTime() + i * 86400000);
      const key = dayKeyOf(d);
      const open = !hours.daysOff.includes(key) && !!hours.days[d.getDay()];
      return { key, d, open };
    });
  }, [minDate, vet?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // No day picked yet: take the first open day.
  useEffect(() => {
    if (!date || !days.some(x => x.key === date)) {
      const first = days.find(x => x.open && slotsForDay(hours, x.key, []).some(s => !s.past));
      if (first) onDate(first.key);
    }
  }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!date) { setSlots(null); return; }
    let off = false;
    if (!vet) {
      const list = slotsForDay(DEFAULT_HOURS, date, []);
      setSlots(list); setSuggest([]);
      const usable = list.filter(s => !s.past);
      if (!usable.some(s => s.time === time)) onTime(usable[0]?.time ?? '');
      return;
    }
    setLoading(true);
    fetchBusy(vet.id, date, date).then(busy => {
      if (off) return;
      const list = slotsForDay(hours, date, busy);
      setSlots(list);
      setLoading(false);
      const usable = list.filter(s => s.free && !s.past);
      if (!usable.some(s => s.time === time)) onTime(usable[0]?.time ?? '');
      if (usable.length === 0) nextFreeSlots(vet.id, hours, date, 4).then(x => { if (!off) setSuggest(x); });
      else setSuggest([]);
    });
    return () => { off = true; };
  }, [vet?.id, date, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const morning = (slots ?? []).filter(s => Number(s.time.slice(0, 2)) < 12);
  const afternoon = (slots ?? []).filter(s => Number(s.time.slice(0, 2)) >= 12);

  const TimeButton = (s: Slot) => {
    const usable = s.free && !s.past;
    const on = s.time === time && usable;
    return (
      <button key={s.time} type="button" disabled={!usable} onClick={() => onTime(s.time)}
        aria-label={`${s.time}${usable ? '' : s.past ? ', too soon' : ', already booked'}`} aria-pressed={on}
        className={`h-10 rounded-xl text-sm font-bold border-2 transition-all ${on ? 'text-white border-transparent shadow' : usable ? 'bg-white text-ink border-[#DDE9E2] active:scale-95' : 'bg-surface-secondary text-ink-muted/50 border-transparent line-through'}`}
        style={on ? { background: TEAL } : undefined}>{s.time}</button>
    );
  };

  return (
    <div className="bg-white border-2 border-[#CCFBF1] rounded-3xl p-4 space-y-4">
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: '#F0FDFA' }}><CalendarDays className="w-[18px] h-[18px] text-teal-700" /></div>
        <div className="min-w-0">
          <p className="text-base font-extrabold text-ink">Choose a day &amp; time</p>
          <p className="text-[11px] text-ink-muted truncate">{vet ? `Free times at ${clinicName}` : clinicName ? `${clinicName} (confirm by phone)` : 'Pick a clinic above first for its free times'}</p>
        </div>
      </div>

      {/* Day strip */}
      <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1 scrollbar-none">
        {days.map(x => {
          const on = x.key === date;
          return (
            <button key={x.key} type="button" disabled={!x.open} onClick={() => onDate(x.key)} aria-pressed={on}
              className={`shrink-0 w-[58px] py-2 rounded-2xl flex flex-col items-center border-2 transition-all ${on ? 'text-white border-transparent' : x.open ? 'bg-white border-[#DDE9E2] text-ink' : 'bg-surface-secondary border-transparent text-ink-muted/50'}`}
              style={on ? { background: TEAL } : undefined}>
              <span className={`text-[10px] font-bold uppercase ${on ? 'text-white/80' : 'text-ink-muted'}`}>{x.d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
              <span className="text-lg font-extrabold leading-tight">{x.d.getDate()}</span>
              <span className={`text-[9px] font-semibold ${on ? 'text-white/80' : 'text-ink-muted'}`}>{x.open ? x.d.toLocaleDateString('en-GB', { month: 'short' }) : 'Closed'}</span>
            </button>
          );
        })}
      </div>

      {/* Times */}
      {!date ? <p className="text-xs text-ink-muted">Pick a day to see the times.</p>
        : loading ? <p className="text-xs text-ink-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking the clinic's calendar…</p>
        : slots && slots.length === 0 ? (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">The clinic is closed on this day.</p>
        ) : (
          <div className="space-y-3">
            {morning.length > 0 && (
              <div>
                <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider mb-1.5 flex items-center gap-1"><Sun className="w-3 h-3" /> Morning</p>
                <div className="grid grid-cols-4 gap-2">{morning.map(TimeButton)}</div>
              </div>
            )}
            {afternoon.length > 0 && (
              <div>
                <p className="text-[11px] font-bold text-ink-muted uppercase tracking-wider mb-1.5 flex items-center gap-1"><Sunset className="w-3 h-3" /> Afternoon</p>
                <div className="grid grid-cols-4 gap-2">{afternoon.map(TimeButton)}</div>
              </div>
            )}
          </div>
        )}
      {slots && slots.length > 0 && !slots.some(s => s.free && !s.past) && (
        <p className="text-xs text-amber-700">No free times left on this day.</p>
      )}
      {suggest.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold text-ink-muted mb-1.5">Next free times:</p>
          <div className="flex flex-wrap gap-2">
            {suggest.map(x => (
              <button key={`${x.day}${x.time}`} type="button" onClick={() => { onDate(x.day); onTime(x.time); }}
                className="h-9 px-3 rounded-xl text-xs font-bold border-2 border-[#99F6E4] text-teal-800 bg-[#F0FDFA]">{label(x.day)} · {x.time}</button>
            ))}
          </div>
        </div>
      )}

      {date && time && (
        <div className="flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: '#F0FDFA' }}>
          <Clock className="w-4 h-4 text-teal-700 shrink-0" />
          <p className="text-sm font-bold text-teal-900">{label(date)} at {time}</p>
        </div>
      )}
      <p className="text-[11px] text-ink-muted">
        {vet ? 'Crossed-out times are already booked. Your booking is a request until the clinic accepts it; they may suggest another time.'
          : 'This clinic isn’t on PawFleet yet, so call them to confirm the time.'}
      </p>
    </div>
  );
}

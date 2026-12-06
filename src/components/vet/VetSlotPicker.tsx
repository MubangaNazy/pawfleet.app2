import { useEffect, useState } from 'react';
import { Loader2, CalendarDays, Clock } from 'lucide-react';
import type { User } from '../../types';
import { vetHours, slotsForDay, fetchBusy, nextFreeSlots, type Slot } from '../../lib/vetSchedule';

/**
 * Date + time for a vet visit. For a clinic on PawFleet only its free times inside its opening hours can be
 * picked (taken ones are greyed out, never named). Other clinics: any time, confirmed by phone.
 */
export default function VetSlotPicker({ vet, clinicName, date, time, minDate, onDate, onTime }: {
  vet?: User;
  clinicName?: string;
  date: string;
  time: string;
  minDate: string;
  onDate: (d: string) => void;
  onTime: (t: string) => void;
}) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [suggest, setSuggest] = useState<{ day: string; time: string }[]>([]);
  const hours = vetHours(vet);

  useEffect(() => {
    if (!vet || !date) { setSlots(null); return; }
    let off = false;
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
  }, [vet?.id, date]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-2 flex items-center gap-1.5"><CalendarDays className="w-3.5 h-3.5" /> Day</p>
        <input type="date" min={minDate} value={date} onChange={e => onDate(e.target.value)}
          className="w-full border border-surface-border rounded-2xl px-3 py-3 text-sm text-ink focus:outline-none focus:border-primary bg-white" />
      </div>

      {vet ? (
        <div>
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-2 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Free times at {clinicName}</p>
          {!date ? <p className="text-xs text-ink-muted">Pick a day to see free times.</p>
            : loading ? <p className="text-xs text-ink-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking the clinic's calendar…</p>
            : slots && slots.length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">The clinic is closed on this day.</p>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {(slots ?? []).map(s => {
                  const usable = s.free && !s.past;
                  const on = s.time === time && usable;
                  return (
                    <button key={s.time} type="button" disabled={!usable} onClick={() => onTime(s.time)}
                      aria-label={`${s.time}${usable ? '' : s.past ? ', too soon' : ', taken'}`}
                      className={`h-10 rounded-xl text-sm font-bold border-2 transition-all ${on ? 'text-white border-transparent' : usable ? 'bg-white text-ink border-[#DDE9E2]' : 'bg-surface-secondary text-ink-muted/50 border-transparent line-through'}`}
                      style={on ? { background: '#0F766E' } : undefined}>{s.time}</button>
                  );
                })}
              </div>
            )}
          {slots && slots.length > 0 && !slots.some(s => s.free && !s.past) && (
            <p className="text-xs text-amber-700 mt-2">Fully booked on this day.</p>
          )}
          {suggest.length > 0 && (
            <div className="mt-2">
              <p className="text-[11px] font-semibold text-ink-muted mb-1.5">Next free times:</p>
              <div className="flex flex-wrap gap-2">
                {suggest.map(x => (
                  <button key={`${x.day}${x.time}`} type="button" onClick={() => { onDate(x.day); onTime(x.time); }}
                    className="h-9 px-3 rounded-xl text-xs font-bold border-2 border-[#99F6E4] text-teal-800 bg-[#F0FDFA]">{label(x.day)} · {x.time}</button>
                ))}
              </div>
            </div>
          )}
          <p className="text-[11px] text-ink-muted mt-2">Your booking is a request until the clinic accepts it. They may suggest another time.</p>
        </div>
      ) : (
        <div>
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-2 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Time</p>
          <select value={time} onChange={e => onTime(e.target.value)}
            className="w-full border border-surface-border rounded-2xl px-3 py-3 text-sm text-ink focus:outline-none focus:border-primary bg-white">
            {['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00'].map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <p className="text-[11px] text-ink-muted mt-2">This clinic isn't on PawFleet yet, so call them to confirm the time.</p>
        </div>
      )}
    </div>
  );
}

// Vet opening hours, free appointment slots and the "suggest another time" flow.
//
// Hours live on the vet's profile (users.pricing.vetHours). Busy times come from pf_vet_busy, which
// tells an owner a time is taken without saying who booked it. A booking is a request (status
// 'pending') until the clinic accepts it ('assigned'). If the clinic suggests a different time, the
// booking carries a PROPOSED:<iso>| tag until the owner accepts or picks another time.
import { supabase } from './supabase';
import type { User, Walk } from '../types';

export interface DayHours { open: string; close: string }
export interface VetHours {
  days: (DayHours | null)[];   // index 0 = Sunday … 6 = Saturday; null = closed
  slotMinutes: number;         // length of one appointment
  bufferMinutes: number;       // gap kept free after each appointment
  daysOff: string[];           // YYYY-MM-DD, clinic closed
}

export const DEFAULT_HOURS: VetHours = {
  days: [null, ...Array.from({ length: 5 }, () => ({ open: '08:00', close: '17:00' })), { open: '08:00', close: '13:00' }],
  slotMinutes: 30,
  bufferMinutes: 0,
  daysOff: [],
};

export const vetHours = (vet?: Pick<User, 'pricing'> | null): VetHours => {
  const h = (vet?.pricing as { vetHours?: Partial<VetHours> } | undefined)?.vetHours;
  return h && Array.isArray(h.days) && h.days.length === 7
    ? { ...DEFAULT_HOURS, ...h, daysOff: h.daysOff ?? [] } as VetHours
    : DEFAULT_HOURS;
};
export const hasOwnHours = (vet?: Pick<User, 'pricing'> | null) => !!(vet?.pricing as { vetHours?: unknown } | undefined)?.vetHours;

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const dayKeyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export interface Busy { start: Date; minutes: number }
export interface Slot { time: string; free: boolean; past: boolean }

/** Every slot on a day: free, taken (overlaps a booking) or already past. Empty when the clinic is closed. */
export function slotsForDay(hours: VetHours, day: string, busy: Busy[], now = new Date()): Slot[] {
  const date = new Date(`${day}T12:00:00`);
  if (hours.daysOff.includes(day)) return [];
  const h = hours.days[date.getDay()];
  if (!h) return [];
  const step = hours.slotMinutes + hours.bufferMinutes;
  const out: Slot[] = [];
  for (let m = toMin(h.open); m + hours.slotMinutes <= toMin(h.close); m += step) {
    const start = new Date(`${day}T${toTime(m)}:00`);
    const end = new Date(start.getTime() + hours.slotMinutes * 60000);
    const taken = busy.some(b => {
      const bEnd = new Date(b.start.getTime() + (b.minutes + hours.bufferMinutes) * 60000);
      return start < bEnd && end > b.start;
    });
    out.push({ time: toTime(m), free: !taken, past: start.getTime() < now.getTime() + 30 * 60000 });
  }
  return out;
}

/** Busy times at a clinic between two days (inclusive). Never throws: no data = treat as free. */
export async function fetchBusy(vetId: string, from: string, to: string): Promise<Busy[]> {
  const { data, error } = await supabase.rpc('pf_vet_busy', { p_vet: vetId, p_from: from, p_to: to });
  if (error) { console.warn('pf_vet_busy:', error.message); return []; }
  return (data ?? []).map((r: { starts_at: string; minutes: number }) => ({ start: new Date(r.starts_at), minutes: r.minutes || 60 }));
}

/** The next few days that still have a free slot, for "Suggest another time". */
export async function nextFreeSlots(vetId: string, hours: VetHours, fromDay: string, want = 6): Promise<{ day: string; time: string }[]> {
  const start = new Date(`${fromDay}T12:00:00`);
  const end = new Date(start.getTime() + 14 * 86400000);
  const busy = await fetchBusy(vetId, fromDay, dayKeyOf(end));
  const out: { day: string; time: string }[] = [];
  for (let d = new Date(start); d <= end && out.length < want; d = new Date(d.getTime() + 86400000)) {
    const key = dayKeyOf(d);
    for (const s of slotsForDay(hours, key, busy)) {
      if (s.free && !s.past) { out.push({ day: key, time: s.time }); if (out.length >= want) break; }
    }
  }
  return out;
}

// ── Suggested new time ──────────────────────────────────────────────────────
const PROPOSED = /PROPOSED:([^|\n]+)\|/;
export const proposedTime = (w: Pick<Walk, 'notes'>): Date | null => {
  const m = (w.notes ?? '').match(PROPOSED);
  const d = m ? new Date(m[1]) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
export const withProposal = (notes: string, when: Date | null) => {
  const clean = notes.replace(/\nPROPOSED:[^|\n]+\|/g, '').replace(PROPOSED, '');
  return when ? `${clean}\nPROPOSED:${when.toISOString()}|` : clean;
};

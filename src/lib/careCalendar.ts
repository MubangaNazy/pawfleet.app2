// What the owner's Schedule calendar shows besides bookings: heat bands, fertile days, predicted heats,
// pregnancy and due date, vet / vaccination / wash due dates, and past walks.
import { supabase } from './supabase';
import type { Dog, Walk } from '../types';
import {
  cycleStatus, addDays, toDay, parseDay, daysBetween, canTrackCycle,
  HEAT_LENGTH_DAYS, FERTILE_FROM_DAY, FERTILE_TO_DAY, GESTATION_DAYS, type CycleEvent,
} from './reproduction';

export type BandKind = 'heat' | 'fertile' | 'heat_predicted' | 'pregnancy';
export type DotKind = 'vet_due' | 'vaccine_due' | 'wash_due' | 'due_date' | 'walked' | 'birth';

export interface DayBand { kind: BandKind; dogId: string }
export interface DayDot { kind: DotKind; dogId: string; label: string }
export interface DayMarks { bands: DayBand[]; dots: DayDot[] }

export interface JournalRow { dogId: string; type: string; createdAt: string; dueDate?: string }

export async function fetchJournalDates(ownerId: string): Promise<JournalRow[]> {
  const { data, error } = await supabase.from('health_journal').select('dog_id,type,created_at,due_date')
    .eq('owner_id', ownerId).in('type', ['vet_visit', 'vaccination', 'grooming', 'medication']).order('created_at', { ascending: false }).limit(500);
  if (error) return [];
  return (data ?? []).map((r: any) => ({ dogId: String(r.dog_id), type: r.type, createdAt: r.created_at, dueDate: r.due_date ?? undefined }));
}

export const BAND_STYLE: Record<BandKind, { bg: string; label: string }> = {
  heat:           { bg: '#FBCFE8', label: 'In heat' },
  fertile:        { bg: '#F472B6', label: 'Fertile days' },
  heat_predicted: { bg: 'repeating-linear-gradient(135deg, #FCE7F3 0 4px, #FBCFE8 4px 8px)', label: 'Heat expected' },
  pregnancy:      { bg: '#BBF7D0', label: 'Pregnancy' },
};
export const DOT_STYLE: Record<DotKind, { color: string; emoji: string; label: string; pulse?: boolean }> = {
  vet_due:     { color: '#7C3AED', emoji: '🩺', label: 'Vet visit due', pulse: true },
  vaccine_due: { color: '#BE185D', emoji: '💉', label: 'Vaccine due', pulse: true },
  wash_due:    { color: '#0F766E', emoji: '🛁', label: 'Wash due' },
  due_date:    { color: '#16A34A', emoji: '🍼', label: 'Puppies due', pulse: true },
  walked:      { color: '#2B8A50', emoji: '🐾', label: 'Walked' },
  birth:       { color: '#16A34A', emoji: '🍼', label: 'Puppies born' },
};

/** Marks for every day from `from` to `to` (YYYY-MM-DD, inclusive). */
export function buildMarks(dogs: Dog[], events: CycleEvent[], journal: JournalRow[], walks: Walk[], from: string, to: string): Map<string, DayMarks> {
  const map = new Map<string, DayMarks>();
  const get = (d: string) => { let m = map.get(d); if (!m) { m = { bands: [], dots: [] }; map.set(d, m); } return m; };
  const inRange = (d: string) => d >= from && d <= to;
  const band = (start: string, len: number, kind: BandKind, dogId: string) => {
    for (let i = 0; i < len; i++) { const d = addDays(start, i); if (inRange(d)) get(d).bands.push({ kind, dogId }); }
  };
  const dot = (d: string | undefined, kind: DotKind, dogId: string, label: string) => { if (d && inRange(d)) get(d).dots.push({ kind, dogId, label }); };

  for (const dog of dogs) {
    const mine = events.filter(e => e.dogId === dog.id);

    if (canTrackCycle(dog)) {
      // Logged heats: whole heat pink, fertile days deeper pink.
      for (const h of mine.filter(e => e.kind === 'heat')) {
        const len = h.endDate ? daysBetween(h.startDate, h.endDate) + 1 : HEAT_LENGTH_DAYS;
        for (let i = 0; i < len; i++) {
          const d = addDays(h.startDate, i);
          if (!inRange(d)) continue;
          get(d).bands.push({ kind: i + 1 >= FERTILE_FROM_DAY && i + 1 <= FERTILE_TO_DAY ? 'fertile' : 'heat', dogId: dog.id });
        }
      }
      // Pregnancies: green band until birth / end / due + 5 days, with the due date marked.
      for (const p of mine.filter(e => e.kind === 'pregnancy')) {
        const end = mine.filter(e => (e.kind === 'birth' || e.kind === 'pregnancy_end') && e.startDate >= p.startDate).map(e => e.startDate).sort()[0];
        const due = addDays(p.startDate, GESTATION_DAYS);
        const last = end ?? addDays(due, 5);
        band(p.startDate, daysBetween(p.startDate, last) + (end ? 0 : 1), 'pregnancy', dog.id);
        if (!end) dot(due, 'due_date', dog.id, `${dog.name}'s puppies due`);
      }
      // Predicted next heat (dotted).
      const st = cycleStatus(dog, events);
      if (st.nextHeat) band(st.nextHeat.from, daysBetween(st.nextHeat.from, st.nextHeat.to) + 1, 'heat_predicted', dog.id);
    }
    for (const b of mine.filter(e => e.kind === 'birth')) dot(b.startDate, 'birth', dog.id, `${dog.name}'s puppies born`);

    // Vet: a due date the owner/vet set wins; otherwise last visit + the dog's vet interval (default 6 months).
    const mineJ = journal.filter(j => j.dogId === dog.id);
    const lastVet = mineJ.find(j => j.type === 'vet_visit');
    const vetDue = lastVet?.dueDate?.slice(0, 10) ?? (lastVet ? addDays(lastVet.createdAt.slice(0, 10), dog.vetIntervalDays ?? 180) : undefined);
    dot(vetDue, 'vet_due', dog.id, `${dog.name}: vet check due`);
    // Vaccines and medication with a due date (latest entry of each).
    const vax = mineJ.find(j => j.type === 'vaccination' && j.dueDate);
    dot(vax?.dueDate?.slice(0, 10), 'vaccine_due', dog.id, `${dog.name}: vaccine due`);
    const med = mineJ.find(j => j.type === 'medication' && j.dueDate);
    dot(med?.dueDate?.slice(0, 10), 'vaccine_due', dog.id, `${dog.name}: medication due`);
    // Wash: last grooming / wash + interval (default 30 days).
    const lastWash = mineJ.find(j => j.type === 'grooming');
    if (lastWash) dot(addDays(lastWash.createdAt.slice(0, 10), dog.washIntervalDays ?? 30), 'wash_due', dog.id, `${dog.name}: wash due`);
  }

  // Past walks: a paw on the day.
  for (const w of walks.filter(w => w.status === 'completed')) {
    const d = toDay(new Date(w.endTime || w.scheduledDate));
    if (inRange(d)) get(d).dots.push({ kind: 'walked', dogId: w.dogId, label: 'Walked' });
  }
  return map;
}

/** One-line summaries for the cards above the calendar, most important first. */
export interface Highlight { dogId: string; kind: 'pregnancy' | 'heat' | 'next_heat' | 'vet_due'; title: string; sub: string; pct?: number; day?: string }

export function highlights(dogs: Dog[], events: CycleEvent[], marks: Map<string, DayMarks>, todayStr: string): Highlight[] {
  const out: Highlight[] = [];
  for (const dog of dogs) {
    const st = cycleStatus(dog, events, todayStr);
    if (st.pregnancy) {
      const p = st.pregnancy;
      out.push({ dogId: dog.id, kind: 'pregnancy', pct: (p.day / GESTATION_DAYS) * 100, day: p.dueDate,
        title: `${dog.name} · Day ${p.day} of pregnancy`, sub: p.overdue ? 'Overdue: call your vet' : p.daysLeft > 0 ? `About ${p.daysLeft} days to go` : 'Due now' });
    } else if (st.heat) {
      out.push({ dogId: dog.id, kind: 'heat', pct: (st.heat.day / HEAT_LENGTH_DAYS) * 100,
        title: `${dog.name} · Day ${st.heat.day} of heat`, sub: st.heat.fertile ? 'Fertile days now' : 'Keep her away from males' });
    } else if (st.nextHeat && st.nextHeat.inDays <= 30) {
      out.push({ dogId: dog.id, kind: 'next_heat', day: st.nextHeat.from,
        title: `${dog.name} · heat expected`, sub: st.nextHeat.inDays === 0 ? 'Any day now' : `In about ${st.nextHeat.inDays} days` });
    }
  }
  // Next vet due within 45 days.
  for (const [d, m] of [...marks.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (d < todayStr) continue;
    const v = m.dots.find(x => x.kind === 'vet_due');
    if (v && daysBetween(todayStr, d) <= 45) {
      const n = daysBetween(todayStr, d);
      out.push({ dogId: v.dogId, kind: 'vet_due', day: d, title: v.label, sub: n === 0 ? 'Today' : `In ${n} days · ${parseDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` });
      break;
    }
  }
  return out;
}

// Heat cycles and pregnancy for female dogs, behaviour notes for intact males.
//
// Guidance only, based on typical canine reproduction (owners are always told to follow their vet):
//   • Heat (oestrus cycle): about every 6 months (giant breeds often 8-12 months). Lasts ~3 weeks:
//       days 1-9  pro-oestrus: bleeding/swelling, not yet accepting a male
//       days 10-18 oestrus: the fertile window, highest pregnancy risk
//       day 21    usually over
//   • First heat: ~6 months (small breeds) up to 18-24 months (giant breeds).
//   • Pregnancy: ~63 days from mating (normal range 58-68).
import { supabase } from './supabase';
import type { Dog } from '../types';

export type CycleKind = 'heat' | 'pregnancy' | 'birth' | 'pregnancy_end';
export interface CycleEvent {
  id: string;
  dogId: string;
  kind: CycleKind;
  startDate: string;   // YYYY-MM-DD
  endDate?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export const HEAT_LENGTH_DAYS = 21;
export const FERTILE_FROM_DAY = 10;
export const FERTILE_TO_DAY = 18;
export const GESTATION_DAYS = 63;
export const GESTATION_MIN = 58;
export const GESTATION_MAX = 68;

const GIANT = /boerboel|mastiff|great dane|saint bernard|st\.? bernard|cane corso|anatolian|newfoundland|leonberger|wolfhound|bullmastiff|tibetan/i;
export const isGiantBreed = (breed?: string) => !!breed && GIANT.test(breed);
/** Typical days between heats when the owner hasn't logged two yet. */
export const defaultHeatInterval = (breed?: string) => (isGiantBreed(breed) ? 270 : 182);
/** Youngest age (years) heat tracking makes sense. */
export const firstHeatAgeYears = (breed?: string) => (isGiantBreed(breed) ? 1 : 0.5);

// ── Dates (local calendar days, no time zones) ──────────────────────────────
export const toDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseDay = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parseDay(s); d.setDate(d.getDate() + n); return toDay(d); };
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
export const today = () => toDay(new Date());

// ── Who gets what ───────────────────────────────────────────────────────────
/** Intact = not spayed/neutered (unknown counts as intact, to stay safe). */
export const isIntact = (dog: Dog) => dog.sterilised !== 'yes';
export const canTrackCycle = (dog: Dog) => dog.sex === 'female' && isIntact(dog);
export const isIntactMale = (dog: Dog) => dog.sex === 'male' && isIntact(dog);

// ── Status ──────────────────────────────────────────────────────────────────
export interface PregnancyStatus {
  event: CycleEvent; day: number; daysLeft: number; dueDate: string; dueFrom: string; dueTo: string; overdue: boolean;
}
export interface HeatStatus { event: CycleEvent; day: number; fertile: boolean; endsOn: string }
export interface DogCycleStatus {
  pregnancy?: PregnancyStatus;
  heat?: HeatStatus;
  nextHeat?: { from: string; to: string; inDays: number; basedOn: 'history' | 'typical' };
  lastBirth?: CycleEvent;
}

const byStartDesc = (a: CycleEvent, b: CycleEvent) => b.startDate.localeCompare(a.startDate);

/** The pregnancy currently running, if any (not ended by a birth or an end event). */
export function activePregnancy(events: CycleEvent[], on = today()): PregnancyStatus | undefined {
  const preg = events.filter(e => e.kind === 'pregnancy').sort(byStartDesc)[0];
  if (!preg) return undefined;
  const ended = events.some(e => (e.kind === 'birth' || e.kind === 'pregnancy_end') && e.startDate >= preg.startDate);
  if (ended) return undefined;
  const day = daysBetween(preg.startDate, on) + 1;
  if (day > GESTATION_MAX + 14) return undefined; // forgotten entry: stop showing it after ~11 weeks
  const dueDate = addDays(preg.startDate, GESTATION_DAYS);
  return {
    event: preg, day, daysLeft: daysBetween(on, dueDate), dueDate,
    dueFrom: addDays(preg.startDate, GESTATION_MIN), dueTo: addDays(preg.startDate, GESTATION_MAX),
    overdue: day > GESTATION_MAX,
  };
}

export function cycleStatus(dog: Dog, events: CycleEvent[], on = today()): DogCycleStatus {
  const mine = events.filter(e => e.dogId === dog.id);
  const out: DogCycleStatus = {};
  out.lastBirth = mine.filter(e => e.kind === 'birth').sort(byStartDesc)[0];
  if (!canTrackCycle(dog)) return out;

  out.pregnancy = activePregnancy(mine, on);
  const heats = mine.filter(e => e.kind === 'heat').sort(byStartDesc);
  const last = heats[0];
  if (last && !out.pregnancy) {
    const day = daysBetween(last.startDate, on) + 1;
    const endsOn = last.endDate || addDays(last.startDate, HEAT_LENGTH_DAYS - 1);
    if (day >= 1 && on <= endsOn) out.heat = { event: last, day, fertile: day >= FERTILE_FROM_DAY && day <= FERTILE_TO_DAY, endsOn };
  }

  // Next heat: her own average gap once two heats are logged, otherwise the typical gap for her size.
  if (!out.pregnancy && !out.heat && last) {
    let gap = defaultHeatInterval(dog.breed);
    let basedOn: 'history' | 'typical' = 'typical';
    if (heats.length >= 2) {
      const gaps = heats.slice(0, 4).map((h, i, arr) => (i < arr.length - 1 ? daysBetween(arr[i + 1].startDate, h.startDate) : 0)).filter(g => g > 60 && g < 420);
      if (gaps.length) { gap = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length); basedOn = 'history'; }
    }
    // A birth resets the clock: the next heat usually comes ~4-6 months after whelping.
    const anchor = out.lastBirth && out.lastBirth.startDate > last.startDate ? addDays(out.lastBirth.startDate, 120 - gap) : last.startDate;
    let from = addDays(anchor, gap - 10);
    while (daysBetween(on, addDays(from, 20)) < 0) from = addDays(from, gap); // keep it in the future
    out.nextHeat = { from, to: addDays(from, 20), inDays: Math.max(0, daysBetween(on, from)), basedOn };
  }
  return out;
}

// ── Pregnancy milestones ────────────────────────────────────────────────────
export interface Milestone { day: number; title: string; body: string; urgent?: boolean }
export const PREGNANCY_MILESTONES: Milestone[] = [
  { day: 1,  title: 'Mating day', body: 'Day 1. Keep her calm and away from other males for the rest of her heat.' },
  { day: 25, title: 'Vet check to confirm', body: 'A vet can confirm pregnancy by ultrasound from about day 25-30.' },
  { day: 35, title: 'Belly starts to show', body: 'Weight gain and a firmer belly. Keep walks gentle; no rough play or jumping.' },
  { day: 42, title: 'Increase food gradually', body: 'Ask your vet about switching to a puppy / pregnancy food and feeding smaller meals more often.' },
  { day: 45, title: 'X-ray to count puppies', body: 'From about day 45 a vet X-ray can count the puppies, so you know when she has finished.' },
  { day: 55, title: 'Prepare a whelping box', body: 'A quiet, warm, clean box she can stretch out in. Let her get used to it now.' },
  { day: 58, title: 'Check her temperature', body: 'Twice a day. A drop below about 37.8 °C usually means labour within 24 hours.', urgent: true },
  { day: 63, title: 'Due date', body: 'Most dogs give birth around now. Have your vet’s number ready.', urgent: true },
  { day: 68, title: 'Overdue: call your vet', body: 'If there are no puppies by day 68, or she strains for over an hour with no puppy, see a vet now.', urgent: true },
];
export const nextMilestone = (day: number) => PREGNANCY_MILESTONES.find(m => m.day >= day);

export const HEAT_TIPS = [
  'Walk her on a lead only, away from other dogs, and never leave her alone outside.',
  'Intact males can smell her from far away and may try to get into your yard.',
  'Days 10-18 are when she can get pregnant. Keep her fully separated from males.',
  'Bleeding, a swollen vulva, licking and restlessness are normal. Call your vet if she seems unwell.',
];
export const INTACT_MALE_TIPS = [
  'Keep him on a lead near other dogs; intact males can be pushy or protective.',
  'He may mark, roam, mount or try to escape when a female nearby is in heat.',
  'Keep him away from females in heat unless you plan a mating with your vet.',
  'Older intact males should have a yearly vet check of the testicles and prostate.',
];

// ── Data ────────────────────────────────────────────────────────────────────
const toEvent = (r: any): CycleEvent => ({
  id: r.id, dogId: String(r.dog_id), kind: r.kind, startDate: String(r.start_date).slice(0, 10),
  endDate: r.end_date ? String(r.end_date).slice(0, 10) : undefined, details: r.details || {}, createdAt: r.created_at,
});

export async function fetchCycleEvents(dogIds: string[]): Promise<{ events: CycleEvent[]; error?: string }> {
  if (!dogIds.length) return { events: [] };
  const { data, error } = await supabase.from('dog_cycle_events').select('*').in('dog_id', dogIds).order('start_date', { ascending: false });
  if (error) return { events: [], error: /relation|does not exist|schema cache/i.test(error.message) ? 'setup' : error.message };
  return { events: (data ?? []).map(toEvent) };
}

export async function addCycleEvent(dogId: string, kind: CycleKind, startDate: string, details: Record<string, unknown> = {}, endDate?: string): Promise<{ event?: CycleEvent; error?: string }> {
  const { data, error } = await supabase.from('dog_cycle_events')
    .insert({ dog_id: dogId, kind, start_date: startDate, end_date: endDate ?? null, details }).select().single();
  if (error) return { error: error.message };
  return { event: toEvent(data) };
}

export async function deleteCycleEvent(id: string): Promise<string | null> {
  const { error } = await supabase.from('dog_cycle_events').delete().eq('id', id);
  return error ? error.message : null;
}

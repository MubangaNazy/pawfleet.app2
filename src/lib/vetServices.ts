// Vet services: one list for owners (Vet Care booking) and vets (their own prices in Clinic Profile).
// Each clinic sets its own price per service, or switches a service off. Clinics that are not on
// PawFleet, or have not set a price, show the guide price.
import type { User } from '../types';

export interface VetService {
  id: string;
  label: string;
  icon: string;
  guidePrice: number;
  color: string;
  includes: string[];
}

export const VET_SERVICES: VetService[] = [
  { id: 'checkup',     label: 'General Checkup', icon: '🩺', guidePrice: 450, color: '#2B8A50', includes: ['Full physical exam', 'Vital signs check', 'Health report'] },
  { id: 'vaccination', label: 'Vaccination',     icon: '💉', guidePrice: 650, color: '#0891B2', includes: ['Rabies', 'Parvovirus', 'Distemper', 'Bordetella'] },
  { id: 'dental',      label: 'Dental Care',     icon: '🦷', guidePrice: 750, color: '#7C3AED', includes: ['Teeth cleaning', 'Oral exam', 'Professional scaling'] },
  { id: 'deworming',   label: 'Deworming',       icon: '💊', guidePrice: 350, color: '#B45309', includes: ['Internal parasites', 'Prevention treatment', '3-month plan'] },
  { id: 'emergency',   label: 'Emergency Visit', icon: '🚨', guidePrice: 800, color: '#DC2626', includes: ['Urgent care', 'Injury treatment', 'Priority booking'] },
];

/** A clinic's price list: number = offered at that price, null = not offered, missing = guide price. */
export type VetPriceList = Record<string, number | null>;

export const vetPriceList = (vet?: Pick<User, 'pricing'> | null): VetPriceList =>
  ((vet?.pricing as { vetServices?: VetPriceList } | undefined)?.vetServices) ?? {};

/** This clinic's price for a service: a number, or null when the clinic does not offer it. */
export function vetPrice(service: VetService, vet?: Pick<User, 'pricing'> | null): number | null {
  const list = vetPriceList(vet);
  if (!(service.id in list)) return service.guidePrice;
  const v = list[service.id];
  return v == null ? null : Number(v);
}

export const hasOwnPrices = (vet?: Pick<User, 'pricing'> | null) => Object.keys(vetPriceList(vet)).length > 0;

// ── Sedation (aggressive animal) ────────────────────────────────────────────
export const GUIDE_SEDATION_FEE = 600;
/** The clinic's own sedation fee (set in My Services), else the guide fee. */
export const vetSedationFee = (vet?: Pick<User, 'pricing'> | null): number => {
  const v = (vet?.pricing as { sedationFee?: number } | undefined)?.sedationFee;
  return typeof v === 'number' && v > 0 ? v : GUIDE_SEDATION_FEE;
};

// ── Walker transport to the clinic ──────────────────────────────────────────
// Priced like Lusaka ride-hailing (Yango city trips run about K25-45): a pickup fee plus a rate per km of
// road, for the trip there and back. Road distance is estimated from the straight line (roads in Lusaka
// run ~30% longer than the crow flies). Owner's decision 2026-12-06: K20 + K6/km, return trip, minimum K60.
export const TRANSPORT = { base: 20, perKm: 6, roadFactor: 1.3, returnTrip: true, minimum: 60 };

export function transportQuote(straightKm: number): { roadKm: number; fee: number } {
  const roadKm = Math.round(straightKm * TRANSPORT.roadFactor * 10) / 10;
  const oneWay = TRANSPORT.base + TRANSPORT.perKm * roadKm;
  const raw = TRANSPORT.returnTrip ? oneWay * 2 : oneWay;
  return { roadKm, fee: Math.max(TRANSPORT.minimum, Math.ceil(raw / 5) * 5) };
}

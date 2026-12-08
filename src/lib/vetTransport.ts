// Vet trips: a walker takes the pet to a vet appointment and brings it home.
//
// A vet booking that asks for a walker creates a separate job (a walks row whose notes start with
// "VET TRANSPORT:"), linked to the appointment with "VetBookingId: <id>". It is an ordinary open job for
// approved walkers (pickup = owner's pin, scheduled = pickup time, earning = the transport fee).
// For a clinic on PawFleet the trip carries WAITING_CLINIC| until the clinic accepts the appointment, so
// walkers never see a trip for a time that may still move. Accept / move / cancel keep the trip in step.
import type { User, Walk, AppNotification } from '../types';
import { isWalker } from './providers';

export const PICKUP_LEAD_MIN = 30;   // walker collects the pet this long before the appointment
const WAITING = 'WAITING_CLINIC|';

export const isVetTrip = (w: Pick<Walk, 'notes'>) => /^VET TRANSPORT:/.test(w.notes ?? '');
export const tripWaiting = (w: Pick<Walk, 'notes'>) => (w.notes ?? '').includes(WAITING);
export const pickupTimeFor = (appointmentISO: string) => new Date(new Date(appointmentISO).getTime() - PICKUP_LEAD_MIN * 60000).toISOString();

const line = (notes: string, key: string) => notes.match(new RegExp(`^${key}: (.+)$`, 'm'))?.[1]?.trim() ?? '';

/** What a walker needs to know about a vet trip. */
export function vetTripInfo(w: Pick<Walk, 'notes' | 'scheduledDate'>) {
  const n = w.notes ?? '';
  const appt = line(n, 'Appointment');
  const geo = line(n, 'ClinicGeo').split(',').map(Number);
  return {
    clinic: line(n, 'Clinic') || 'the vet clinic',
    address: line(n, 'Clinic address'),
    clinicPhone: line(n, 'Clinic phone'),
    service: line(n, 'Service'),
    appointment: appt ? new Date(appt) : null,
    pickup: new Date(w.scheduledDate),
    clinicPos: geo.length === 2 && geo.every(Number.isFinite) ? geo as [number, number] : null,
    km: line(n, 'Trip'),
    waiting: n.includes(WAITING),
  };
}

export function vetTripNotes(o: {
  service: string; clinic: string; address: string; phone?: string; clinicPos?: [number, number] | null;
  appointmentISO: string; vetBookingId: string; vetId?: string; roadKm?: number | null; dogsTag?: string; aggressive?: boolean; waiting: boolean;
}) {
  return [
    `VET TRANSPORT: ${o.service} at ${o.clinic}`,
    o.waiting ? WAITING : null,
    `VetBookingId: ${o.vetBookingId}`,
    o.vetId ? `VetId: ${o.vetId}` : null,
    `Service: ${o.service}`,
    `Appointment: ${o.appointmentISO}`,
    `Clinic: ${o.clinic}`,
    `Clinic address: ${o.address}`,
    o.phone ? `Clinic phone: ${o.phone}` : null,
    o.clinicPos ? `ClinicGeo: ${o.clinicPos[0].toFixed(5)},${o.clinicPos[1].toFixed(5)}` : null,
    o.roadKm ? `Trip: about ${o.roadKm} km each way, wait at the clinic and bring the pet home` : 'Trip: take the pet to the clinic, wait, and bring it home',
    o.aggressive ? '⚠️ Aggressive animal: muzzle and extra care needed' : null,
    o.dogsTag || null,
  ].filter(Boolean).join('\n');
}

export const findTrip = (walks: Walk[], vetBookingId: string) =>
  walks.find(w => isVetTrip(w) && (w.notes ?? '').includes(`VetBookingId: ${vetBookingId}`) && w.status !== 'cancelled' && w.status !== 'completed');

type Notify = (userId: string, type: AppNotification['type'], title: string, body: string, data?: Record<string, string>) => void;
type Update = (id: string, updates: Partial<Walk>) => void;

/** Tell approved walkers a vet trip is open. */
export function announceTrip(trip: Walk, users: User[], notify: Notify, dogName: string) {
  const info = vetTripInfo(trip);
  const when = info.appointment?.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) ?? '';
  users.filter(isWalker).forEach(w => notify(w.id, 'walk_booked', 'Vet trip available 🏥🚗',
    `Take ${dogName} to ${info.clinic}${when ? ` for ${when}` : ''} and back. K${trip.walkerEarning} earning.`, { walkId: trip.id }));
}

/** The clinic accepted (or the owner accepted a new time): open the trip to walkers at that time. */
export function releaseTrip(walks: Walk[], vetBooking: Walk, appointmentISO: string, update: Update, users: User[], notify: Notify, dogName: string) {
  const trip = findTrip(walks, vetBooking.id);
  if (!trip) return;
  const notes = (trip.notes ?? '').replace(`\n${WAITING}`, '').replace(WAITING, '').replace(/^Appointment: .+$/m, `Appointment: ${appointmentISO}`);
  const pickup = pickupTimeFor(appointmentISO);
  const moved = pickup !== trip.scheduledDate;
  update(trip.id, { notes, scheduledDate: pickup });
  const updated = { ...trip, notes, scheduledDate: pickup };
  if (trip.walkerId) {
    if (moved) notify(trip.walkerId, 'walk_booked', 'Vet trip time changed 🕑', `The vet appointment for ${dogName} moved. Pick up at ${new Date(pickup).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.`, { walkId: trip.id });
  } else if (tripWaiting(trip)) {
    announceTrip(updated, users, notify, dogName);
  }
}

/** The appointment may move (clinic suggested another time, owner asked for another): hold the trip again. */
export function holdTrip(walks: Walk[], vetBooking: Walk, update: Update, notify: Notify, dogName: string) {
  const trip = findTrip(walks, vetBooking.id);
  if (!trip || tripWaiting(trip)) return;
  if (trip.walkerId) {
    notify(trip.walkerId, 'walk_booked', 'Vet trip may move', `The vet appointment for ${dogName} is being moved. We'll tell you the new pickup time.`, { walkId: trip.id });
    return; // keep the walker on it; releaseTrip will send the new time
  }
  update(trip.id, { notes: (trip.notes ?? '').replace(/^(VET TRANSPORT: .+)$/m, `$1\n${WAITING}`) });
}

/** The appointment was cancelled or declined: cancel the trip too. */
export function cancelTrip(walks: Walk[], vetBooking: Walk, update: Update, notify: Notify, dogName: string) {
  const trip = findTrip(walks, vetBooking.id);
  if (!trip || trip.status === 'active') return;
  update(trip.id, { status: 'cancelled' });
  if (trip.walkerId) notify(trip.walkerId, 'walk_cancelled', 'Vet trip cancelled', `The vet appointment for ${dogName} was cancelled, so the trip is off.`, { walkId: trip.id });
}

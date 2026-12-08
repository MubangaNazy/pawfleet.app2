// "We couldn't find a walker": a booking nobody accepted in time is cancelled and the owner is told to book again.
//
//   Instant booking (start time = when it was booked): nobody accepted within 10 minutes.
//   Scheduled booking: nobody accepted by 15 minutes before the start time.
//
// Not touched: vet appointments (the clinic answers those), vet trips still waiting for the clinic,
// and prepaid plan visits (money was taken, so the team follows up instead of auto-cancelling).
// The same rule runs in api/cron/reminders.js (section 3b) so it also happens while the owner's app is closed.
import type { Walk } from '../types';

export const INSTANT_WAIT_MIN = 10;
export const SCHEDULED_CUTOFF_MIN = 15;
export const NO_WALKER_LINE = 'NO_WALKER: nobody accepted in time';

export const isNoWalkerCancel = (w: Pick<Walk, 'status' | 'notes'>) =>
  w.status === 'cancelled' && (w.notes ?? '').includes('NO_WALKER:');

export function isInstantBooking(w: Pick<Walk, 'scheduledDate' | 'createdAt'>) {
  if (!w.createdAt) return false;
  return Math.abs(new Date(w.scheduledDate).getTime() - new Date(w.createdAt).getTime()) < 5 * 60000;
}

/** When this booking runs out of time to find a walker (ms), or null if the rule doesn't apply. */
export function noWalkerDeadline(w: Walk): number | null {
  if (w.status !== 'pending') return null;
  const n = w.notes ?? '';
  if (/^VET BOOKING:/.test(n) || n.includes('WAITING_CLINIC|') || w.paidAt || !w.createdAt) return null;
  if (isInstantBooking(w)) return new Date(w.createdAt!).getTime() + INSTANT_WAIT_MIN * 60000;
  return new Date(w.scheduledDate).getTime() - SCHEDULED_CUTOFF_MIN * 60000;
}

export const noWalkerDue = (w: Walk, now = Date.now()) => {
  const d = noWalkerDeadline(w);
  return d !== null && now >= d;
};

export function noWalkerMessage(w: Pick<Walk, 'notes'>) {
  const n = w.notes ?? '';
  if (/^VET TRANSPORT:/.test(n)) return {
    title: 'No walker for the vet trip 🚗',
    body: "We couldn't find a walker to take your pet to the vet. Please take your pet yourself, or call the clinic to move the appointment.",
  };
  const kind = /^GROOMING:/.test(n) ? 'groomer' : /^TRAINING:/.test(n) ? 'trainer' : 'walker';
  return {
    title: `No ${kind} found 😔`,
    body: `Sorry, we couldn't find a ${kind} in time, so your booking was cancelled. Please book again, or choose a later time.`,
  };
}

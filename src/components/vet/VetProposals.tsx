import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CalendarClock, Check, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { walkDogNames } from '../../lib/multiDog';
import { proposedTime, withProposal } from '../../lib/vetSchedule';
import { releaseTrip, cancelTrip } from '../../lib/vetTransport';
import VetSlotPicker from './VetSlotPicker';
import type { Walk } from '../../types';

const when = (d: Date) => format(d, "EEE d MMM 'at' HH:mm");
const vetIdOf = (w: Walk) => (w.notes ?? '').match(/VetId: ([0-9a-f-]{36})/)?.[1] ?? w.walkerId ?? '';

/** Owner side: a clinic suggested a different time for a vet visit. Accept it, pick another free time, or cancel. */
export default function VetProposals() {
  const { data, currentUser, updateWalk, sendNotification } = useApp();
  const [picking, setPicking] = useState<Walk | null>(null);
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');

  const list = data.walks.filter(w => w.ownerId === currentUser?.id && w.status === 'pending' && /^VET BOOKING:/.test(w.notes ?? '') && proposedTime(w));
  if (list.length === 0) return null;

  const tellVet = (w: Walk, title: string, body: string) => {
    const vetId = vetIdOf(w);
    if (vetId) sendNotification(vetId, 'vet_update', title, body, { walkId: w.id, url: '/vet/schedule' });
  };
  const pets = (w: Walk) => walkDogNames(w, data.dogs);
  const vetOf = (w: Walk) => data.users.find(u => u.id === vetIdOf(w));

  return (
    <div className="space-y-2">
      {list.map(w => {
        const at = proposedTime(w)!;
        const vet = vetOf(w);
        return (
          <div key={w.id} className="rounded-2xl border-2 border-[#99F6E4] bg-[#F0FDFA] p-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shrink-0"><CalendarClock className="w-5 h-5 text-teal-700" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-extrabold text-ink">{vet?.name ?? 'The clinic'} suggested a new time</p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  For {pets(w)}: <span className="line-through text-ink-muted">{when(parseISO(w.scheduledDate))}</span> → <b className="text-teal-800">{when(at)}</b>
                </p>
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <button type="button" className="flex-1 h-9 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1" style={{ background: '#0F766E' }}
                onClick={() => {
                  updateWalk(w.id, { status: 'assigned', scheduledDate: at.toISOString(), notes: withProposal(w.notes ?? '', null) });
                  releaseTrip(data.walks, w, at.toISOString(), updateWalk, data.users, sendNotification, pets(w));
                  tellVet(w, 'New time accepted ✅', `${currentUser?.name ?? 'The owner'} accepted ${when(at)} for ${pets(w)}.`);
                }}><Check className="w-3.5 h-3.5" /> Accept</button>
              <button type="button" className="flex-1 h-9 rounded-xl text-xs font-bold border-2 border-[#99F6E4] text-teal-800 bg-white"
                onClick={() => { setPicking(w); setDay(''); setTime(''); }}>Pick another time</button>
              <button type="button" aria-label="Cancel booking" className="h-9 px-3 rounded-xl text-xs font-bold border-2 border-red-100 text-red-600 bg-white flex items-center gap-1"
                onClick={() => {
                  if (!window.confirm('Cancel this vet booking?')) return;
                  updateWalk(w.id, { status: 'cancelled', notes: withProposal(w.notes ?? '', null) });
                  cancelTrip(data.walks, w, updateWalk, sendNotification, pets(w));
                  tellVet(w, 'Vet booking cancelled', `${currentUser?.name ?? 'The owner'} cancelled the visit for ${pets(w)}.`);
                }}><X className="w-3.5 h-3.5" /> Cancel</button>
            </div>
          </div>
        );
      })}

      {picking && (
        <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/40" onClick={() => setPicking(null)}>
          <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 max-h-[85dvh] overflow-y-auto"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }} onClick={e => e.stopPropagation()}>
            <p className="text-base font-extrabold text-ink mb-3">Pick another time</p>
            <VetSlotPicker vet={vetOf(picking)} clinicName={vetOf(picking)?.name} date={day} time={time}
              minDate={format(new Date(), 'yyyy-MM-dd')} onDate={setDay} onTime={setTime} />
            <button type="button" disabled={!day || !time}
              onClick={() => {
                const at = new Date(`${day}T${time}:00`);
                updateWalk(picking.id, { status: 'pending', scheduledDate: at.toISOString(), notes: withProposal(picking.notes ?? '', null) });
                tellVet(picking, 'New time requested 🕑', `${currentUser?.name ?? 'The owner'} asked for ${when(at)} for ${pets(picking)} instead.`);
                setPicking(null);
              }}
              className="w-full h-11 rounded-xl text-white text-sm font-bold mt-4 disabled:opacity-40" style={{ background: '#0F766E' }}>Send new request</button>
          </div>
        </div>
      )}
    </div>
  );
}

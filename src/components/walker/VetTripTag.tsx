import { format } from 'date-fns';
import type { Walk } from '../../types';
import { isVetTrip, vetTripInfo } from '../../lib/vetTransport';

/** Makes a vet trip unmistakable on a walker's job card: "VET TRIP, not a walk" + appointment time. */
export default function VetTripTag({ walk, detailed = false }: { walk: Walk; detailed?: boolean }) {
  if (!isVetTrip(walk)) return null;
  const t = vetTripInfo(walk);
  return (
    <div className={detailed ? 'rounded-2xl border-2 border-[#99F6E4] bg-[#F0FDFA] p-3.5 space-y-1.5' : 'mt-1'}>
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide text-white" style={{ background: '#0F766E' }}>
        🏥 VET TRIP · NOT A WALK
      </span>
      {t.appointment && (
        <p className={`${detailed ? 'text-sm' : 'text-[11px]'} font-semibold text-teal-800`}>
          Appointment {format(t.appointment, 'EEE d MMM, HH:mm')} at {t.clinic}
        </p>
      )}
      {detailed && (
        <>
          <p className="text-xs text-teal-900">Pick up the pet at <b>{format(t.pickup, 'HH:mm')}</b>, take it to the clinic, wait during the visit, then bring it home.</p>
          {t.address && <p className="text-xs text-ink-secondary">📍 {t.address}</p>}
          {t.service && <p className="text-xs text-ink-secondary">Visit: {t.service}</p>}
          {t.km && <p className="text-xs text-ink-secondary">{t.km.replace(/^about/, 'About')}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            {t.clinicPos && (
              <a href={`https://maps.google.com/?q=${t.clinicPos[0]},${t.clinicPos[1]}`} target="_blank" rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg text-[11px] font-bold text-white flex items-center" style={{ background: '#0F766E' }}>Clinic on map</a>
            )}
            {t.clinicPhone && <a href={`tel:${t.clinicPhone}`} className="h-8 px-3 rounded-lg text-[11px] font-bold border-2 border-[#99F6E4] text-teal-800 flex items-center">Call clinic</a>}
          </div>
        </>
      )}
    </div>
  );
}

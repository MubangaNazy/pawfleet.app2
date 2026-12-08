import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { CheckCircle2, MessageCircle, Phone, Stethoscope } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import TripNavigator, { type TripStop } from '../../components/map/TripNavigator';
import PickupPhotoSheet from '../../components/walker/PickupPhotoSheet';
import { useWalkRoom, startWalkSession, setWalkPlan, takeWalkTrail } from '../../lib/liveTracking';
import { LatLng, haversineKm, isValidCoord } from '../../lib/geo';
import { vetTripInfo } from '../../lib/vetTransport';
import { walkDogNames } from '../../lib/multiDog';
import type { TravelMode } from '../../lib/routing';
import type { Walk } from '../../types';

/** Where the walker is in a vet trip. Kept on the phone so reopening the app lands on the right step. */
type Leg = 'pickup' | 'clinic' | 'visit' | 'home';
const legKey = (id: string) => `pf_vettrip_leg_${id}`;
const modeKey = 'pf_trip_mode';

/**
 * A vet trip, step by step: 1. go to the owner and pick up the pet, 2. take it to the clinic and wait
 * during the visit, 3. bring it home. Each step has its own route on the map; the clinic is always shown.
 */
export default function VetTripNav({ walk }: { walk: Walk }) {
  const navigate = useNavigate();
  const { data, currentUser, startWalk, endWalk, sendNotification } = useApp();
  const info = vetTripInfo(walk);
  const owner = data.users.find(u => u.id === walk.ownerId);
  const pets = walkDogNames(walk, data.dogs);
  const vetId = (walk.notes ?? '').match(/VetId: ([0-9a-f-]{36})/)?.[1];
  const home: LatLng | null = isValidCoord(walk.startLocation?.lat, walk.startLocation?.lng)
    ? [walk.startLocation!.lat!, walk.startLocation!.lng!] : null;

  const [leg, setLegState] = useState<Leg>(() => {
    if (walk.status !== 'active') return 'pickup';
    return (localStorage.getItem(legKey(walk.id)) as Leg) || 'clinic';
  });
  const setLeg = (l: Leg) => { setLegState(l); try { localStorage.setItem(legKey(walk.id), l); } catch { /* private mode */ } };
  const [mode, setModeState] = useState<TravelMode>(() => {
    const saved = localStorage.getItem(modeKey) as TravelMode | null;
    if (saved) return saved;
    return home && info.clinicPos && haversineKm(home, info.clinicPos) > 2 ? 'car' : 'walk';
  });
  const setMode = (m: TravelMode) => { setModeState(m); try { localStorage.setItem(modeKey, m); } catch { /* */ } };
  const [pos, setPos] = useState<LatLng | null>(null);
  const [ownerPos, setOwnerPos] = useState<LatLng | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const active = walk.status === 'active';
  // Before pickup: share my position with the owner on the walk channel (as for a walk).
  const lastSent = useRef(0);
  const { send } = useWalkRoom(active ? undefined : walk.id, {
    onOwnerPos: m => setOwnerPos([m.lat, m.lng]),
    onReady: () => send('hello'),
  });
  // After pickup: the app-wide session records the trip and keeps the owner's map live.
  useEffect(() => {
    if (!active) return;
    startWalkSession({ walkId: walk.id, startMs: walk.startTime ? new Date(walk.startTime).getTime() : Date.now(), minutes: 120, pickup: home, noPlan: true });
  }, [active, walk.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (walk.status === 'completed' || walk.status === 'cancelled') localStorage.removeItem(legKey(walk.id)); }, [walk.status, walk.id]);

  const onPos = (p: LatLng) => {
    setPos(p);
    if (!active && Date.now() - lastSent.current > 3000) { lastSent.current = Date.now(); send('walker-pos', { lat: p[0], lng: p[1] }); }
  };

  const stops: TripStop[] = useMemo(() => [
    { id: 'pickup', label: `Pick up ${pets}`, detail: walk.startLocation?.address || owner?.name, pos: leg === 'pickup' ? (ownerPos ?? home) : home, kind: 'pickup', dueAt: new Date(walk.scheduledDate) },
    { id: 'clinic', label: info.clinic, detail: info.address || undefined, pos: info.clinicPos, kind: 'vet', dueAt: info.appointment },
    { id: 'home', label: `Bring ${pets} home`, detail: walk.startLocation?.address, pos: home, kind: 'dog' },
  ], [leg, ownerPos, home?.[0], home?.[1], info.clinicPos?.[0], info.clinicPos?.[1], pets]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = leg === 'pickup' ? 0 : leg === 'home' ? 2 : 1;
  const near = (p: LatLng | null) => !!(pos && p && haversineKm(pos, p) < 0.08);

  const tell = (title: string, body: string) => {
    if (walk.ownerId) sendNotification(walk.ownerId, 'walk_started', title, body, { walkId: walk.id });
  };

  const picked = () => {
    setPhotoOpen(false);
    const loc = pos ? { lat: pos[0], lng: pos[1] } : home ? { lat: home[0], lng: home[1] } : { lat: 0, lng: 0 };
    startWalk(walk.id, loc);
    setLeg('clinic');
  };
  const atClinic = () => {
    setLeg('visit');
    tell('At the vet 🏥', `${currentUser?.name ?? 'Your walker'} arrived at ${info.clinic} with ${pets}.`);
    if (vetId) sendNotification(vetId, 'vet_update', 'Patient has arrived', `${pets} is here with ${currentUser?.name ?? 'the walker'} for the ${info.appointment ? format(info.appointment, 'HH:mm') : ''} appointment.`, { walkId: walk.id });
  };
  const visitDone = () => {
    setLeg('home');
    tell('On the way home 🏠', `The vet visit is done. ${currentUser?.name ?? 'Your walker'} is bringing ${pets} home.`);
  };
  const finish = () => {
    if (!window.confirm(`Is ${pets} home with the owner?`)) return;
    setBusy(true);
    const loc = pos ? { lat: pos[0], lng: pos[1] } : home ? { lat: home[0], lng: home[1] } : { lat: 0, lng: 0 };
    endWalk(walk.id, loc, takeWalkTrail(walk.id));
    localStorage.removeItem(legKey(walk.id));
    navigate('/walker/walks');
  };

  const leaveBy = (legs: { min: number | null }[]) => {
    const toPickup = legs[0]?.min;
    if (leg !== 'pickup' || toPickup == null) return null;
    return new Date(new Date(walk.scheduledDate).getTime() - toPickup * 60000);
  };

  const big = 'flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-sm font-extrabold text-white active:scale-[0.98]';
  const action = (() => {
    if (leg === 'pickup') return (
      <button type="button" onClick={() => setPhotoOpen(true)} className={big}
        style={{ background: near(stops[0].pos) ? 'linear-gradient(135deg,#1B4332,#2B8A50)' : '#1B4332' }}>
        <CheckCircle2 className="w-4 h-4" /> I've picked up {pets}
      </button>
    );
    if (leg === 'clinic') return (
      <button type="button" onClick={atClinic} className={big} style={{ background: near(info.clinicPos) ? 'linear-gradient(135deg,#0F766E,#0891B2)' : '#0F766E' }}>
        <Stethoscope className="w-4 h-4" /> Arrived at the clinic
      </button>
    );
    if (leg === 'visit') return (
      <button type="button" onClick={visitDone} className={big} style={{ background: '#0F766E' }}>
        <CheckCircle2 className="w-4 h-4" /> Visit done, head home
      </button>
    );
    return (
      <button type="button" disabled={busy} onClick={finish} className={big} style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
        <CheckCircle2 className="w-4 h-4" /> {pets} is home, finish trip
      </button>
    );
  })();

  return (
    <>
      <TripNavigator
        title={leg === 'pickup' ? 'Vet trip · step 1 of 3' : leg === 'home' ? 'Vet trip · step 3 of 3' : 'Vet trip · step 2 of 3'}
        subtitle={leg === 'pickup' ? `Pick up ${pets}` : leg === 'clinic' ? `To ${info.clinic}` : leg === 'visit' ? `At ${info.clinic}` : 'Back home'}
        stops={stops} current={current} mode={mode} onModeChange={setMode} sessionKey={walk.id} onPos={onPos}
        onRoute={r => { if (active) setWalkPlan({ points: r.points, distanceKm: r.distanceKm, durationMin: r.durationMin, source: r.source, maneuvers: r.maneuvers }); }}
        banner={legs => {
          const lb = leaveBy(legs);
          return (
            <div className="rounded-2xl border-2 border-[#99F6E4] bg-[#F0FDFA] px-3 py-2 mb-2">
              <p className="text-[10px] font-extrabold tracking-wide text-teal-700">🏥 VET TRIP · NOT A WALK</p>
              <p className="text-xs font-semibold text-teal-900">
                {info.appointment ? `Appointment ${format(info.appointment, "EEE d MMM 'at' HH:mm")}` : 'Vet appointment'}
                {` · pick up at ${format(new Date(walk.scheduledDate), 'HH:mm')}`}
              </p>
              {lb && <p className={`text-[11px] font-bold ${lb.getTime() < Date.now() ? 'text-red-600' : 'text-teal-800'}`}>{lb.getTime() < Date.now() ? 'Leave now to be on time' : `Leave by ${format(lb, 'HH:mm')}`}</p>}
              {leg === 'visit' && <p className="text-[11px] text-teal-800 mt-0.5">Wait with {pets} during the visit. Tap "Visit done" when the clinic is finished.</p>}
              {!info.clinicPos && <p className="text-[11px] text-amber-700 mt-0.5">The clinic has no map pin. Use the address{info.clinicPhone ? ' or call them' : ''}.</p>}
            </div>
          );
        }}
        footer={
          <div className="flex items-center gap-2">
            <Link to={`/walker/chat/${walk.id}`} aria-label="Chat with owner" className="w-12 h-12 rounded-2xl flex items-center justify-center bg-[#EBF5EF] shrink-0">
              <MessageCircle className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </Link>
            {(leg === 'pickup' || leg === 'home' ? owner?.phone : info.clinicPhone || owner?.phone) && (
              <a href={`tel:${leg === 'pickup' || leg === 'home' ? owner?.phone : info.clinicPhone || owner?.phone}`}
                aria-label={leg === 'pickup' || leg === 'home' ? 'Call owner' : 'Call clinic'}
                className="w-12 h-12 rounded-2xl flex items-center justify-center bg-[#EBF5EF] shrink-0">
                <Phone className="w-5 h-5" style={{ color: '#2B8A50' }} />
              </a>
            )}
            {action}
          </div>
        }
      />
      {photoOpen && <PickupPhotoSheet walk={walk} onContinue={picked} onClose={() => setPhotoOpen(false)} />}
    </>
  );
}

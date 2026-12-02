import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Navigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Loader2, MapPin, Pin, CalendarDays, Clock } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getPlan } from '../../lib/plans';
import { isWalker } from '../../lib/providers';
import { dogsTag, multiDogPrice, MAX_DOGS_PER_WALK } from '../../lib/multiDog';
import { geocodeAddress, reverseGeocode } from '../../lib/geocode';
import { formatKm, haversineKm, isValidCoord, type LatLng } from '../../lib/geo';
import PinDropPicker from '../../components/map/PinDropPicker';
import PaymentModal from '../../components/ui/PaymentModal';

// Monthly checkout for the Dog Walking and Dog Care plans (grooming plans live in HomeGrooming).
// Every session is booked as its own walk row tagged PLAN:<id>|VISIT:k/n|, then the whole month is paid
// up front (api/payments.js, kind "plan"). Finishing a prepaid session never asks the owner to pay again.

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CARE_EXTRA_DOG_RATE = 0.25;   // a drop-in for a second dog at the same home costs 25% more
const MAX_VACATION_VISITS = 60;
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const weekday = (d: string) => new Date(`${d}T12:00:00`).getDay();
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

interface Session { date: string; time: string }

export default function PlanCheckout() {
  const { planId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { currentUser, data, createWalkAsync, updateWalk } = useApp();
  const plan = getPlan(planId);

  const myDogs = data.dogs.filter(d => d.ownerId === currentUser?.id);
  const [option, setOption] = useState(() => Math.min(Number(params.get('option')) || 0, (plan?.options.length ?? 1) - 1));
  const [dogIds, setDogIds] = useState<string[]>(myDogs[0] ? [myDogs[0].id] : []);
  const [start, setStart] = useState(addDays(todayStr(), 1));
  const [days, setDays] = useState<number[]>([1, 3, 5]);          // Mon, Wed, Fri
  const [time, setTime] = useState('08:00');
  const [endDate, setEndDate] = useState(addDays(todayStr(), 5)); // vacation
  const [perDay, setPerDay] = useState(2);
  const [dayTimes, setDayTimes] = useState(['08:00', '17:00', '12:00']);
  const [address, setAddress] = useState('');
  const [coords, setCoords] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [careNotes, setCareNotes] = useState('');
  const [emergency, setEmergency] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [group, setGroup] = useState<{ id: string; walkIds: string[]; amount: number } | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [decide, setDecide] = useState(false);
  const [done, setDone] = useState<'paid' | 'unpaid' | ''>('');

  useEffect(() => { if (!dogIds.length && myDogs[0]) setDogIds([myDogs[0].id]); }, [myDogs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const isCare = plan?.id === 'dog-care';
  const vacation = isCare && option === 1;
  const weekdays = plan?.id === 'walking' && option === 1;       // every weekday
  const perWeek = weekdays ? 5 : 3;
  const sessionsTarget = plan?.id === 'walking' ? (option === 1 ? 20 : 12) : 12;
  const opt = plan?.options[option];

  useEffect(() => { if (weekdays) setDays([1, 2, 3, 4, 5]); else if (days.length === 5) setDays([1, 3, 5]); }, [weekdays]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which dates (and times) the plan books.
  const sessions: Session[] = useMemo(() => {
    if (!plan || !opt) return [];
    if (vacation) {
      const out: Session[] = [];
      for (let d = start; d <= endDate && out.length < MAX_VACATION_VISITS; d = addDays(d, 1)) {
        dayTimes.slice(0, perDay).forEach(t => out.push({ date: d, time: t }));
      }
      return out.slice(0, MAX_VACATION_VISITS);
    }
    if (days.length !== perWeek) return [];
    const out: Session[] = [];
    for (let d = start, guard = 0; out.length < sessionsTarget && guard < 60; d = addDays(d, 1), guard++) {
      if (days.includes(weekday(d))) out.push({ date: d, time });
    }
    return out;
  }, [plan, opt, vacation, start, endDate, perDay, dayTimes, days, perWeek, sessionsTarget, time]);

  const dogCount = Math.max(1, dogIds.length);
  const basePerSession = !opt ? 0 : vacation ? opt.price : Math.round(opt.price / sessionsTarget);
  const perSession = isCare ? Math.round(basePerSession * (1 + CARE_EXTRA_DOG_RATE * (dogCount - 1))) : multiDogPrice(basePerSession, dogCount);
  const total = perSession * sessions.length;
  const maxDogs = isCare ? 4 : MAX_DOGS_PER_WALK;

  const providers = useMemo(() => data.users.filter(isWalker).map(u => {
    const pos: LatLng | null = isValidCoord(u.serviceLat, u.serviceLng) ? [u.serviceLat!, u.serviceLng!] : isValidCoord(u.onlineLat, u.onlineLng) ? [u.onlineLat!, u.onlineLng!] : null;
    return { user: u, distKm: coords && pos ? haversineKm(coords, pos) : null };
  }).sort((a, b) => (a.distKm ?? 1e9) - (b.distKm ?? 1e9)).slice(0, 6), [data.users, coords]);

  if (!plan || plan.id === 'grooming') return <Navigate to={plan ? '/owner/grooming?plan=monthly' : '/owner'} replace />;

  const useLocation = () => {
    if (!('geolocation' in navigator)) { setError('This device has no GPS. Type your address.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async p => {
      const pt: LatLng = [p.coords.latitude, p.coords.longitude];
      setCoords(pt); setAddress(await reverseGeocode(pt[0], pt[1])); setLocating(false);
    }, () => { setLocating(false); setError('Could not get your location. Type your address instead.'); }, { enableHighAccuracy: true, timeout: 12000 });
  };

  const dogNames = dogIds.map(id => myDogs.find(d => d.id === id)?.name).filter(Boolean).join(' & ') || 'Dog';
  const problem = !dogIds.length ? 'Choose at least one dog.'
    : !vacation && days.length !== perWeek ? `Choose ${perWeek} days of the week.`
    : vacation && endDate < start ? 'The end date is before the start date.'
    : !sessions.length ? 'Pick your dates.'
    : address.trim().length < 4 ? (isCare ? 'Enter your home address.' : 'Enter the pickup address.')
    : '';

  const book = async () => {
    if (problem || !currentUser || busy) { if (problem) setError(problem); return; }
    setError('');
    let pt = coords;
    if (!pt) pt = await geocodeAddress(address.trim());
    const id = newId();
    const created: string[] = [];
    for (let i = 0; i < sessions.length; i++) {
      setBusy(`Booking ${i + 1} of ${sessions.length}…`);
      const s = sessions[i];
      const tags = `PLAN:${id}|VISIT:${i + 1}/${sessions.length}|${vacation ? 'ONEOFF|' : ''}${dogsTag(dogIds)}`;
      const notes = isCare
        ? `DOG CARE: Drop-in visit — ${dogNames}\n${tags}\nAddress: ${address.trim()}\nPlan: ${opt!.label}, visit ${i + 1}/${sessions.length} (paid in advance)`
          + (careNotes.trim() ? `\nCare notes: ${careNotes.trim()}` : '') + (emergency.trim() ? `\nEmergency contact: ${emergency.trim()}` : '')
        : `PICKUP:manual|DURATION:30|${tags}Plan: ${opt!.label}, walk ${i + 1}/${sessions.length} (paid in advance)`;
      const res = await createWalkAsync({
        dogId: dogIds[0], ownerId: currentUser.id, walkerId: providerId || undefined, status: 'pending',
        scheduledDate: new Date(`${s.date}T${s.time}:00`).toISOString(), duration: 30,
        price: perSession, walkerEarning: Math.round(perSession * 0.7), notes,
        startLocation: { lat: pt?.[0], lng: pt?.[1], address: address.trim() },
      });
      if (res.error || !res.walk) {
        created.forEach(w => updateWalk(w, { status: 'cancelled' }));
        setBusy('');
        setError(res.error || 'Could not book your plan. Nothing was charged. Please try again.');
        return;
      }
      created.push(res.walk.id);
    }
    setBusy('');
    setGroup({ id, walkIds: created, amount: total });
    setShowPay(true);
  };

  const cancelAll = () => { group?.walkIds.forEach(w => updateWalk(w, { status: 'cancelled' })); setGroup(null); setDecide(false); };

  if (done) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center" style={{ background: 'linear-gradient(160deg,#1B4332,#2B8A50)' }}>
        <CheckCircle className="w-14 h-14 text-white mb-4" />
        <h2 className="text-2xl font-extrabold text-white mb-1">{plan.title} booked</h2>
        <p className="text-white/80 text-sm mb-4">{opt?.label} · {dogNames} · {sessions.length} {isCare ? 'visits' : 'walks'}</p>
        <div className="w-full max-w-xs bg-white/10 rounded-2xl p-4 text-left mb-6 max-h-56 overflow-y-auto">
          {sessions.map((s, i) => <p key={i} className="text-white/85 text-xs">{nice(s.date)} · {s.time}</p>)}
          <p className="text-xs font-bold mt-2" style={{ color: done === 'paid' ? '#86EFAC' : '#FDE68A' }}>
            {done === 'paid' ? `✓ Paid K${total}` : `Pay K${perSession} after each ${isCare ? 'visit' : 'walk'}`}
          </p>
          {!vacation && <p className="text-white/60 text-[11px] mt-1">We'll remind you to renew when this month's sessions are done.</p>}
          {isCare && <p className="text-white/60 text-[11px] mt-1">Share keys or door codes in the chat only after a carer accepts.</p>}
        </div>
        <button type="button" onClick={() => navigate('/owner/schedule')} className="px-8 py-3.5 rounded-2xl bg-white font-bold text-sm" style={{ color: '#1B4332' }}>See it on my calendar</button>
      </div>
    );
  }

  const card = 'bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4';
  const label = 'text-xs font-bold text-ink-muted uppercase tracking-wider';
  const pill = (on: boolean) => `rounded-2xl border-2 transition-all ${on ? 'border-primary bg-primary/5' : 'border-[#DDE9E2] bg-white'}`;

  return (
    <div className="bg-[#F4F9F6] min-h-screen pb-28">
      <div className="max-w-lg mx-auto px-4 pt-5 space-y-4">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" className="w-9 h-9 rounded-2xl flex items-center justify-center bg-white border border-[#DDE9E2]"><ArrowLeft className="w-4 h-4" /></button>
          <div>
            <h1 className="text-3xl font-extrabold italic" style={{ background: 'linear-gradient(135deg, #1B4332, #52B788)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>{plan.title}</h1>
            <p className="text-sm font-medium" style={{ color: '#5A8A70' }}>Pick your days, then pay for the month</p>
          </div>
        </div>

        {/* Option */}
        <div className="grid grid-cols-2 gap-3">
          {plan.options.map((o, i) => (
            <button key={o.label} type="button" onClick={() => setOption(i)} className={`text-left p-3.5 ${pill(option === i)}`}>
              <p className="text-xs font-bold text-ink">{o.label}</p>
              <p className="text-lg font-extrabold mt-0.5" style={{ color: '#1B4332' }}>K{o.price.toLocaleString()}<span className="text-[11px] font-semibold text-ink-muted"> /{o.per}</span></p>
              <p className="text-[11px] text-ink-muted mt-1">{o.details[0]}</p>
            </button>
          ))}
        </div>

        {/* Dogs */}
        <div className={card}>
          <div className="flex items-baseline justify-between mb-3"><p className={label}>Which dogs?</p>
            {myDogs.length > 1 && <p className="text-[10px] text-ink-muted">+{Math.round((isCare ? CARE_EXTRA_DOG_RATE : 0.5) * 100)}% per extra dog</p>}</div>
          {myDogs.length === 0 ? <p className="text-sm text-ink-muted">Add a dog in My Pets first.</p> : (
            <div className="flex flex-wrap gap-2">
              {myDogs.map(d => {
                const on = dogIds.includes(d.id);
                return (
                  <button key={d.id} type="button" disabled={!on && dogIds.length >= maxDogs}
                    onClick={() => setDogIds(p => on ? p.filter(x => x !== d.id) : [...p, d.id])}
                    className={`px-4 h-10 text-sm font-bold disabled:opacity-40 ${pill(on)} ${on ? 'text-primary' : 'text-ink'}`}>{on ? '✓ ' : ''}{d.name}</button>
                );
              })}
            </div>
          )}
        </div>

        {/* Schedule */}
        <div className={card + ' space-y-3'}>
          <p className={label}><CalendarDays className="w-3.5 h-3.5 inline -mt-0.5" /> {vacation ? 'Trip dates' : 'Your days'}</p>
          {vacation ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-ink-muted">From<input type="date" min={todayStr()} value={start} onChange={e => setStart(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[#DDE9E2] text-sm" /></label>
                <label className="text-xs font-semibold text-ink-muted">To<input type="date" min={start} value={endDate} onChange={e => setEndDate(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[#DDE9E2] text-sm" /></label>
              </div>
              <div>
                <p className="text-xs font-semibold text-ink-muted mb-1.5">Visits a day</p>
                <div className="grid grid-cols-3 gap-2">{[1, 2, 3].map(n => <button key={n} type="button" onClick={() => setPerDay(n)} className={`h-10 text-sm font-bold ${pill(perDay === n)}`}>{n}</button>)}</div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {dayTimes.slice(0, perDay).map((t, i) => (
                  <input key={i} type="time" value={t} onChange={e => setDayTimes(p => p.map((x, j) => j === i ? e.target.value : x))} className="px-2 py-2.5 rounded-xl border border-[#DDE9E2] text-sm" />
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-7 gap-1.5">
                {DAY_NAMES.map((n, i) => {
                  const on = days.includes(i);
                  return (
                    <button key={n} type="button" disabled={weekdays}
                      onClick={() => setDays(p => on ? p.filter(x => x !== i) : p.length >= perWeek ? [...p.slice(1), i] : [...p, i])}
                      className={`h-10 rounded-xl text-[11px] font-bold border-2 ${on ? 'text-white border-transparent' : 'bg-white text-ink border-[#DDE9E2]'}`}
                      style={on ? { background: '#1B4332' } : undefined}>{n}</button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-muted">{weekdays ? 'Monday to Friday.' : `Pick ${perWeek} days a week (${days.length}/${perWeek} chosen).`}</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-semibold text-ink-muted">Starting<input type="date" min={todayStr()} value={start} onChange={e => setStart(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[#DDE9E2] text-sm" /></label>
                <label className="text-xs font-semibold text-ink-muted"><Clock className="w-3 h-3 inline -mt-0.5" /> Time<input type="time" value={time} onChange={e => setTime(e.target.value)} className="mt-1 w-full px-3 py-2.5 rounded-xl border border-[#DDE9E2] text-sm" /></label>
              </div>
            </>
          )}
          {sessions.length > 0 && (
            <div className="rounded-xl bg-[#F4F9F6] p-3">
              <p className="text-xs font-bold text-ink mb-1.5">{sessions.length} {isCare ? 'visits' : 'walks'}: {nice(sessions[0].date)} – {nice(sessions[sessions.length - 1].date)}</p>
              <div className="flex flex-wrap gap-1">
                {sessions.slice(0, 24).map((s, i) => <span key={i} className="px-2 py-0.5 rounded-full bg-white text-[10px] font-semibold text-ink border border-[#DDE9E2]">{nice(s.date).replace(/^\w+,? /, '')}{vacation ? ` ${s.time}` : ''}</span>)}
                {sessions.length > 24 && <span className="text-[10px] text-ink-muted">+{sessions.length - 24} more</span>}
              </div>
              {vacation && sessions.length >= MAX_VACATION_VISITS && <p className="text-[10px] text-amber-700 mt-1">Up to {MAX_VACATION_VISITS} visits per booking.</p>}
            </div>
          )}
        </div>

        {/* Address */}
        <div className={card}>
          <div className="flex items-center justify-between mb-2 gap-2">
            <p className={label}>{isCare ? 'Your home' : 'Pickup address'}</p>
            <div className="flex gap-3 shrink-0">
              <button type="button" onClick={() => setShowPin(true)} className="text-xs font-bold flex items-center gap-1" style={{ color: '#2B8A50' }}><Pin className="w-3.5 h-3.5" />Pin</button>
              <button type="button" onClick={useLocation} disabled={locating} className="text-xs font-bold flex items-center gap-1 disabled:opacity-50" style={{ color: '#2B8A50' }}>
                {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}My location</button>
            </div>
          </div>
          <input value={address} onChange={e => { setAddress(e.target.value); setCoords(null); }} placeholder="e.g. Plot 15, Kabulonga, Lusaka"
            className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm" />
        </div>

        {isCare && (
          <div className={card + ' space-y-2'}>
            <p className={label}>Care instructions</p>
            <textarea value={careNotes} onChange={e => setCareNotes(e.target.value.slice(0, 500))} rows={3}
              placeholder="Feeding amounts, medicines, where the food and leash are…" className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm" />
            <input value={emergency} onChange={e => setEmergency(e.target.value.slice(0, 80))} placeholder="Emergency contact (name and phone)"
              className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm" />
            <p className="text-[11px] text-amber-700">Don't write keys, gate or door codes here. Send them in the chat once your carer accepts.</p>
          </div>
        )}

        {/* Provider */}
        <div className={card}>
          <p className={label + ' mb-1'}>{isCare ? 'Carer' : 'Walker'} <span className="normal-case font-medium">(optional)</span></p>
          <p className="text-xs text-ink-muted mb-3">Pick someone for every session, or leave it open and approved {isCare ? 'carers' : 'walkers'} nearby can accept each one.</p>
          <div className="space-y-2">
            {providers.map(({ user, distKm }) => (
              <button key={user.id} type="button" onClick={() => setProviderId(p => p === user.id ? '' : user.id)} className={`w-full flex items-center gap-3 p-3 text-left ${pill(providerId === user.id)}`}>
                <div className="w-10 h-10 rounded-full overflow-hidden bg-[#EBF5EF] flex items-center justify-center font-bold text-primary shrink-0">
                  {user.imageUrl ? <img src={user.imageUrl} alt="" className="w-full h-full object-cover" /> : user.name[0]}
                </div>
                <div className="flex-1 min-w-0"><p className="text-sm font-bold text-ink truncate">{user.name}</p>{distKm != null && <p className="text-[11px] text-ink-muted">{formatKm(distKm)} away</p>}</div>
                {providerId === user.id && <CheckCircle className="w-5 h-5 text-primary" />}
              </button>
            ))}
            {providers.length === 0 && <p className="text-xs text-ink-muted">No approved {isCare ? 'carers' : 'walkers'} listed yet. Sessions will go to the first available.</p>}
          </div>
        </div>

        {/* Total */}
        <div className={card}>
          <div className="flex justify-between text-sm"><span className="text-ink-muted">K{perSession} × {sessions.length} {isCare ? 'visits' : 'walks'}{dogCount > 1 ? ` (${dogCount} dogs)` : ''}</span><span className="font-semibold">K{total.toLocaleString()}</span></div>
          <div className="flex justify-between items-baseline pt-2 mt-2 border-t border-[#DDE9E2]"><span className="font-bold text-ink">Due now</span><span className="text-2xl font-extrabold" style={{ color: '#1B4332' }}>K{total.toLocaleString()}</span></div>
          <p className="text-[11px] text-ink-muted mt-1">Paid by mobile money. {vacation ? 'One-off booking for your trip.' : 'Next month you renew and can change days.'} Sample pricing.</p>
        </div>

        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">{error}</p>}
        <button type="button" onClick={book} disabled={!!busy || myDogs.length === 0}
          className="w-full py-4 rounded-2xl font-extrabold text-white text-base disabled:opacity-50 flex items-center justify-center gap-2"
          style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)', boxShadow: '0 8px 24px rgba(27,67,50,0.3)' }}>
          {busy ? <><Loader2 className="w-5 h-5 animate-spin" /> {busy}</> : `Book & pay K${total.toLocaleString()}`}
        </button>
      </div>

      {showPin && (
        <PinDropPicker initial={coords} onClose={() => setShowPin(false)}
          onConfirm={r => { setCoords([r.lat, r.lng]); setAddress(r.address); setShowPin(false); }} />
      )}
      {showPay && group && currentUser && (
        <PaymentModal amount={group.amount} kind="plan" refId={group.id}
          description={`${plan.title} · ${opt?.label} · ${dogNames}`} customerName={currentUser.name} customerPhone={currentUser.phone}
          onConfirm={() => { setShowPay(false); group.walkIds.forEach(w => updateWalk(w, { paidAt: new Date().toISOString(), paymentMethod: 'mobile_money' })); setDone('paid'); }}
          onClose={() => { setShowPay(false); setDecide(true); }} />
      )}
      {decide && group && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-5 space-y-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
            <p className="text-lg font-extrabold text-ink">Your sessions are reserved</p>
            <p className="text-sm text-ink-muted">The plan isn't paid yet. What would you like to do?</p>
            <button type="button" onClick={() => { setDecide(false); setShowPay(true); }} className="w-full h-12 rounded-2xl text-white font-bold text-sm" style={{ background: '#1B4332' }}>Pay K{group.amount.toLocaleString()} now</button>
            <button type="button" onClick={() => { setDecide(false); setDone('unpaid'); }} className="w-full h-12 rounded-2xl border-2 border-[#DDE9E2] font-bold text-sm">Pay after each session instead</button>
            <button type="button" onClick={cancelAll} className="w-full h-10 text-sm font-bold text-red-600">Cancel these bookings</button>
          </div>
        </div>
      )}
    </div>
  );
}

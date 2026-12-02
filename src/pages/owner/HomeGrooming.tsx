import { useEffect, useMemo, useState } from 'react';
import { isGroomer } from '../../lib/providers';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Loader2, MapPin, MessageCircle, Pin, Stethoscope } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useWalkersLive } from '../../lib/liveTracking';
import PinDropPicker from '../../components/map/PinDropPicker';
import GroomIllustration from '../../components/ui/GroomIllustrations';
import { geocodeAddress, reverseGeocode } from '../../lib/geocode';
import { LatLng, formatKm, haversineKm, isValidCoord } from '../../lib/geo';
import { GROOM_PACKAGES as PACKAGES, GROOM_PLANS, planPrice, type PlanId } from '../../lib/groomingPackages';
import { dogsTag } from '../../lib/multiDog';
import PaymentModal from '../../components/ui/PaymentModal';

const MAX_GROOM_DOGS = 4;
const addDaysStr = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const niceDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

const todayStr = () => new Date().toISOString().slice(0, 10);

const SEDATION_FEE = 180;

export default function HomeGrooming() {
  const { currentUser, data, createWalkAsync, updateWalk } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const live = useWalkersLive(currentUser?.id);

  const myDogs = data.dogs.filter(d => d.ownerId === currentUser?.id);

  // Several dogs can be groomed in one visit; each dog is charged the package price.
  const [dogIds, setDogIds]     = useState<string[]>(() => { const many = (params.get('dogs') ?? '').split(',').filter(id => myDogs.some(d => d.id === id)).slice(0, MAX_GROOM_DOGS); return many.length ? many : myDogs[0] ? [myDogs[0].id] : []; });
  const dogId = dogIds[0] ?? '';
  const dogCount = Math.max(1, dogIds.length);
  const toggleDog = (id: string) => setDogIds(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : prev.length >= MAX_GROOM_DOGS ? prev : [...prev, id]);
  useEffect(() => { if (!dogIds.length && myDogs[0]) setDogIds([myDogs[0].id]); }, [myDogs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pkg, setPkg]           = useState(() => PACKAGES.some(p => p.id === params.get('package')) ? params.get('package')! : 'full_groom');
  const [plan, setPlan]         = useState<PlanId | ''>(() => GROOM_PLANS.some(p => p.id === params.get('plan')) ? (params.get('plan') as PlanId) : '');
  const [date, setDate]         = useState(() => { const d = params.get('date') ?? ''; return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayStr() ? d : todayStr(); });
  const [time, setTime]         = useState('10:00');
  const [address, setAddress]   = useState('');
  const [coords, setCoords]     = useState<LatLng | null>(null);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'looking' | 'found' | 'missing'>('idle');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError]     = useState('');
  const [groomerId, setGroomerId]   = useState(params.get('groomer') ?? '');
  const [notes, setNotes]       = useState('');
  const [temperament, setTemperament] = useState<'calm' | 'nervous' | 'aggressive' | ''>('');
  const [needsSedation, setNeedsSedation] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [showPinPicker, setShowPinPicker] = useState(false);
  // Plan: one date per visit this month, paid up front.
  const [visitDates, setVisitDates] = useState<string[]>([]);
  const [planGroup, setPlanGroup] = useState<{ id: string; walkIds: string[]; amount: number } | null>(null);
  const [showPay, setShowPay] = useState(false);
  const [payDecision, setPayDecision] = useState(false); // payment closed without paying: ask what to do
  const [paid, setPaid] = useState(false);

  const selectedPkg = PACKAGES.find(p => p.id === pkg)!;
  // A chosen groomer's own price counts as their Full Groom price; the other home packages scale from it.
  // No groomer chosen (first available) = PawFleet's standard prices. Vet clinic grooming is always the clinic price.
  const pickedGroomer = data.users.find(u => u.id === groomerId);
  const groomerRate = pickedGroomer && isGroomer(pickedGroomer) ? pickedGroomer.pricing?.grooming : undefined;
  const FULL_GROOM_REF = PACKAGES.find(p => p.id === 'full_groom')?.price ?? 399;
  const pkgPrice = (p: typeof PACKAGES[number]) => (p.isVet || !groomerRate ? p.price : Math.max(50, Math.round(p.price * groomerRate / FULL_GROOM_REF)));
  const isVetGrooming = selectedPkg?.isVet;
  const activePlan = isVetGrooming ? '' : plan;
  const planMeta = GROOM_PLANS.find(p => p.id === activePlan);
  const visitsPerMonth = activePlan === 'fortnightly' ? 2 : activePlan === 'monthly' ? 1 : 0;
  // Price of one visit for all chosen dogs, then for the whole month on a plan.
  const perDogBefore = selectedPkg ? pkgPrice(selectedPkg) : 0;
  const beforePlan = perDogBefore * dogCount + (needsSedation && isVetGrooming ? SEDATION_FEE : 0);
  const visitPrice = planPrice(beforePlan, activePlan);
  const totalPrice = visitsPerMonth ? visitPrice * visitsPerMonth : visitPrice;
  const datesReady = visitsPerMonth ? visitDates.length === visitsPerMonth && visitDates.every(Boolean) : !!date;
  const canSubmit = dogIds.length > 0 && !!pkg && datesReady && !!time && address.trim().length > 3 && temperament !== '' && !submitting;

  // Suggested visit dates: the first date you pick, then two weeks later for twice-a-month.
  useEffect(() => {
    if (!visitsPerMonth) { setVisitDates([]); return; }
    setVisitDates(prev => Array.from({ length: visitsPerMonth }, (_, i) => prev[i] && i > 0 ? prev[i] : i === 0 ? date : addDaysStr(date, 14 * i)));
  }, [visitsPerMonth, date]);

  // Type-an-address → coordinates, so the groomer gets a real point on the map.
  useEffect(() => {
    if (gpsLoading) return;
    const q = address.trim();
    if (q.length < 6) { setGeoStatus('idle'); return; }
    // An address filled in from GPS already has coordinates.
    if (coords && geoStatus === 'found') return;
    setGeoStatus('looking');
    let cancelled = false;
    const t = setTimeout(async () => {
      const hit = await geocodeAddress(q);
      if (cancelled) return;
      setCoords(hit);
      setGeoStatus(hit ? 'found' : 'missing');
    }, 900);
    return () => { cancelled = true; clearTimeout(t); };
  }, [address]); // eslint-disable-line react-hooks/exhaustive-deps

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) { setGpsError('This device does not support GPS.'); return; }
    setGpsLoading(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      async p => {
        const pt: LatLng = [p.coords.latitude, p.coords.longitude];
        setCoords(pt);
        setGeoStatus('found');
        setAddress(await reverseGeocode(pt[0], pt[1]));
        setGpsLoading(false);
      },
      () => { setGpsLoading(false); setGpsError('Could not get your location. Allow location access or type your address.'); },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };

  // Groomers = approved walkers who offer grooming. Live ones first, then nearest to the owner.
  const groomers = useMemo(() => {
    return data.users
      .filter(isGroomer)
      .map(u => {
        const l = live[u.id];
        const pos: LatLng | null = l ? [l.lat, l.lng]
          : isValidCoord(u.onlineLat, u.onlineLng) ? [u.onlineLat!, u.onlineLng!]
          : isValidCoord(u.serviceLat, u.serviceLng) ? [u.serviceLat!, u.serviceLng!] : null;
        return { user: u, live: !!l, distKm: coords && pos ? haversineKm(coords, pos) : null };
      })
      .sort((a, b) => {
        if (a.live !== b.live) return a.live ? -1 : 1;
        if (a.distKm == null && b.distKm == null) return 0;
        if (a.distKm == null) return 1;
        if (b.distKm == null) return -1;
        return a.distKm - b.distKm;
      });
  }, [data.users, live, coords]);

  const chosenGroomer = groomers.find(g => g.user.id === groomerId)?.user;

  const dogNames = dogIds.map(id => myDogs.find(d => d.id === id)?.name).filter(Boolean).join(' & ') || 'Dog';
  const notesFor = (visit?: { i: number; n: number; group: string }) => {
    const sedationNote = (needsSedation && isVetGrooming) ? '\nSedation: Required (animal is vicious)' : '';
    const tags = [visit ? `PLAN:${visit.group}|VISIT:${visit.i}/${visit.n}|` : '', dogsTag(dogIds)].join('');
    return `${isVetGrooming ? 'VET_GROOMING' : 'GROOMING'}: ${selectedPkg.label} — ${dogNames}${tags ? `\n${tags}` : ''}\nAddress: ${address.trim()}\nTemperament: ${temperament}`
      + (planMeta ? `\nPlan: ${planMeta.label}, visit ${visit?.i}/${visit?.n} (${planMeta.discountPct}% off, paid in advance)` : '')
      + (dogCount > 1 ? `\nDogs: ${dogNames}` : '') + sedationNote + (notes ? `\nNotes: ${notes}` : '');
  };

  const handleBook = async () => {
    if (!canSubmit || !currentUser) return;
    setSubmitting(true);
    setBookingError('');
    const base = {
      dogId, ownerId: currentUser.id, walkerId: groomerId || undefined, status: 'pending' as const,
      duration: 60 * dogCount, price: visitPrice, walkerEarning: Math.round(visitPrice * 0.75),
      startLocation: { lat: coords?.[0], lng: coords?.[1], address: address.trim() },
    };

    if (!visitsPerMonth) {
      const res = await createWalkAsync({ ...base, scheduledDate: new Date(`${date}T${time}:00`).toISOString(), notes: notesFor() });
      setSubmitting(false);
      if (res.error) { setBookingError(res.error); return; }
      setSubmitted(true);
      return;
    }

    // Plan: book every visit of the month, then take payment for all of them at once.
    const group = newId();
    const created: string[] = [];
    for (let i = 0; i < visitDates.length; i++) {
      const res = await createWalkAsync({ ...base, scheduledDate: new Date(`${visitDates[i]}T${time}:00`).toISOString(), notes: notesFor({ i: i + 1, n: visitDates.length, group }) });
      if (res.error || !res.walk) {
        created.forEach(id => updateWalk(id, { status: 'cancelled' }));
        setSubmitting(false);
        setBookingError(res.error || 'Could not book your plan. Please try again.');
        return;
      }
      created.push(res.walk.id);
    }
    setSubmitting(false);
    setPlanGroup({ id: group, walkIds: created, amount: totalPrice });
    setShowPay(true);
  };

  const cancelPlan = () => {
    planGroup?.walkIds.forEach(id => updateWalk(id, { status: 'cancelled' }));
    setPlanGroup(null);
    setPayDecision(false);
  };

  if (submitted) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center"
        style={{ background: 'linear-gradient(160deg,#1B4332,#2B8A50)' }}>
        <div className="w-20 h-20 rounded-full bg-white/20 flex items-center justify-center mb-6">
          <CheckCircle className="w-10 h-10 text-white" />
        </div>
        <h2 className="text-2xl font-extrabold text-white mb-2">Request sent!</h2>
        <p className="text-white/70 text-sm mb-2">
          Your <strong className="text-white">{selectedPkg.label}</strong> request
          {chosenGroomer ? <> was sent to <strong className="text-white">{chosenGroomer.name}</strong></> : ' was sent to groomers near you'}.
        </p>
        {visitsPerMonth > 0 && (
          <div className="w-full max-w-xs bg-white/10 rounded-2xl p-4 mb-4 text-left">
            <p className="text-white text-sm font-bold mb-2">{planMeta?.label} · {dogNames}</p>
            {visitDates.map((d, i) => <p key={d} className="text-white/80 text-xs">Visit {i + 1}: {niceDate(d)} at {time}</p>)}
            <p className="text-xs font-bold mt-2" style={{ color: paid ? '#86EFAC' : '#FDE68A' }}>{paid ? `✓ Paid K${totalPrice} for this month` : `Pay K${visitPrice} to the groomer at each visit`}</p>
            <p className="text-white/60 text-[11px] mt-1">We'll remind you to renew and pick next month's dates.</p>
          </div>
        )}
        <p className="text-white/60 text-xs mb-8">You will get a notification the moment a groomer accepts.</p>
        {chosenGroomer && (
          <button type="button" onClick={() => navigate(`/owner/dm/${chosenGroomer.id}`)}
            className="mb-3 px-8 py-3 rounded-2xl bg-white/15 text-white font-bold text-sm active:scale-95 transition-transform">
            Message {chosenGroomer.name.split(' ')[0]}
          </button>
        )}
        <button type="button"
          onClick={() => navigate('/owner')}
          className="px-8 py-3.5 rounded-2xl bg-white font-bold text-sm active:scale-95 transition-transform"
          style={{ color: '#1B4332' }}>
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#F4F9F6] min-h-screen pb-28">
      <div className="max-w-lg mx-auto px-4 pt-5 space-y-4">

        {/* Header */}
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => navigate(-1)}
            className="w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 bg-white border border-[#DDE9E2]">
            <ArrowLeft className="w-4 h-4 text-ink" />
          </button>
          <div>
            <h1 className="text-3xl font-extrabold italic"
              style={{ background: 'linear-gradient(135deg, #1B4332, #52B788)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              Home Grooming
            </h1>
            <p className="text-sm font-medium mt-0.5" style={{ color: '#5A8A70' }}>A certified groomer comes to your door</p>
          </div>
        </div>

        {/* Dog selector */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <div className="flex items-baseline justify-between mb-3 gap-2">
            <p className="text-xs font-bold text-ink-muted uppercase tracking-wider">Which dogs?</p>
            {myDogs.length > 1 && <p className="text-[10px] text-ink-muted">Tap to add more · priced per dog</p>}
          </div>
          {myDogs.length === 0 ? (
            <p className="text-sm text-ink-muted">No dogs added yet. <button type="button" onClick={() => navigate('/owner/dogs')} className="text-primary font-semibold">Add a dog →</button></p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {myDogs.map(dog => (
                <button key={dog.id} type="button" onClick={() => toggleDog(dog.id)} aria-pressed={dogIds.includes(dog.id)}
                  className={`relative flex items-center gap-3 p-3 rounded-2xl border-2 transition-all ${
                    dogIds.includes(dog.id) ? 'border-primary bg-primary/5' : 'border-[#DDE9E2] bg-white hover:bg-surface-hover'
                  }`}>
                  {dogIds.includes(dog.id) && <CheckCircle className="absolute top-1.5 right-1.5 w-4 h-4 text-primary" />}
                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-surface-secondary shrink-0">
                    {dog.imageUrl ? <img src={dog.imageUrl} alt={dog.name} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center">🐕</div>}
                  </div>
                  <div className="text-left min-w-0">
                    <p className={`font-bold text-sm truncate ${dogIds.includes(dog.id) ? 'text-primary' : 'text-ink'}`}>{dog.name}</p>
                    <p className="text-xs text-ink-muted truncate">{dog.breed}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Dog temperament */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-1">Dog temperament <span className="text-red-500">*</span></p>
          <p className="text-xs text-ink-muted mb-3">This helps the groomer prepare the right approach and safety equipment.</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              { id: 'calm',       label: 'Calm',       emoji: '😊', desc: 'Relaxed, easy-going',      color: '#10B981', bg: '#F0FDF4', border: '#86EFAC' },
              { id: 'nervous',    label: 'Nervous',    emoji: '😟', desc: 'Anxious, needs patience',  color: '#D97706', bg: '#FFFBEB', border: '#FDE68A' },
              { id: 'aggressive', label: 'Aggressive', emoji: '⚠️', desc: 'Bites or acts aggressively', color: '#DC2626', bg: '#FEF2F2', border: '#FECACA' },
            ] as const).map(opt => (
              <button key={opt.id} type="button"
                onClick={() => setTemperament(opt.id)}
                className="flex flex-col items-center gap-1.5 p-3 rounded-2xl border-2 transition-all text-center"
                style={{
                  borderColor: temperament === opt.id ? opt.color : '#E5E7EB',
                  background: temperament === opt.id ? opt.bg : 'white',
                }}>
                <span className="text-2xl">{opt.emoji}</span>
                <p className="text-xs font-bold" style={{ color: temperament === opt.id ? opt.color : '#374151' }}>{opt.label}</p>
                <p className="text-[10px] leading-tight" style={{ color: temperament === opt.id ? opt.color : '#9CA3AF' }}>{opt.desc}</p>
              </button>
            ))}
          </div>
          {temperament === 'aggressive' && (
            <div className="mt-3 flex items-start gap-2.5 rounded-2xl px-4 py-3" style={{ background: '#FEF2F2', border: '1px solid #FECACA' }}>
              <span className="text-lg mt-0.5">⚠️</span>
              <p className="text-xs text-red-700 leading-relaxed">
                <strong>Important:</strong> Our groomer will bring a muzzle and use extra caution. Please have the dog on a leash at arrival. Additional handling fee may apply.
              </p>
            </div>
          )}
        </div>

        {/* Grooming package */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-3">Choose a package</p>

          {/* Home grooming packages */}
          <div className="space-y-2 mb-4">
            {PACKAGES.filter(p => !p.isVet).map(p => (
              <button key={p.id} type="button" onClick={() => { setPkg(p.id); setNeedsSedation(false); }}
                className={`w-full flex items-center gap-4 p-4 rounded-2xl border-2 text-left transition-all ${
                  pkg === p.id ? 'border-primary bg-primary/5' : 'border-[#DDE9E2] bg-white hover:bg-surface-hover'
                }`}>
                <div className="w-14 h-14 rounded-2xl overflow-hidden shrink-0" style={{ background: '#F4F9F6' }}>
                  {p.art ? <GroomIllustration kind={p.art} className="w-full h-full" /> : (
                    <div className="w-full h-full flex items-center justify-center text-2xl">{p.icon}</div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`font-bold text-sm ${pkg === p.id ? 'text-primary' : 'text-ink'}`}>{p.label}</p>
                  <p className="text-xs text-ink-muted">{p.desc}</p>
                </div>
                <p className="font-extrabold text-sm shrink-0" style={{ color: pkg === p.id ? '#1B4332' : '#374151' }}>
                  K{pkgPrice(p)}
                </p>
              </button>
            ))}
          </div>

          {/* Vet clinic grooming divider + option */}
          <div className="flex items-center gap-3 mb-3">
            <div className="flex-1 h-px bg-surface-border" />
            <span className="text-[10px] font-bold text-ink-muted uppercase tracking-wider shrink-0">Or at a vet clinic</span>
            <div className="flex-1 h-px bg-surface-border" />
          </div>
          {PACKAGES.filter(p => p.isVet).map(p => (
            <div key={p.id}>
              <button type="button" onClick={() => setPkg(p.id)}
                className={`w-full flex items-center gap-4 p-4 rounded-2xl border-2 text-left transition-all ${
                  pkg === p.id ? 'border-purple-500 bg-purple-50' : 'border-[#DDE9E2] bg-white hover:bg-surface-hover'
                }`}>
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0"
                  style={{ background: pkg === p.id ? '#F5F3FF' : '#F9FAFB' }}>
                  <Stethoscope className="w-6 h-6" style={{ color: pkg === p.id ? '#7C3AED' : '#9CA3AF' }} strokeWidth={1.6} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className={`font-bold text-sm ${pkg === p.id ? 'text-purple-700' : 'text-ink'}`}>{p.label}</p>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700">Vet</span>
                  </div>
                  <p className="text-xs text-ink-muted">{p.desc}</p>
                </div>
                <p className="font-extrabold text-sm shrink-0" style={{ color: pkg === p.id ? '#6B21A8' : '#374151' }}>
                  K{p.price}
                </p>
              </button>

              {/* Sedation toggle — only when vet grooming selected */}
              {pkg === p.id && (
                <div className="mt-3 rounded-2xl border-2 overflow-hidden"
                  style={{ borderColor: needsSedation ? '#DC2626' : '#DDE9E2' }}>
                  <div className="px-4 py-3 flex items-start gap-3">
                    <span className="text-2xl mt-0.5">⚠️</span>
                    <div className="flex-1">
                      <p className="font-bold text-sm text-ink">Is your animal vicious or aggressive?</p>
                      <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                        If yes, the vet clinic will administer a safe sedative before grooming so your pet is calm and safe throughout.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 border-t border-[#DDE9E2]">
                    <button type="button" onClick={() => setNeedsSedation(false)}
                      className="py-2.5 text-sm font-bold transition-all"
                      style={{
                        background: !needsSedation ? '#EBF5EF' : 'white',
                        color: !needsSedation ? '#1B4332' : '#6B7280',
                      }}>
                      😊 No, calm/nervous
                    </button>
                    <button type="button" onClick={() => setNeedsSedation(true)}
                      className="py-2.5 text-sm font-bold transition-all border-l border-[#DDE9E2]"
                      style={{
                        background: needsSedation ? '#FEF2F2' : 'white',
                        color: needsSedation ? '#DC2626' : '#6B7280',
                      }}>
                      ⚠️ Yes — needs sedation
                    </button>
                  </div>
                  {needsSedation && (
                    <div className="px-4 py-2.5 bg-red-50 border-t border-red-100">
                      <p className="text-xs text-red-700 font-medium">
                        Sedation fee: <strong>+K{SEDATION_FEE}</strong> — administered by a licensed vet before grooming begins.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Plan */}
        {!isVetGrooming && (
          <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
            <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-1">How often?</p>
            <p className="text-xs text-ink-muted mb-3">On a plan you pick this month's visit dates and pay for the month up front, at a lower price per visit.</p>
            <div className="grid grid-cols-3 gap-2">
              {([['', 'Just once', ''], ...GROOM_PLANS.map(p => [p.id, p.id === 'monthly' ? 'Monthly' : 'Twice a month', `Save ${p.discountPct}%`])] as [string, string, string][]).map(([id, label, sub]) => (
                <button key={id || 'once'} type="button" onClick={() => setPlan(id as PlanId | '')}
                  className={`flex flex-col items-center gap-0.5 py-3 rounded-2xl border-2 text-center transition-all ${plan === id ? 'border-primary bg-primary/5' : 'border-[#DDE9E2] bg-white'}`}>
                  <span className={`text-xs font-bold ${plan === id ? 'text-primary' : 'text-ink'}`}>{label}</span>
                  <span className="text-[10px] font-semibold" style={{ color: sub ? '#B45309' : '#9CA3AF' }}>{sub || 'Full price'}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Date & time */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-3">{visitsPerMonth ? `This month's ${visitsPerMonth === 2 ? '2 visits' : 'visit'}` : 'When?'}</p>
          {visitsPerMonth > 1 && (
            <div className="space-y-2 mb-3">
              {visitDates.map((d, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="w-16 text-xs font-bold text-ink-muted shrink-0">Visit {i + 1}</span>
                  <input type="date" value={d} min={i === 0 ? todayStr() : addDaysStr(visitDates[0] || todayStr(), 1)}
                    onChange={e => { const v = e.target.value; if (i === 0) setDate(v); else setVisitDates(prev => prev.map((x, j) => j === i ? v : x)); }}
                    className="flex-1 px-3 py-2.5 rounded-2xl border border-[#DDE9E2] text-sm font-medium text-ink focus:outline-none focus:border-primary bg-[#F4F9F6]" />
                </div>
              ))}
              <p className="text-[11px] text-ink-muted">We suggest 2 weeks apart. Same time for both visits.</p>
            </div>
          )}
          <div className={`grid gap-3 ${visitsPerMonth > 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
            <div className={visitsPerMonth > 1 ? 'hidden' : ''}>
              <label className="text-xs font-semibold text-ink-muted mb-1 block">Date</label>
              <input type="date" value={date} min={todayStr()}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-3 rounded-2xl border border-[#DDE9E2] text-sm font-medium text-ink focus:outline-none focus:border-primary bg-[#F4F9F6]" />
            </div>
            <div>
              <label className="text-xs font-semibold text-ink-muted mb-1 block">Time</label>
              <input type="time" value={time}
                onChange={e => setTime(e.target.value)}
                className="w-full px-3 py-3 rounded-2xl border border-[#DDE9E2] text-sm font-medium text-ink focus:outline-none focus:border-primary bg-[#F4F9F6]" />
            </div>
          </div>
        </div>

        {/* Where */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <div className="flex items-center justify-between mb-2 gap-2">
            <label className="text-xs font-bold text-ink-muted uppercase tracking-wider">Where should the groomer go?</label>
            <div className="flex items-center gap-3 shrink-0">
              <button type="button" onClick={() => setShowPinPicker(true)}
                className="flex items-center gap-1 text-xs font-bold" style={{ color: '#2B8A50' }}>
                <Pin className="w-3.5 h-3.5" />
                Drop a pin
              </button>
              <button type="button" onClick={useMyLocation} disabled={gpsLoading}
                className="flex items-center gap-1 text-xs font-bold disabled:opacity-50" style={{ color: '#2B8A50' }}>
                {gpsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
                Use my location
              </button>
            </div>
          </div>
          <input type="text" value={address} placeholder="e.g. Plot 15, Kabulonga, Lusaka"
            onChange={e => { setAddress(e.target.value); setCoords(null); setGeoStatus('idle'); }}
            className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm text-ink focus:outline-none focus:border-primary" />
          <p className="text-xs mt-1.5" style={{ color: geoStatus === 'missing' || gpsError ? '#B45309' : '#6B7280' }}>
            {gpsError
              || (geoStatus === 'looking' ? 'Finding this on the map…'
              : geoStatus === 'found' ? '✓ Located on the map — nearby groomers are shown below'
              : geoStatus === 'missing' ? 'Could not find this on the map. Add an area name or landmark, or use your location.'
              : 'The groomer will come to this address.')}
          </p>
        </div>

        {/* Groomers nearby — only PawFleet walkers who have set a grooming price show up here, never
            plain dog walkers, so this list is always a real groomer search, not a general walker one. */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <p className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-1">Groomers near you</p>
          <p className="text-xs text-ink-muted mb-3">Pick one to pay their price, or leave it and the first available groomer accepts at PawFleet's standard price.</p>
          {groomers.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#DDE9E2] p-4 text-center">
              <p className="text-sm font-semibold text-ink">No groomers listed yet</p>
              <p className="text-xs text-ink-muted mt-1">Book anyway and groomers will be notified as soon as they join.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {groomers.slice(0, 8).map(({ user: g, live: isLive, distKm }) => (
                <div key={g.id}
                  onClick={() => setGroomerId(id => id === g.id ? '' : g.id)}
                  className={`flex items-center gap-3 p-3 rounded-2xl border-2 cursor-pointer transition-all ${groomerId === g.id ? 'border-primary bg-primary/5' : 'border-[#DDE9E2] bg-white'}`}>
                  <div className="w-11 h-11 rounded-full overflow-hidden flex items-center justify-center text-white font-bold shrink-0"
                    style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
                    {g.imageUrl ? <img src={g.imageUrl} alt="" className="w-full h-full object-cover" /> : g.name[0]?.toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-ink truncate">{g.name}</p>
                    <p className="text-[11px] font-medium" style={{ color: isLive ? '#16A34A' : '#9CA3AF' }}>
                      {isLive ? '● Live now' : '○ Offline'}{distKm != null ? ` · ${formatKm(distKm)} away` : ''}
                    </p>
                    {g.pricing?.grooming != null && <p className="text-[11px] font-bold text-ink">Full Groom K{g.pricing.grooming}</p>}
                  </div>
                  <button type="button" aria-label={`Message ${g.name}`}
                    onClick={e => { e.stopPropagation(); navigate(`/owner/dm/${g.id}`); }}
                    className="w-9 h-9 rounded-xl flex items-center justify-center bg-[#EBF5EF] shrink-0">
                    <MessageCircle className="w-4 h-4" style={{ color: '#2B8A50' }} />
                  </button>
                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${groomerId === g.id ? 'bg-primary border-primary' : 'border-surface-border'}`}>
                    {groomerId === g.id && <CheckCircle className="w-3.5 h-3.5 text-white" />}
                  </div>
                </div>
              ))}
              <button type="button" onClick={() => navigate('/owner/walker-map?service=grooming')}
                className="w-full py-2 text-xs font-bold" style={{ color: '#2B8A50' }}>
                See groomers on the live map →
              </button>
            </div>
          )}
        </div>

        {/* Extra notes */}
        <div className="bg-white rounded-2xl shadow-sm border border-[#DDE9E2] p-4">
          <label className="text-xs font-bold text-ink-muted uppercase tracking-wider mb-2 block">Any special notes? <span className="font-normal normal-case">(optional)</span></label>
          <textarea value={notes} placeholder="e.g. Dog is nervous around clippers, has sensitive ears…"
            onChange={e => setNotes(e.target.value)} rows={3}
            className="w-full px-4 py-3 rounded-2xl border border-[#DDE9E2] text-sm text-ink focus:outline-none focus:border-primary resize-none" />
        </div>

        {/* Price summary */}
        <div className="rounded-2xl p-4 border border-[#DDE9E2] bg-white shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-bold text-ink">{isVetGrooming ? 'Vet Clinic Grooming' : 'Home Grooming'}</p>
            <p className="text-sm font-semibold text-ink-muted">K{pkgPrice(selectedPkg)}{dogCount > 1 ? ` × ${dogCount} dogs` : ''}</p>
          </div>
          {groomerRate && !isVetGrooming && (
            <p className="text-[11px] text-ink-muted mb-1">Price set by {pickedGroomer?.name.split(' ')[0]} (Full Groom K{groomerRate}).</p>
          )}
          {needsSedation && isVetGrooming && (
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm text-ink-muted">Sedation fee</p>
              <p className="text-sm font-semibold text-red-600">+K{SEDATION_FEE}</p>
            </div>
          )}
          {planMeta && (
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm text-ink-muted">{planMeta.label} discount ({planMeta.discountPct}%)</p>
              <p className="text-sm font-semibold" style={{ color: '#2B8A50' }}>−K{beforePlan - visitPrice} per visit</p>
            </div>
          )}
          {visitsPerMonth > 0 && (
            <div className="flex items-center justify-between mb-1">
              <p className="text-sm text-ink-muted">K{visitPrice} × {visitsPerMonth} visit{visitsPerMonth > 1 ? 's' : ''} this month</p>
            </div>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-[#DDE9E2] mt-1">
            <p className="text-sm font-bold text-ink">{visitsPerMonth ? 'Due now' : 'Total'}</p>
            <p className="text-xl font-extrabold" style={{ color: '#1B4332' }}>K{totalPrice}</p>
          </div>
          <p className="text-xs text-ink-muted mt-2">{visitsPerMonth
            ? 'Paid now by mobile money for this month. Next month you pick new dates and renew.'
            : 'Pay the groomer directly on the day. Cash or mobile money accepted.'}</p>
        </div>

        {bookingError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-xs font-bold text-red-700">Request not sent</p>
            <p className="text-xs text-red-600 mt-0.5 leading-relaxed">{bookingError}</p>
          </div>
        )}

        {/* Book button */}
        <button type="button" onClick={handleBook} disabled={!canSubmit}
          className="w-full py-4 rounded-2xl font-extrabold text-white text-base disabled:opacity-40 active:scale-95 transition-all shadow-lg"
          style={{ background: isVetGrooming ? 'linear-gradient(135deg,#4C1D95,#7C3AED)' : 'linear-gradient(135deg,#1B4332,#2B8A50)', boxShadow: '0 8px 24px rgba(27,67,50,0.3)' }}>
          {submitting ? 'Sending…' : visitsPerMonth ? `Book plan & pay K${totalPrice}` : `Book ${isVetGrooming ? 'Vet Clinic Grooming' : 'Home Grooming'} · K${totalPrice}`}
        </button>
      </div>

      {showPay && planGroup && currentUser && (
        <PaymentModal
          amount={planGroup.amount}
          description={`${planMeta?.label ?? 'Grooming plan'} · ${dogNames} · ${visitDates.length} visit${visitDates.length > 1 ? 's' : ''}`}
          customerName={currentUser.name}
          customerPhone={currentUser.phone}
          kind="groom_plan"
          refId={planGroup.id}
          onConfirm={() => {
            setShowPay(false);
            setPaid(true);
            planGroup.walkIds.forEach(id => updateWalk(id, { paidAt: new Date().toISOString(), paymentMethod: 'mobile_money' }));
            setSubmitted(true);
          }}
          onClose={() => { setShowPay(false); setPayDecision(true); }}
        />
      )}

      {payDecision && planGroup && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end justify-center">
          <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-5 space-y-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 24px)' }}>
            <p className="text-lg font-extrabold text-ink">Your visits are reserved</p>
            <p className="text-sm text-ink-muted">The plan isn't paid yet. What would you like to do?</p>
            <button type="button" onClick={() => { setPayDecision(false); setShowPay(true); }}
              className="w-full h-12 rounded-2xl text-white font-bold text-sm" style={{ background: '#1B4332' }}>Pay K{planGroup.amount} now</button>
            <button type="button" onClick={() => { setPayDecision(false); setSubmitted(true); }}
              className="w-full h-12 rounded-2xl border-2 border-[#DDE9E2] font-bold text-sm text-ink">Pay the groomer at each visit instead</button>
            <button type="button" onClick={cancelPlan} className="w-full h-10 text-sm font-bold text-red-600">Cancel these bookings</button>
          </div>
        </div>
      )}

      {showPinPicker && (
        <PinDropPicker
          initial={coords}
          onConfirm={result => {
            setCoords([result.lat, result.lng]);
            setAddress(result.address);
            setGeoStatus('found');
            setShowPinPicker(false);
          }}
          onClose={() => setShowPinPicker(false)}
        />
      )}
    </div>
  );
}

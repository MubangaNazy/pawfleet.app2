import React, { useState, useEffect, useRef } from 'react';
import { takeWalkTrail } from '../../lib/liveTracking';
import PickupPhotoSheet from '../../components/walker/PickupPhotoSheet';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  ArrowLeft, Calendar, Clock, DollarSign, User, Phone,
  CheckCircle2, XCircle, Play, Navigation, Scissors, Star, AlertCircle, MapPin, MessageCircle
} from 'lucide-react';
import { walkDogIds, walkDogNames } from '../../lib/multiDog';
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';
import { addDeclinedWalk } from '../../components/ui/WalkRequestPopup';
import VetTripTag from '../../components/walker/VetTripTag';
import { isVetTrip } from '../../lib/vetTransport';

async function getGPS(): Promise<{ lat: number; lng: number }> {
  return new Promise(resolve => {
    if (!navigator.geolocation) { resolve({ lat: -15.4167, lng: 28.2833 }); return; }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve({ lat: -15.4167, lng: 28.2833 }),
      { timeout: 8000 }
    );
  });
}

export default function WalkerWalkDetail() {
  const { walkId } = useParams<{ walkId: string }>();
  const navigate = useNavigate();
  const { data, currentUser, assignWalker, declineWalk, startWalk, endWalk } = useApp();

  const [accepting, setAccepting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showPickup, setShowPickup] = useState(false);
  const [ending, setEnding] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [payMade, setPayMade] = useState<boolean | null>(null);
  const [payMethod, setPayMethod] = useState('');
  // Pickup phase: false = navigate to pickup; true = dog picked up, ready to start
  const [dogPickedUp, setDogPickedUp] = useState(() => {
    return localStorage.getItem(`pickup_done_${walkId}`) === 'true';
  });
  // Live owner position from pickup-live channel
  const [liveOwnerPos, setLiveOwnerPos] = useState<{ lat: number; lng: number } | null>(null);
  const [isLiveTracking, setIsLiveTracking] = useState(false);
  const pickupChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  useEffect(() => {
    // Reset pickup state if walk changes
    const stored = localStorage.getItem(`pickup_done_${walkId}`) === 'true';
    setDogPickedUp(stored);
  }, [walkId]);

  // Subscribe to owner's live location channel during pickup phase
  useEffect(() => {
    if (!walkId) return;
    const channel = supabase.channel(`pickup-live-${walkId}`);
    pickupChannelRef.current = channel;
    channel.on('broadcast', { event: 'owner-position' }, ({ payload }) => {
      if (payload?.lat && payload?.lng) {
        setLiveOwnerPos({ lat: payload.lat, lng: payload.lng });
        setIsLiveTracking(true);
      }
    }).subscribe();
    return () => {
      supabase.removeChannel(channel);
      pickupChannelRef.current = null;
    };
  }, [walkId]);

  const walk = data.walks.find(w => w.id === walkId);
  const dog = data.dogs.find(d => d.id === walk?.dogId);
  const owner = data.users.find(u => u.id === walk?.ownerId);

  // isAvailable: pending walk with no walker assigned yet (open pool)
  const isAvailable = walk?.status === 'pending' && !walk?.walkerId;
  // isAssigned: walk pre-assigned to THIS walker (pending or assigned status)
  const isAssigned  = walk?.walkerId === currentUser?.id &&
    (walk?.status === 'assigned' || walk?.status === 'pending');
  const isActive    = walk?.status === 'active' && walk?.walkerId === currentUser?.id;
  const isCompleted = walk?.status === 'completed';

  const isGrooming = walk?.notes?.startsWith('GROOMING:');

  if (!walk) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-4 p-6">
        <p className="text-ink-muted text-lg">Walk not found.</p>
        <button onClick={() => navigate(-1)} className="text-primary font-semibold underline">Go back</button>
      </div>
    );
  }

  const handleAccept = async () => {
    if (!currentUser) return;
    setAccepting(true);
    try {
      await assignWalker(walkId!, currentUser.id);
      await new Promise(r => setTimeout(r, 500));
      navigate('/walker/walks');
    } finally {
      setAccepting(false);
    }
  };

  const handleStart = () => setShowPickup(true);

  const doStart = async () => {
    setShowPickup(false);
    setStarting(true);
    try {
      const loc = await getGPS();
      startWalk(walkId!, loc);
      await new Promise(r => setTimeout(r, 400));
      navigate(isVetTrip(walk!) ? `/walker/nav/${walkId}` : `/walker/live/${walkId}`);
    } finally {
      setStarting(false);
    }
  };

  const handleDeclineAssigned = () => {
    if (currentUser) addDeclinedWalk(currentUser.id, walkId!);
    declineWalk(walkId!);
    navigate('/walker');
  };

  const handleConfirmPickup = () => {
    localStorage.setItem(`pickup_done_${walkId}`, 'true');
    setDogPickedUp(true);
  };

  const handleEnd = async () => {
    if (isGrooming) {
      setShowPayModal(true);
      return;
    }
    setEnding(true);
    try {
      const loc = await getGPS();
      endWalk(walkId!, loc, takeWalkTrail(walkId!));
      await new Promise(r => setTimeout(r, 400));
      navigate('/walker/walks');
    } finally {
      setEnding(false);
    }
  };

  const confirmGroomingPayment = async () => {
    setEnding(true);
    try {
      const loc = await getGPS();
      if (payMade && payMethod) {
        const { supabase } = await import('../../lib/supabase');
        const payment = data.payments?.find((p: any) => p.walkId === walkId);
        if (payment) {
          await supabase.from('payments').update({ payment_method: payMethod, walker_confirmed: true, status: 'paid' }).eq('id', payment.id);
        }
      }
      endWalk(walkId!, loc, takeWalkTrail(walkId!));
      await new Promise(r => setTimeout(r, 400));
      navigate('/walker/walks');
    } finally {
      setEnding(false);
      setShowPayModal(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col max-w-lg mx-auto">
      {showPickup && <PickupPhotoSheet walk={walk} onContinue={doStart} onClose={() => setShowPickup(false)} />}
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white border-b border-surface-border px-4 py-3 flex items-center gap-3">
        <button
          onClick={() => navigate(-1)}
          className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-hover text-ink-secondary"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1">
          <h1 className="text-base font-bold text-ink">Walk Details</h1>
          <p className="text-xs text-ink-muted">
            {isAvailable ? 'Available to accept' : isAssigned ? (isGrooming ? 'Grooming job assigned to you' : walk && isVetTrip(walk) ? 'Vet trip assigned to you' : 'Assigned to you') : isActive ? 'Active walk' : 'Completed'}
          </p>
        </div>
        {isGrooming && (
          <span className="flex items-center gap-1 bg-purple-100 text-purple-700 text-xs font-semibold px-2.5 py-1 rounded-full">
            <Scissors className="w-3 h-3" /> Grooming
          </span>
        )}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto pb-40 p-4 space-y-4">
        {walk && <VetTripTag walk={walk} detailed />}

        {/* Dog card */}
        <div className="bg-white rounded-2xl border border-surface-border p-5 flex items-center gap-4">
          <div className="w-20 h-20 rounded-full overflow-hidden bg-[#EBF5EF] flex items-center justify-center shrink-0 border-2 border-primary/20">
            {dog?.imageUrl
              ? <img src={dog.imageUrl} alt={dog.name} className="w-full h-full object-cover" />
              : <span className="text-4xl">🐕</span>
            }
          </div>
          <div>
            <h2 className="text-xl font-extrabold text-ink">{walk ? walkDogNames(walk, data.dogs, 'Unknown Dog') : 'Unknown Dog'}</h2>
            {dog?.breed && <p className="text-sm text-ink-muted">{dog.breed}</p>}
            {dog?.age && <p className="text-xs text-ink-muted mt-0.5">{dog.age} year{dog.age !== 1 ? 's' : ''} old</p>}
          </div>
        </div>

        {/* Owner info */}
        <div className="bg-white rounded-2xl border border-surface-border p-4">
          <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-3">Owner</h3>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EBF5EF] flex items-center justify-center shrink-0">
              <User className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-ink">{owner?.name || 'Unknown'}</p>
              {owner?.phone && (
                <a href={`tel:${owner.phone}`} className="flex items-center gap-1 text-xs text-primary mt-0.5">
                  <Phone className="w-3 h-3" /> {owner.phone}
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Date & time */}
        <div className="bg-white rounded-2xl border border-surface-border p-4">
          <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-3">Schedule</h3>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EBF5EF] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </div>
            <div>
              <p className="text-sm font-semibold text-ink">
                {format(new Date(walk.scheduledDate), 'EEEE, MMMM d, yyyy')}
              </p>
              <p className="text-xs text-ink-muted">
                {format(new Date(walk.scheduledDate), 'h:mm a')}
              </p>
            </div>
          </div>
        </div>

        {/* Duration & Earnings */}
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white rounded-2xl border border-surface-border p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EBF5EF] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </div>
            <div>
              <p className="text-xs text-ink-muted">Duration</p>
              <p className="text-base font-extrabold text-ink">
                {walk.duration ? `${walk.duration} min` : '—'}
              </p>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-surface-border p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EBF5EF] flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </div>
            <div>
              <p className="text-xs text-ink-muted">You Earn</p>
              <p className="text-base font-extrabold" style={{ color: '#1B4332' }}>
                K{walk.walkerEarning}
              </p>
            </div>
          </div>
        </div>

        {/* Safety: heat, pregnancy, intact males */}
        {walk && (() => {
          const notes = walk.notes ?? '';
          const heat = notes.match(/HEAT:([^|]+)\|/)?.[1];
          const preg = notes.match(/PREGNANT:([^|]+)\|/)?.[1];
          const males = walkDogIds(walk).map(id => data.dogs.find(d => d.id === id)).filter(d => d && d.sex === 'male' && d.sterilised !== 'yes').map(d => d!.name);
          if (!heat && !preg && males.length === 0) return null;
          return (
            <div className="rounded-2xl p-4 space-y-2 bg-pink-50 border border-pink-200">
              <p className="text-xs font-extrabold text-pink-800 uppercase tracking-wide">Safety on this walk</p>
              {heat && <p className="text-sm text-pink-900"><b>🩸 {heat.split(',').join(' & ')}: in heat.</b> Lead on at all times, keep away from other dogs, and don't stop where dogs gather.</p>}
              {preg && <p className="text-sm text-pink-900"><b>🤰 {preg.split(',').join(' & ')}: pregnant.</b> Gentle pace, short walk, no jumping or rough play.</p>}
              {males.length > 0 && <p className="text-sm text-pink-900"><b>♂ {males.join(' & ')}: intact male.</b> {heat ? 'Keep him apart from the female in heat.' : 'Keep on a lead near other dogs; may mark or pull toward females.'}</p>}
            </div>
          );
        })()}

        {/* Notes */}
        {walk.notes && (
          <div className="bg-white rounded-2xl border border-surface-border p-4">
            <h3 className="text-xs font-semibold text-ink-muted uppercase tracking-wide mb-2">Notes</h3>
            <p className="text-sm text-ink italic leading-relaxed whitespace-pre-line">"{walk.notes.split('\n').filter(l => !/^(VetId|ClinicGeo):/.test(l)).join('\n').replace(/(HEAT|PREGNANT|DOGS):[^|]*\|/g, '')}"</p>
          </div>
        )}

        {/* GPS info for assigned */}
        {isAssigned && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
            <AlertCircle className="w-4 h-4 shrink-0" />
            GPS location will be captured when you start the walk.
          </div>
        )}

        {/* Completion summary */}
        {isCompleted && (
          <div className="bg-white rounded-2xl border border-surface-border p-5" style={{ background: '#EBF5EF' }}>
            <h3 className="text-sm font-bold mb-3" style={{ color: '#1B4332' }}>Walk Completed</h3>
            <div className="space-y-2">
              {walk.duration && (
                <div className="flex justify-between text-sm">
                  <span className="text-ink-muted">Duration</span>
                  <span className="font-semibold text-ink">{walk.duration} min</span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-ink-muted">Earnings</span>
                <span className="font-bold" style={{ color: '#1B4332' }}>K{walk.walkerEarning}</span>
              </div>
              {walk.rating && (
                <div className="flex justify-between text-sm items-center">
                  <span className="text-ink-muted">Rating</span>
                  <span className="flex items-center gap-1 font-bold text-amber-500">
                    <Star className="w-3.5 h-3.5 fill-amber-400" />
                    {walk.rating}/5
                  </span>
                </div>
              )}
              {walk.ratingComment && (
                <p className="text-xs text-ink-muted italic mt-2">"{walk.ratingComment}"</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Sticky bottom action bar */}
      {(isAvailable || isAssigned || isActive) && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-surface-border px-4 py-4 space-y-3 shadow-2xl max-w-lg mx-auto">
          {isAvailable && (
            <>
              <button
                onClick={handleAccept}
                disabled={accepting}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-bold text-base transition-all disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}
              >
                {accepting ? (
                  <>
                    <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                    </svg>
                    Accepting…
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    {isGrooming ? 'Accept Grooming 🛁' : walk && isVetTrip(walk) ? 'Accept Vet Trip 🏥' : 'Accept Walk'}
                  </>
                )}
              </button>
              <button
                onClick={() => navigate(-1)}
                className="w-full py-3.5 rounded-2xl font-bold text-base border-2 border-red-300 text-red-600 bg-red-50 hover:bg-red-100 transition-all"
              >
                Decline
              </button>
            </>
          )}

          {isAssigned && (
            <>
              {!dogPickedUp ? (
                /* ── Pickup phase ── */
                <>
                  {(() => {
                    const isLivePickup = walk.notes?.includes('PICKUP:live');
                    const displayLat  = liveOwnerPos?.lat ?? walk.startLocation?.lat;
                    const displayLng  = liveOwnerPos?.lng ?? walk.startLocation?.lng;
                    const displayAddr = walk.startLocation?.address;
                    const hasCoords   = displayLat != null && displayLng != null;

                    return (
                      <>
                        {/* Pickup instructions banner */}
                        <div className={`border-2 rounded-2xl px-4 py-3 flex items-start gap-3 ${
                          isLiveTracking ? 'bg-green-50 border-green-300' : 'bg-amber-50 border-amber-300'
                        }`}>
                          <MapPin className={`w-5 h-5 shrink-0 mt-0.5 ${isLiveTracking ? 'text-green-600' : 'text-amber-600'}`} />
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <p className={`font-bold text-sm ${isLiveTracking ? 'text-green-800' : 'text-amber-800'}`}>
                                Step 1: Go pick up the dog
                              </p>
                              {(isLivePickup || isLiveTracking) && (
                                <span className="flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 px-1.5 py-0.5 rounded-full">
                                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                                  LIVE
                                </span>
                              )}
                            </div>
                            <p className={`text-xs mt-0.5 ${isLiveTracking ? 'text-green-700' : 'text-amber-700'}`}>
                              {displayAddr
                                ? displayAddr
                                : owner?.phone
                                  ? `Call owner: ${owner.phone}`
                                  : 'Contact the owner for the exact address'}
                            </p>
                            {isLiveTracking && liveOwnerPos && (
                              <p className="text-[10px] text-green-600 mt-1 font-semibold">
                                📡 Owner position updating in real-time
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Navigate button — in-app MapLibre navigation */}
                        {(displayAddr || hasCoords) && (
                          <button
                            type="button"
                            onClick={() => navigate(`/walker/nav/${walkId}`)}
                            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-bold text-base transition-all active:scale-[0.98]"
                            style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}
                          >
                            <Navigation className="w-5 h-5" />
                            {isVetTrip(walk) ? 'Start vet trip: pickup → clinic → home' : 'Navigate to Pickup'}
                          </button>
                        )}

                        <button
                          onClick={handleConfirmPickup}
                          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl font-bold text-base border-2 border-primary text-primary bg-primary/5 hover:bg-primary/10 transition-all"
                        >
                          <CheckCircle2 className="w-5 h-5" />
                          I've Picked Up the Dog ✅
                        </button>

                        <div className="flex gap-3">
                          <Link
                            to={`/walker/chat/${walkId}`}
                            className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm border-2 border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition-all"
                          >
                            <MessageCircle className="w-4 h-4" />
                            Chat with Owner
                          </Link>
                          <button
                            onClick={handleDeclineAssigned}
                            className="flex-1 py-3 rounded-2xl font-bold text-sm border-2 border-red-300 text-red-600 bg-red-50 hover:bg-red-100 transition-all flex items-center justify-center gap-2"
                          >
                            <XCircle className="w-4 h-4" />
                            {isGrooming ? 'Decline Grooming' : 'Decline Walk'}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </>
              ) : (
                /* ── Ready to start ── */
                <>
                  <div className="bg-[#EBF5EF] border-2 border-primary/30 rounded-2xl px-4 py-3 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: '#1B4332' }} />
                    <p className="font-bold text-sm" style={{ color: '#1B4332' }}>Dog picked up! Ready to {isGrooming ? 'start grooming' : 'start walk'}.</p>
                  </div>
                  <button
                    onClick={handleStart}
                    disabled={starting}
                    className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-bold text-base transition-all disabled:opacity-60"
                    style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}
                  >
                    {starting ? (
                      <>
                        <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                        </svg>
                        Getting GPS…
                      </>
                    ) : (
                      <>
                        <Play className="w-5 h-5" />
                        {isGrooming ? 'Start Grooming 🛁' : 'Start Walk'}
                      </>
                    )}
                  </button>
                  <Link
                    to={`/walker/chat/${walkId}`}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm border-2 border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition-all"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Chat with Owner
                  </Link>
                </>
              )}
            </>
          )}

          {isActive && (
            isGrooming ? (
              <>
                <div
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl font-bold text-base"
                  style={{ background: '#EBF5EF', color: '#1B4332', border: '2px solid #52B788' }}
                >
                  <MapPin className="w-5 h-5" />
                  You're at the grooming location
                </div>
                <button
                  onClick={handleEnd}
                  disabled={ending}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-bold text-base transition-all disabled:opacity-60"
                  style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}
                >
                  {ending ? (
                    <>
                      <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      Completing…
                    </>
                  ) : (
                    <>
                      <Scissors className="w-5 h-5" />
                      Complete Grooming ✂️
                    </>
                  )}
                </button>
                <Link
                  to={`/walker/chat/${walkId}`}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm border-2 border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition-all"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat with Owner
                </Link>
              </>
            ) : (
              <>
                <Link
                  to={`/walker/live/${walkId}`}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl text-white font-bold text-base transition-all"
                  style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}
                >
                  <Navigation className="w-5 h-5" />
                  Go Live
                </Link>
                <Link
                  to={`/walker/chat/${walkId}`}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm border-2 border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition-all"
                >
                  <MessageCircle className="w-4 h-4" />
                  Chat with Owner
                </Link>
              </>
            )
          )}
        </div>
      )}

      {showPayModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="bg-white w-full max-w-lg rounded-t-3xl px-5 pt-5 pb-10 shadow-2xl space-y-4">
            <div className="w-10 h-1 rounded-full bg-surface-border mx-auto" />
            <h2 className="text-lg font-extrabold text-ink text-center">Grooming Complete 🛁</h2>
            <p className="text-sm text-ink-secondary text-center">Was payment received?</p>
            <div className="flex gap-3">
              <button onClick={() => setPayMade(true)} className={`flex-1 py-3 rounded-2xl font-bold text-sm border-2 transition-all ${payMade === true ? 'border-primary bg-primary text-white' : 'border-surface-border text-ink'}`}>✅ Yes, paid</button>
              <button onClick={() => setPayMade(false)} className={`flex-1 py-3 rounded-2xl font-bold text-sm border-2 transition-all ${payMade === false ? 'border-danger bg-danger text-white' : 'border-surface-border text-ink'}`}>❌ Not yet</button>
            </div>
            {payMade && (
              <div className="grid grid-cols-3 gap-2">
                {['mobile_money', 'cash', 'bank'].map(m => (
                  <button key={m} onClick={() => setPayMethod(m)} className={`py-3 rounded-2xl text-xs font-bold border-2 transition-all ${payMethod === m ? 'border-primary bg-primary/10 text-primary' : 'border-surface-border text-ink'}`}>
                    {m === 'mobile_money' ? '📱 Mobile' : m === 'cash' ? '💵 Cash' : '🏦 Bank'}
                  </button>
                ))}
              </div>
            )}
            <button onClick={confirmGroomingPayment} disabled={payMade === null || (payMade && !payMethod) || ending}
              className="w-full py-4 rounded-2xl font-bold text-white text-sm disabled:opacity-40"
              style={{ background: 'linear-gradient(135deg, #1B4332, #2B8A50)' }}>
              {ending ? 'Completing…' : 'Confirm & Complete'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

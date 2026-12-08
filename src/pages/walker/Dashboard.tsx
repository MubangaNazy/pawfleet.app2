import { Link } from 'react-router-dom';
import React, { useEffect, useState } from 'react';
import { format, isToday, formatDistanceToNowStrict } from 'date-fns';
import {
  ArrowRight, Flame, ChevronRight, MapPin, CalendarDays, Wallet, BookOpen, MessageCircle, ListChecks,
  Scissors, Footprints, GraduationCap, Trophy, Clock, Navigation, Users, ShoppingBag,
} from 'lucide-react';
import ApplyServiceSheet from '../../components/apply/ApplyServiceSheet';
import SubscriptionBanner from '../../components/ui/SubscriptionBanner';
import { useApp } from '../../context/AppContext';
import Onboarding from '../../components/ui/Onboarding';
import { SkeletonWalkerDashboard } from '../../components/ui/Skeleton';
import { StatusBadge } from '../../components/ui/Badge';
import WalkRequestPopup, { getDeclinedWalks, addDeclinedWalk } from '../../components/ui/WalkRequestPopup';
import { WalkingDogIllustration } from '../../components/ui/Illustrations';
import GoOnlineCard from '../../components/walker/GoOnlineCard';
import { useDirectInbox } from '../../lib/directMessages';
import { canWalkerTakeOpenJob, sortByDistance } from '../../lib/jobs';
import { useWalkerOnline } from '../../lib/liveTracking';
import { useWalkerRefPos } from '../../hooks/useWalkerRefPos';
import { formatKm } from '../../lib/geo';
import { walkDogIds, walkDogNames } from '../../lib/multiDog';
import type { Walk } from '../../types';
import VetTripTag from '../../components/walker/VetTripTag';
import { isVetTrip } from '../../lib/vetTransport';

const DARK = '#1B4332';
const MID = '#2B8A50';

export default function WalkerDashboard() {
  const { data, currentUser, getWalkerStats, loading, applyForService, markNotificationRead } = useApp();
  const { unreadTotal: unreadMessages } = useDirectInbox(currentUser?.id);
  const { online } = useWalkerOnline();
  const { pos: refPos } = useWalkerRefPos();

  const [popupWalkId, setPopupWalkId] = useState<string | null>(null);
  const [showTrainerModal, setShowTrainerModal] = useState(false);
  const [scheduleTab, setScheduleTab] = useState<'today' | 'upcoming'>('today');
  const shownPopupsRef = React.useRef<Set<string>>(new Set());
  const [declinedIds, setDeclinedIds] = React.useState<Set<string>>(
    () => currentUser ? getDeclinedWalks(currentUser.id) : new Set()
  );

  // New booking for me (or, while online, a new open job nearby): show the request popup once.
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'walker') return;
    const myUnread = data.notifications.filter(
      n => n.userId === currentUser.id &&
      !n.read &&
      n.type === 'walk_booked' &&
      n.data?.walkId &&
      !shownPopupsRef.current.has(n.id)
    ).filter(n => {
      // Only ring for a job that is still open to me: not declined, not taken, not cancelled.
      const w = data.walks.find(x => x.id === n.data?.walkId);
      if (!w || w.status !== 'pending' || declinedIds.has(w.id)) return false;
      if (w.walkerId) return w.walkerId === currentUser.id;
      return online;
    });
    if (myUnread.length > 0) {
      const latest = myUnread[0];
      shownPopupsRef.current.add(latest.id);
      setPopupWalkId(latest.data!.walkId);
    }
  }, [data.notifications, data.walks, currentUser, online, declinedIds]);

  const myWalks    = data.walks.filter(w => w.walkerId === currentUser?.id);
  const myPayments = data.payments.filter(p => p.walkerId === currentUser?.id);

  const todayWalks = myWalks.filter(w =>
    isToday(new Date(w.scheduledDate)) && (w.status === 'assigned' || w.status === 'active')
  );
  const completedToday = myWalks.filter(w => w.status === 'completed' && w.endTime && isToday(new Date(w.endTime)));
  const activeWalk = myWalks.find(w => w.status === 'active');

  const totalEarned   = myPayments.reduce((s, p) => s + p.amount, 0);
  const paidOut       = myPayments.filter(p => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const unpaidBalance = myPayments.filter(p => p.status === 'unpaid').reduce((s, p) => s + p.amount, 0);
  const earnedToday   = completedToday.reduce((s, w) => s + (w.walkerEarning || 0), 0);

  const upcomingWalks = myWalks
    .filter(w => w.status === 'assigned' || w.status === 'pending')
    .sort((a, b) => new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime())
    .slice(0, 5);
  const nextUp = !activeWalk ? upcomingWalks.find(w => w.status === 'assigned') : undefined;

  const openJobs = data.walks
    .filter(w => w.status === 'pending' && !w.walkerId && !declinedIds.has(w.id) && canWalkerTakeOpenJob(w, currentUser));
  const availableWalks = sortByDistance(openJobs, refPos).slice(0, 3);

  // Any request notifications for this job are done with, so they never ring again (e.g. after reopening the app).
  const clearRequests = (walkId: string) => {
    data.notifications
      .filter(n => n.userId === currentUser?.id && !n.read && n.type === 'walk_booked' && n.data?.walkId === walkId)
      .forEach(n => { shownPopupsRef.current.add(n.id); markNotificationRead(n.id); });
  };
  const handlePopupDismiss = () => { if (popupWalkId) clearRequests(popupWalkId); setPopupWalkId(null); };
  const handlePopupDecline = (walkId: string) => {
    if (currentUser) {
      addDeclinedWalk(currentUser.id, walkId);
      setDeclinedIds(getDeclinedWalks(currentUser.id));
    }
    clearRequests(walkId);
    setPopupWalkId(null);
  };

  // Each extra service is applied for separately and approved by an admin.
  const trainerStatus = currentUser?.approvals?.training ?? (currentUser?.pricing as any)?.trainerStatus as string | undefined;
  const walkingStatus = currentUser?.approvals?.walking;
  const groomingStatus = currentUser?.approvals?.grooming;
  const groomingOnly = !!groomingStatus && !walkingStatus;
  const [applyingFor, setApplyingFor] = useState<'' | 'grooming' | 'walking'>('');
  const [applyDone, setApplyDone] = useState('');
  const [showGroomApply, setShowGroomApply] = useState(false);
  const applyExtra = async (key: 'grooming' | 'walking') => {
    if (key === 'grooming') { setShowGroomApply(true); return; }
    setApplyingFor(key);
    await applyForService(key);
    setApplyingFor('');
    setApplyDone('Walking application sent. We will let you know once it is approved.');
  };

  const gamStats = getWalkerStats(currentUser?.id || '');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = currentUser?.name.split(' ')[0] || '';

  const getLevel = (pts: number) => {
    if (pts >= 1000) return { name: 'Expert',       next: null,  progress: 100 };
    if (pts >= 500)  return { name: 'Professional', next: 1000,  progress: ((pts - 500) / 500) * 100 };
    if (pts >= 200)  return { name: 'Junior',        next: 500,   progress: ((pts - 200) / 300) * 100 };
    return                  { name: 'Rookie',        next: 200,   progress: (pts / 200) * 100 };
  };
  const level = getLevel(gamStats.points);

  if (loading) return <SkeletonWalkerDashboard />;

  const ownerName = (w: Walk) => data.users.find(u => u.id === w.ownerId)?.name || 'Owner';
  const dogPhoto = (w: Walk) => data.dogs.find(d => d.id === w.dogId)?.imageUrl;
  const extraDogs = (w: Walk) => walkDogIds(w).length - 1;

  const quick = [
    { to: '/walker/walks',    icon: ListChecks,    label: 'Jobs',     badge: availableWalks.length, tone: 'amber' as const },
    { to: '/walker/schedule', icon: CalendarDays,  label: 'Schedule', badge: 0, tone: 'amber' as const },
    { to: '/walker/earnings', icon: Wallet,        label: 'Earnings', badge: 0, tone: 'amber' as const },
    { to: '/walker/chats',    icon: MessageCircle, label: 'Chat',     badge: unreadMessages, tone: 'red' as const },
    { to: '/walker/guide',    icon: BookOpen,      label: 'Guide',    badge: 0, tone: 'amber' as const },
  ];

  const growth: { key: string; icon: React.ElementType; title: string; body: string; action: string; onClick?: () => void; pending?: boolean }[] = [];
  if (walkingStatus === 'approved' && !groomingStatus) growth.push({ key: 'groom', icon: Scissors, title: 'Also offer grooming', body: 'Take grooming bookings too. An admin reviews it first.', action: applyingFor === 'grooming' ? 'Sending…' : 'Apply', onClick: () => applyExtra('grooming') });
  if (groomingStatus === 'approved' && !walkingStatus) growth.push({ key: 'walk', icon: Footprints, title: 'Also offer dog walks', body: 'Take walking jobs too. An admin reviews it first.', action: applyingFor === 'walking' ? 'Sending…' : 'Apply', onClick: () => applyExtra('walking') });
  if (trainerStatus !== 'approved' && !groomingOnly) growth.push(trainerStatus === 'applied'
    ? { key: 'train', icon: GraduationCap, title: 'Trainer application pending', body: "Under review. We'll notify you.", action: '', pending: true }
    : { key: 'train', icon: GraduationCap, title: 'Become a dog trainer', body: 'Earn more by offering training sessions.', action: 'Apply', onClick: () => setShowTrainerModal(true) });
  const reviewing = (groomingStatus === 'applied' || (walkingStatus === 'applied' && groomingStatus === 'approved')) && walkingStatus !== undefined;

  const schedule = scheduleTab === 'today' ? todayWalks : upcomingWalks;

  return (
    <div className="max-w-2xl mx-auto pb-24" style={{ background: '#F4F7F5' }}>
      {currentUser && <Onboarding userId={currentUser.id} role="walker" />}
      <SubscriptionBanner />

      {/* ── Header ── */}
      <div className="relative overflow-hidden px-5 pt-6 pb-16 rounded-b-[32px]"
        style={{ background: `linear-gradient(150deg, #0E2A1C 0%, ${DARK} 55%, ${MID} 130%)` }}>
        <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full opacity-25" style={{ background: 'radial-gradient(circle, #52B788, transparent 70%)' }} />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-white/60 text-xs font-semibold uppercase tracking-wider">{format(new Date(), 'EEEE, d MMMM')}</p>
            <h1 className="text-white text-[26px] font-extrabold tracking-tight mt-1 truncate">{greeting}, {firstName}</h1>
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold"
                style={online ? { background: 'rgba(74,222,128,0.18)', color: '#86EFAC' } : { background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.75)' }}>
                <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-green-400 animate-pulse' : 'bg-white/50'}`} />
                {online ? 'Online · owners can find you' : 'Offline'}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/12 text-white/85" style={{ background: 'rgba(255,255,255,0.12)' }}>
                <Trophy className="w-3 h-3 text-amber-300" /> {level.name}
              </span>
              {gamStats.streak > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold text-white" style={{ background: 'rgba(245,158,11,0.25)' }}>
                  <Flame className="w-3 h-3 text-amber-300" /> {gamStats.streak}-day streak
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Earnings card, overlapping the header ── */}
      <div className="px-4 -mt-12 relative z-10">
        <Link to="/walker/earnings" className="block bg-white rounded-3xl p-5 shadow-[0_10px_30px_rgba(27,67,50,0.12)] active:scale-[0.99] transition-transform">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold text-ink-muted">Earned today</p>
              <p className="text-[34px] font-extrabold leading-tight tracking-tight" style={{ color: DARK }}>K{earnedToday.toLocaleString()}</p>
            </div>
            <span className="text-xs font-bold flex items-center gap-1 mt-1" style={{ color: MID }}>Earnings <ChevronRight className="w-3.5 h-3.5" /></span>
          </div>
          <div className="grid grid-cols-3 gap-2 mt-4">
            {[
              { label: 'Walks today', value: `${completedToday.length}`, sub: `${todayWalks.length} still to do` },
              { label: 'All time', value: `K${totalEarned.toLocaleString()}`, sub: `K${paidOut.toLocaleString()} paid` },
              { label: 'Owed to you', value: `K${unpaidBalance.toLocaleString()}`, sub: unpaidBalance > 0 ? 'Waiting' : 'All paid', warn: unpaidBalance > 0 },
            ].map(s => (
              <div key={s.label} className="rounded-2xl px-3 py-2.5" style={{ background: s.warn ? '#FFFBEB' : '#F4F7F5' }}>
                <p className={`text-base font-extrabold ${s.warn ? 'text-amber-700' : 'text-ink'}`}>{s.value}</p>
                <p className="text-[10px] font-semibold text-ink-muted leading-tight">{s.label}</p>
                <p className="text-[9px] text-ink-muted/80">{s.sub}</p>
              </div>
            ))}
          </div>
        </Link>
      </div>

      <div className="px-4 mt-4 space-y-4">
        {/* Walk in progress: the most important thing on screen */}
        {activeWalk && (
          <Link to="/walker/walks" className="block rounded-3xl p-5 text-white active:scale-[0.99] transition-transform"
            style={{ background: `linear-gradient(135deg, ${DARK}, ${MID})`, boxShadow: '0 10px 28px rgba(27,67,50,0.35)' }}>
            <div className="flex items-center gap-2 text-xs font-bold text-green-200">
              <span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full bg-green-300 animate-ping opacity-75" /><span className="relative w-2.5 h-2.5 rounded-full bg-green-300" /></span>
              WALK IN PROGRESS
            </div>
            <div className="flex items-center gap-3 mt-3">
              <div className="w-14 h-14 rounded-2xl overflow-hidden bg-white/15 flex items-center justify-center text-2xl shrink-0">
                {dogPhoto(activeWalk) ? <img src={dogPhoto(activeWalk)} alt="" className="w-full h-full object-cover" /> : '🐕'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-lg font-extrabold truncate">{walkDogNames(activeWalk, data.dogs)}</p>
                <p className="text-xs text-white/70">Started {activeWalk.startTime ? format(new Date(activeWalk.startTime), 'h:mm a') : 'just now'} · {ownerName(activeWalk)}</p>
              </div>
            </div>
            <div className="mt-4 h-11 rounded-2xl bg-white flex items-center justify-center gap-2 text-sm font-extrabold" style={{ color: DARK }}>
              <Navigation className="w-4 h-4" /> Continue walk
            </div>
          </Link>
        )}

        {/* Next booking */}
        {nextUp && (
          <Link to={`/walker/walk/${nextUp.id}`} className="flex items-center gap-3 bg-white rounded-3xl p-4 border border-[#DDE9E2] active:scale-[0.99] transition-transform">
            <div className="w-12 h-12 rounded-2xl flex flex-col items-center justify-center shrink-0 text-white" style={{ background: DARK }}>
              <span className="text-[9px] font-bold uppercase leading-none">{format(new Date(nextUp.scheduledDate), 'MMM')}</span>
              <span className="text-lg font-extrabold leading-none mt-0.5">{format(new Date(nextUp.scheduledDate), 'd')}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: MID }}>Next up</p>
              <p className="text-sm font-extrabold text-ink truncate">{walkDogNames(nextUp, data.dogs)} · {format(new Date(nextUp.scheduledDate), 'h:mm a')}</p>
              <p className="text-xs text-ink-muted truncate flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0" />
                {new Date(nextUp.scheduledDate) > new Date() ? `in ${formatDistanceToNowStrict(new Date(nextUp.scheduledDate))}` : 'now'} · {ownerName(nextUp)}
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-ink-muted shrink-0" />
          </Link>
        )}

        {/* Go online so owners nearby can find and book you */}
        <GoOnlineCard />

        {/* Shortcuts */}
        <div className="grid grid-cols-5 gap-2 bg-white rounded-3xl p-3 border border-[#DDE9E2]">
          {quick.map(({ to, icon: Icon, label, badge, tone }) => (
            <Link key={to} to={to} className="flex flex-col items-center gap-1.5 py-1.5 rounded-2xl active:scale-95 transition-transform">
              <div className="relative w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: '#EBF5EF' }}>
                <Icon className="w-5 h-5" style={{ color: DARK }} />
                {badge > 0 && (
                  <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-bold flex items-center justify-center border-2 border-white ${tone === 'amber' ? 'bg-amber-500' : 'bg-red-500'}`}>
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-bold text-ink">{label}</span>
            </Link>
          ))}
        </div>

        {/* New jobs nearby */}
        {availableWalks.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-2 px-1">
              <h2 className="text-base font-extrabold text-ink flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" /> New jobs nearby
              </h2>
              <Link to="/walker/walks" className="text-xs font-bold flex items-center gap-1" style={{ color: MID }}>See all <ArrowRight className="w-3 h-3" /></Link>
            </div>
            {!refPos && (
              <Link to="/walker/profile" className="flex items-center gap-2 mb-2 px-3 py-2 rounded-xl bg-amber-50 text-[11px] font-semibold text-amber-800">
                <MapPin className="w-3.5 h-3.5 shrink-0" /> Set your area to see how far each job is →
              </Link>
            )}
            <div className="space-y-2.5">
              {availableWalks.map(walk => (
                <Link key={walk.id} to={`/walker/walk/${walk.id}`}
                  className="flex items-center gap-3 bg-white rounded-3xl p-3.5 border border-amber-200 shadow-[0_4px_14px_rgba(245,158,11,0.10)] active:scale-[0.99] transition-transform">
                  <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-amber-50 flex items-center justify-center text-2xl shrink-0">
                    {dogPhoto(walk) ? <img src={dogPhoto(walk)} alt="" className="w-full h-full object-cover" /> : '🐕'}
                    {extraDogs(walk) > 0 && <span className="absolute bottom-0.5 right-0.5 px-1.5 rounded-full bg-black/60 text-white text-[9px] font-bold">+{extraDogs(walk)}</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-ink truncate">{walkDogNames(walk, data.dogs, 'A dog')}</p>
                    <p className="text-xs text-ink-muted truncate">{ownerName(walk)} · {isVetTrip(walk) ? 'Pick up ' : ''}{format(new Date(walk.scheduledDate), 'EEE d MMM, h:mm a')}</p>
                    <VetTripTag walk={walk} />
                    <p className="text-[11px] font-semibold mt-0.5" style={{ color: walk._distKm != null ? MID : '#B45309' }}>
                      {walk._distKm != null ? `📍 ${formatKm(walk._distKm)} away` : 'Distance unknown'}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-lg font-extrabold" style={{ color: DARK }}>K{walk.walkerEarning}</p>
                    <p className="text-[10px] font-bold text-amber-700">View →</p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Schedule */}
        <section className="bg-white rounded-3xl border border-[#DDE9E2] overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-3">
            <h2 className="text-base font-extrabold text-ink">Your schedule</h2>
            <div className="flex p-1 rounded-xl bg-[#F4F7F5]">
              {(['today', 'upcoming'] as const).map(t => (
                <button key={t} type="button" onClick={() => setScheduleTab(t)}
                  className={`px-3 h-7 rounded-lg text-[11px] font-bold ${scheduleTab === t ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'}`}>
                  {t === 'today' ? `Today (${todayWalks.length})` : `Upcoming (${upcomingWalks.length})`}
                </button>
              ))}
            </div>
          </div>
          {schedule.length === 0 ? (
            <div className="pb-6 pt-1 text-center flex flex-col items-center gap-1">
              <WalkingDogIllustration size={120} />
              <p className="text-sm font-semibold text-ink-muted">{scheduleTab === 'today' ? 'Nothing booked for today' : 'No upcoming bookings'}</p>
              <Link to="/walker/walks" className="text-xs font-bold px-4 py-1.5 rounded-xl mt-1" style={{ color: MID, background: '#EBF5EF' }}>Browse available jobs →</Link>
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F0]">
              {schedule.map(walk => (
                <Link key={walk.id} to={`/walker/walk/${walk.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-[#F4F7F5]">
                  <div className="w-12 text-center shrink-0">
                    <p className="text-sm font-extrabold text-ink leading-tight">{format(new Date(walk.scheduledDate), 'h:mm')}</p>
                    <p className="text-[10px] font-bold text-ink-muted uppercase">{format(new Date(walk.scheduledDate), scheduleTab === 'today' ? 'a' : 'd MMM')}</p>
                  </div>
                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#EBF5EF] flex items-center justify-center shrink-0">
                    {dogPhoto(walk) ? <img src={dogPhoto(walk)} alt="" className="w-full h-full object-cover" /> : '🐕'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-ink truncate">{walkDogNames(walk, data.dogs)}</p>
                    <p className="text-xs text-ink-muted truncate">{ownerName(walk)}</p>
                  </div>
                  <StatusBadge status={walk.status} />
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Grow your income */}
        {(growth.length > 0 || reviewing || applyDone) && (
          <section className="space-y-2">
            <h2 className="text-base font-extrabold text-ink px-1">Grow your income</h2>
            {growth.map(g => (
              <button key={g.key} type="button" disabled={g.pending || !!applyingFor} onClick={g.onClick}
                className={`w-full flex items-center gap-3 p-4 rounded-3xl text-left active:scale-[0.99] transition-transform ${g.pending ? 'bg-amber-50 border border-amber-200' : 'bg-white border border-[#DDE9E2]'}`}>
                <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${g.pending ? 'bg-amber-100' : ''}`} style={g.pending ? undefined : { background: '#EBF5EF' }}>
                  <g.icon className={`w-5 h-5 ${g.pending ? 'text-amber-700' : ''}`} style={g.pending ? undefined : { color: DARK }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-extrabold ${g.pending ? 'text-amber-800' : 'text-ink'}`}>{g.title}</p>
                  <p className={`text-xs ${g.pending ? 'text-amber-700' : 'text-ink-muted'}`}>{g.body}</p>
                </div>
                {g.action && <span className="px-3 h-8 rounded-xl text-xs font-bold text-white flex items-center shrink-0" style={{ background: MID }}>{g.action}</span>}
              </button>
            ))}
            {reviewing && (
              <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold">
                ⏳ {groomingStatus === 'applied' ? 'Grooming' : 'Walking'} application is being reviewed.
              </div>
            )}
            {applyDone && <div className="px-4 py-3 rounded-2xl bg-[#EBF5EF] text-xs text-primary font-semibold">{applyDone}</div>}
          </section>
        )}

        {/* Progress */}
        <Link to="/walker/badges" className="block bg-white rounded-3xl border border-[#DDE9E2] p-4 active:scale-[0.99] transition-transform">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0" style={{ background: '#FEF3C7' }}>
              <Trophy className="w-5 h-5 text-amber-600" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-extrabold text-ink">{level.name}</p>
                <p className="text-[11px] font-semibold text-ink-muted">{gamStats.points} pts{level.next ? ` · ${level.next - gamStats.points} to next` : ''}</p>
              </div>
              <div className="w-full h-2 bg-[#EEF3F0] rounded-full overflow-hidden mt-1.5">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, level.progress)}%`, background: `linear-gradient(90deg, ${MID}, #52B788)` }} />
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
          </div>
          {gamStats.badges.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {gamStats.badges.slice(0, 4).map(badge => (
                <span key={badge.id} className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F7F5] text-[11px] font-semibold text-ink">{badge.icon} {badge.label}</span>
              ))}
            </div>
          )}
        </Link>

        {/* Community + Shop */}
        <div className="grid grid-cols-2 gap-3">
          <Link to="/walker/community" className="relative block overflow-hidden rounded-3xl h-36 active:scale-[0.98] transition-transform">
            <img src="/images/community.png" alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(14,42,28,0.9), rgba(14,42,28,0.15))' }} />
            <div className="absolute inset-x-0 bottom-0 p-3">
              <Users className="w-4 h-4 text-white/90 mb-1" />
              <p className="text-sm font-extrabold text-white leading-tight">Community</p>
              <p className="text-[10px] text-white/75">Walkers &amp; owners</p>
            </div>
          </Link>
          <Link to="/walker/shop" className="relative block overflow-hidden rounded-3xl h-36 active:scale-[0.98] transition-transform">
            <img src="/images/dog treats  (1).png" alt="" className="w-full h-full object-cover" />
            <div className="absolute inset-0" style={{ background: 'linear-gradient(to top, rgba(14,42,28,0.9), rgba(14,42,28,0.15))' }} />
            <div className="absolute inset-x-0 bottom-0 p-3">
              <ShoppingBag className="w-4 h-4 text-white/90 mb-1" />
              <p className="text-sm font-extrabold text-white leading-tight">Shop</p>
              <p className="text-[10px] text-white/75">Treats &amp; gear</p>
            </div>
          </Link>
        </div>
      </div>

      {popupWalkId && (
        <WalkRequestPopup
          walkId={popupWalkId}
          onDismiss={handlePopupDismiss}
          onDecline={() => handlePopupDecline(popupWalkId)}
        />
      )}

      {showGroomApply && (
        <ApplyServiceSheet service="grooming" onClose={() => setShowGroomApply(false)}
          onDone={() => { setShowGroomApply(false); setApplyDone('Grooming application sent. We will let you know once it is approved.'); }} />
      )}
      {showTrainerModal && (
        <ApplyServiceSheet service="training" onClose={() => setShowTrainerModal(false)}
          onDone={() => { setShowTrainerModal(false); setApplyDone('Trainer application sent. We will let you know once it is approved.'); }} />
      )}
    </div>
  );
}

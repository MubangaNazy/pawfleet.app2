import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { walkDogNames } from '../../lib/multiDog';
import { useApp } from '../../context/AppContext';

// Always-visible strip for owners while a walk is under way, so they never wonder whether something is
// happening: "Kings is on the way to pick up Max", then "Max has been picked up — walk in progress".
// Tapping it opens live tracking. Hidden on the tracking and chat screens themselves.
export default function ActiveWalkBanner() {
  const { currentUser, data } = useApp();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (currentUser?.role !== 'owner') return null;

  const soon = Date.now() + 60 * 60 * 1000; // an accepted walk counts as "on the way" from 1 hour before it starts
  const mine = data.walks.filter(w => w.ownerId === currentUser.id && !/^(VET BOOKING|TRAINING):/.test(w.notes ?? ''));
  const walk = mine.find(w => w.status === 'active')
    ?? mine.find(w => w.status === 'assigned' && !!w.walkerId && new Date(w.scheduledDate).getTime() <= soon);
  if (!walk) return null;
  if (pathname.startsWith(`/owner/track/${walk.id}`) || pathname.startsWith(`/owner/chat/${walk.id}`)) return null;

  const dog = walkDogNames(walk, data.dogs, 'your dog');
  const walker = data.users.find(u => u.id === walk.walkerId)?.name?.split(' ')[0] || 'Your walker';
  const groom = /Grooming|GROOM/.test(walk.notes ?? '');
  const care = /^DOG CARE:/.test(walk.notes ?? '');
  const active = walk.status === 'active';
  const text = active
    ? (groom || care ? `${walker} is with ${dog} now` : `${dog} ${dog.includes('&') ? 'have' : 'has'} been picked up · walk in progress`)
    : care ? `${walker} is on the way to visit ${dog}` : `${walker} is on the way to pick up ${dog}`;

  return (
    <button type="button" onClick={() => navigate(`/owner/track/${walk.id}`)}
      className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left shrink-0"
      style={{ background: '#FCD34D', color: '#422006' }}>
      <span className="relative flex w-2.5 h-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping" style={{ background: active ? '#16A34A' : '#B45309' }} />
        <span className="relative inline-flex rounded-full w-2.5 h-2.5" style={{ background: active ? '#16A34A' : '#B45309' }} />
      </span>
      <span className="flex-1 min-w-0 text-[13px] font-bold truncate">{text}</span>
      <span className="text-[12px] font-extrabold flex items-center shrink-0">{active ? 'Track live' : 'View'} <ChevronRight className="w-4 h-4" /></span>
    </button>
  );
}

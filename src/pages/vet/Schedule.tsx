import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  format, addDays, startOfMonth, endOfMonth, startOfWeek, endOfWeek, parseISO, isToday, isSameDay, isSameMonth, addMonths, subMonths,
} from 'date-fns';
import { ChevronLeft, ChevronRight, Check, X, CalendarClock, Loader2, Phone } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { walkDogNames } from '../../lib/multiDog';
import { isVetBookingFor } from '../../lib/vet';
import { vetHours, nextFreeSlots, proposedTime, withProposal, dayKeyOf } from '../../lib/vetSchedule';
import { releaseTrip, holdTrip, cancelTrip, findTrip, tripWaiting } from '../../lib/vetTransport';
import type { Walk } from '../../types';

const TEAL = '#0F766E';
const STATUS: Record<string, { color: string; label: string }> = {
  pending:   { color: '#D97706', label: 'Request' },
  assigned:  { color: '#0F766E', label: 'Confirmed' },
  active:    { color: '#2B8A50', label: 'In progress' },
  completed: { color: '#6B7280', label: 'Done' },
};

function parseVetNote(notes: string) {
  const lines = notes.split('\n');
  return {
    service: lines[0]?.replace('VET BOOKING: ', '') ?? '',
    aggressive: lines.some(l => l.includes('Aggressive')),
    transport: lines.some(l => /Walker transport|Walker brings the pet/.test(l)),
  };
}
const when = (d: Date) => format(d, "EEE d MMM 'at' HH:mm");

/** The clinic's appointment calendar: requests to accept, move or decline, and confirmed visits per day. */
export default function VetSchedule() {
  const navigate = useNavigate();
  const { data, currentUser, updateWalk, sendNotification } = useApp();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(new Date());
  const [moving, setMoving] = useState<Walk | null>(null);
  const [declining, setDeclining] = useState<Walk | null>(null);

  const visits = useMemo(() => data.walks
    .filter(w => isVetBookingFor(w, currentUser?.id) && w.status !== 'cancelled')
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)), [data.walks, currentUser?.id]);

  const byDay = useMemo(() => {
    const m = new Map<string, Walk[]>();
    visits.forEach(w => { const k = dayKeyOf(parseISO(w.scheduledDate)); m.set(k, [...(m.get(k) ?? []), w]); });
    return m;
  }, [visits]);

  const requests = visits.filter(w => w.status === 'pending' && !proposedTime(w) && parseISO(w.scheduledDate) > addDays(new Date(), -1));
  const gridDays: Date[] = [];
  for (let d = startOfWeek(month, { weekStartsOn: 1 }); d <= endOfWeek(endOfMonth(month), { weekStartsOn: 1 }); d = addDays(d, 1)) gridDays.push(d);
  const dayList = byDay.get(dayKeyOf(selected)) ?? [];

  const notifyOwner = (w: Walk, title: string, body: string) =>
    sendNotification(w.ownerId, 'vet_update', title, body, { walkId: w.id, url: '/owner/schedule' });

  const accept = (w: Walk) => {
    updateWalk(w.id, { status: 'assigned', notes: withProposal(w.notes ?? '', null) });
    releaseTrip(data.walks, w, w.scheduledDate, updateWalk, data.users, sendNotification, walkDogNames(w, data.dogs));
    notifyOwner(w, 'Vet appointment confirmed ✅', `${currentUser?.name ?? 'The clinic'} confirmed ${walkDogNames(w, data.dogs)} for ${when(parseISO(w.scheduledDate))}.`);
  };

  return (
    <div className="max-w-2xl mx-auto pb-nav">
      <div className="px-4 pt-5 pb-3">
        <h1 className="text-xl font-extrabold text-ink">Appointments</h1>
        <p className="text-ink-muted text-sm mt-0.5">
          {requests.length > 0 ? `${requests.length} request${requests.length > 1 ? 's' : ''} waiting for you` : 'No requests waiting'}
        </p>
      </div>

      {/* Requests waiting */}
      {requests.length > 0 && (
        <div className="px-4 mb-4 space-y-2">
          {requests.map(w => (
            <VisitCard key={w.id} walk={w} onOpen={() => navigate(`/vet/appointments/${w.id}`)}
              onAccept={() => accept(w)} onMove={() => setMoving(w)} onDecline={() => setDeclining(w)} showDay />
          ))}
        </div>
      )}

      {/* Month calendar */}
      <div className="mx-4 bg-white border border-surface-border rounded-2xl p-3">
        <div className="flex items-center justify-between mb-2">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(m => subMonths(m, 1))}
            className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-hover text-ink-secondary"><ChevronLeft className="w-4 h-4" /></button>
          <p className="text-sm font-extrabold text-ink">{format(month, 'MMMM yyyy')}</p>
          <button type="button" aria-label="Next month" onClick={() => setMonth(m => addMonths(m, 1))}
            className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-surface-hover text-ink-secondary"><ChevronRight className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-7 text-center mb-1">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="text-[10px] font-bold text-ink-muted">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {gridDays.map(day => {
            const list = byDay.get(dayKeyOf(day)) ?? [];
            const asks = list.filter(w => w.status === 'pending').length;
            const firm = list.length - asks;
            const on = isSameDay(day, selected);
            const inMonth = isSameMonth(day, month);
            return (
              <button key={day.toISOString()} type="button" onClick={() => setSelected(day)}
                aria-label={`${format(day, 'd MMMM')}: ${firm} confirmed, ${asks} requests`}
                className={`h-12 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all ${on ? 'text-white' : isToday(day) ? 'bg-[#F0FDFA]' : 'hover:bg-surface-hover'} ${inMonth ? '' : 'opacity-35'}`}
                style={on ? { background: TEAL } : undefined}>
                <span className={`text-sm font-bold ${on ? 'text-white' : isToday(day) ? 'text-teal-700' : 'text-ink'}`}>{format(day, 'd')}</span>
                <span className="flex gap-0.5 h-3.5">
                  {firm > 0 && <span className={`min-w-[14px] h-3.5 px-1 rounded-full text-[9px] font-extrabold leading-[14px] ${on ? 'bg-white/25 text-white' : 'bg-teal-100 text-teal-800'}`}>{firm}</span>}
                  {asks > 0 && <span className={`min-w-[14px] h-3.5 px-1 rounded-full text-[9px] font-extrabold leading-[14px] ${on ? 'bg-amber-300 text-amber-900' : 'bg-amber-100 text-amber-800'}`}>{asks}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-4 justify-center mt-2 text-[10px] font-semibold text-ink-muted">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-teal-200" /> Confirmed</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-200" /> Requests</span>
        </div>
      </div>

      {/* The chosen day */}
      <div className="px-4 mt-4 space-y-2">
        <p className="text-sm font-bold text-ink">
          {isToday(selected) ? 'Today' : format(selected, 'EEEE, d MMMM')}
          <span className="text-ink-muted font-normal ml-2">{dayList.length} booked</span>
        </p>
        {dayList.length === 0 ? (
          <div className="bg-white border border-surface-border rounded-2xl p-8 text-center">
            <p className="text-3xl mb-2">📅</p>
            <p className="text-sm font-semibold text-ink">Nothing booked on this day</p>
          </div>
        ) : dayList.map(w => (
          <VisitCard key={w.id} walk={w} onOpen={() => navigate(`/vet/appointments/${w.id}`)}
            onAccept={() => accept(w)} onMove={() => setMoving(w)} onDecline={() => setDeclining(w)} />
        ))}
      </div>

      {moving && <SuggestTimeSheet walk={moving} onClose={() => setMoving(null)} onPick={at => {
        updateWalk(moving.id, { status: 'pending', notes: withProposal(moving.notes ?? '', at) });
        holdTrip(data.walks, moving, updateWalk, sendNotification, walkDogNames(moving, data.dogs));
        notifyOwner(moving, 'The vet suggested another time 🕑', `${currentUser?.name ?? 'The clinic'} can't do ${when(parseISO(moving.scheduledDate))}. They suggest ${when(at)}. Tap to accept or pick another time.`);
        setMoving(null);
      }} />}
      {declining && <DeclineSheet walk={declining} onClose={() => setDeclining(null)} onDecline={reason => {
        updateWalk(declining.id, { status: 'cancelled', notes: `${declining.notes ?? ''}\nDECLINED: ${reason}` });
        cancelTrip(data.walks, declining, updateWalk, sendNotification, walkDogNames(declining, data.dogs));
        notifyOwner(declining, 'Vet appointment declined', `${currentUser?.name ?? 'The clinic'} can't take ${walkDogNames(declining, data.dogs)} on ${when(parseISO(declining.scheduledDate))}${reason ? `: ${reason}` : '.'}`);
        setDeclining(null);
      }} />}
    </div>
  );
}

function VisitCard({ walk, onOpen, onAccept, onMove, onDecline, showDay }: {
  walk: Walk; onOpen: () => void; onAccept: () => void; onMove: () => void; onDecline: () => void; showDay?: boolean;
}) {
  const { data } = useApp();
  const owner = data.users.find(u => u.id === walk.ownerId);
  const at = parseISO(walk.scheduledDate);
  const proposal = proposedTime(walk);
  const { service, aggressive, transport } = parseVetNote(walk.notes ?? '');
  const st = STATUS[walk.status] ?? STATUS.pending;
  const isRequest = walk.status === 'pending' && !proposal;

  return (
    <div className="bg-white border rounded-2xl p-3.5 shadow-sm" style={{ borderColor: isRequest ? '#FCD34D' : '#E5E7EB' }}>
      <button type="button" onClick={onOpen} className="w-full text-left flex items-start gap-3">
        <div className="w-14 shrink-0 text-center rounded-xl py-1.5" style={{ background: `${st.color}14` }}>
          {showDay && <p className="text-[10px] font-bold uppercase" style={{ color: st.color }}>{format(at, 'EEE d')}</p>}
          <p className="text-sm font-extrabold" style={{ color: st.color }}>{format(at, 'HH:mm')}</p>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-sm font-bold text-ink truncate">{walkDogNames(walk, data.dogs, 'Pet')}</p>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0" style={{ color: st.color, background: `${st.color}18` }}>
              {proposal ? 'Waiting for owner' : st.label}
            </span>
          </div>
          <p className="text-xs font-semibold text-teal-700 truncate">{service}</p>
          <p className="text-xs text-ink-muted truncate">{owner?.name ?? 'Owner'}{owner?.phone ? ` · ${owner.phone}` : ''}</p>
          {proposal && <p className="text-[11px] text-amber-700 mt-0.5">You suggested {when(proposal)}</p>}
          {(aggressive || transport) && (
            <div className="flex gap-1 mt-1">
              {aggressive && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold">Needs sedation</span>}
              {transport && (() => {
                const trip = findTrip(data.walks, walk.id);
                const walker = trip?.walkerId ? data.users.find(u => u.id === trip.walkerId) : undefined;
                return <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
                  {walker ? `Walker: ${walker.name.split(' ')[0]}` : trip && tripWaiting(trip) ? 'Walker brings pet (after you accept)' : 'Walker brings pet (finding walker)'}
                </span>;
              })()}
            </div>
          )}
        </div>
        <p className="text-sm font-extrabold shrink-0" style={{ color: TEAL }}>K{walk.price}</p>
      </button>
      {(walk.status === 'pending' || walk.status === 'assigned') && (
        <div className="flex gap-2 mt-3">
          {isRequest && (
            <button type="button" onClick={onAccept} className="flex-1 h-9 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1" style={{ background: TEAL }}>
              <Check className="w-3.5 h-3.5" /> Accept
            </button>
          )}
          <button type="button" onClick={onMove} className="flex-1 h-9 rounded-xl text-xs font-bold border-2 border-[#99F6E4] text-teal-800 flex items-center justify-center gap-1">
            <CalendarClock className="w-3.5 h-3.5" /> {isRequest ? 'Other time' : 'Move'}
          </button>
          <button type="button" onClick={onDecline} aria-label="Decline" className="h-9 px-3 rounded-xl text-xs font-bold border-2 border-red-100 text-red-600 flex items-center justify-center gap-1">
            <X className="w-3.5 h-3.5" /> {isRequest ? 'Decline' : 'Cancel'}
          </button>
          {owner?.phone && (
            <a href={`tel:${owner.phone}`} aria-label="Call owner" className="h-9 w-9 rounded-xl border-2 border-surface-border flex items-center justify-center text-ink-secondary"><Phone className="w-3.5 h-3.5" /></a>
          )}
        </div>
      )}
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 max-h-[85dvh] overflow-y-auto"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <p className="text-base font-extrabold text-ink">{title}</p>
          <button type="button" aria-label="Close" onClick={onClose} className="w-8 h-8 rounded-full hover:bg-surface-hover flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Free times from the clinic's own calendar; the owner gets them as a suggestion to accept. */
function SuggestTimeSheet({ walk, onClose, onPick }: { walk: Walk; onClose: () => void; onPick: (at: Date) => void }) {
  const { currentUser } = useApp();
  const [day, setDay] = useState(dayKeyOf(parseISO(walk.scheduledDate) < new Date() ? new Date() : parseISO(walk.scheduledDate)));
  const [free, setFree] = useState<{ day: string; time: string }[] | null>(null);
  const [pick, setPick] = useState('');

  useEffect(() => {
    if (!currentUser) return;
    let off = false;
    setFree(null);
    nextFreeSlots(currentUser.id, vetHours(currentUser), day, 12).then(x => { if (!off) setFree(x); });
    return () => { off = true; };
  }, [day, currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const grouped = (free ?? []).reduce<Record<string, string[]>>((m, s) => ({ ...m, [s.day]: [...(m[s.day] ?? []), s.time] }), {});
  return (
    <Sheet title="Suggest another time" onClose={onClose}>
      <p className="text-xs text-ink-muted mb-3">Booked for {when(parseISO(walk.scheduledDate))}. Pick a free time; the owner can accept it or choose another.</p>
      <input type="date" value={day} min={dayKeyOf(new Date())} onChange={e => e.target.value && setDay(e.target.value)}
        className="w-full border border-surface-border rounded-xl px-3 py-2.5 text-sm mb-3" />
      {!free ? <p className="text-xs text-ink-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Finding free times…</p>
        : free.length === 0 ? <p className="text-xs text-amber-700">No free times in the next two weeks. Check your opening hours in My Services.</p>
        : Object.entries(grouped).map(([d, times]) => (
          <div key={d} className="mb-3">
            <p className="text-[11px] font-bold text-ink-muted uppercase mb-1.5">{format(parseISO(d), 'EEEE d MMM')}</p>
            <div className="grid grid-cols-4 gap-2">
              {times.map(t => {
                const key = `${d}T${t}`;
                return (
                  <button key={key} type="button" onClick={() => setPick(key)}
                    className={`h-9 rounded-xl text-sm font-bold border-2 ${pick === key ? 'text-white border-transparent' : 'border-[#DDE9E2] text-ink'}`}
                    style={pick === key ? { background: TEAL } : undefined}>{t}</button>
                );
              })}
            </div>
          </div>
        ))}
      <button type="button" disabled={!pick} onClick={() => onPick(new Date(`${pick}:00`))}
        className="w-full h-11 rounded-xl text-white text-sm font-bold mt-2 disabled:opacity-40" style={{ background: TEAL }}>
        Send suggestion to owner
      </button>
    </Sheet>
  );
}

function DeclineSheet({ walk, onClose, onDecline }: { walk: Walk; onClose: () => void; onDecline: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const quick = ['Fully booked that day', 'Vet not available', 'We don’t offer this service', 'Please call the clinic'];
  return (
    <Sheet title={walk.status === 'assigned' ? 'Cancel this appointment?' : 'Decline this request?'} onClose={onClose}>
      <p className="text-xs text-ink-muted mb-3">The owner is told why. Offering another time is usually better.</p>
      <div className="flex flex-wrap gap-2 mb-3">
        {quick.map(q => (
          <button key={q} type="button" onClick={() => setReason(q)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${reason === q ? 'bg-red-50 border-red-300 text-red-700' : 'border-surface-border text-ink-secondary'}`}>{q}</button>
        ))}
      </div>
      <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="Reason (optional)"
        className="w-full border border-surface-border rounded-xl px-3 py-2 text-sm mb-3" />
      <button type="button" onClick={() => onDecline(reason.trim())} className="w-full h-11 rounded-xl bg-red-600 text-white text-sm font-bold">
        {walk.status === 'assigned' ? 'Cancel appointment' : 'Decline request'}
      </button>
    </Sheet>
  );
}

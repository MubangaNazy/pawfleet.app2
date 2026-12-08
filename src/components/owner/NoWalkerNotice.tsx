import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { SearchX, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { isNoWalkerCancel } from '../../lib/noWalker';
import { walkDogNames } from '../../lib/multiDog';
import type { Walk } from '../../types';

const SEEN_KEY = 'pf_nowalker_seen';
const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; } };

const rebookPath = (w: Walk) => /^GROOMING:/.test(w.notes ?? '') ? '/owner/grooming' : /^TRAINING:/.test(w.notes ?? '') ? '/owner/dog-training' : '/owner/request';

/** Owner Home: "We couldn't find a walker" for bookings auto-cancelled in the last day, with Book again. */
export default function NoWalkerNotice() {
  const { data, currentUser } = useApp();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState<string[]>(seen);

  const since = Date.now() - 2 * 24 * 3600000; // recent ones only
  const list = data.walks.filter(w => w.ownerId === currentUser?.id && isNoWalkerCancel(w) && !hidden.includes(w.id)
    && new Date(w.scheduledDate).getTime() > since);
  if (list.length === 0) return null;

  const dismiss = (id: string) => {
    const next = [...hidden, id].slice(-100);
    localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    setHidden(next);
  };

  return (
    <div className="space-y-2">
      {list.slice(0, 3).map(w => {
        const trip = /^VET TRANSPORT:/.test(w.notes ?? '');
        const kind = /^GROOMING:/.test(w.notes ?? '') ? 'groomer' : /^TRAINING:/.test(w.notes ?? '') ? 'trainer' : 'walker';
        return (
          <div key={w.id} className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shrink-0"><SearchX className="w-5 h-5 text-amber-600" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-extrabold text-ink">{trip ? 'No walker for the vet trip' : `We couldn't find a ${kind}`}</p>
                <p className="text-xs text-ink-secondary mt-0.5">
                  {trip
                    ? `Nobody could take ${walkDogNames(w, data.dogs)} to the vet. Please take your pet yourself, or call the clinic to move the visit.`
                    : `Your booking for ${walkDogNames(w, data.dogs)} on ${format(new Date(w.scheduledDate), "EEE d MMM 'at' HH:mm")} was cancelled because nobody accepted in time.`}
                </p>
              </div>
              <button type="button" aria-label="Dismiss" onClick={() => dismiss(w.id)} className="w-7 h-7 flex items-center justify-center rounded-lg text-ink-muted hover:bg-white/70">
                <X className="w-4 h-4" />
              </button>
            </div>
            {!trip && (
              <button type="button" onClick={() => { dismiss(w.id); navigate(rebookPath(w)); }}
                className="w-full h-10 mt-3 rounded-xl text-sm font-bold text-white" style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)' }}>
                Book again
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

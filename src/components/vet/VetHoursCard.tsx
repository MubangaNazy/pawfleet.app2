import { useState } from 'react';
import { Loader2, Check, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { vetHours, type VetHours } from '../../lib/vetSchedule';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** My Services → Opening hours: owners can only book free times inside these hours. */
export default function VetHoursCard() {
  const { currentUser, updateUser } = useApp();
  const [h, setH] = useState<VetHours>(() => vetHours(currentUser));
  const [offDay, setOffDay] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const setDay = (i: number, v: VetHours['days'][number]) => setH(p => ({ ...p, days: p.days.map((d, j) => (j === i ? v : d)) }));
  const save = async () => {
    if (!currentUser || saving) return;
    const bad = h.days.find(d => d && d.open >= d.close);
    if (bad) { setMsg('Each open day needs a closing time after its opening time.'); return; }
    setSaving(true); setMsg('');
    await updateUser(currentUser.id, { pricing: { ...((currentUser.pricing as object) ?? {}), vetHours: h } as any });
    setSaving(false);
    setMsg('Saved. Owners now see only free times inside these hours.');
    window.setTimeout(() => setMsg(''), 4000);
  };
  const input = 'h-9 px-2 rounded-lg border border-surface-border text-sm text-ink bg-white focus:outline-none focus:border-primary';

  return (
    <div className="bg-white border border-surface-border rounded-2xl p-4 space-y-3">
      <div>
        <p className="text-sm font-bold text-ink">Opening hours &amp; appointments</p>
        <p className="text-xs text-ink-muted mt-0.5">Owners pick a free time inside these hours. Each booking arrives as a request you accept, move or decline.</p>
      </div>

      <div className="divide-y divide-surface-border">
        {DAY.map((name, i) => {
          const d = h.days[i];
          return (
            <div key={name} className="flex items-center gap-2 py-2">
              <span className="w-24 text-sm font-semibold text-ink">{name}</span>
              {d ? (
                <>
                  <input type="time" value={d.open} aria-label={`${name} opening`} className={input} onChange={e => setDay(i, { ...d, open: e.target.value })} />
                  <span className="text-xs text-ink-muted">to</span>
                  <input type="time" value={d.close} aria-label={`${name} closing`} className={input} onChange={e => setDay(i, { ...d, close: e.target.value })} />
                </>
              ) : <span className="flex-1 text-sm text-ink-muted">Closed</span>}
              <button type="button" role="switch" aria-checked={!!d} aria-label={`Open on ${name}`}
                onClick={() => setDay(i, d ? null : { open: '08:00', close: '17:00' })}
                className="ml-auto w-11 h-6 rounded-full relative shrink-0" style={{ background: d ? '#0F766E' : '#D1D5DB' }}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all" style={{ left: d ? 22 : 2 }} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-ink-secondary">Appointment length
          <select value={h.slotMinutes} onChange={e => setH(p => ({ ...p, slotMinutes: Number(e.target.value) }))} className={`${input} w-full mt-1`}>
            {[15, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-ink-secondary">Gap between visits
          <select value={h.bufferMinutes} onChange={e => setH(p => ({ ...p, bufferMinutes: Number(e.target.value) }))} className={`${input} w-full mt-1`}>
            {[0, 5, 10, 15, 30].map(m => <option key={m} value={m}>{m === 0 ? 'None' : `${m} minutes`}</option>)}
          </select>
        </label>
      </div>

      <div>
        <p className="text-xs font-semibold text-ink-secondary mb-1">Days off (holidays, training days)</p>
        <div className="flex gap-2">
          <input type="date" value={offDay} min={new Date().toISOString().slice(0, 10)} onChange={e => setOffDay(e.target.value)} className={`${input} flex-1`} />
          <button type="button" disabled={!offDay || h.daysOff.includes(offDay)}
            onClick={() => { setH(p => ({ ...p, daysOff: [...p.daysOff, offDay].sort() })); setOffDay(''); }}
            className="h-9 px-3 rounded-lg text-xs font-bold text-white disabled:opacity-40" style={{ background: '#0F766E' }}>Add</button>
        </div>
        {h.daysOff.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {h.daysOff.map(d => (
              <span key={d} className="flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-surface-secondary text-xs font-semibold text-ink">
                {new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                <button type="button" aria-label={`Remove ${d}`} onClick={() => setH(p => ({ ...p, daysOff: p.daysOff.filter(x => x !== d) }))}
                  className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-white"><X className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      {msg && <p className={`text-xs font-semibold ${msg.startsWith('Saved') ? 'text-teal-700' : 'text-red-600'}`}>{msg}</p>}
      <button type="button" onClick={save} disabled={saving}
        className="w-full h-11 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: '#0F766E' }}>
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save hours
      </button>
    </div>
  );
}

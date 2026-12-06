import { useState } from 'react';
import { Loader2, Check } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { VET_SERVICES, vetPriceList, vetSedationFee, type VetPriceList } from '../../lib/vetServices';

/** Clinic Profile: which services this clinic offers and at what price. Owners see these when booking. */
export default function VetPricesCard() {
  const { currentUser, updateUser } = useApp();
  const saved = vetPriceList(currentUser);
  const [rows, setRows] = useState(() => VET_SERVICES.map(s => {
    const has = s.id in saved;
    const v = saved[s.id];
    return { id: s.id, offered: !has || v != null, price: String(has && v != null ? v : s.guidePrice) };
  }));
  const [sedation, setSedation] = useState(() => String(vetSedationFee(currentUser)));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const save = async () => {
    if (!currentUser || saving) return;
    const bad = rows.find(r => r.offered && !(Number(r.price) > 0));
    if (bad) { setMsg(`Enter a price for ${VET_SERVICES.find(s => s.id === bad.id)?.label}.`); return; }
    if (!(Number(sedation) > 0)) { setMsg('Enter your sedation fee.'); return; }
    const list: VetPriceList = Object.fromEntries(rows.map(r => [r.id, r.offered ? Math.round(Number(r.price)) : null]));
    setSaving(true); setMsg('');
    await updateUser(currentUser.id, { pricing: { ...((currentUser.pricing as object) ?? {}), vetServices: list, sedationFee: Math.round(Number(sedation)) } as any });
    setSaving(false);
    setMsg('Saved. Owners now see these prices when they book you.');
    window.setTimeout(() => setMsg(''), 4000);
  };

  return (
    <div className="bg-white border border-surface-border rounded-2xl p-4 space-y-3">
      <div>
        <p className="text-sm font-bold text-ink">Services &amp; prices</p>
        <p className="text-xs text-ink-muted mt-0.5">Set your own price for each service, or switch off what you don't offer. Owners see these when they book your clinic.</p>
      </div>
      <div className="divide-y divide-surface-border">
        {VET_SERVICES.map((s, i) => {
          const r = rows[i];
          return (
            <div key={s.id} className="flex items-center gap-3 py-2.5">
              <span className="text-xl w-8 text-center">{s.icon}</span>
              <div className="flex-1 min-w-0">
                <p className={`text-sm font-semibold ${r.offered ? 'text-ink' : 'text-ink-muted line-through'}`}>{s.label}</p>
                <p className="text-[10px] text-ink-muted">Guide price K{s.guidePrice}</p>
              </div>
              {r.offered && (
                <label className="flex items-center gap-1 h-10 px-2.5 rounded-xl border border-surface-border focus-within:border-primary">
                  <span className="text-xs font-bold text-ink-muted">K</span>
                  <input type="number" inputMode="numeric" min={1} value={r.price} aria-label={`${s.label} price`}
                    onChange={e => setRows(prev => prev.map((x, j) => j === i ? { ...x, price: e.target.value } : x))}
                    className="w-16 text-sm font-bold text-ink bg-transparent focus:outline-none" />
                </label>
              )}
              <button type="button" role="switch" aria-checked={r.offered} aria-label={`Offer ${s.label}`}
                onClick={() => setRows(prev => prev.map((x, j) => j === i ? { ...x, offered: !x.offered } : x))}
                className="w-11 h-6 rounded-full relative transition-colors shrink-0" style={{ background: r.offered ? '#0F766E' : '#D1D5DB' }}>
                <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all" style={{ left: r.offered ? 22 : 2 }} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3 pt-2 border-t border-surface-border">
        <span className="text-xl w-8 text-center">⚠️</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-ink">Sedation (aggressive animal)</p>
          <p className="text-[10px] text-ink-muted">Added to an owner's total when they say their pet is aggressive</p>
        </div>
        <label className="flex items-center gap-1 h-10 px-2.5 rounded-xl border border-surface-border focus-within:border-primary">
          <span className="text-xs font-bold text-ink-muted">K</span>
          <input type="number" inputMode="numeric" min={1} value={sedation} aria-label="Sedation fee"
            onChange={e => setSedation(e.target.value)} className="w-16 text-sm font-bold text-ink bg-transparent focus:outline-none" />
        </label>
      </div>
      {msg && <p className={`text-xs font-semibold ${msg.startsWith('Saved') ? 'text-teal-700' : 'text-red-600'}`}>{msg}</p>}
      <button type="button" onClick={save} disabled={saving}
        className="w-full h-11 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: '#0F766E' }}>
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Save prices
      </button>
    </div>
  );
}

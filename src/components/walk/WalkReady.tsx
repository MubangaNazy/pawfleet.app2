import { useMemo } from 'react';
import { X, CheckCircle2, Circle, ArrowRight, Loader2 } from 'lucide-react';
import type { Dog } from '../../types';

/**
 * "Max's walk is ready" (from the owner's reference): confetti, the dog's photo, and a short checklist
 * (GPS, route, voice) before the walk starts.
 */
export default function WalkReady({ dogs, label, gps, routeText, voiceText, onStart, onClose }: {
  dogs: Dog[];
  label: string;
  gps: 'ok' | 'asking' | 'off';
  routeText: string;
  voiceText: string;
  onStart: () => void;
  onClose: () => void;
}) {
  const pieces = useMemo(() => Array.from({ length: 34 }, (_, i) => ({
    left: Math.round((i * 37) % 100),
    delay: (i % 10) * 0.12,
    dur: 2.2 + (i % 5) * 0.35,
    color: ['#52B788', '#E9C46A', '#2B8A50', '#F4A261', '#7DD3FC', '#1B4332'][i % 6],
    w: i % 3 === 0 ? 10 : 6,
    h: i % 3 === 0 ? 4 : 12,
    rot: (i * 47) % 360,
  })), []);
  const main = dogs[0];
  const checks = [
    { title: gps === 'ok' ? 'GPS active' : gps === 'asking' ? 'Finding your location…' : 'GPS off', sub: gps === 'ok' ? 'Your location is live' : gps === 'asking' ? 'Hold on a moment' : 'Time will still be tracked', ok: gps === 'ok', busy: gps === 'asking' },
    { title: 'Route ready', sub: routeText, ok: true, busy: false },
    { title: 'Voice directions', sub: voiceText, ok: true, busy: false },
  ];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" style={{ background: 'linear-gradient(180deg,#F4F9F6 0%,#EBF5EF 100%)' }}>
      <style>{`
        @keyframes pf-confetti { 0% { transform: translateY(-20px) rotate(0) } 100% { transform: translateY(105vh) rotate(720deg) } }
        @keyframes pf-ready-pop { 0% { opacity: 0; transform: scale(.6) } 70% { transform: scale(1.06) } 100% { opacity: 1; transform: scale(1) } }
        @keyframes pf-ready-up { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
        .pf-ready-pop { animation: pf-ready-pop .7s cubic-bezier(.34,1.56,.64,1) both }
        .pf-ready-up { animation: pf-ready-up .5s ease both }
      `}</style>
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        {pieces.map((p, i) => (
          <span key={i} className="absolute top-0 rounded-sm"
            style={{ left: `${p.left}%`, width: p.w, height: p.h, background: p.color, transform: `rotate(${p.rot}deg)`, animation: `pf-confetti ${p.dur}s ${p.delay}s ease-in 2 both` }} />
        ))}
      </div>

      <div className="relative max-w-md mx-auto px-5 flex flex-col min-h-full" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))', paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <button type="button" onClick={onClose} aria-label="Back" className="w-11 h-11 rounded-full bg-white shadow-sm flex items-center justify-center"><X className="w-5 h-5 text-ink" /></button>

        <div className="text-center mt-4 pf-ready-up">
          <p className="text-[28px] font-bold leading-tight" style={{ color: '#5A8A70' }}>{label}’s walk</p>
          <p className="text-[34px] font-black leading-tight" style={{ color: '#1B4332' }}>Is Ready</p>
          <p className="text-sm text-ink-muted mt-1">Let’s start your journey together</p>
        </div>

        <div className="relative mx-auto mt-5 pf-ready-pop" style={{ animationDelay: '.15s' }}>
          <svg viewBox="0 0 300 90" className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-[300px]" aria-hidden="true">
            <ellipse cx="60" cy="62" rx="62" ry="30" fill="#B7DCC6" /><ellipse cx="240" cy="62" rx="62" ry="30" fill="#B7DCC6" />
            <ellipse cx="150" cy="70" rx="120" ry="26" fill="#CFE7D9" />
          </svg>
          <div className="relative flex justify-center">
            {dogs.slice(0, 3).map((d, i) => (
              <div key={d.id} className={`rounded-full overflow-hidden border-[5px] border-white shadow-xl bg-[#EBF5EF] ${i === 0 ? 'w-44 h-44 z-10' : 'w-24 h-24 self-end -mx-4'}`}>
                {d.imageUrl ? <img src={d.imageUrl} alt={d.name} className="w-full h-full object-cover" />
                  : <img src="/landing/front.webp" alt="" className="w-full h-auto mt-2" />}
              </div>
            ))}
            {!main && (
              <div className="w-44 h-44 rounded-full overflow-hidden border-[5px] border-white shadow-xl bg-[#EBF5EF]"><img src="/landing/front.webp" alt="" className="w-full h-auto mt-2" /></div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-3xl shadow-[0_10px_30px_rgba(27,67,50,0.10)] mt-8 divide-y divide-[#EEF5F1] pf-ready-up" style={{ animationDelay: '.3s' }}>
          {checks.map(c => (
            <div key={c.title} className="flex items-center gap-3 px-4 py-3.5">
              {c.busy ? <Loader2 className="w-6 h-6 text-[#52B788] animate-spin shrink-0" />
                : c.ok ? <CheckCircle2 className="w-6 h-6 text-[#2B8A50] shrink-0" /> : <Circle className="w-6 h-6 text-amber-500 shrink-0" />}
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-ink">{c.title}</p>
                <p className="text-xs text-ink-muted truncate">{c.sub}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex-1" />
        <button type="button" onClick={onStart}
          className="mt-6 w-full h-14 rounded-full border-2 border-[#2B8A50] bg-white text-[#1B4332] text-base font-extrabold flex items-center justify-center gap-2 active:scale-[0.99] shadow-sm pf-ready-up"
          style={{ animationDelay: '.45s' }}>
          Start walking {label} <ArrowRight className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

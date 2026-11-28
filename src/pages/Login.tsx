import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Phone, Lock, MapPin, DollarSign, Circle, Zap, ArrowRight, Check } from 'lucide-react';
import PawFleetLogo from '../components/ui/PawFleetLogo';
import { useApp } from '../context/AppContext';
import { Role } from '../types';
import { supabase } from '../lib/supabase';

const ROLE_ROUTES: Record<Role, string> = { admin: '/admin', walker: '/walker', owner: '/owner', shopowner: '/shopowner', vet: '/vet' };
const SERIF = "'Source Serif 4', Georgia, 'Times New Roman', serif";
const PHOTO = '/images/login-walkers.webp';

/* ─── Glass preview cards on the photo (desktop) ─── */
const glass: React.CSSProperties = {
  background: 'rgba(255,255,255,0.12)',
  border: '1px solid rgba(255,255,255,0.22)',
  backdropFilter: 'blur(14px)',
  WebkitBackdropFilter: 'blur(14px)',
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
};

function ActiveWalksCard() {
  return (
    <div className="rounded-2xl p-4 w-60 select-none float-a" style={glass}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center text-sm">🐾</div>
        <span className="text-white text-sm font-semibold">Active Walks</span>
        <span className="ml-auto w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.25)]" />
      </div>
      <div className="text-3xl font-bold text-white leading-none">3</div>
      <div className="text-white/70 text-xs mt-1 mb-3">walks in progress right now</div>
      {[{ name: 'Rex', pct: 75 }, { name: 'Coco', pct: 40 }].map(w => (
        <div key={w.name} className="flex items-center gap-2 mt-1.5">
          <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[9px]">🐕</div>
          <div className="flex-1">
            <div className="flex justify-between text-[11px] text-white/85 mb-0.5"><span>{w.name}</span><span>{w.pct}%</span></div>
            <div className="h-1 rounded-full bg-white/15 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-400" style={{ width: `${w.pct}%` }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function RevenueCard() {
  return (
    <div className="rounded-2xl p-4 w-52 select-none float-b" style={glass}>
      <div className="flex items-center gap-2 mb-2">
        <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center"><DollarSign className="w-4 h-4 text-white" /></div>
        <span className="text-white/90 text-xs font-medium">Monthly Revenue</span>
      </div>
      <div className="text-2xl font-bold text-white">ZMW 4,500</div>
      <div className="flex items-center gap-1 mt-0.5">
        <span className="text-emerald-300 text-xs font-semibold">↑ 18%</span>
        <span className="text-white/60 text-xs">vs last month</span>
      </div>
      <div className="mt-3 flex gap-1 items-end">
        {[40, 55, 45, 70, 62, 85, 78].map((h, i) => (
          <div key={i} className="flex-1 rounded-sm bg-white/15 flex items-end" style={{ height: 30 }}>
            <div className="w-full rounded-sm bg-white/70" style={{ height: `${h}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function CompletedCard() {
  return (
    <div className="rounded-2xl px-4 py-3 w-64 select-none float-c" style={glass}>
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: '#22C55E' }}>
          <Check className="w-5 h-5 text-white" strokeWidth={3} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white text-sm font-semibold truncate">Rex's walk completed!</p>
          <p className="text-white/65 text-[11px]">Bwalya · 35 mins · Lusaka</p>
        </div>
        <span className="text-white/50 text-[10px]">now</span>
      </div>
    </div>
  );
}

/* Friendly glass mascot that sits between the cards */
function Mascot() {
  return (
    <svg viewBox="0 0 140 150" className="w-28 drop-shadow-xl" aria-hidden="true">
      <ellipse cx="38" cy="40" rx="18" ry="28" fill="rgba(255,255,255,0.18)" transform="rotate(-20 38 40)" />
      <ellipse cx="102" cy="40" rx="18" ry="28" fill="rgba(255,255,255,0.18)" transform="rotate(20 102 40)" />
      <circle cx="70" cy="64" r="44" fill="rgba(255,255,255,0.20)" stroke="rgba(255,255,255,0.35)" />
      <circle cx="54" cy="58" r="10" fill="#fff" /><circle cx="86" cy="58" r="10" fill="#fff" />
      <circle cx="56" cy="60" r="5.5" fill="#0f172a" /><circle cx="88" cy="60" r="5.5" fill="#0f172a" />
      <circle cx="58" cy="57" r="2" fill="#fff" /><circle cx="90" cy="57" r="2" fill="#fff" />
      <ellipse cx="70" cy="78" rx="8" ry="5.5" fill="rgba(255,255,255,0.9)" />
      <path d="M60 86 Q70 95 80 86" stroke="rgba(255,255,255,0.85)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <rect x="48" y="104" width="44" height="9" rx="4.5" fill="#1B4332" />
      <circle cx="70" cy="108.5" r="4" fill="#52B788" />
      <rect x="46" y="112" width="48" height="30" rx="14" fill="rgba(255,255,255,0.16)" />
    </svg>
  );
}

const FEATURES = [
  { icon: MapPin, label: 'GPS Tracking' },
  { icon: DollarSign, label: 'ZMW Payments' },
  { icon: Circle, label: 'Role-based Access' },
  { icon: Zap, label: 'Live Updates' },
];

/* ─── Main Login Component ─── */
export default function Login() {
  const { login } = useApp();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword]     = useState('');
  const [showPw, setShowPw]         = useState(false);
  const [error, setError]           = useState('');
  const [loading, setLoading]       = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [resendSent, setResendSent]   = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResendEmail('');
    setResendSent(false);
    setLoading(true);
    try {
      const { user, error: loginError } = await login(identifier, password);
      if (user) navigate(ROLE_ROUTES[user.role]);
      else {
        setError(loginError ?? 'Sign-in failed. Please try again.');
        // If email-not-confirmed, surface a resend button
        if (loginError?.toLowerCase().includes('confirm')) {
          setResendEmail(identifier.includes('@') ? identifier : '');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!resendEmail) return;
    await supabase.auth.resend({ type: 'signup', email: resendEmail });
    setResendSent(true);
  };

  const inputWrap = 'relative rounded-xl bg-white border transition-all focus-within:border-[#1B4332] focus-within:shadow-[0_0_0_3px_rgba(27,67,50,0.10)]';

  return (
    <div className="min-h-screen flex flex-col lg:flex-row" style={{ background: '#F7F8F6' }}>

      {/* ══════════ PHOTO PANEL ══════════ */}
      <div className="relative overflow-hidden lg:w-[54%] h-[34vh] min-h-[240px] lg:h-auto lg:min-h-screen shrink-0">
        <img src={PHOTO} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ objectPosition: '62% 30%' }} />
        {/* dark green wash, strongest on the left where the text sits */}
        <div className="absolute inset-0" style={{ background: 'linear-gradient(100deg, rgba(10,38,24,0.96) 0%, rgba(15,52,33,0.86) 38%, rgba(20,60,38,0.45) 70%, rgba(20,60,38,0.25) 100%)' }} />
        <div className="absolute inset-0 lg:hidden" style={{ background: 'linear-gradient(to top, rgba(10,38,24,0.85), transparent 60%)' }} />

        <div className="relative z-10 h-full flex flex-col px-6 pt-6 pb-6 lg:px-12 lg:pt-11 lg:pb-8">
          <PawFleetLogo size={36} showText textWhite />

          <div className="mt-auto lg:mt-14">
            <h1 className="text-white font-bold leading-[1.05] tracking-tight text-[32px] lg:text-[64px]" style={{ fontFamily: SERIF }}>
              Smarter dog<br />walking, managed.
            </h1>
            <p className="text-white/85 text-sm lg:text-xl mt-2 lg:mt-5 max-w-md leading-snug">
              The unified platform for professional walking businesses in Zambia.
            </p>
          </div>

          {/* Glass cards (desktop) */}
          <div className="hidden lg:block relative flex-1 mt-8 min-h-[330px]">
            <div className="absolute left-0 top-0"><ActiveWalksCard /></div>
            <div className="absolute right-0 top-[-12px] xl:right-6"><RevenueCard /></div>
            <div className="absolute left-[38%] top-[34%] opacity-90"><Mascot /></div>
            <div className="absolute left-[24%] bottom-2"><CompletedCard /></div>
          </div>

          <div className="hidden lg:flex flex-wrap gap-2 mt-6">
            {FEATURES.map(({ icon: Icon, label }) => (
              <span key={label} className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[13px] text-white/90 border border-white/25 bg-white/5 backdrop-blur-sm">
                <Icon className="w-3.5 h-3.5 text-emerald-300" /> {label}
              </span>
            ))}
          </div>
          <div className="hidden lg:flex items-center justify-between mt-5">
            <p className="text-white/60 text-sm">© 2025 PawFleet</p>
            <div className="flex items-center gap-2">
              <div className="flex -space-x-2">
                {['🧑🏿', '👩🏾', '🧑🏽', '👩🏿'].map((e, i) => (
                  <div key={i} className="w-7 h-7 rounded-full bg-white/15 border border-white/30 flex items-center justify-center text-sm">{e}</div>
                ))}
              </div>
              <span className="text-white/70 text-sm">Trusted by 200+ owners</span>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════ FORM PANEL ══════════ */}
      <div className="flex-1 flex items-start lg:items-center justify-center px-6 py-8 lg:px-16 -mt-5 lg:mt-0 relative z-10 rounded-t-[28px] lg:rounded-none" style={{ background: '#F7F8F6' }}>
        <div className="w-full max-w-[430px]">
          <div className="hidden lg:block mb-14"><PawFleetLogo size={46} showText /></div>

          <h2 className="text-[30px] lg:text-[40px] font-extrabold tracking-tight leading-tight" style={{ color: '#13301F' }}>Welcome back</h2>
          <p className="mt-1.5 text-[15px] lg:text-lg" style={{ color: '#2F3B33' }}>Sign in to your workspace to continue</p>

          <form onSubmit={handleSubmit} className="mt-7 lg:mt-9 space-y-5">
            <div>
              <label htmlFor="pf-id" className="block text-[15px] lg:text-[17px] mb-2" style={{ color: '#1F2A23' }}>Phone or Email</label>
              <div className={inputWrap} style={{ borderColor: '#D9CBA8' }}>
                <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px]" style={{ color: '#3F4A43' }} />
                <input id="pf-id" type="text" value={identifier} onChange={e => setIdentifier(e.target.value)}
                  placeholder="0977 000 001 or email" required autoComplete="username"
                  className="w-full h-[52px] pl-12 pr-4 rounded-xl bg-transparent text-[15px] lg:text-[17px] text-ink placeholder:text-gray-400 focus:outline-none" />
              </div>
            </div>

            <div>
              <label htmlFor="pf-pw" className="block text-[15px] lg:text-[17px] mb-2" style={{ color: '#1F2A23' }}>Password</label>
              <div className={inputWrap} style={{ borderColor: '#D9CBA8' }}>
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px]" style={{ color: '#3F4A43' }} />
                <input id="pf-pw" type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••" required autoComplete="current-password"
                  className="w-full h-[52px] pl-12 pr-12 rounded-xl bg-transparent text-[15px] lg:text-[17px] text-ink placeholder:text-gray-400 focus:outline-none" />
                <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-4 top-1/2 -translate-y-1/2 focus:outline-none" style={{ color: '#3F4A43' }}>
                  {showPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                </button>
              </div>
              <Link to="/forgot-password" className="block text-right text-[14px] lg:text-[15px] mt-2.5 hover:underline" style={{ color: '#1F2A23' }}>
                Forgot password?
              </Link>
            </div>

            {error && (
              <div className="flex flex-col gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-xl text-sm text-red-700">
                <div className="flex items-start gap-2.5"><span className="shrink-0">⚠️</span>{error}</div>
                {resendEmail && !resendSent && (
                  <button type="button" onClick={handleResend} className="self-start text-xs font-semibold text-red-600 underline underline-offset-2">
                    Resend confirmation email →
                  </button>
                )}
                {resendSent && <p className="text-xs text-green-700 font-medium">Confirmation email sent! Check your inbox.</p>}
              </div>
            )}

            <button type="submit" disabled={loading}
              className="w-full h-[54px] rounded-xl text-white text-[16px] lg:text-[17px] font-medium flex items-center justify-center gap-2 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: '#1B6B45', boxShadow: '0 8px 22px rgba(27,107,69,0.25)' }}>
              {loading ? (
                <>
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                  Signing in…
                </>
              ) : (<>Sign In <ArrowRight className="w-[18px] h-[18px]" /></>)}
            </button>
          </form>

          <p className="mt-8 lg:mt-10 text-center text-[15px] lg:text-[17px]" style={{ color: '#1F2A23' }}>
            New to PawFleet?{' '}
            <Link to="/register" className="font-medium hover:underline inline-flex items-center gap-1">Create an account <ArrowRight className="w-4 h-4" /></Link>
          </p>

          <p className="text-center text-[13px] mt-8 leading-relaxed" style={{ color: '#2F3B33' }}>
            © 2025 PawFleet • Built for Zambia 🇿🇲<br />Made by Pegasus AI
          </p>
        </div>
      </div>
    </div>
  );
}

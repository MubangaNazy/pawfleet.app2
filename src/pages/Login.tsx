import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, AtSign, ArrowRight, Loader2 } from 'lucide-react';
import PawFleetLogo from '../components/ui/PawFleetLogo';
import { useApp } from '../context/AppContext';
import { Role } from '../types';
import { supabase } from '../lib/supabase';
import { signInWithGoogle } from '../lib/oauth';
import GoogleG from '../components/ui/GoogleG';

const ROLE_ROUTES: Record<Role, string> = { admin: '/admin', walker: '/walker', owner: '/owner', shopowner: '/shopowner', vet: '/vet' };

/* Biscuits, bones and paws scattered in the background */
function Bone({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 64 28" className="w-full h-full" aria-hidden="true">
      <path fill={color} d="M14 4a7 7 0 0 1 6.6 4.7h22.8A7 7 0 1 1 50 18a7 7 0 1 1-6.6 4.7H20.6A7 7 0 1 1 14 18a7 7 0 1 1 0-14z" />
    </svg>
  );
}
function Paw({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true" fill={color}>
      <ellipse cx="20" cy="26" rx="9" ry="7.5" /><ellipse cx="8" cy="17" rx="4" ry="5" /><ellipse cx="32" cy="17" rx="4" ry="5" />
      <ellipse cx="14" cy="8" rx="3.6" ry="4.6" /><ellipse cx="26" cy="8" rx="3.6" ry="4.6" />
    </svg>
  );
}
function Treats() {
  const items: { k: 'bone' | 'paw'; x: string; y: string; w: number; r: number; c: string; d: number }[] = [
    { k: 'bone', x: '6%', y: '9%', w: 56, r: -28, c: '#E9C46A', d: 0 },
    { k: 'paw', x: '44%', y: '5%', w: 28, r: 18, c: '#B7DCC6', d: 1.2 },
    { k: 'bone', x: '58%', y: '44%', w: 44, r: 32, c: '#D4A373', d: 0.6 },
    { k: 'paw', x: '8%', y: '34%', w: 24, r: -12, c: '#CFE7D9', d: 2 },
    { k: 'bone', x: '84%', y: '88%', w: 52, r: -18, c: '#E9C46A', d: 1.6 },
    { k: 'paw', x: '4%', y: '92%', w: 30, r: 24, c: '#B7DCC6', d: 0.3 },
    { k: 'bone', x: '90%', y: '6%', w: 40, r: 50, c: '#D4A373', d: 2.4 },
  ];
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
      {items.map((t, i) => (
        <div key={i} className="absolute pf-bob opacity-80" style={{ left: t.x, top: t.y, width: t.w, height: t.k === 'bone' ? t.w * 0.45 : t.w, ['--r' as string]: `${t.r}deg`, animationDelay: `${t.d}s` }}>
          {t.k === 'bone' ? <Bone color={t.c} /> : <Paw color={t.c} />}
        </div>
      ))}
    </div>
  );
}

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

  const [gError, setGError] = useState('');
  const [gBusy, setGBusy] = useState(false);
  const google = async () => {
    setGError(''); setGBusy(true);
    const msg = await signInWithGoogle();
    if (msg) { setGError(msg); setGBusy(false); }
  };

  const field = 'relative rounded-2xl bg-white border-2 transition-all focus-within:border-[#2B8A50] focus-within:shadow-[0_0_0_4px_rgba(82,183,136,0.18)]';

  return (
    <div className="min-h-screen relative overflow-hidden" style={{ background: '#EBF5EF' }}>
      <style>{`
        @keyframes pf-pop { 0% { opacity: 0; transform: scale(.8) translateY(20px) } 100% { opacity: 1; transform: none } }
        @keyframes pf-rise { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }
        @keyframes pf-bob { 0%,100% { transform: translateY(0) rotate(var(--r)) } 50% { transform: translateY(-8px) rotate(var(--r)) } }
        .pf-pop { animation: pf-pop .7s cubic-bezier(.34,1.56,.64,1) both }
        .pf-rise { animation: pf-rise .6s ease both }
        .pf-bob { animation: pf-bob 4s ease-in-out infinite }
      `}</style>

      {/* Scattered treats and paws, like the reference's biscuits */}
      <Treats />

      <div className="relative z-10 min-h-screen max-w-6xl mx-auto lg:grid lg:grid-cols-2 lg:items-center lg:gap-10 lg:px-10">
        {/* ── Hero: Welcome Back + the PawFleet dog ── */}
        <div className="relative px-6 pt-[max(1.25rem,env(safe-area-inset-top))] lg:pt-0 h-[46vh] min-h-[330px] max-h-[460px] lg:h-[640px] lg:max-h-none">
          <div className="lg:hidden"><PawFleetLogo size={30} showText /></div>
          <div className="hidden lg:block absolute top-0 left-0"><PawFleetLogo size={40} showText /></div>

          {/* Dog in a circle */}
          <div className="absolute right-[-36px] top-[52px] lg:right-auto lg:left-[18%] lg:top-[90px] pf-pop" style={{ animationDelay: '.1s' }}>
            <div className="relative w-[250px] h-[250px] lg:w-[400px] lg:h-[400px]">
              <div className="absolute inset-0 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%, #74C69D, #2B8A50 70%)' }} />
              <div className="absolute -inset-3 rounded-full border-[3px] border-dashed border-[#52B788]/45" />
              <img src="/landing/quarter.webp" alt="PawFleet dog" draggable={false}
                className="absolute left-1/2 bottom-[-6%] -translate-x-1/2 w-[92%] h-auto drop-shadow-[0_18px_24px_rgba(27,67,50,0.35)] select-none" />
            </div>
          </div>

          {/* Title */}
          <div className="absolute left-6 bottom-6 lg:left-0 lg:bottom-10 pf-rise" style={{ animationDelay: '.25s' }}>
            <p className="text-[30px] lg:text-[46px] font-black leading-none" style={{ color: '#2B8A50' }}>Welcome</p>
            <p className="text-[76px] lg:text-[120px] font-black leading-[0.9] tracking-tight" style={{ color: '#1B4332', textShadow: '0 4px 0 rgba(255,255,255,0.6)' }}>Back</p>
          </div>
        </div>

        {/* ── Login card ── */}
        <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:px-0 pf-rise" style={{ animationDelay: '.35s' }}>
          <div className="bg-white rounded-[28px] p-6 lg:p-9 shadow-[0_20px_60px_rgba(27,67,50,0.15)] max-w-[440px] mx-auto">
            <h2 className="text-2xl font-extrabold" style={{ color: '#1B4332' }}>Login</h2>
            <p className="text-sm text-ink-muted mt-0.5">Good to see you and your pets again.</p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
              <div className={field} style={{ borderColor: '#CFE7D9' }}>
                <AtSign className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#52B788]" />
                <input id="pf-id" type="text" value={identifier} onChange={e => setIdentifier(e.target.value)}
                  placeholder="Email or phone number" required autoComplete="username" aria-label="Email or phone number"
                  className="w-full h-[52px] pl-12 pr-4 rounded-2xl bg-transparent text-[15px] text-ink placeholder:text-gray-400 focus:outline-none" />
              </div>
              <div className={field} style={{ borderColor: '#CFE7D9' }}>
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-[18px] h-[18px] text-[#52B788]" />
                <input id="pf-pw" type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                  placeholder="Password" required autoComplete="current-password" aria-label="Password"
                  className="w-full h-[52px] pl-12 pr-28 rounded-2xl bg-transparent text-[15px] text-ink placeholder:text-gray-400 focus:outline-none" />
                <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-[76px] top-1/2 -translate-y-1/2 text-gray-400 hover:text-ink">
                  {showPw ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                </button>
                <Link to="/forgot-password" className="absolute right-4 top-1/2 -translate-y-1/2 text-[13px] font-bold" style={{ color: '#1B4332' }}>Forgot?</Link>
              </div>

              {error && (
                <div className="flex flex-col gap-2 px-4 py-3 bg-red-50 border border-red-100 rounded-2xl text-sm text-red-700">
                  <div className="flex items-start gap-2.5"><span className="shrink-0">⚠️</span>{error}</div>
                  {resendEmail && !resendSent && (
                    <button type="button" onClick={handleResend} className="self-start text-xs font-semibold text-red-600 underline underline-offset-2">Resend confirmation email →</button>
                  )}
                  {resendSent && <p className="text-xs text-green-700 font-medium">Confirmation email sent! Check your inbox.</p>}
                </div>
              )}

              <button type="submit" disabled={loading}
                className="w-full h-[54px] rounded-2xl text-white text-[16px] font-bold flex items-center justify-center gap-2 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg,#1B4332,#2B8A50)', boxShadow: '0 10px 24px rgba(27,67,50,0.28)' }}>
                {loading ? (<><Loader2 className="w-4 h-4 animate-spin" /> Signing in…</>) : (<>Sign in <ArrowRight className="w-[18px] h-[18px]" /></>)}
              </button>
            </form>

            <div className="flex items-center gap-3 my-5">
              <span className="flex-1 h-px bg-[#E3EFE8]" />
              <span className="text-[12px] font-bold" style={{ color: '#B7791F' }}>Or continue with</span>
              <span className="flex-1 h-px bg-[#E3EFE8]" />
            </div>
            <button type="button" onClick={google} disabled={gBusy}
              className="w-full h-[52px] rounded-2xl bg-white border-2 border-[#E5E7EB] flex items-center justify-center gap-3 text-[15px] font-bold text-ink hover:bg-gray-50 active:scale-[0.99] shadow-sm disabled:opacity-60">
              {gBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <GoogleG />} Continue with Google
            </button>
            {gError && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mt-3">{gError}</p>}

            <p className="mt-6 text-center text-[14px] text-ink-muted">
              New to PawFleet?{' '}
              <Link to="/register" className="font-extrabold" style={{ color: '#2B8A50' }}>Register</Link>
            </p>
          </div>
          <p className="text-center text-[11px] mt-5" style={{ color: '#5A8A70' }}>© {new Date().getFullYear()} PawFleet • Built for Zambia 🇿🇲</p>
        </div>
      </div>
    </div>
  );
}

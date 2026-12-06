import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabase';

const ROLE_ROUTES: Record<string, string> = { admin: '/admin', walker: '/walker', owner: '/owner', shopowner: '/shopowner', vet: '/vet' };

/** Where Google sends people back to. Waits for the account to load, then opens their home screen. */
export default function AuthCallback() {
  const { currentUser } = useApp();
  const navigate = useNavigate();
  const [slow, setSlow] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const p = new URLSearchParams(window.location.search + window.location.hash.replace(/^#/, '&'));
    const e = p.get('error_description');
    if (e) setErr(e.replace(/\+/g, ' '));
    const t = window.setTimeout(() => setSlow(true), 12000);
    supabase.auth.getSession(); // makes sure the session in the address bar is picked up
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (currentUser) navigate(ROLE_ROUTES[currentUser.role] ?? '/owner', { replace: true });
  }, [currentUser, navigate]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center" style={{ background: '#EBF5EF' }}>
      <img src="/landing/front.webp" alt="" className="w-32 h-auto" />
      {err ? (
        <>
          <p className="text-base font-bold text-ink">Google sign-in didn’t finish</p>
          <p className="text-sm text-ink-muted max-w-xs">{err}</p>
          <Link to="/login" className="px-5 h-11 rounded-xl text-white text-sm font-bold flex items-center" style={{ background: '#1B4332' }}>Back to sign in</Link>
        </>
      ) : (
        <>
          <div className="w-8 h-8 rounded-full border-4 border-[#52B788]/30 border-t-[#1B4332] animate-spin" />
          <p className="text-sm font-semibold text-[#1B4332]">Signing you in…</p>
          {slow && <Link to="/login" className="text-xs font-semibold text-ink-muted underline">Taking long? Go back to sign in</Link>}
        </>
      )}
    </div>
  );
}

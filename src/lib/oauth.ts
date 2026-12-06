// "Continue with Google" for the website and the Android app.
//
// Website: Supabase sends the person to Google and back to /auth/callback, where the session is read
// from the address bar (detectSessionInUrl).
// Android app: Google opens in a browser tab; when it finishes it opens com.pawfleet.app://auth-callback,
// which brings the app back (intent filter in AndroidManifest.xml) and finishSignInFromUrl() keeps the session.
//
// Needs, once, in the Supabase dashboard: Authentication > Providers > Google turned on with a Google
// Cloud OAuth client, and both callback addresses below in Authentication > URL Configuration.
import { Capacitor } from '@capacitor/core';
import { supabase, supabaseAnonKey } from './supabase';

export const NATIVE_CALLBACK = 'com.pawfleet.app://auth-callback';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://tqoordnjsigllzjzkqxb.supabase.co';

const isNative = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

/** Is the Google provider switched on in Supabase? (Public settings, so the button can explain instead of failing.) */
async function googleEnabled(): Promise<boolean | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey } });
    if (!r.ok) return null;
    const j = await r.json();
    return !!j?.external?.google;
  } catch { return null; }
}

/** Start Google sign-in. Returns an error message to show, or null when the person was sent to Google. */
export async function signInWithGoogle(): Promise<string | null> {
  if (await googleEnabled() === false) return 'Google sign-in is being set up. Please use your email and password for now.';
  const native = isNative();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: native ? NATIVE_CALLBACK : `${window.location.origin}/auth/callback`,
      skipBrowserRedirect: native,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) return error.message;
  if (native && data?.url) {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url: data.url, presentationStyle: 'popover' });
  }
  return null;
}

/** Android: the app was opened from the Google callback link. Keep the session it carries. */
export async function finishSignInFromUrl(url: string): Promise<boolean> {
  if (!url.startsWith(NATIVE_CALLBACK)) return false;
  try { const { Browser } = await import('@capacitor/browser'); await Browser.close(); } catch { /* already closed */ }
  const u = new URL(url.replace(/^com\.pawfleet\.app:\/\//, 'https://app/'));
  const code = u.searchParams.get('code');
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return !error;
  }
  const hash = new URLSearchParams(u.hash.replace(/^#/, ''));
  const access_token = hash.get('access_token');
  const refresh_token = hash.get('refresh_token');
  if (access_token && refresh_token) {
    const { error } = await supabase.auth.setSession({ access_token, refresh_token });
    return !error;
  }
  return false;
}

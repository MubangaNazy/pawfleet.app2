import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';

// Android app glue: the phone's back button, and opening the right screen from a tapped push.
// The back button: go back a screen, and only leave the app from a home
// screen. Without this, back could close the app mid-booking or mid-walk.
const HOME_ROUTES = new Set(['/', '/owner', '/walker', '/admin', '/vet', '/shopowner', '/login', '/landing']);

export default function AndroidBackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;

  useEffect(() => {
    let native = false;
    try { native = Capacitor.isNativePlatform(); } catch { /* web */ }
    if (!native) return;

    let remove: (() => void) | undefined;
    let cancelled = false;
    import('@capacitor/app').then(({ App }) => {
      if (cancelled) return;
      App.addListener('backButton', ({ canGoBack }) => {
        // Close an open sheet or dialog first, if the screen listens for it.
        const ev = new CustomEvent('pawfleet:back', { cancelable: true });
        if (!window.dispatchEvent(ev)) return;
        if (HOME_ROUTES.has(pathRef.current) || !canGoBack) App.exitApp();
        else navigate(-1);
      }).then(h => { remove = () => h.remove(); });
      // Back from Google sign-in (com.pawfleet.app://auth-callback): keep the session, then go home.
      App.addListener('appUrlOpen', ({ url }) => {
        import('../lib/oauth').then(({ finishSignInFromUrl }) => finishSignInFromUrl(url))
          .then(ok => { if (ok) navigate('/auth/callback', { replace: true }); });
      }).then(h => { const prev = remove; remove = () => { prev?.(); h.remove(); }; });
    }).catch(() => { /* plugin missing: Capacitor's default back behaviour applies */ });

    // Tapping a push notification opens the screen it is about (e.g. the walk chat).
    let removeTap: (() => void) | undefined;
    import('@capacitor/push-notifications').then(({ PushNotifications }) => {
      if (cancelled) return;
      PushNotifications.addListener('pushNotificationActionPerformed', action => {
        const url = (action.notification?.data as Record<string, string> | undefined)?.url;
        if (url && url.startsWith('/')) navigate(url);
      }).then(h => { removeTap = () => h.remove(); });
    }).catch(() => { /* plugin missing */ });

    return () => { cancelled = true; remove?.(); removeTap?.(); };
  }, [navigate]);

  return null;
}

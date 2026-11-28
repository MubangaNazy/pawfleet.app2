// Phone push notifications through Firebase Cloud Messaging (web, PWA and the Android app).
// Used by api/send-notification.js and the reminders cron.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

const SITE = 'https://www.pawfleetapp.com';

function app() {
  if (getApps().length) return getApps()[0];
  return initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      // Vercel stores multi-line env vars with literal \n
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    }),
  });
}

/** Sends one push. FCM data values must be strings. Returns true when Firebase accepted it. */
export async function sendPush(token, title, body = '', data = {}) {
  if (!token || !title) return false;
  const strData = Object.fromEntries(Object.entries(data || {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
  try {
    app();
    await getMessaging().send({
      token,
      notification: { title, body },
      data: strData,
      android: { priority: 'high', notification: { sound: 'default', color: '#1B4332' } },
      webpush: {
        headers: { Urgency: 'high' },
        notification: { title, body, icon: `${SITE}/icons/icon-192.png`, badge: `${SITE}/icons/icon-192.png` },
        fcmOptions: { link: strData.url ? `${SITE}${strData.url}` : SITE },
      },
    });
    return true;
  } catch (err) {
    console.error('push failed:', err?.errorInfo?.code || err?.message || err);
    return false;
  }
}

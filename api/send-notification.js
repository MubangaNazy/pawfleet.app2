// POST /api/send-notification   Authorization: Bearer <the sender's login token>
// body: { userId, title, body?, data? }
//
// Sends a phone push to another PawFleet user. The app says *who* to notify; the server looks up that
// person's device token itself, so tokens never travel through the app and only logged-in users can send.
// (Before this, the app called a Supabase function that did not exist, so no push was ever delivered.)
import { cors, readBody, getCaller, adminJson, clean } from './_lib/server.js';
import { sendPush } from './_lib/push.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Please log in again.' });

  const body = readBody(req);
  const userId = clean(body.userId);
  const title = clean(body.title).slice(0, 120);
  const text = clean(body.body).slice(0, 300);
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !title) return res.status(400).json({ error: 'userId and title required' });
  if (userId === caller.id) return res.status(200).json({ sent: false, reason: 'self' });

  // Same rule as the notifications table (pf_safety_notify): no messages or new jobs between people who
  // blocked each other, unless they have a booking under way.
  const me = caller.id;
  if (['chat_message', 'walk_photo', 'walk_booked', 'shop_message'].includes(data.type)) {
    const blocks = await adminJson(`/rest/v1/user_blocks?or=(and(blocker_id.eq.${me},blocked_id.eq.${userId}),and(blocker_id.eq.${userId},blocked_id.eq.${me}))&select=blocker_id&limit=1`);
    if (blocks.length) {
      const open = await adminJson(`/rest/v1/walks?status=in.(assigned,active)&or=(and(owner_id.eq.${me},walker_id.eq.${userId}),and(owner_id.eq.${userId},walker_id.eq.${me}))&select=id&limit=1`);
      if (!open.length) return res.status(200).json({ sent: false, reason: 'not allowed' });
    }
  }

  const rows = await adminJson(`/rest/v1/users?id=eq.${userId}&select=fcm_token`);
  const token = rows[0]?.fcm_token;
  if (!token) return res.status(200).json({ sent: false, reason: 'no device' });

  const sent = await sendPush(token, title, text, data);
  return res.status(200).json({ sent });
}

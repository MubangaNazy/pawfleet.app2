// Scheduled reminders. Triggered two ways:
//  - Vercel Cron (see vercel.json), once a day — that's the most Vercel's Hobby plan allows.
//  - .github/workflows/reminders-cron.yml, every 15 minutes for free — this is what actually makes
//    the "starting in ~30 minutes" reminder work through the day; the daily Vercel one is just a
//    harmless backup in case that ever stops running.
// One pass, four jobs each call. Dedup is done by checking the `notifications` table for a row
// already sent for that walk/user (by type + a reference id in `data`) rather than adding tracking
// columns everywhere — this app's notifications table already is the record of "did we tell them".
//
// Both triggers send `Authorization: Bearer <CRON_SECRET>` (Vercel does this automatically once the
// env var is set; the GitHub workflow does it explicitly from a repo secret of the same name/value),
// which we check below so this endpoint can't be triggered by anyone else hitting the URL.

import { randomUUID } from 'crypto';
import { sendPush } from '../_lib/push.js';

const clean = v => String(v || '').split('').filter(c => c.charCodeAt(0) !== 0xFEFF).join('').trim();
const GROOMING_RE = /^(HOME_|VET_)?GROOMING:/;

function bookingKind(notes) {
  if (/^VET BOOKING:/.test(notes || '')) return { label: 'vet appointment', emoji: '🏥' };
  if (/^TRAINING:/.test(notes || '')) return { label: 'training session', emoji: '🎓' };
  if (GROOMING_RE.test(notes || '') || notes?.includes('Add-on: Grooming')) return { label: 'grooming', emoji: '✂️' };
  return { label: 'walk', emoji: '🦮' };
}

export default async function handler(req, res) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.authorization || '';
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const url = clean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL).replace(/\/$/, '');
  const service = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !service) return res.status(503).json({ error: 'Not configured.' });

  // Writes with Prefer: return=minimal come back 201/204 with an empty body — r.json() would throw
  // on that, so only parse when there's actually something to parse.
  const admin = (path, opts = {}) => fetch(`${url}${path}`, {
    ...opts,
    headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  }).then(async r => {
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  });

  const summary = { walkReminders: 0, goOnlineNudges: 0, pendingFollowups: 0, paymentReminders: 0, errors: [] };

  try {
    const users = await admin('/rest/v1/users?select=id,name,fcm_token,role,walker_status,is_online,went_online_at');
    const usersById = new Map(users.map(u => [u.id, u]));

    const notify = async (userId, type, title, body, data) => {
      const user = usersById.get(userId);
      if (!user) return;
      await admin('/rest/v1/notifications', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ id: randomUUID(), user_id: userId, type, title, body, data: data || null, read: false }),
      }).catch(err => summary.errors.push(`notify insert ${type}: ${err.message}`));
      if (user.fcm_token) await sendPush(user.fcm_token, title, body, data || {});
    };

    // Which walk/user ids has a given reminder type already gone out for, since `sinceIso`?
    const alreadySent = async (type, sinceIso, key) => {
      const rows = await admin(`/rest/v1/notifications?type=eq.${type}&created_at=gte.${sinceIso}&select=data`);
      const set = new Set();
      (Array.isArray(rows) ? rows : []).forEach(r => { const v = r?.data?.[key]; if (v) set.add(v); });
      return set;
    };

    const now = Date.now();

    // ── 1. Upcoming appointment, ~30 minutes out ──────────────────────────────
    {
      const windowStart = new Date(now + 20 * 60000).toISOString();
      const windowEnd = new Date(now + 40 * 60000).toISOString();
      const dedupSince = new Date(now - 3 * 3600000).toISOString();
      const [upcoming, sentFor] = await Promise.all([
        admin(`/rest/v1/walks?status=eq.assigned&scheduled_date=gte.${windowStart}&scheduled_date=lte.${windowEnd}&select=id,owner_id,walker_id,dog_id,notes`),
        alreadySent('walk_reminder', dedupSince, 'walkId'),
      ]);
      for (const w of (Array.isArray(upcoming) ? upcoming : [])) {
        if (sentFor.has(w.id)) continue;
        const { label, emoji } = bookingKind(w.notes);
        if (w.owner_id) await notify(w.owner_id, 'walk_reminder', `${emoji} Starting soon`, `Your ${label} starts in about 30 minutes.`, { walkId: w.id });
        if (w.walker_id) await notify(w.walker_id, 'walk_reminder', `${emoji} Starting soon`, `Your ${label} starts in about 30 minutes.`, { walkId: w.id });
        summary.walkReminders++;
      }
    }

    // ── 2. Walker hasn't gone online today — once, around 08:00 Lusaka (UTC+2) ──
    {
      const lusakaHour = (new Date().getUTCHours() + 2) % 24;
      if (lusakaHour === 8) {
        const todayIso = new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z';
        const nudgedToday = await alreadySent('go_online_nudge', todayIso, 'userId');
        for (const w of users) {
          if (w.role !== 'walker') continue;
          if (w.walker_status && w.walker_status !== 'active') continue;
          if (w.is_online) continue;
          if (nudgedToday.has(w.id)) continue;
          const wentOnlineToday = w.went_online_at && w.went_online_at.slice(0, 10) === todayIso.slice(0, 10);
          if (wentOnlineToday) continue;
          await notify(w.id, 'go_online_nudge', '👋 Go online today?', "Owners nearby are booking walks — go online to start picking up jobs.", { userId: w.id });
          summary.goOnlineNudges++;
        }
      }
    }

    // ── 3. Pending booking sitting unanswered for 45+ minutes ─────────────────
    {
      const cutoff = new Date(now - 45 * 60000).toISOString();
      const dedupSince = new Date(now - 24 * 3600000).toISOString();
      const [pending, sentFor] = await Promise.all([
        admin(`/rest/v1/walks?status=eq.pending&created_at=lte.${cutoff}&select=id,owner_id,notes,created_at`),
        alreadySent('booking_pending_followup', dedupSince, 'walkId'),
      ]);
      for (const w of (Array.isArray(pending) ? pending : [])) {
        if (sentFor.has(w.id)) continue;
        const { label } = bookingKind(w.notes);
        if (w.owner_id) await notify(w.owner_id, 'booking_pending_followup', '⏳ Still looking for someone', `We're still finding you a match for your ${label} request — hang tight, or open the app to adjust it.`, { walkId: w.id });
        summary.pendingFollowups++;
      }
    }

    // ── 3b. Nobody accepted in time: cancel and tell the owner to book again ──
    // Same rule as src/lib/noWalker.ts: instant bookings after 10 min, scheduled ones 15 min before the
    // start. Vet appointments, vet trips waiting for the clinic and prepaid visits are never auto-cancelled;
    // a prepaid one alerts the owner and admins once instead.
    {
      const rows = await admin(`/rest/v1/walks?status=eq.pending&select=id,owner_id,walker_id,notes,created_at,scheduled_date,paid_at`);
      const paidAlerted = new Set();
      const alerts = await admin(`/rest/v1/notifications?type=eq.booking_pending_followup&created_at=gte.${new Date(now - 7 * 24 * 3600000).toISOString()}&select=data`);
      (Array.isArray(alerts) ? alerts : []).forEach(r => { if (r?.data?.reason === 'paid_no_walker' && r.data.walkId) paidAlerted.add(r.data.walkId); });
      const admins = users.filter(u => u.role === 'admin');
      for (const w of (Array.isArray(rows) ? rows : [])) {
        const n = w.notes || '';
        if (/^VET BOOKING:/.test(n) || n.includes('WAITING_CLINIC|')) continue;
        const created = new Date(w.created_at).getTime();
        const start = new Date(w.scheduled_date).getTime();
        const instant = Math.abs(start - created) < 5 * 60000;
        const deadline = instant ? created + 10 * 60000 : start - 15 * 60000;
        if (now < deadline) continue;
        const { label } = bookingKind(n);
        if (w.paid_at) {
          if (paidAlerted.has(w.id)) continue;
          if (w.owner_id) await notify(w.owner_id, 'booking_pending_followup', '⏳ Still finding someone', `Nobody has accepted your paid ${label} yet. Our team has been told and will contact you.`, { walkId: w.id, reason: 'paid_no_walker' });
          for (const a of admins) await notify(a.id, 'booking_pending_followup', '⚠️ Paid booking with no walker', `A paid ${label} has not been accepted. Please arrange someone or refund the owner.`, { walkId: w.id, reason: 'paid_no_walker' });
          continue;
        }
        // Only cancels while still pending, so a walker accepting at the last second wins, and the
        // owner's app (which runs the same check) and this job never both send the message.
        const done = await admin(`/rest/v1/walks?id=eq.${w.id}&status=eq.pending`, {
          method: 'PATCH', headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ status: 'cancelled', notes: `${n}\nNO_WALKER: nobody accepted in time` }),
        }).catch(err => { summary.errors.push(`no-walker cancel: ${err.message}`); return null; });
        if (!Array.isArray(done) || done.length === 0) continue;
        const trip = /^VET TRANSPORT:/.test(n);
        const who = /^GROOMING:/.test(n) ? 'groomer' : /^TRAINING:/.test(n) ? 'trainer' : 'walker';
        if (w.owner_id) await notify(w.owner_id, 'walk_cancelled',
          trip ? 'No walker for the vet trip 🚗' : `No ${who} found 😔`,
          trip ? "We couldn't find a walker to take your pet to the vet. Please take your pet yourself, or call the clinic to move the appointment."
               : `Sorry, we couldn't find a ${who} in time, so your booking was cancelled. Please book again, or choose a later time.`,
          { walkId: w.id, reason: 'no_walker' });
        if (w.walker_id) await notify(w.walker_id, 'walk_cancelled', 'Request expired', "A booking you didn't answer in time was cancelled.", { walkId: w.id });
        summary.noWalkerCancels = (summary.noWalkerCancels || 0) + 1;
      }
    }

    // ── 4. Completed booking, unpaid for 2+ hours ─────────────────────────────
    {
      const cutoff = now - 2 * 3600000;
      const dedupSince = new Date(now - 7 * 24 * 3600000).toISOString();
      const [unpaid, sentFor] = await Promise.all([
        admin(`/rest/v1/payments?status=eq.unpaid&select=id,walk_id,amount,walks(id,owner_id,status,end_time,notes)`),
        alreadySent('payment_reminder', dedupSince, 'walkId'),
      ]);
      for (const p of (Array.isArray(unpaid) ? unpaid : [])) {
        const w = p.walks;
        if (!w || w.status !== 'completed' || !w.end_time) continue;
        if (new Date(w.end_time).getTime() > cutoff) continue;
        if (sentFor.has(w.id)) continue;
        const { label } = bookingKind(w.notes);
        if (w.owner_id) await notify(w.owner_id, 'payment_reminder', '💳 Payment reminder', `Your ${label} is done — please complete payment of K${p.amount}.`, { walkId: w.id });
        summary.paymentReminders++;
      }
    }

    // ── 5. Pet care reminders (wash/groom, vet checkup) newly overdue ─────────
    {
      summary.careReminders = 0;
      const dedupSince = new Date(now - 14 * 24 * 3600000).toISOString();
      const [dogs, completedWalks, journalEntries, sentFor] = await Promise.all([
        admin('/rest/v1/dogs?select=id,name,owner_id,wash_interval_days,vet_interval_days'),
        admin(`/rest/v1/walks?status=eq.completed&select=dog_id,scheduled_date,notes`),
        admin('/rest/v1/health_journal?select=dog_id,type,created_at&type=in.(grooming,vet_visit)'),
        alreadySent('pet_care_reminder', dedupSince, 'dogCategory'),
      ]);
      const walksByDog = new Map();
      (Array.isArray(completedWalks) ? completedWalks : []).forEach(w => {
        if (!walksByDog.has(w.dog_id)) walksByDog.set(w.dog_id, []);
        walksByDog.get(w.dog_id).push(w);
      });
      const entriesByDog = new Map();
      (Array.isArray(journalEntries) ? journalEntries : []).forEach(e => {
        if (!entriesByDog.has(e.dog_id)) entriesByDog.set(e.dog_id, []);
        entriesByDog.get(e.dog_id).push(e);
      });

      for (const dog of (Array.isArray(dogs) ? dogs : [])) {
        if (!dog.owner_id) continue;
        const dogWalks = walksByDog.get(dog.id) || [];
        const dogJournal = entriesByDog.get(dog.id) || [];
        const latest = (dates) => dates.filter(Boolean).sort().reverse()[0] ?? null;

        const checks = [
          {
            category: 'wash', label: 'wash/groom', intervalDays: dog.wash_interval_days ?? 30,
            lastAt: latest([
              ...dogWalks.filter(w => /grooming/i.test(w.notes ?? '')).map(w => w.scheduled_date),
              ...dogJournal.filter(e => e.type === 'grooming').map(e => e.created_at),
            ]),
          },
          {
            category: 'vet', label: 'vet checkup', intervalDays: dog.vet_interval_days ?? 180,
            lastAt: latest([
              ...dogWalks.filter(w => /^VET BOOKING:/.test(w.notes ?? '')).map(w => w.scheduled_date),
              ...dogJournal.filter(e => e.type === 'vet_visit').map(e => e.created_at),
            ]),
          },
        ];

        for (const c of checks) {
          if (!c.lastAt) continue; // never logged — nothing to be "overdue" relative to yet
          const daysSince = Math.floor((now - new Date(c.lastAt).getTime()) / 86400000);
          if (daysSince <= c.intervalDays) continue; // not overdue
          const dedupKey = `${dog.id}:${c.category}`;
          if (sentFor.has(dedupKey)) continue;
          await notify(dog.owner_id, 'pet_care_reminder', `🔔 ${dog.name} is overdue`,
            `It's been ${daysSince} days since ${dog.name}'s last ${c.label} — open Pet Health to log it or see details.`,
            { dogCategory: dedupKey, dogId: dog.id });
          summary.careReminders++;
        }
      }
    }

    // ── 6. Heat and pregnancy reminders — once a day, around 09:00 Lusaka ──────
    // Same rules as src/lib/reproduction.ts: pregnancy milestones by day since mating, and a heads-up
    // ~3 days before a predicted heat (typical gap: 182 days, 270 for giant breeds).
    {
      summary.cycleReminders = 0;
      const lusakaNow = new Date(now + 2 * 3600000);
      if (lusakaNow.getUTCHours() === 9) {
        const todayStr = lusakaNow.toISOString().slice(0, 10);
        const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
        const [dogs, events, sentFor] = await Promise.all([
          admin('/rest/v1/dogs?select=id,name,owner_id,breed,sex,sterilised&sex=eq.female'),
          admin('/rest/v1/dog_cycle_events?select=id,dog_id,kind,start_date&order=start_date.desc'),
          alreadySent('cycle_reminder', new Date(now - 400 * 24 * 3600000).toISOString(), 'cycleKey'),
        ]);
        const GIANT = /boerboel|mastiff|great dane|saint bernard|st\.? bernard|cane corso|anatolian|newfoundland|leonberger|wolfhound|bullmastiff|tibetan/i;
        const MILESTONES = {
          25: ['🩺 Time to confirm the pregnancy', 'A vet can confirm it by ultrasound from about now.'],
          42: ['🍽️ Start increasing her food', 'Ask your vet about pregnancy food and smaller, more frequent meals.'],
          45: ['📷 Puppy count X-ray', 'From about day 45 a vet X-ray can count the puppies.'],
          55: ['📦 Prepare a whelping box', 'A quiet, warm, clean box she can stretch out in.'],
          58: ['🌡️ Start checking her temperature', 'Twice a day. Below about 37.8 °C usually means labour within 24 hours.'],
          63: ['🍼 Due date today', 'Most dogs give birth around now. Keep your vet\u2019s number handy.'],
          68: ['⚠️ Overdue: call your vet', 'No puppies by day 68 needs a vet check today.'],
        };
        const evByDog = new Map();
        (Array.isArray(events) ? events : []).forEach(e => {
          if (!evByDog.has(e.dog_id)) evByDog.set(e.dog_id, []);
          evByDog.get(e.dog_id).push(e);
        });
        for (const dog of (Array.isArray(dogs) ? dogs : [])) {
          if (!dog.owner_id || dog.sterilised === 'yes') continue;
          const evs = evByDog.get(String(dog.id)) || [];
          const preg = evs.find(e => e.kind === 'pregnancy');
          const ended = preg && evs.some(e => (e.kind === 'birth' || e.kind === 'pregnancy_end') && e.start_date >= preg.start_date);
          if (preg && !ended) {
            const day = dayDiff(preg.start_date, todayStr) + 1;
            const m = MILESTONES[day];
            const key = `${preg.id}:${day}`;
            if (m && !sentFor.has(key)) {
              await notify(dog.owner_id, 'cycle_reminder', `${dog.name} · day ${day}: ${m[0]}`, m[1], { cycleKey: key, dogId: dog.id, url: `/owner/dogs/${dog.id}` });
              summary.cycleReminders++;
            }
            continue;
          }
          const heat = evs.find(e => e.kind === 'heat');
          if (heat) {
            const gap = GIANT.test(dog.breed || '') ? 270 : 182;
            const expected = new Date(Date.parse(heat.start_date) + gap * 86400000).toISOString().slice(0, 10);
            const inDays = dayDiff(todayStr, expected);
            const key = `${heat.id}:next`;
            if (inDays >= 0 && inDays <= 3 && !sentFor.has(key)) {
              await notify(dog.owner_id, 'cycle_reminder', `🌸 ${dog.name}'s heat may start soon`,
                `Her next heat is expected in about ${inDays || 'a few'} days. Keep her away from intact males and log it when it starts.`,
                { cycleKey: key, dogId: dog.id, url: `/owner/dogs/${dog.id}` });
              summary.cycleReminders++;
            }
          }
        }
      }
    }

    // ── 7. Grooming plan renewal — once a day, around 10:00 Lusaka ────────────
    // A plan's visits are walks tagged PLAN:<id>|VISIT:k/n|. When the last visit has passed and the owner has
    // no later plan visit booked, remind them to pick next month's dates and renew.
    {
      summary.planRenewals = 0;
      const lusakaNow = new Date(now + 2 * 3600000);
      if (lusakaNow.getUTCHours() === 10) {
        const since = new Date(now - 4 * 24 * 3600000).toISOString();
        const [planWalks, sentFor] = await Promise.all([
          admin(`/rest/v1/walks?notes=like.*PLAN%3A*&status=neq.cancelled&scheduled_date=gte.${new Date(now - 40 * 24 * 3600000).toISOString()}&select=id,owner_id,scheduled_date,notes`),
          alreadySent('plan_renewal', new Date(now - 60 * 24 * 3600000).toISOString(), 'planId'),
        ]);
        const rows = Array.isArray(planWalks) ? planWalks : [];
        for (const w of rows) {
          const m = String(w.notes || '').match(/PLAN:([a-z0-9-]+)\|VISIT:(\d+)\/(\d+)\|/i);
          if (!m || m[2] !== m[3]) continue;                          // only the plan's last visit
          if (String(w.notes || '').includes('ONEOFF|')) continue;      // vacation care: nothing to renew
          if (w.scheduled_date < since || w.scheduled_date > new Date(now).toISOString()) continue;
          const planId = m[1];
          if (sentFor.has(planId)) continue;
          const later = rows.some(o => o.owner_id === w.owner_id && o.scheduled_date > w.scheduled_date && !String(o.notes || '').includes(`PLAN:${planId}|`));
          if (later) continue;                                         // already renewed
          const n = String(w.notes || '');
          const isCare = /^DOG CARE:/.test(n), isWalk = /^PICKUP:/.test(n);
          const kind = Number(m[3]) >= 2 ? 'fortnightly' : 'monthly';
          const what = isCare ? 'dog care' : isWalk ? 'dog walking' : 'grooming';
          const url = isCare ? '/owner/plans/dog-care/checkout?option=0'
            : isWalk ? `/owner/plans/walking/checkout?option=${Number(m[3]) >= 20 ? 1 : 0}`
            : `/owner/grooming?package=full_groom&plan=${kind}`;
          await notify(w.owner_id, 'plan_renewal', `${isCare ? '🏠' : isWalk ? '🦮' : '✂️'} Time to renew your ${what} plan`,
            `This month's ${what} sessions are done. Pick next month's days and renew to keep your plan price.`,
            { planId, url });
          summary.planRenewals++;
        }
      }
    }

    return res.status(200).json({ ok: true, ...summary });
  } catch (err) {
    console.error('cron/reminders failed:', err);
    return res.status(500).json({ error: err.message, ...summary });
  }
}

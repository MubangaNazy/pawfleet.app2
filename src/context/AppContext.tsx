import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { isVetTrip, tripWaiting, announceTrip } from '../lib/vetTransport';
import { isWalker, isGroomer, isTrainer } from '../lib/providers';
import { canWalkerTakeOpenJob } from '../lib/jobs';
import { apiUrl, apiPost } from '../lib/api';
import { supabase } from '../lib/supabase';
import { User, Dog, Walk, Payment, WalkerStats, WalkerBadge, AppData, Role, BadgeId, AppNotification, ServiceKey, ApprovalStatus, Approvals, Applications } from '../types';
import { uploadApplicationPhotos, type ApplyService } from '../lib/applications';
import { requestNotificationPermission, onForegroundMessage } from '../lib/firebase';
import { identifyUser, clearUser, trackEvent } from '../lib/monitoring';
import { goOffline } from '../lib/liveTracking';
import { OFFLINE_MESSAGE, isNetworkFailure, sessionState, withTimeout as guardTimeout } from '../lib/netguard';
import { shrinkDataUrl } from '../lib/image';
import type { User as AuthUser } from '@supabase/supabase-js';
import { noWalkerDue, noWalkerMessage, NO_WALKER_LINE } from '../lib/noWalker';
import { loadBlocks, onBlocksChange, SAFETY_PHONE } from '../lib/safety';

// Fire-and-forget transactional email. Never awaited by a caller — an email hiccup must never block
// approving a walker, rejecting one, or finishing sign-up.
function sendEmail(to: string | undefined, template: string, data: Record<string, unknown>) {
  if (!to) return;
  // Sends the login token when there is one; the server only lets people email themselves (or admins
  // email walkers about their application).
  apiPost('/api/send-email', { to: to.trim().toLowerCase(), template, data }).catch(() => {}); // best-effort
}

// Never store a raw photo (data: URL) inside the users row or login metadata: too big, and it would be
// loaded for every user. Only uploaded links are kept.
function stripPhotos(apps?: Applications): Applications | undefined {
  if (!apps) return apps;
  const out: Applications = {};
  for (const [k, v] of Object.entries(apps)) {
    if (!v) continue;
    out[k as ServiceKey] = Object.fromEntries(Object.entries(v).filter(([, x]) => !(typeof x === 'string' && x.startsWith('data:'))));
  }
  return out;
}

// ── Type helpers ────────────────────────────────────────────
const toUser = (r: any): User => ({
  id: r.id, name: r.name, phone: r.phone, email: r.email,
  password: r.password, role: r.role as Role, createdAt: r.created_at,
  imageUrl: r.image_url ?? undefined,
  businessName: r.business_name ?? undefined,
  businessAddress: r.business_address ?? undefined,
  businessType: r.business_type ?? undefined,
  nrc: r.nrc ?? undefined,
  nrcImageUrl: r.nrc_image_url ?? undefined,
  walkerStatus: r.walker_status ?? undefined,
  serviceLat: r.service_lat ?? undefined,
  serviceLng: r.service_lng ?? undefined,
  isOnline: r.is_online ?? false,
  onlineLat: r.online_lat ?? undefined,
  onlineLng: r.online_lng ?? undefined,
  wentOnlineAt: r.went_online_at ?? undefined,
  pricing: r.pricing ?? undefined,
  approvals: r.approvals ?? {},
  applications: r.applications ?? {},
  referralCode: r.referral_code ?? undefined,
  referredByAdminId: r.referred_by_admin_id ?? undefined,
  fcmToken: r.fcm_token ?? undefined,
  subscriptionPaidUntil: r.subscription_paid_until ?? undefined,
  trialEndsAt: r.trial_ends_at ?? undefined,
});

// People and your own profile come from database functions that leave out private fields (email, ID,
// phone unless you share a booking) — 20261209_per_person_access.sql. Until that file has been run the
// functions don't exist, so fall back to reading the table directly.
async function fetchPeople(): Promise<{ data: any[] | null; error: any }> {
  const r = await supabase.rpc('pf_people');
  if (!r.error) return { data: (r.data as any[]) ?? [], error: null };
  const t = await supabase.from('users').select('*').order('created_at');
  return { data: t.data, error: t.error };
}
async function fetchOwnRow(id: string): Promise<any | null> {
  const r = await supabase.rpc('pf_me');
  if (!r.error && r.data) return r.data;
  const t = await supabase.from('users').select('*').eq('id', id).maybeSingle();
  return t.data ?? null;
}
/** Realtime user updates may leave out private columns: keep what we already know for anything missing. */
function mergeUser(prev: User, row: any): User {
  const next = toUser(row);
  const out: any = { ...prev };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined || v === null) continue;
    if (k === 'imageUrl' && !v) continue;
    out[k] = v;
  }
  return out as User;
}

const toNotification = (r: any): AppNotification => ({
  id: r.id, userId: r.user_id, type: r.type,
  title: r.title, body: r.body, data: r.data ?? undefined,
  read: r.read ?? false, createdAt: r.created_at,
});

// Generate referral code for an admin from their UUID
function adminReferralCode(adminId: string): string {
  return 'PAW-' + adminId.replace(/-/g, '').slice(0, 8).toUpperCase();
}

const toDog = (r: any): Dog => ({
  id: r.id, name: r.name, breed: r.breed, age: r.age,
  ownerId: r.owner_id, imageUrl: r.image_url, notes: r.notes,
  animalType: r.animal_type ?? 'dog',
  washIntervalDays: r.wash_interval_days ?? undefined,
  vetIntervalDays: r.vet_interval_days ?? undefined,
  sex: r.sex ?? undefined,
  sterilised: r.sterilised ?? undefined,
  healthLogs: (r.health_logs || []).map((hl: any) => ({
    date: hl.date, water: hl.water,
    foodMorning: hl.food_morning, foodEvening: hl.food_evening,
  })),
});

const toWalk = (r: any): Walk => ({
  id: r.id, dogId: r.dog_id, ownerId: r.owner_id, walkerId: r.walker_id,
  status: r.status, scheduledDate: r.scheduled_date,
  startTime: r.start_time, endTime: r.end_time,
  startLocation: (r.start_lat != null || r.start_address != null)
    ? { lat: r.start_lat ?? undefined, lng: r.start_lng ?? undefined, address: r.start_address ?? undefined }
    : undefined,
  endLocation: r.end_lat != null ? { lat: r.end_lat, lng: r.end_lng, address: r.end_address } : undefined,
  duration: r.duration, price: Number(r.price), walkerEarning: Number(r.walker_earning),
  notes: r.notes, createdAt: r.created_at,
  paidAt: r.paid_at ?? undefined,
  paymentMethod: r.payment_method ?? undefined,
  rating: r.rating ?? undefined,
  ratingComment: r.rating_comment ?? undefined,
  routePoints: r.route_points
    ? (typeof r.route_points === 'string' ? JSON.parse(r.route_points) : r.route_points)
    : undefined,
});

const toPayment = (r: any): Payment => ({
  id: r.id, walkerId: r.walker_id, walkId: r.walk_id,
  amount: Number(r.amount), status: r.status, date: r.date, paidAt: r.paid_at,
  walkerConfirmed: r.walker_confirmed ?? false,
  paymentMethod: r.payment_method ?? undefined,
});

const toWalkerStats = (r: any): WalkerStats => ({
  walkerId: r.walker_id, points: r.points, streak: r.streak,
  lastWalkDate: r.last_walk_date, badges: r.badges || [],
});

// ── Badge definitions ───────────────────────────────────────
const BADGES: Record<BadgeId, Omit<WalkerBadge, 'earnedAt'>> = {
  first_walk:        { id: 'first_walk',        label: 'First Walk',  description: 'Completed your first walk!',    color: '#10B981', icon: '🐾' },
  five_walks:        { id: 'five_walks',         label: '5 Walks',     description: 'Completed 5 walks!',            color: '#3B82F6', icon: '⭐' },
  ten_walks:         { id: 'ten_walks',          label: '10 Walks',    description: 'Completed 10 walks!',           color: '#8B5CF6', icon: '🏆' },
  twenty_five_walks: { id: 'twenty_five_walks',  label: '25 Walks',    description: 'Completed 25 walks!',           color: '#F59E0B', icon: '🌟' },
  top_walker:        { id: 'top_walker',         label: 'Top Walker',  description: 'Ranked top walker this month!', color: '#EF4444', icon: '👑' },
  consistent:        { id: 'consistent',         label: 'Consistent',  description: '7-day walk streak!',            color: '#06B6D4', icon: '🔥' },
};

// ── Context type ────────────────────────────────────────────
interface RegisterExtras {
  photoUrl?: string;
  nrc?: string;
  nrcImageUrl?: string;
  referralCode?: string;
  /** Services applied for at sign-up, e.g. { walking: 'applied' } or { grooming: 'applied' }. */
  approvals?: Approvals;
  businessName?: string;
  businessAddress?: string;
  businessType?: string;
  /** Application answers; photo answers may still be data: URLs and are uploaded after sign-up. */
  applications?: Applications;
}
interface AppContextType {
  loading: boolean;
  currentUser: User | null;
  data: AppData;
  login: (id: string, pw: string) => Promise<{ user: User | null; error?: string }>;
  register: (name: string, phone: string, email: string, password: string, role: 'owner' | 'walker', extras?: RegisterExtras) => Promise<{ success: boolean; error?: string; user?: User; pendingApproval?: boolean }>;
  activateSubscription: (userId: string, months?: number) => void;
  logout: () => void;
  createWalk: (walk: Omit<Walk, 'id' | 'createdAt'>) => Walk;
  /** Saves first, then reports success or a readable error. Use this for bookings the user is waiting on. */
  createWalkAsync: (walk: Omit<Walk, 'id' | 'createdAt'>) => Promise<{ walk?: Walk; error?: string }>;
  updateWalk: (id: string, updates: Partial<Walk>) => void;
  startWalk: (walkId: string, loc: { lat: number; lng: number }) => void;
  endWalk: (walkId: string, loc: { lat: number; lng: number }, routePoints?: [number, number][]) => void;
  assignWalker: (walkId: string, walkerId: string) => void;
  cancelWalk: (walkId: string, reason?: string, cancelledBy?: 'owner' | 'walker') => void;
  markPaymentPaid: (paymentId: string, method?: 'cash' | 'mobile_money' | 'bank' | 'online') => void;
  confirmPaymentReceived: (paymentId: string) => void;
  /** Saves to the database first. Resolves with an error message if the pet could not be saved. */
  createDog: (dog: Omit<Dog, 'id'>) => Promise<{ dog?: Dog; error?: string; warning?: string }>;
  updateDog: (id: string, updates: Partial<Dog>) => void;
  logHealth: (dogId: string, date: string, field: 'water' | 'foodMorning' | 'foodEvening', value: boolean) => void;
  /** Admin-only: creates a real login for a walker, vet or shop, plus their profile. */
  addUser: (user: Omit<User, 'id' | 'createdAt'> & { password: string }) => Promise<{ user?: User; error?: string }>;
  updateUser: (userId: string, updates: Partial<User>) => Promise<void>;
  getWalkerStats: (walkerId: string) => WalkerStats;
  refreshData: () => void;
  approveWalker: (walkerId: string) => void;
  rejectWalker: (walkerId: string) => void;
  setApproval: (userId: string, key: ServiceKey, status: ApprovalStatus | null, reason?: string) => Promise<string | null>;
  applyForService: (key: ServiceKey, details?: Partial<User>) => Promise<string | null>;
  markNotificationRead: (notifId: string) => void;
  markAllNotificationsRead: () => void;
  sendNotification: (userId: string, type: AppNotification['type'], title: string, body: string, data?: Record<string, string>) => void;
  getAdminReferralCode: (adminId: string) => string;
  addRating: (walkId: string, rating: number, comment?: string) => void;
  declineWalk: (walkId: string) => void;
  updateOrderStatus: (notifId: string, status: 'pending' | 'confirmed' | 'delivered') => void;
  /** Permanently deletes the signed-in person's account and personal data. */
  deleteAccount: () => Promise<{ ok: boolean; error?: string }>;
}

const AppContext = createContext<AppContextType | null>(null);
export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
};

// ── Notification sound (Web Audio API — no external files needed) ──
function playDogChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    // Playful 3-note ascending chime: C5 → E5 → G5
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.13;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  } catch { /* AudioContext unavailable */ }
}

// Upbeat "ka-ching" for new shop orders
function playShopOrderSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    // Rising 4-note fanfare: F5 → A5 → C6 → E6
    const notes = [698.46, 880, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = ctx.currentTime + i * 0.09;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.28, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  } catch { /* AudioContext unavailable */ }
}

// ── Provider ────────────────────────────────────────────────
export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try { return JSON.parse(localStorage.getItem('pawfleet_user') || 'null'); } catch { return null; }
  });
  const [data, setData] = useState<AppData>({
    users: [], dogs: [], walks: [], payments: [], walkerStats: [], notifications: [],
  });

  // Keep a ref so realtime callbacks can access current user without stale closure
  const currentUserRef = React.useRef(currentUser);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);

  // People I blocked. A new users array makes every provider list work itself out again.
  useEffect(() => { loadBlocks(currentUser?.id); }, [currentUser?.id]);
  useEffect(() => onBlocksChange(() => setData(prev => ({ ...prev, users: [...prev.users] }))), []);

  // ── FCM push token registration ──────────────────────────
  useEffect(() => {
    if (!currentUser) return;
    requestNotificationPermission().then(token => {
      if (!token) return;
      supabase.from('users').update({ fcm_token: token }).eq('id', currentUser.id).then(() => {});
    });
    // Show foreground notifications as a toast-style banner
    const unsub = onForegroundMessage(payload => {
      const { title = 'PawFleet', body = '' } = payload.notification || {};
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/icons/icon-192.png' });
      }
    });
    return unsub;
  }, [currentUser?.id]);

  // ── Load all data ────────────────────────────────────────
  const DATA_CACHE_KEY = 'pawfleet_data_v1';

  const loadData = useCallback(async () => {
    setLoading(true);

    // Restore cached data immediately so the UI isn't blank while fetching
    try {
      const cached = localStorage.getItem(DATA_CACHE_KEY);
      if (cached) {
        const c = JSON.parse(cached);
        setData(c);
        setLoading(false); // show cached UI right away, keep loading in background
      }
    } catch { /* corrupt cache — ignore */ }

    let retried = false;
    const attempt = async () => {
      const fetchAll = Promise.all([
        fetchPeople(),
        supabase.from('dogs').select('*, health_logs(*)').order('created_at'),
        supabase.from('walks').select('*').order('created_at', { ascending: false }),
        supabase.from('payments').select('*').order('created_at', { ascending: false }),
        supabase.from('walker_stats').select('*'),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100),
      ]);
      // 30-second timeout — long enough for slow connections or cold Supabase starts
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('load_timeout')), 30000)
      );
      const [u, d, w, p, s, n] = await Promise.race([fetchAll, timeout]);

      // If the pets query fails (for example the health-log join), retry it plainly instead of showing no pets.
      let dogRows: any[] | null = d.error ? null : d.data;
      if (d.error) {
        console.warn('dogs load failed, retrying without health logs:', d.error.message);
        const retry = await supabase.from('dogs').select('*').order('created_at');
        dogRows = retry.error ? null : retry.data;
      }
      [['users', u], ['walks', w], ['payments', p], ['walker_stats', s], ['notifications', n]].forEach(([name, r]: any) => {
        if (r.error) console.warn(`${name} load failed:`, r.error.message);
      });

      // A failed query keeps what we already have. Only a successful one replaces it.
      setData(prev => {
        const fresh = {
          users:         u.error ? prev.users : mergeUserImages((u.data || []).map(toUser)),
          dogs:          dogRows ? mergeDogImages(dogRows.map(toDog)) : prev.dogs,
          walks:         w.error ? prev.walks : (w.data || []).map(toWalk),
          payments:      p.error ? prev.payments : (p.data || []).map(toPayment),
          walkerStats:   s.error ? prev.walkerStats : (s.data || []).map(toWalkerStats),
          notifications: n.error ? prev.notifications : (n.data || []).map(toNotification),
        };
        // Persist for crash-recovery
        try { localStorage.setItem(DATA_CACHE_KEY, JSON.stringify(fresh)); } catch { /* quota */ }
        return fresh;
      });
    };

    try {
      await attempt();
    } catch (err: any) {
      console.error('loadData error:', err);
      if (err.message === 'load_timeout' && !retried) {
        // On timeout, wait for session confirmation then retry once
        retried = true;
        supabase.auth.getSession().then(({ data: { session } }) => {
          if (session) attempt().catch(e => console.error('loadData retry failed:', e));
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // The signed-in person is cached on the phone. Keep approvals, status and prices in step with the
  // database, so an approval (or a removed service) takes effect without logging out and back in.
  useEffect(() => {
    if (!currentUser) return;
    const fresh = data.users.find(u => u.id === currentUser.id);
    if (!fresh) return;
    const pick = (u: User) => JSON.stringify([u.approvals ?? {}, u.walkerStatus ?? null, u.role, u.pricing ?? null, u.subscriptionPaidUntil ?? null, u.businessName ?? null]);
    if (pick(fresh) === pick(currentUser)) return;
    const merged: User = {
      ...currentUser, approvals: fresh.approvals ?? {}, walkerStatus: fresh.walkerStatus, role: fresh.role,
      pricing: fresh.pricing, subscriptionPaidUntil: fresh.subscriptionPaidUntil, businessName: fresh.businessName,
    };
    setCurrentUser(merged);
    try { localStorage.setItem('pawfleet_user', JSON.stringify(merged)); } catch { /* private mode */ }
  }, [data.users]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── iOS/Safari login recovery ────────────────────────────────
  // On startup, if Supabase has a valid session but our stored user is missing, re-fetch it.
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) return;
      const stored = localStorage.getItem('pawfleet_user');
      if (!stored) {
        const row = await fetchOwnRow(session.user.id);
        if (row) {
          const user = toUser(row);
          setCurrentUser(user);
          localStorage.setItem('pawfleet_user', JSON.stringify(user));
          loadData();
        }
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auth state change ────────────────────────────────────────
  useEffect(() => {
    // Supabase runs this callback while it holds its auth lock. Any database call made inside it waits for
    // that same lock, so awaiting one here froze every request in the app (pets, bookings: "We can't reach
    // PawFleet"). The profile work therefore runs just after the callback returns (setTimeout 0).
    const handleSignedIn = async (authUser: AuthUser) => {
        loadData();
        let row = await fetchOwnRow(authUser.id);
        // First Google sign-in: no profile yet, so make an owner account from the Google name and photo.
        // (Email sign-ups make their own row in register(), so they are left alone here.)
        const provider = (authUser.app_metadata as { provider?: string } | undefined)?.provider;
        if (!row && provider && provider !== 'email') {
          const meta = (authUser.user_metadata ?? {}) as Record<string, string | undefined>;
          const { error: makeErr } = await supabase.from('users').upsert({
            id: authUser.id,
            name: meta.full_name || meta.name || authUser.email?.split('@')[0] || 'Pet parent',
            email: (authUser.email ?? '').toLowerCase() || null,
            phone: null, password: '', role: 'owner',
            image_url: meta.avatar_url || meta.picture || null,
            approvals: {}, applications: {},
          }, { onConflict: 'id' });
          if (makeErr) console.error('Google sign-in profile:', makeErr);
          row = makeErr ? null : await fetchOwnRow(authUser.id);
        }
        if (row) {
          const user = toUser(row);
          setCurrentUser(user);
          localStorage.setItem('pawfleet_user', JSON.stringify(user));
        }
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // INITIAL_SESSION: arriving straight back from Google, the session can be read before this listener exists.
      const fresh = event === 'SIGNED_IN' || (event === 'INITIAL_SESSION' && !localStorage.getItem('pawfleet_user'));
      if (fresh && session?.user) {
        const authUser = session.user;
        setTimeout(() => { handleSignedIn(authUser).catch(err => console.error('sign-in profile:', err)); }, 0);
      } else if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        localStorage.removeItem('pawfleet_user');
      }
    });
    return () => subscription.unsubscribe();
  }, [loadData]);

  // ── Realtime subscriptions ───────────────────────────────
  useEffect(() => {
    // When someone takes one of my bookings, their phone number becomes visible to me (pf_people): re-read people.
    let peopleTimer: ReturnType<typeof setTimeout> | null = null;
    const refreshPeopleSoon = () => {
      if (peopleTimer) clearTimeout(peopleTimer);
      peopleTimer = setTimeout(async () => {
        const r = await fetchPeople();
        if (!r.error && r.data) setData(prev => ({ ...prev, users: mergeUserImages(r.data!.map(toUser)) }));
      }, 1500);
    };
    const channel = supabase.channel('pawfleet-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'walks' }, (p) =>
        setData(prev => prev.walks.some(w => w.id === p.new.id)
          ? prev
          : ({ ...prev, walks: [toWalk(p.new), ...prev.walks] }))
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'walks' }, (p) => {
        if (!p.new?.id) return;
        if (p.new.status === 'assigned' && p.new.owner_id && p.new.owner_id === currentUserRef.current?.id) refreshPeopleSoon();
        setData(prev => ({
          ...prev,
          walks: prev.walks.map(w => {
            if (w.id !== p.new.id) return w;
            const fresh = toWalk(p.new);
            // Supabase Realtime UPDATE payloads can be partial (only changed columns).
            // Merge fresh over existing so fields not in the payload are preserved.
            return {
              ...w,
              ...fresh,
              scheduledDate: fresh.scheduledDate ?? w.scheduledDate,
              dogId:         fresh.dogId         ?? w.dogId,
              ownerId:       fresh.ownerId        ?? w.ownerId,
              walkerId:      fresh.walkerId       ?? w.walkerId,
              startTime:     fresh.startTime      ?? w.startTime,
              endTime:       fresh.endTime        ?? w.endTime,
              startLocation: fresh.startLocation  ?? w.startLocation,
              endLocation:   fresh.endLocation    ?? w.endLocation,
              notes:         fresh.notes          ?? w.notes,
              routePoints:   fresh.routePoints    ?? w.routePoints,
              createdAt:     fresh.createdAt      ?? w.createdAt,
            };
          }),
        }));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => {
        supabase.from('payments').select('*').order('created_at', { ascending: false })
          .then(({ data: rows }) => {
            if (rows) setData(prev => ({ ...prev, payments: rows.map(toPayment) }));
          });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (p) => {
        const notif = toNotification(p.new);
        // Play sound only for the logged-in user's own notifications
        if (notif.userId === currentUserRef.current?.id) {
          if (notif.type === 'shop_order') playShopOrderSound();
          else playDogChime();
        }
        setData(prev => ({ ...prev, notifications: [notif, ...prev.notifications] }));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications' }, (p) =>
        setData(prev => ({ ...prev, notifications: prev.notifications.map(n => n.id === p.new.id ? toNotification(p.new) : n) }))
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'dogs' }, (p) =>
        setData(prev => ({
          ...prev,
          dogs: prev.dogs.some(d => d.id === p.new.id) ? prev.dogs : [...prev.dogs, toDog(p.new)],
        }))
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dogs' }, (p) =>
        setData(prev => ({ ...prev, dogs: prev.dogs.map(d => d.id === p.new.id ? { ...toDog(p.new), imageUrl: toDog(p.new).imageUrl || d.imageUrl } : d) }))
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'dogs' }, (p) =>
        setData(prev => ({ ...prev, dogs: prev.dogs.filter(d => d.id !== (p.old as any).id) }))
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'users' }, (p) =>
        setData(prev => ({
          ...prev,
          users: prev.users.some(u => u.id === p.new.id)
            ? prev.users
            : [...prev.users, toUser(p.new)],
        }))
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'users' }, (p) =>
        setData(prev => ({
          ...prev,
          // Realtime may strip large fields (image_url) and private columns: merge over what we have.
          users: prev.users.map(u => u.id !== p.new.id ? u : mergeUser(u, p.new)),
        }))
      )
      .subscribe();
    return () => { if (peopleTimer) clearTimeout(peopleTimer); supabase.removeChannel(channel); };
  }, []);

  // ── Notifications ────────────────────────────────────────
  const sendNotification = useCallback((
    userId: string,
    type: AppNotification['type'],
    title: string,
    body: string,
    data?: Record<string, string>
  ) => {
    const notif: AppNotification = {
      id: crypto.randomUUID(), userId, type, title, body,
      data, read: false, createdAt: new Date().toISOString(),
    };
    // Play chime for the currently logged-in user's own notifications
    if (userId === currentUserRef.current?.id) playDogChime();
    setData(prev => ({ ...prev, notifications: [notif, ...prev.notifications] }));
    // Phone push (the server looks up the person's device). Not for your own notifications.
    if (userId !== currentUserRef.current?.id) {
      apiPost('/api/send-notification', { userId, title, body, data: { ...(data ?? {}), type } }).catch(() => {});
    }
    supabase.from('notifications').insert({
      id: notif.id, user_id: userId, type, title, body,
      data: data ?? null, read: false,
    }).then(({ error }) => { if (error) console.warn('sendNotification (table may not exist):', error); });
  }, []);

  const markNotificationRead = (notifId: string) => {
    setData(prev => ({
      ...prev,
      notifications: prev.notifications.map(n => n.id === notifId ? { ...n, read: true } : n),
    }));
    supabase.from('notifications').update({ read: true }).eq('id', notifId)
      .then(({ error }) => { if (error) console.warn('markRead:', error); });
  };

  const markAllNotificationsRead = () => {
    setData(prev => ({
      ...prev,
      notifications: prev.notifications.map(n => ({ ...n, read: true })),
    }));
    // Bulk update handled lazily by the UI
  };

  const updateOrderStatus = (notifId: string, status: 'pending' | 'confirmed' | 'delivered') => {
    const notif = data.notifications.find(n => n.id === notifId);
    if (!notif) return;
    const newData = { ...(notif.data || {}), deliveryStatus: status };
    setData(prev => ({
      ...prev,
      notifications: prev.notifications.map(n => n.id === notifId ? { ...n, data: newData } : n),
    }));
    supabase.from('notifications').update({ data: newData }).eq('id', notifId)
      .then(({ error }) => { if (error) console.error('updateOrderStatus:', error); });
    // Tell the buyer, from the shop, so they know when to expect it.
    const buyerId = notif.data?.buyerId;
    if (buyerId && status !== 'pending' && status !== notif.data?.deliveryStatus) {
      const shopName = currentUser?.businessName || currentUser?.name || 'The shop';
      const items = notif.data?.itemSummary || 'Your order';
      if (status === 'confirmed') {
        sendNotification(buyerId, 'shop_message', `Your order is on the way 🚚`, `${shopName} is delivering: ${items}.`, { shopOwnerId: currentUser?.id || '' });
      } else {
        sendNotification(buyerId, 'shop_message', `Order delivered ✅`, `${shopName} marked your order as delivered: ${items}.`, { shopOwnerId: currentUser?.id || '' });
      }
    }
  };

  const getAdminReferralCode = (adminId: string) => adminReferralCode(adminId);

  // ── Auth ─────────────────────────────────────────────────
  // Hardcoded demo users — fully offline, no DB/Auth queries needed
  const DEMO_USERS: Record<string, User> = {
    'admin@pawfleet.zm': {
      id: '11111111-1111-1111-1111-111111111111', name: 'Chanda Mulenga',
      phone: '0977000001', email: 'admin@pawfleet.zm', password: '', role: 'admin',
      createdAt: '2024-01-01T00:00:00Z',
    },
    'walker1@pawfleet.zm': {
      id: '22222222-2222-2222-2222-222222222222', name: 'Bwalya Mutale',
      phone: '0977000002', email: 'walker1@pawfleet.zm', password: '', role: 'walker',
      createdAt: '2024-01-01T00:00:00Z',
    },
    'owner1@pawfleet.zm': {
      id: '44444444-4444-4444-4444-444444444444', name: 'Mwila Phiri',
      phone: '0977000004', email: 'owner1@pawfleet.zm', password: '', role: 'owner',
      createdAt: '2024-01-01T00:00:00Z',
    },
    'shopowner@pawfleet.zm': {
      id: 'a1b2c3d4-0006-0006-0006-a1b2c3d40006', name: 'Demo Shop Owner',
      phone: '0977000006', email: 'shopowner@pawfleet.zm', password: '', role: 'shopowner',
      createdAt: '2024-01-01T00:00:00Z',
    },
    'vet@pawfleet.zm': {
      id: 'b2c3d4e5-0007-0007-0007-b2c3d4e50007', name: 'Lusaka Vet Clinic',
      phone: '0977000007', email: 'vet@pawfleet.zm', password: '', role: 'vet',
      createdAt: '2024-01-01T00:00:00Z',
    },
  };
  // Demo users are local-only: no Supabase session and no database rows, so bookings and chat fail for them.
  const DEMO_ENABLED = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO === 'true';
  const DEMO_CREDS: Record<string, string> = {
    'admin@pawfleet.zm': 'admin123', '0977000001': 'admin123',
    'walker1@pawfleet.zm': 'walker123', '0977000002': 'walker123',
    'owner1@pawfleet.zm': 'owner123', '0977000004': 'owner123',
    'shopowner@pawfleet.zm': 'shop123', '0977000006': 'shop123',
    'vet@pawfleet.zm': 'vet123', '0977000007': 'vet123',
  };
  const PHONE_TO_EMAIL: Record<string, string> = {
    '0977000001': 'admin@pawfleet.zm', '0977000002': 'walker1@pawfleet.zm',
    '0977000004': 'owner1@pawfleet.zm', '0977000006': 'shopowner@pawfleet.zm',
    '0977000007': 'vet@pawfleet.zm',
  };

  const login = async (identifier: string, pw: string): Promise<{ user: User | null; error?: string }> => {
    // 1. Demo account bypass — fully hardcoded, no network calls needed
    identifier = identifier.trim();
    const email = PHONE_TO_EMAIL[identifier] ?? (identifier.includes('@') ? identifier.toLowerCase() : identifier);
    const isDemoLogin = DEMO_CREDS[identifier] === pw || DEMO_CREDS[email] === pw;
    if (isDemoLogin && !DEMO_ENABLED) {
      return { user: null, error: 'Demo accounts are switched off on the live app because they cannot save bookings or messages. Please register a free account.' };
    }
    if (isDemoLogin) {
      const user = DEMO_USERS[email] ?? null;
      if (user) {
        setCurrentUser(user);
        localStorage.setItem('pawfleet_user', JSON.stringify(user));
        identifyUser(user.id, user.name, user.role);
        trackEvent('login', { method: 'demo', role: user.role });
        loadData();
        return { user };
      }
    }

    // 2. Try Supabase Auth (real registered accounts)
    try {
      const authResult = await Promise.race([
        supabase.auth.signInWithPassword({ email, password: pw }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('auth timeout')), 30000)),
      ]);
      const { data: authData, error: authErr } = authResult as Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>;

      if (authErr) {
        const msg = authErr.message ?? '';
        const lower = msg.toLowerCase();
        if (lower.includes('invalid') || lower.includes('credentials')) {
          return { user: null, error: 'Incorrect email or password. Please try again.' };
        }
        if (lower.includes('email not confirmed') || lower.includes('not confirmed')) {
          return { user: null, error: 'Please confirm your email address before signing in. Check your inbox (and spam folder).' };
        }
        if (isNetworkFailure(msg)) return { user: null, error: OFFLINE_MESSAGE };
        // Surface the real error for anything else
        return { user: null, error: msg || 'Sign-in failed. Please try again.' };
      }

      if (authData?.user) {
        let user = data.users.find(u => u.id === authData.user!.id);

        if (!user) {
          // Try fetching from DB
          const row = await fetchOwnRow(authData.user!.id);
          if (row) {
            user = toUser(row);
            setData(prev => ({ ...prev, users: [...prev.users.filter(u => u.id !== row.id), user!] }));
          } else {
            // Profile row missing (registration's own insert failed silently at signup time) — create it now.
            const meta = authData.user!.user_metadata || {};
            const healed: User = {
              id: authData.user!.id,
              name: meta.name || authData.user!.email?.split('@')[0] || 'User',
              phone: meta.phone || undefined,
              email: authData.user!.email || '',
              password: '',
              role: meta.role === 'walker' ? 'walker' : 'owner',
              createdAt: authData.user!.created_at,
              walkerStatus: meta.role === 'walker' ? 'pending_approval' : undefined,
              // What they applied for at sign-up (walker / groomer / breeder), kept with their login.
              approvals: meta.approvals && typeof meta.approvals === 'object' ? meta.approvals : {},
              businessName: meta.businessName || undefined,
              businessAddress: meta.businessAddress || undefined,
              businessType: meta.businessType || undefined,
              nrc: meta.nrc || undefined,
              applications: meta.applications && typeof meta.applications === 'object' ? meta.applications : {},
            };
            const healRow = (phoneValue: string | null) => supabase.from('users').upsert({
              id: healed.id, name: healed.name, phone: phoneValue,
              email: healed.email, password: '', role: healed.role,
              walker_status: healed.walkerStatus ?? null,
              approvals: healed.approvals ?? {},
              business_name: healed.businessName ?? null,
              business_address: healed.businessAddress ?? null,
              business_type: healed.businessType ?? null,
              nrc: healed.nrc ?? null,
              applications: healed.applications ?? {},
            }, { onConflict: 'id' });
            let { error: healErr } = await healRow(meta.phone || null);
            // Someone else already has this phone on file — keep the account working rather than fail on it.
            if (healErr?.code === '23505' && /phone/i.test(healErr.message || '')) {
              ({ error: healErr } = await healRow(null));
            }
            if (healErr) {
              console.error('login profile heal failed:', healErr);
              return { user: null, error: "We could not finish setting up your account. Please try again in a moment, or email pawfleetapp@gmail.com if this keeps happening." };
            }
            if (healed.role === 'walker') {
              await supabase.from('walker_stats').upsert({ walker_id: healed.id }, { onConflict: 'walker_id' })
                .then(({ error }) => { if (error) console.warn('walkerStats heal:', error); });
            }
            user = healed;
            setData(prev => ({ ...prev, users: [...prev.users.filter(u => u.id !== healed.id), healed] }));
          }
        }

        if (user) {
          setCurrentUser(user);
          localStorage.setItem('pawfleet_user', JSON.stringify(user));
          identifyUser(user.id, user.name, user.role);
          trackEvent('login', { method: 'supabase', role: user.role });
          return { user };
        }
      }
    } catch (e: any) {
      if (e?.message === 'auth timeout') {
        return { user: null, error: OFFLINE_MESSAGE };
      }
      console.error('Login error:', e);
      return { user: null, error: 'Something went wrong. Please try again.' };
    }

    return { user: null, error: 'Incorrect email or password. Please try again.' };
  };

  // Upload a base64 data-URL photo to Supabase Storage and return its public URL.
  // Falls back to localStorage if the upload fails (e.g. bucket not created yet).
  const uploadProfilePhoto = async (userId: string, dataUrl: string): Promise<string> => {
    try {
      const res  = await fetch(dataUrl);
      const blob = await res.blob();
      const ext  = blob.type.split('/')[1] || 'jpg';
      const path = `${userId}.${ext}`;
      // Race upload against a 30-second timeout so slow mobile connections don't hang forever
      const uploadResult = await Promise.race([
        supabase.storage.from('avatars').upload(path, blob, { upsert: true, contentType: blob.type }),
        new Promise<{ error: Error }>(resolve =>
          setTimeout(() => resolve({ error: new Error('upload timeout') }), 15000)
        ),
      ]);
      const { error: upErr } = uploadResult as { error: any };
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
        return urlData.publicUrl;
      }
      console.warn('Avatar upload failed:', upErr);
    } catch (e) { console.warn('Avatar upload error:', e); }
    // Fallback: store base64 locally so at least this device sees the photo
    try {
      const imgs = JSON.parse(localStorage.getItem('pawfleet_user_images') || '{}');
      imgs[userId] = dataUrl;
      localStorage.setItem('pawfleet_user_images', JSON.stringify(imgs));
    } catch { /* ignore */ }
    return dataUrl;
  };

  const uploadNrcImage = async (userId: string, dataUrl: string): Promise<string> => {
    try {
      const res  = await fetch(dataUrl);
      const blob = await res.blob();
      const ext  = blob.type.split('/')[1] || 'jpg';
      const path = `nrc/${userId}.${ext}`;
      const uploadResult = await Promise.race([
        supabase.storage.from('avatars').upload(path, blob, { upsert: true, contentType: blob.type }),
        new Promise<{ error: Error }>(resolve =>
          setTimeout(() => resolve({ error: new Error('upload timeout') }), 15000)
        ),
      ]);
      const { error: upErr } = uploadResult as { error: any };
      if (!upErr) {
        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
        return urlData.publicUrl;
      }
      console.warn('NRC upload failed:', upErr);
    } catch (e) { console.warn('NRC upload error:', e); }
    return dataUrl;
  };

  const register = async (
    name: string, phone: string, email: string, password: string,
    role: 'owner' | 'walker', extras?: RegisterExtras
  ): Promise<{ success: boolean; error?: string; user?: User; pendingApproval?: boolean }> => {
    // Stored lower-case so "forgot password" and every other email lookup always finds the account.
    email = email.trim().toLowerCase();

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email, password,
      options: { data: {
        name, phone, role,
        approvals: extras?.approvals ?? {},
        businessName: extras?.businessName ?? null,
        businessAddress: extras?.businessAddress ?? null,
        businessType: extras?.businessType ?? null,
        nrc: extras?.nrc ?? null,
        applications: stripPhotos(extras?.applications),
      } },
    });
    if (authError) return { success: false, error: authError.message };
    if (!authData.user) return { success: false, error: 'Registration failed. Please try again.' };

    const userId = authData.user.id;
    const now = new Date().toISOString();
    const walkerStatus: 'pending_approval' | undefined = role === 'walker' ? 'pending_approval' : undefined;

    // Upload photo — only attempt if we have a session (authenticated uploads only)
    // If email confirmation is on, session is null here and we skip; user can add photo from profile later
    let publicImageUrl: string | undefined;
    if (extras?.photoUrl) {
      if (authData.session) {
        // Authenticated — upload to Storage and save the public URL
        const uploaded = await uploadProfilePhoto(userId, extras.photoUrl);
        if (uploaded && !uploaded.startsWith('data:')) publicImageUrl = uploaded;
      }
      if (!publicImageUrl && extras.photoUrl) {
        // No session (email confirmation required) — save data URL to DB so
        // admin can view the profile photo when reviewing the walker application.
        publicImageUrl = extras.photoUrl;
      }
      // Always cache locally so this device shows the photo immediately
      try {
        const imgs = JSON.parse(localStorage.getItem('pawfleet_user_images') || '{}');
        imgs[userId] = extras.photoUrl;
        localStorage.setItem('pawfleet_user_images', JSON.stringify(imgs));
      } catch { /* ignore */ }
    }

    // Upload NRC image (walkers only)
    let nrcImagePublicUrl: string | undefined;
    if (extras?.nrcImageUrl) {
      if (authData.session) {
        // Authenticated upload — store as public URL
        const uploaded = await uploadNrcImage(userId, extras.nrcImageUrl);
        if (uploaded && !uploaded.startsWith('data:')) nrcImagePublicUrl = uploaded;
      }
      // If no session (email confirmation required), store data URL directly in DB
      // so admin can still view the NRC photo. Data URLs are large but acceptable
      // for NRC images until the walker confirms their email and re-uploads.
      if (!nrcImagePublicUrl && extras.nrcImageUrl.startsWith('data:')) {
        nrcImagePublicUrl = extras.nrcImageUrl;
      }
    }

    // Application photos can only be uploaded with a login; without one (email confirmation on) they are
    // dropped and the admin sees the text answers, plus can ask for photos.
    let savedApplications: Applications = {};
    if (extras?.applications) {
      const hasSession = !!(await supabase.auth.getSession()).data.session;
      for (const [k, v] of Object.entries(extras.applications)) {
        if (!v) continue;
        const withLinks = hasSession ? await uploadApplicationPhotos(userId, k as ApplyService, v) : v;
        savedApplications[k as ServiceKey] = stripPhotos({ [k]: withLinks })?.[k as ServiceKey];
      }
    }

    const newUser: User = {
      id: userId, name, phone, email, password: '', role, createdAt: now,
      imageUrl: publicImageUrl,
      nrc: extras?.nrc,
      nrcImageUrl: nrcImagePublicUrl,
      walkerStatus,
      approvals: extras?.approvals ?? {},
      businessName: extras?.businessName,
      businessAddress: extras?.businessAddress,
      businessType: extras?.businessType,
      applications: savedApplications,
    };

    // Insert profile row — critical for the account to actually work.
    const insertProfile = (phoneValue: string | null) => supabase.from('users').upsert({
      id: userId, name, phone: phoneValue, email: email || null, password: '', role,
      image_url: publicImageUrl ?? null,
      nrc: extras?.nrc ?? null,
      nrc_image_url: nrcImagePublicUrl ?? null,
      walker_status: walkerStatus ?? null,
      approvals: extras?.approvals ?? {},
      business_name: extras?.businessName ?? null,
      business_address: extras?.businessAddress ?? null,
      business_type: extras?.businessType ?? null,
      applications: savedApplications,
    }, { onConflict: 'id' });
    let { error: insertError } = await insertProfile(phone);
    // Someone else already has this phone on file — keep the new account, don't fail the whole sign-up on it.
    if (insertError?.code === '23505' && /phone/i.test(insertError.message || '')) {
      ({ error: insertError } = await insertProfile(null));
    }
    if (insertError) {
      console.error('register insert:', insertError);
      // The Auth account exists but the profile does not. Say so honestly rather than a false "success" —
      // login()'s heal path above will finish the job the moment they try to sign in.
      return { success: false, error: "Your account was created but we couldn't finish setting it up. Please try logging in — it will finish automatically. If it still doesn't work, email pawfleetapp@gmail.com." };
    }

    if (role === 'walker') {
      await supabase.from('walker_stats').upsert({ walker_id: userId }, { onConflict: 'walker_id' })
        .then(({ error }) => { if (error) console.error('walkerStats register:', error); });
      setData(prev => ({ ...prev, walkerStats: [...prev.walkerStats, { walkerId: userId, points: 0, streak: 0, badges: [] }] }));
    }

    setData(prev => ({ ...prev, users: [...prev.users.filter(u => u.id !== userId), newUser] }));

    // Tell admins about every application (walker, groomer, breeder / shelter).
    const applied = Object.keys(extras?.approvals ?? {});
    const appliedLabel = applied.includes('grooming') ? 'Groomer' : applied.includes('training') ? 'Trainer' : applied.includes('breeder') ? 'Breeder / shelter' : 'Walker';
    if (role === 'walker' || applied.length > 0) {
      data.users.filter(u => u.role === 'admin').forEach(admin => {
        sendNotification(admin.id, 'walker_signup',
          `New ${appliedLabel} Application`,
          `${extras?.businessName || name} applied as a ${appliedLabel.toLowerCase()}. Review it in Admin → Applications.`,
          { walkerId: userId }
        );
      });
    }
    if (role === 'walker') {
      sendEmail(email, 'welcome_walker_pending', { name });
      return { success: true, pendingApproval: true };
    }

    sendEmail(email, 'welcome_owner', { name });

    if (authData.session) {
      setCurrentUser(newUser);
      localStorage.setItem('pawfleet_user', JSON.stringify(newUser));
      return { success: true, user: newUser };
    }
    return { success: true };
  };

  const deleteAccount = async (): Promise<{ ok: boolean; error?: string }> => {
    const { data: s } = await supabase.auth.getSession();
    const token = s.session?.access_token;
    if (!token) return { ok: false, error: 'Please log out, log back in, then delete your account.' };
    // The Android app runs from its own address, so it calls the website's server directly.
    try {
      const res = await fetch(apiUrl('/api/delete-account'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: j.error || 'We could not delete your account. Please try again.' };
    } catch {
      return { ok: false, error: OFFLINE_MESSAGE };
    }
    // Gone on the server: wipe everything kept on this phone too.
    goOffline();
    try { Object.keys(localStorage).filter(k => k.startsWith('pawfleet') || k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); } catch { /* private mode */ }
    supabase.auth.signOut().catch(() => {});
    clearUser();
    setCurrentUser(null);
    return { ok: true };
  };

  const logout = () => {
    goOffline();
    // The cache holds other people's data too. Do not leave it behind for the next person on this phone.
    try { localStorage.removeItem(DATA_CACHE_KEY); } catch { /* private mode */ }
    supabase.auth.signOut().catch(() => {});
    clearUser();
    setCurrentUser(null);
    localStorage.removeItem('pawfleet_user');
  };

  // ── Walks ────────────────────────────────────────────────
  const GROOMING_RE = /^(HOME_|VET_)?GROOMING:/;

  const walkInsertRow = (w: Walk) => ({
    id: w.id, dog_id: w.dogId, owner_id: w.ownerId,
    walker_id: w.walkerId || null, status: w.status,
    scheduled_date: w.scheduledDate, price: w.price,
    walker_earning: w.walkerEarning, notes: w.notes || null,
    duration: w.duration ?? null,
    ...(w.routePoints?.length ? { route_points: JSON.stringify(w.routePoints) } : {}),
    start_lat: w.startLocation?.lat ?? null,
    start_lng: w.startLocation?.lng ?? null,
    start_address: w.startLocation?.address ?? null,
  });

  const friendlyDbError = (error: { code?: string; message?: string }): string => {
    if (error.code === '23503') return "Your account or your dog's profile is not fully saved yet. Please log out, log back in and try again.";
    if (/PF_BLOCKED/.test(error.message || '')) return "You can't book this person. Please choose someone else.";
    if (/PF_RESTRICTED_PROVIDER/.test(error.message || '')) return "This provider isn't taking bookings right now. Please choose someone else.";
    if (/PF_RESTRICTED_SELF/.test(error.message || '')) return `Your account can't make bookings right now. Please call or WhatsApp us on ${SAFETY_PHONE}.`;
    if (error.code === '42501') return 'You do not have permission to do that. Please log in again.';
    if (error.code === 'timeout' || isNetworkFailure(error.message)) return OFFLINE_MESSAGE;
    if (/lock .* stole it|lock .* timed out/i.test(error.message || '')) return 'That took a moment too long. Please try again.';
    return error.message || 'Something went wrong. Please try again.';
  };

  // Tell the right people about a new booking. A booking aimed at one walker only reaches that walker.
  const notifyWalkCreated = (walk: Walk) => {
    const dog = data.dogs.find(d => d.id === walk.dogId);
    const owner = data.users.find(u => u.id === walk.ownerId);
    const isGroomingJob = GROOMING_RE.test(walk.notes ?? '');
    const isGroomingAddon = !!walk.notes?.includes('Add-on: Grooming');
    const ownerName = owner?.name || 'An owner';
    const dogName = dog?.name || 'their dog';
    const adminIds = data.users.filter(u => u.role === 'admin').map(u => u.id);

    // Vet trip (walker takes the pet to the vet): walkers hear about it once it is open, i.e. straight away
    // for a clinic not on PawFleet, or when a PawFleet clinic accepts the appointment (see lib/vetTransport).
    if (isVetTrip(walk)) {
      if (!tripWaiting(walk)) announceTrip(walk, data.users, sendNotification, dogName);
      return;
    }

    // Vet visit: goes to the chosen clinic (or every vet account). Older bookings asked walkers here too.
    if (/^VET BOOKING:/.test(walk.notes ?? '')) {
      const service = (walk.notes ?? '').split('\n')[0].replace('VET BOOKING: ', '');
      const vetIds = walk.walkerId ? [walk.walkerId] : data.users.filter(u => u.role === 'vet').map(u => u.id);
      const msg = `${ownerName} booked ${service} for ${dogName}.`;
      [...vetIds, ...adminIds].forEach(id => sendNotification(id, 'walk_booked', 'New Vet Appointment 🏥', msg, { walkId: walk.id }));
      if (walk.notes?.includes('Walker transport requested')) {
        data.users.filter(isWalker)
          .forEach(w => sendNotification(w.id, 'walk_booked', 'Vet Transport Job 🚗', `${ownerName} needs ${dogName} taken to the vet. K${walk.walkerEarning} earning.`, { walkId: walk.id }));
      }
      trackEvent('vet_booked', { dogId: walk.dogId, price: walk.price });
      return;
    }

    // Training request: goes to the chosen trainer, or every approved trainer.
    if (/^TRAINING:/.test(walk.notes ?? '')) {
      const trainerIds = walk.walkerId
        ? [walk.walkerId]
        : data.users.filter(isTrainer).map(u => u.id);
      const msg = `${ownerName} wants to train ${dogName}. Open the request to see the details.`;
      [...trainerIds, ...adminIds].forEach(id => sendNotification(id, 'walk_booked', 'New Training Request 🎓', msg, { walkId: walk.id }));
      trackEvent('training_booked', { dogId: walk.dogId, price: walk.price });
      return;
    }

    let notifyTitle: string;
    let notifyMsg: string;
    if (isGroomingJob) {
      notifyTitle = 'New Grooming Job 🛁';
      notifyMsg = `${ownerName} needs a groomer for ${dogName}. K${walk.walkerEarning} earning.`;
    } else if (isGroomingAddon) {
      notifyTitle = 'New Walk + Grooming 🐾✂️';
      notifyMsg = `${ownerName} has booked a Walk + Grooming add-on for ${dogName}. K${walk.walkerEarning} earning.`;
    } else {
      notifyTitle = 'New Walk Available 🐾';
      notifyMsg = `${ownerName} needs a walker for ${dogName}. K${walk.walkerEarning} earning.`;
    }

    if (walk.walkerId) {
      sendNotification(
        walk.walkerId, 'walk_booked',
        isGroomingJob ? 'Grooming Request for You 🛁' : 'New Booking Request for You 🐾',
        `${ownerName} chose you for ${dogName}. K${walk.walkerEarning} earning. Accept to confirm.`,
        { walkId: walk.id },
      );
    } else {
      // Each job only rings the people approved for it: grooming jobs go to approved groomers, walks to
      // approved walkers, and a walk with a grooming add-on to people approved for both.
      const pool = isGroomingJob
        ? data.users.filter(isGroomer)
        : isGroomingAddon
        ? data.users.filter(u => isWalker(u) && isGroomer(u))
        : data.users.filter(isWalker);
      pool.forEach(w => sendNotification(w.id, 'walk_booked', notifyTitle, notifyMsg, { walkId: walk.id }));
    }
    data.users.filter(u => u.role === 'admin').forEach(admin => {
      sendNotification(admin.id, 'walk_booked', 'New Walk Booked', notifyMsg, { walkId: walk.id });
    });
    trackEvent('walk_booked', { dogId: walk.dogId, duration: walk.duration, price: walk.price });
  };

  const buildWalk = (walk: Omit<Walk, 'id' | 'createdAt'>): Walk =>
    ({ ...walk, id: crypto.randomUUID(), createdAt: new Date().toISOString() });

  // Fire-and-forget version (older screens). Rolls back and stays quiet about notifications if the save fails.
  const createWalk = (walk: Omit<Walk, 'id' | 'createdAt'>): Walk => {
    const newWalk = buildWalk(walk);
    setData(prev => ({ ...prev, walks: [newWalk, ...prev.walks] }));
    supabase.from('walks').insert(walkInsertRow(newWalk)).then(({ error }) => {
      if (error) {
        console.error('createWalk:', error);
        setData(prev => ({ ...prev, walks: prev.walks.filter(w => w.id !== newWalk.id) }));
        return;
      }
      notifyWalkCreated(newWalk);
    });
    return newWalk;
  };

  // Awaitable version: the caller only shows "booked" once the database confirms it.
  const createWalkAsync = async (walk: Omit<Walk, 'id' | 'createdAt'>): Promise<{ walk?: Walk; error?: string }> => {
    if ((await sessionState()) === false) return { error: 'Your session has expired. Please log out and log back in.' };
    const newWalk = buildWalk(walk);
    const saved: any = await guardTimeout(Promise.resolve(supabase.from('walks').insert(walkInsertRow(newWalk))), 30000, { error: { code: 'timeout', message: 'timeout' } } as any);
    const error = saved?.error ?? null;
    if (error) {
      console.error('createWalkAsync:', error);
      return { error: friendlyDbError(error) };
    }
    setData(prev => prev.walks.some(w => w.id === newWalk.id) ? prev : ({ ...prev, walks: [newWalk, ...prev.walks] }));
    notifyWalkCreated(newWalk);
    return { walk: newWalk };
  };

  const updateWalk = (id: string, updates: Partial<Walk>) => {
    setData(prev => ({ ...prev, walks: prev.walks.map(w => w.id === id ? { ...w, ...updates } : w) }));
    const db: Record<string, any> = {};
    if (updates.status !== undefined)    db.status = updates.status;
    if (updates.walkerId !== undefined)  db.walker_id = updates.walkerId;
    if (updates.startTime !== undefined) db.start_time = updates.startTime;
    if (updates.endTime !== undefined)   db.end_time = updates.endTime;
    if (updates.duration !== undefined)  db.duration = updates.duration;
    if (updates.notes !== undefined)     db.notes = updates.notes;
    if (updates.scheduledDate !== undefined) db.scheduled_date = updates.scheduledDate;
    if (updates.startLocation) {
      db.start_lat = updates.startLocation.lat ?? null;
      db.start_lng = updates.startLocation.lng ?? null;
      db.start_address = updates.startLocation.address ?? null;
    }
    if (updates.endLocation) {
      db.end_lat = updates.endLocation.lat;
      db.end_lng = updates.endLocation.lng;
      db.end_address = updates.endLocation.address ?? null;
    }
    if (updates.routePoints !== undefined) db.route_points = JSON.stringify(updates.routePoints);
    supabase.from('walks').update(db).eq('id', id)
      .then(({ error }) => { if (error) console.error('updateWalk:', error); });
  };

  const startWalk = (walkId: string, loc: { lat: number; lng: number }) => {
    const walk = data.walks.find(w => w.id === walkId);
    // Keep the pickup point the owner booked (and its address); only fall back to the walker's GPS if there is none.
    const hasPickup = walk?.startLocation?.lat != null && walk?.startLocation?.lng != null;
    updateWalk(walkId, { status: 'active', startTime: new Date().toISOString(), ...(hasPickup ? {} : { startLocation: loc }) });
    const dog = walk ? data.dogs.find(d => d.id === walk.dogId) : null;
    if (walk?.ownerId) {
      sendNotification(walk.ownerId, 'walk_started',
        isVetTrip(walk) ? 'Picked up for the vet 🏥' : 'Walk Started 🐾',
        isVetTrip(walk)
          ? `Your walker picked up ${dog?.name || 'your pet'} and is heading to the clinic. Track live on the map.`
          : `Your walker has started walking ${dog?.name || 'your dog'}. Track live on the map.`,
        { walkId }
      );
    }
    // Notify admins too
    data.users.filter(u => u.role === 'admin').forEach(admin => {
      sendNotification(admin.id, 'walk_started',
        'Walk in Progress',
        `${dog?.name || 'A dog'}'s walk has started.`,
        { walkId }
      );
    });
  };

  const endWalk = (walkId: string, loc: { lat: number; lng: number }, routePoints?: [number, number][]) => {
    const walk = data.walks.find(w => w.id === walkId);
    if (!walk) return;
    const now = new Date().toISOString();
    const duration = walk.startTime
      ? Math.round((Date.now() - new Date(walk.startTime).getTime()) / 60000)
      : 45;
    updateWalk(walkId, { status: 'completed', endTime: now, endLocation: loc, duration, ...(routePoints ? { routePoints } : {}) });

    // Notify owner: walk ended, please confirm payment and rate
    if (walk.ownerId) {
      const walkerUser = data.users.find(u => u.id === walk.walkerId);
      sendNotification(
        walk.ownerId,
        'walk_completed',
        'Walk Complete — Please Confirm 🐾',
        `${walkerUser?.name || 'Your walker'} has finished the walk. Please confirm payment and leave a rating.`,
        { walkId }
      );
    }

    if (walk.walkerId) {
      // Payment
      const payment: Payment = {
        id: crypto.randomUUID(), walkerId: walk.walkerId, walkId,
        // Prepaid (grooming plan paid by mobile money): already paid, so the owner isn't asked again.
        amount: walk.walkerEarning, status: walk.paidAt ? 'paid' : 'held', date: now,
        ...(walk.paidAt ? { paidAt: walk.paidAt, paymentMethod: (walk.paymentMethod as Payment['paymentMethod']) ?? 'mobile_money' } : {}),
      };
      setData(prev => ({ ...prev, payments: [payment, ...prev.payments] }));
      supabase.from('payments').insert({
        id: payment.id, walker_id: payment.walkerId, walk_id: payment.walkId,
        amount: payment.amount, status: payment.status, date: payment.date,
        ...(walk.paidAt ? { paid_at: walk.paidAt, payment_method: walk.paymentMethod ?? 'mobile_money' } : {}),
      }).then(({ error }) => { if (error) console.error('createPayment:', error); });

      // Walker stats + badges
      const existing = data.walkerStats.find(s => s.walkerId === walk.walkerId);
      const completedCount = data.walks.filter(w => w.walkerId === walk.walkerId && w.status === 'completed').length + 1;
      const newPoints = (existing?.points || 0) + 10;
      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const newStreak = existing?.lastWalkDate === yesterday ? (existing.streak || 0) + 1
        : existing?.lastWalkDate === today ? (existing.streak || 1) : 1;

      const currentBadges: WalkerBadge[] = existing?.badges || [];
      const newBadges = [...currentBadges];
      const award = (id: BadgeId) => { if (!newBadges.some(b => b.id === id)) newBadges.push({ ...BADGES[id], earnedAt: now }); };
      if (completedCount >= 1)  award('first_walk');
      if (completedCount >= 5)  award('five_walks');
      if (completedCount >= 10) award('ten_walks');
      if (completedCount >= 25) award('twenty_five_walks');
      if (newStreak >= 7)       award('consistent');

      const updated: WalkerStats = { walkerId: walk.walkerId, points: newPoints, streak: newStreak, lastWalkDate: today, badges: newBadges };
      setData(prev => ({
        ...prev,
        walkerStats: prev.walkerStats.some(s => s.walkerId === walk.walkerId)
          ? prev.walkerStats.map(s => s.walkerId === walk.walkerId ? updated : s)
          : [...prev.walkerStats, updated],
      }));
      supabase.from('walker_stats').upsert({
        walker_id: walk.walkerId, points: newPoints, streak: newStreak,
        last_walk_date: today, badges: newBadges, updated_at: now,
      }, { onConflict: 'walker_id' }).then(({ error }) => { if (error) console.error('walkerStats:', error); });
    }
  };

  const assignWalker = (walkId: string, walkerId: string) => {
    const walk = data.walks.find(w => w.id === walkId);
    // Someone else already took this job.
    if (walk?.walkerId && walk.walkerId !== walkerId) return;
    // Walkers must be approved (ID checked) before they can take a job.
    const target = data.users.find(u => u.id === walkerId);
    if (target?.role === 'walker' && target.walkerStatus && target.walkerStatus !== 'active') return;
    setData(prev => ({ ...prev, walks: prev.walks.map(w => w.id === walkId ? { ...w, walkerId, status: 'assigned' as const } : w) }));
    supabase.from('walks').update({ walker_id: walkerId, status: 'assigned' })
      .eq('id', walkId).or(`walker_id.is.null,walker_id.eq.${walkerId}`).select('id')
      .then(({ data: rows, error }) => {
        if (error) console.error('assignWalker:', error);
        loadData(); // refused or lost the race: reload the truth; won it: the owner's phone is now visible to me
      });
    const dog = walk ? data.dogs.find(d => d.id === walk.dogId) : null;
    // Notify walker
    sendNotification(walkerId, 'walk_accepted',
      'Walk Accepted ✅',
      `You have been assigned to walk ${dog?.name || 'a dog'}. Check your schedule.`,
      { walkId }
    );
    // Notify owner
    if (walk?.ownerId) {
      const walker = data.users.find(u => u.id === walkerId);
      sendNotification(walk.ownerId, 'walk_accepted',
        'Walker Assigned 🐾',
        `${walker?.name || 'A walker'} has been assigned to walk ${dog?.name || 'your dog'}.`,
        { walkId, walkerId }
      );
    }
  };
  const cancelWalk = (walkId: string, reason?: string, cancelledBy?: 'owner' | 'walker') => {
    const walk = data.walks.find(w => w.id === walkId);
    const reasonLabels: Record<string, string> = {
      not_home: 'Owner not home',
      dog_ill: 'Dog is ill or injured',
      emergency: 'Personal emergency',
      aggressive: 'Dog too aggressive',
      weather: 'Bad weather conditions',
      timeout: 'No response from walker',
      other: 'Other reason',
    };
    const cancelNote = reason ? `CANCEL_REASON: ${reasonLabels[reason] || reason}` : null;
    const updatedNotes = [cancelNote, walk?.notes].filter(Boolean).join('\n') || undefined;
    updateWalk(walkId, { status: 'cancelled', ...(updatedNotes ? { notes: updatedNotes } : {}) });
    // Notify the other party based on who cancelled
    const byWalker = cancelledBy === 'walker' || (!cancelledBy && reason && reason !== 'timeout');
    if (byWalker) {
      // Walker cancelled → notify owner
      if (walk?.ownerId) {
        sendNotification(walk.ownerId, 'walk_cancelled',
          '⚠️ Walk Cancelled by Walker',
          `Your walker cancelled: ${reasonLabels[reason || ''] || reason || 'reason not given'}. Tap to rebook anytime.`,
          { walkId }
        );
      }
    } else {
      // Owner cancelled → notify walker
      if (walk?.walkerId) {
        sendNotification(walk.walkerId, 'walk_cancelled',
          '⚠️ Walk Cancelled by Owner',
          'The owner has cancelled this booking.',
          { walkId }
        );
      }
    }
  };

  // Walker declines an assigned walk — returns it to pending for other walkers
  const declineWalk = (walkId: string) => {
    const walk = data.walks.find(w => w.id === walkId);
    const decliningWalkerId = walk?.walkerId;
    // An open job nobody has taken: declining only hides it for this walker (the caller saves that on the
    // device). Nothing changes for the owner or other walkers. Re-announcing it here used to send the
    // same walker a fresh request, so the popup kept coming back after Decline.
    if (!walk || !decliningWalkerId || decliningWalkerId !== currentUser?.id) return;
    setData(prev => ({
      ...prev,
      walks: prev.walks.map(w => w.id === walkId ? { ...w, status: 'pending' as const, walkerId: undefined } : w),
    }));
    supabase.from('walks').update({ status: 'pending', walker_id: null }).eq('id', walkId)
      .then(({ error }) => { if (error) console.error('declineWalk:', error); });
    // Notify owner that walker declined
    if (walk?.ownerId) {
      sendNotification(walk.ownerId, 'walk_booked',
        'Walker Declined Walk',
        'Your walker was unable to take the walk. It\'s back in the pool — another walker will accept soon.',
        { walkId }
      );
    }
    // Notify other active walkers about the re-opened walk
    data.users
      .filter(u => u.id !== decliningWalkerId && canWalkerTakeOpenJob(walk, u) && u.role === 'walker' && u.walkerStatus === 'active')
      .forEach(w => {
        sendNotification(
          w.id,
          'walk_booked',
          'Walk Re-opened 🐾',
          'A walk has been re-opened — be the first to accept!',
          { walkId }
        );
      });
  };

  // Owner rates a completed walk
  const addRating = (walkId: string, rating: number, comment?: string) => {
    setData(prev => ({
      ...prev,
      walks: prev.walks.map(w => w.id === walkId ? { ...w, rating, ratingComment: comment } : w),
    }));
    supabase.from('walks').update({ rating, rating_comment: comment ?? null }).eq('id', walkId)
      .then(({ error }) => { if (error) console.warn('addRating (column may need SQL migration):', error); });
    // Notify walker
    const walk = data.walks.find(w => w.id === walkId);
    if (walk?.walkerId) {
      const stars = '⭐'.repeat(rating);
      sendNotification(walk.walkerId, 'walk_completed',
        `You got a ${rating}-star review! ${stars}`,
        comment ? `"${comment}"` : 'Keep up the great work!',
        { walkId }
      );
    }
  };

  // ── Payments ─────────────────────────────────────────────
  const markPaymentPaid = (paymentId: string, method: 'cash' | 'mobile_money' | 'bank' | 'online' = 'cash') => {
    const now = new Date().toISOString();
    setData(prev => ({
      ...prev,
      payments: prev.payments.map(p => p.id === paymentId
        ? { ...p, status: 'paid' as const, paidAt: now, paymentMethod: method }
        : p),
    }));
    supabase.from('payments').update({ status: 'paid', paid_at: now, payment_method: method }).eq('id', paymentId)
      .then(({ error }) => { if (error) console.error('markPaymentPaid:', error); });
  };

  const confirmPaymentReceived = (paymentId: string) => {
    setData(prev => ({
      ...prev,
      payments: prev.payments.map(p => p.id === paymentId ? { ...p, walkerConfirmed: true } : p),
    }));
    supabase.from('payments').update({ walker_confirmed: true }).eq('id', paymentId)
      .then(({ error }) => { if (error) console.warn('confirmPaymentReceived (column may not exist yet):', error); });
  };

  // ── User images (localStorage fallback for legacy/offline users) ────
  const USER_IMAGES_KEY = 'pawfleet_user_images';
  const mergeUserImages = (users: User[]): User[] => {
    try {
      const imgs = JSON.parse(localStorage.getItem(USER_IMAGES_KEY) || '{}');
      return users.map(u => (!u.imageUrl && imgs[u.id]) ? { ...u, imageUrl: imgs[u.id] } : u);
    } catch { return users; }
  };

  // ── Dogs ─────────────────────────────────────────────────
  // Dog images are stored in localStorage (base64 too large for Supabase text column)
  const DOG_IMAGES_KEY = 'pawfleet_dog_images';
  const getDogImages = (): Record<string, string> => {
    try { return JSON.parse(localStorage.getItem(DOG_IMAGES_KEY) || '{}'); } catch { return {}; }
  };
  const saveDogImage = (dogId: string, imageUrl: string) => {
    const imgs = getDogImages();
    imgs[dogId] = imageUrl;
    localStorage.setItem(DOG_IMAGES_KEY, JSON.stringify(imgs));
  };
  const mergeDogImages = (dogs: Dog[]): Dog[] => {
    const imgs = getDogImages();
    return dogs.map(d => imgs[d.id] ? { ...d, imageUrl: imgs[d.id] } : d);
  };

  const base64ToBlob = (b64: string): Blob => {
    const [, data] = b64.split(',');
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    return new Blob([bytes], { type: 'image/jpeg' });
  };

  const uploadPetPhoto = async (b64: string, dogId: string): Promise<string | null> => {
    try {
      const blob = base64ToBlob(b64);
      const { data, error } = await supabase.storage.from('pet-images').upload(`${dogId}.jpg`, blob, {
        contentType: 'image/jpeg', cacheControl: '31536000', upsert: true,
      });
      if (error) return null;
      return supabase.storage.from('pet-images').getPublicUrl(data.path).data.publicUrl;
    } catch { return null; }
  };

  const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))]);

  // The dogs.age column may be an integer. Owners enter things like "8 months" (0.67 years), which an integer
  // column rejects. Keep the exact age when the database accepts it, otherwise store whole years and put the
  // exact age in the notes so nothing is lost.
  const wholeYearAge = (age: number, notes?: string) => {
    const months = Math.round(age * 12);
    const label = months < 24 ? `${months} months old` : `${(Math.round(age * 10) / 10)} years old`;
    return { age: Math.floor(age), notes: [label, notes].filter(Boolean).join(' · ') };
  };

  const createDog = async (dog: Omit<Dog, 'id'>): Promise<{ dog?: Dog; error?: string; warning?: string }> => {
    if ((await sessionState()) === false) return { error: 'Your session has expired. Please log out, log back in and add your pet again.' };

    const newDog: Dog = { ...dog, id: crypto.randomUUID(), healthLogs: [] };
    const row = (age: number | null, notes: string | undefined) => ({
      id: newDog.id, name: dog.name, breed: dog.breed ?? null, age,
      owner_id: dog.ownerId, notes: notes ?? null,
      animal_type: dog.animalType ?? 'dog', image_url: null,
      sex: dog.sex ?? null, sterilised: dog.sterilised ?? null,
    });

    const runInsert = async (r: ReturnType<typeof row>): Promise<any> => {
      try {
        const res: any = await withTimeout(Promise.resolve(supabase.from('dogs').insert(r)), 30000, { error: { code: 'timeout', message: 'timeout' } } as any);
        return res?.error ?? null;
      } catch (thrown: any) {
        // Some failures (e.g. an in-flight auth token refresh) throw instead of resolving with {error}.
        return { message: thrown?.message || String(thrown) };
      }
    };
    let error: any = await runInsert(row(dog.age ?? null, dog.notes));
    if (error?.code === '22P02' && dog.age != null) {
      const w = wholeYearAge(dog.age, dog.notes);
      newDog.age = w.age;
      newDog.notes = w.notes;
      error = await runInsert(row(w.age, w.notes));
    }
    if (error) {
      console.error('createDog:', error);
      return { error: friendlyDbError(error) };
    }

    // Saved. Show it right away, then add the photo in the background.
    if (dog.imageUrl) saveDogImage(newDog.id, dog.imageUrl);
    setData(prev => prev.dogs.some(d => d.id === newDog.id) ? prev : ({ ...prev, dogs: [...prev.dogs, newDog] }));

    let warning: string | undefined;
    if (dog.imageUrl?.startsWith('data:')) {
      const url = await withTimeout(uploadPetPhoto(dog.imageUrl, newDog.id), 20000, null);
      if (url) {
        saveDogImage(newDog.id, url);
        setData(prev => ({ ...prev, dogs: prev.dogs.map(d => d.id === newDog.id ? { ...d, imageUrl: url } : d) }));
        const { error: imgErr } = await supabase.from('dogs').update({ image_url: url }).eq('id', newDog.id);
        if (imgErr) console.warn('createDog image_url:', imgErr.message);
      } else {
        warning = 'Saved, but the photo could not be uploaded. It shows on this phone only for now.';
      }
    }
    return { dog: newDog, warning };
  };

  const updateDog = (id: string, updates: Partial<Dog>) => {
    // Keep the photo on this device straight away, then push it to storage so other devices see it too.
    if (updates.imageUrl) saveDogImage(id, updates.imageUrl);
    setData(prev => ({ ...prev, dogs: prev.dogs.map(d => d.id === id ? { ...d, ...updates } : d) }));
    const db: Record<string, any> = {};
    if (updates.name !== undefined)  db.name = updates.name;
    if (updates.breed !== undefined) db.breed = updates.breed;
    if (updates.notes !== undefined) db.notes = updates.notes;
    if (updates.washIntervalDays !== undefined) db.wash_interval_days = updates.washIntervalDays;
    if (updates.vetIntervalDays !== undefined)  db.vet_interval_days = updates.vetIntervalDays;
    if (updates.sex !== undefined)              db.sex = updates.sex;
    if (updates.sterilised !== undefined)       db.sterilised = updates.sterilised;
    const save = async () => {
      if (updates.age !== undefined) {
        const { error } = await supabase.from('dogs').update({ ...db, age: updates.age }).eq('id', id);
        if (error?.code === '22P02' && updates.age != null) {
          const w = wholeYearAge(updates.age, updates.notes);
          await supabase.from('dogs').update({ ...db, age: w.age, notes: w.notes }).eq('id', id);
        } else if (error) console.error('updateDog:', error);
      } else if (Object.keys(db).length > 0) {
        const { error } = await supabase.from('dogs').update(db).eq('id', id);
        if (error) console.error('updateDog:', error);
      }
      if (updates.imageUrl?.startsWith('data:')) {
        const url = await withTimeout(uploadPetPhoto(updates.imageUrl, id), 20000, null);
        if (url) {
          saveDogImage(id, url);
          setData(prev => ({ ...prev, dogs: prev.dogs.map(d => d.id === id ? { ...d, imageUrl: url } : d) }));
          await supabase.from('dogs').update({ image_url: url }).eq('id', id);
        }
      }
    };
    save();
  };

  const logHealth = (dogId: string, date: string, field: 'water' | 'foodMorning' | 'foodEvening', value: boolean) => {
    setData(prev => ({
      ...prev,
      dogs: prev.dogs.map(d => {
        if (d.id !== dogId) return d;
        const logs = d.healthLogs || [];
        const existing = logs.find(l => l.date === date);
        return existing
          ? { ...d, healthLogs: logs.map(l => l.date === date ? { ...l, [field]: value } : l) }
          : { ...d, healthLogs: [...logs, { date, water: false, foodMorning: false, foodEvening: false, [field]: value }] };
      }),
    }));
    const dbField = field === 'foodMorning' ? 'food_morning' : field === 'foodEvening' ? 'food_evening' : 'water';
    supabase.from('health_logs')
      .upsert({ dog_id: dogId, date, [dbField]: value }, { onConflict: 'dog_id,date' })
      .then(({ error }) => { if (error) console.error('logHealth:', error); });
  };

  // ── Users ────────────────────────────────────────────────
  const addUser = async (user: Omit<User, 'id' | 'createdAt'> & { password: string }): Promise<{ user?: User; error?: string }> => {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) return { error: 'Please log out, log back in, then try again.' };

    let res: Response;
    try {
      res = await fetch(apiUrl('/api/admin-create-account'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: user.name, phone: user.phone, email: user.email, password: user.password, role: user.role,
          businessName: user.businessName, businessAddress: user.businessAddress, walkerStatus: user.walkerStatus,
          serviceLat: user.serviceLat, serviceLng: user.serviceLng,
        }),
      });
    } catch {
      return { error: OFFLINE_MESSAGE };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { error: json.error || 'Could not create the account. Please try again.' };

    const newUser: User = { ...user, id: json.id, createdAt: new Date().toISOString(), password: '' };
    setData(prev => ({ ...prev, users: [...prev.users, newUser] }));
    if (user.role === 'walker') {
      setData(prev => ({ ...prev, walkerStats: [...prev.walkerStats, { walkerId: newUser.id, points: 0, streak: 0, badges: [] }] }));
    }
    return { user: newUser };
  };

  const getWalkerStats = (walkerId: string): WalkerStats =>
    data.walkerStats.find(s => s.walkerId === walkerId) ||
    { walkerId, points: 0, streak: 0, badges: [] };

  const updateUser = async (userId: string, updates: Partial<User>) => {
    // If imageUrl is a raw base64 data URL, upload it to Supabase Storage first
    // so the DB only stores a small public URL instead of a huge base64 string.
    let resolvedUpdates = { ...updates };
    if (updates.imageUrl?.startsWith('data:')) {
      resolvedUpdates.imageUrl = await uploadProfilePhoto(userId, updates.imageUrl);
    }

    setData(prev => ({
      ...prev,
      users: prev.users.map(u => u.id === userId ? { ...u, ...resolvedUpdates } : u),
    }));
    if (currentUser?.id === userId) {
      const updated = { ...currentUser, ...resolvedUpdates };
      setCurrentUser(updated);
      localStorage.setItem('pawfleet_user', JSON.stringify(updated));
    }
    const dbFields: Record<string, any> = {};
    if (resolvedUpdates.name !== undefined)     dbFields.name     = resolvedUpdates.name;
    if (resolvedUpdates.phone !== undefined)    dbFields.phone    = resolvedUpdates.phone;
    if (resolvedUpdates.email !== undefined)    dbFields.email    = resolvedUpdates.email;
    // Only write to DB if it's a real URL (not a base64 fallback — too large for a DB column)
    if (resolvedUpdates.imageUrl !== undefined && !resolvedUpdates.imageUrl.startsWith('data:'))
      dbFields.image_url = resolvedUpdates.imageUrl;
    if (resolvedUpdates.nrcImageUrl !== undefined && !resolvedUpdates.nrcImageUrl.startsWith('data:'))
      dbFields.nrc_image_url = resolvedUpdates.nrcImageUrl;
    if (resolvedUpdates.nrc !== undefined)                   dbFields.nrc                    = resolvedUpdates.nrc;
    if (resolvedUpdates.businessName !== undefined)          dbFields.business_name          = resolvedUpdates.businessName;
    if (resolvedUpdates.businessAddress !== undefined)       dbFields.business_address       = resolvedUpdates.businessAddress;
    if (resolvedUpdates.businessType !== undefined)          dbFields.business_type          = resolvedUpdates.businessType;
    if (resolvedUpdates.subscriptionPaidUntil !== undefined) dbFields.subscription_paid_until = resolvedUpdates.subscriptionPaidUntil;
    if (resolvedUpdates.trialEndsAt !== undefined)           dbFields.trial_ends_at          = resolvedUpdates.trialEndsAt;
    if (resolvedUpdates.serviceLat !== undefined)             dbFields.service_lat             = resolvedUpdates.serviceLat;
    if (resolvedUpdates.serviceLng !== undefined)             dbFields.service_lng             = resolvedUpdates.serviceLng;
    if (resolvedUpdates.isOnline !== undefined)               dbFields.is_online               = resolvedUpdates.isOnline;
    if (resolvedUpdates.onlineLat !== undefined)              dbFields.online_lat              = resolvedUpdates.onlineLat;
    if (resolvedUpdates.onlineLng !== undefined)              dbFields.online_lng              = resolvedUpdates.onlineLng;
    if (resolvedUpdates.wentOnlineAt !== undefined)           dbFields.went_online_at          = resolvedUpdates.wentOnlineAt;
    if (resolvedUpdates.pricing !== undefined)               dbFields.pricing                 = resolvedUpdates.pricing;
    if (resolvedUpdates.approvals !== undefined)             dbFields.approvals               = resolvedUpdates.approvals;
    if (resolvedUpdates.applications !== undefined)          dbFields.applications            = stripPhotos(resolvedUpdates.applications);
    if (Object.keys(dbFields).length > 0) {
      supabase.from('users').update(dbFields).eq('id', userId)
        .then(({ error }) => { if (error) console.error('updateUser:', error); });
    }
  };

  const refreshData = () => { loadData(); };

  const activateSubscription = (userId: string, months = 1) => {
    const user = data.users.find(u => u.id === userId);
    const base = user?.subscriptionPaidUntil && new Date(user.subscriptionPaidUntil) > new Date()
      ? new Date(user.subscriptionPaidUntil)
      : new Date();
    base.setMonth(base.getMonth() + months);
    const until = base.toISOString();
    updateUser(userId, { subscriptionPaidUntil: until });
  };

  // One approval per service (walking, grooming, training, breeder). Only admins can change these;
  // the database refuses anyone else (supabase/migrations/20261126_service_approvals.sql).
  const setApproval = async (userId: string, key: ServiceKey, status: ApprovalStatus | null, reason?: string): Promise<string | null> => {
    const user = data.users.find(u => u.id === userId);
    if (!user) return 'Account not found.';
    const approvals: Approvals = { ...(user.approvals || {}) };
    if (status) approvals[key] = status; else delete approvals[key];
    const db: Record<string, unknown> = { approvals };
    // Approving a provider service also activates the account itself.
    let walkerStatus = user.walkerStatus;
    if (user.role === 'walker' && key !== 'breeder') {
      const anyApproved = (['walking', 'grooming', 'training'] as ServiceKey[]).some(k => approvals[k] === 'approved');
      walkerStatus = anyApproved ? 'active' : status === 'rejected' && !Object.values(approvals).includes('applied') ? 'suspended' : user.walkerStatus;
      db.walker_status = walkerStatus;
    }
    const { error } = await supabase.from('users').update(db).eq('id', userId);
    if (error) return error.message;
    setData(prev => ({ ...prev, users: prev.users.map(u => u.id === userId ? { ...u, approvals, walkerStatus } : u) }));

    const label = { walking: 'dog walker', grooming: 'groomer', training: 'dog trainer', breeder: 'breeder / shelter' }[key];
    if (status === 'approved') {
      sendNotification(userId, key === 'walking' ? 'walker_approved' : 'adoption_update', `You're approved as a ${label} 🎉`,
        key === 'breeder' ? 'You can now list pets on Adopt a Pet. Each pet is still checked before it goes live.'
          : `You can now accept ${key === 'walking' ? 'walks' : key} jobs on PawFleet. Go online to appear on the map.`);
      if (key === 'walking') sendEmail(user.email, 'walker_approved', { name: user.name });
    } else if (status === 'rejected') {
      sendNotification(userId, key === 'walking' ? 'walker_rejected' : 'adoption_update', `Your ${label} application`,
        `Your ${label} application was not approved${reason ? `: ${reason}` : '.'} Contact PawFleet for more information.`);
      if (key === 'walking') sendEmail(user.email, 'walker_rejected', { name: user.name });
    }
    return null;
  };

  /** A provider or owner applies for a service. Admins are told. */
  const applyForService = async (key: ServiceKey, details?: Partial<User>): Promise<string | null> => {
    if (!currentUser) return 'Please log in again.';
    const approvals: Approvals = { ...(currentUser.approvals || {}), [key]: 'applied' };
    await updateUser(currentUser.id, { ...(details || {}), approvals });
    const label = { walking: 'dog walking', grooming: 'grooming', training: 'training', breeder: 'breeder / shelter' }[key];
    data.users.filter(u => u.role === 'admin').forEach(a =>
      sendNotification(a.id, 'walker_signup', `New ${label} application`,
        `${currentUser.name}${currentUser.businessName ? ` (${currentUser.businessName})` : ''} applied for ${label}. Review it in Admin → Applications.`,
        { userId: currentUser.id, service: key }));
    return null;
  };

  const approveWalker = (walkerId: string) => { setApproval(walkerId, 'walking', 'approved'); };
  const rejectWalker = (walkerId: string) => { setApproval(walkerId, 'walking', 'rejected'); };

  // "We couldn't find a walker": while the owner's app is open, a booking nobody accepted in time is cancelled
  // and the owner is told to book again (rules in src/lib/noWalker.ts; the cron does the same when the app
  // is closed). The update only succeeds while the row is still pending, so a walker accepting at the last
  // second wins, and the cron and this check never both send the message.
  const noWalkerBusy = React.useRef(new Set<string>());
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'owner') return;
    const check = () => {
      const due = data.walks.filter(w => w.ownerId === currentUser.id && !noWalkerBusy.current.has(w.id) && noWalkerDue(w));
      due.forEach(async w => {
        noWalkerBusy.current.add(w.id);
        const notes = [w.notes ?? '', NO_WALKER_LINE].join('\n');
        const { data: rows, error } = await supabase.from('walks').update({ status: 'cancelled', notes })
          .eq('id', w.id).eq('status', 'pending').select('id');
        if (error || !rows?.length) return; // a walker took it, or the cron already did this
        setData(prev => ({ ...prev, walks: prev.walks.map(x => x.id === w.id ? { ...x, status: 'cancelled' as const, notes } : x) }));
        const msg = noWalkerMessage(w);
        sendNotification(currentUser.id, 'walk_cancelled', msg.title, msg.body, { walkId: w.id, reason: 'no_walker' });
        if (w.walkerId) sendNotification(w.walkerId, 'walk_cancelled', 'Request expired', "A booking you didn't answer in time was cancelled.", { walkId: w.id });
      });
    };
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, [data.walks, currentUser, sendNotification]);

  // Photos that were only ever saved on one phone (or stored inside the database as a giant text blob) are
  // shrunk and uploaded properly, so they show up on every phone. Runs once per photo, for the owner's own
  // photos only, on the phone that actually has them.
  const migratedPhotos = React.useRef(new Set<string>());
  useEffect(() => {
    if (!currentUser || currentUser.id.startsWith('1111') || currentUser.id.startsWith('2222') || currentUser.id.startsWith('4444')) return;
    let cancelled = false;
    (async () => {
      if ((await sessionState()) !== true) return;
      const me = data.users.find(u => u.id === currentUser.id) ?? currentUser;

      if (me.imageUrl?.startsWith('data:') && !migratedPhotos.current.has('u:' + me.id)) {
        migratedPhotos.current.add('u:' + me.id);
        try {
          const small = await shrinkDataUrl(me.imageUrl, { maxDim: 600, maxBytes: 90_000 });
          if (!cancelled) await updateUser(me.id, { imageUrl: small }); // uploads to storage and saves the link
        } catch (e) { console.warn('profile photo migration:', e); }
      }

      for (const d of data.dogs.filter(x => x.ownerId === me.id && x.imageUrl?.startsWith('data:'))) {
        if (cancelled || migratedPhotos.current.has('d:' + d.id)) continue;
        migratedPhotos.current.add('d:' + d.id);
        try {
          const small = await shrinkDataUrl(d.imageUrl!, { maxDim: 800, maxBytes: 120_000 });
          const url = await withTimeout(uploadPetPhoto(small, d.id), 20000, null);
          if (!url) { migratedPhotos.current.delete('d:' + d.id); continue; } // storage not ready yet: try again next time
          saveDogImage(d.id, url);
          setData(prev => ({ ...prev, dogs: prev.dogs.map(x => x.id === d.id ? { ...x, imageUrl: url } : x) }));
          await supabase.from('dogs').update({ image_url: url }).eq('id', d.id);
        } catch (e) { console.warn('dog photo migration:', e); }
      }
    })();
    return () => { cancelled = true; };
  }, [currentUser?.id, data.dogs.length, data.users.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AppContext.Provider value={{
      loading, currentUser, data, login, register, logout,
      createWalk, createWalkAsync, updateWalk, startWalk, endWalk,
      assignWalker, cancelWalk, markPaymentPaid, confirmPaymentReceived,
      createDog, updateDog, logHealth,
      addUser, updateUser, getWalkerStats, refreshData,
      activateSubscription,
      approveWalker, rejectWalker, setApproval, applyForService,
      markNotificationRead, markAllNotificationsRead, sendNotification,
      getAdminReferralCode, addRating, declineWalk, updateOrderStatus, deleteAccount,
    }}>
      {children}
    </AppContext.Provider>
  );
}
// deploy trigger Wed Jun 10 22:48:19 SAST 2026

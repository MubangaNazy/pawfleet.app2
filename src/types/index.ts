export type Role = 'admin' | 'walker' | 'owner' | 'shopowner' | 'vet';
export type WalkStatus = 'pending' | 'assigned' | 'active' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'held' | 'paid' | 'released';
export type WalkerStatus = 'pending_approval' | 'active' | 'suspended';

export interface WalkerPricing {
  walk_20?: number;
  walk_30?: number;
  walk_40?: number;
  walk_60?: number;
  grooming?: number;
}

export type ServiceKey = 'walking' | 'grooming' | 'training' | 'breeder';
export type Applications = Partial<Record<ServiceKey, Record<string, string | number | boolean | string[] | undefined>>>;
export type ApprovalStatus = 'applied' | 'approved' | 'rejected';
/** Per-service approvals. Only an admin can set 'approved' or 'rejected' (database trigger). */
export type Approvals = Partial<Record<ServiceKey, ApprovalStatus>>;

export interface User {
  id: string;
  name: string;
  phone: string;
  email?: string;
  password: string;
  role: Role;
  createdAt: string;
  imageUrl?: string;
  businessName?: string;
  businessAddress?: string;
  businessType?: string;
  nrc?: string;                        // National Registration Card (walkers)
  nrcImageUrl?: string;                // Photo of the NRC card (walkers)
  walkerStatus?: WalkerStatus;         // Walker application status
  referredByAdminId?: string;          // Which admin's referral code was used
  referralCode?: string;               // Admin's own referral code (admins only)
  fcmToken?: string;                   // Firebase Cloud Messaging push token
  subscriptionPaidUntil?: string;      // ISO date — subscription active until this date
  trialEndsAt?: string;                // ISO date — free trial expiry
  serviceLat?: number;                 // Walker service area centre, or vet/shop business location (latitude)
  serviceLng?: number;                 // Walker service area centre, or vet/shop business location (longitude)
  isOnline?: boolean;                  // Walker is live and accepting walks
  onlineLat?: number;                  // Walker's current live GPS latitude
  onlineLng?: number;                  // Walker's current live GPS longitude
  wentOnlineAt?: string;               // ISO timestamp when walker went online
  pricing?: WalkerPricing;             // Walker's per-duration pricing (JSONB)
  approvals?: Approvals;
  /** Answers from each application form (breeder, grooming, training), keyed by service. */
  applications?: Applications;
}

export interface AppNotification {
  id: string;
  userId: string;          // recipient
  type: 'walk_booked' | 'walk_accepted' | 'walk_started' | 'walk_completed' | 'walk_cancelled' | 'payment_marked' | 'walker_signup' | 'shop_promo' | 'walker_approved' | 'walker_rejected' | 'shop_order' | 'shop_message' | 'achievement' | 'sos' | 'trainer_application' | 'chat_message'
    | 'walk_reminder' | 'go_online_nudge' | 'booking_pending_followup' | 'payment_reminder' | 'pet_care_reminder' | 'cycle_reminder' | 'plan_renewal'
    | 'walk_photo' | 'walk_pickup' | 'adoption_listing' | 'adoption_update' | 'plan_interest' | 'vet_update' | 'lost_dog' | 'user_report';
  title: string;
  body: string;
  data?: Record<string, string>;
  read: boolean;
  createdAt: string;
}

export interface HealthLog {
  date: string; // YYYY-MM-DD
  water: boolean;
  foodMorning: boolean;
  foodEvening: boolean;
}

export interface Dog {
  id: string;
  name: string;
  breed?: string;
  age?: number;
  ownerId: string;
  imageUrl?: string; // base64 data URL
  notes?: string;
  healthLogs?: HealthLog[];
  /** Legacy field, kept for old records; every new pet is a dog. */
  animalType?: 'dog';
  /** Care reminder intervals, in days. Unset = use the app default (wash 30d, vet checkup 180d). */
  washIntervalDays?: number;
  vetIntervalDays?: number;
  sex?: 'male' | 'female';
  /** 'yes' spayed/neutered, 'no' intact, 'unknown' not sure (treated as intact). */
  sterilised?: 'yes' | 'no' | 'unknown';
}

export interface GeoLocation {
  lat?: number;   // undefined for manually-typed addresses (no GPS)
  lng?: number;
  address?: string;
}

export interface Walk {
  id: string;
  dogId: string;
  ownerId: string;
  walkerId?: string;
  status: WalkStatus;
  scheduledDate: string;
  startTime?: string;
  endTime?: string;
  startLocation?: GeoLocation;
  endLocation?: GeoLocation;
  duration?: number;
  price: number;
  walkerEarning: number;
  ownerCost?: number;
  notes?: string;
  createdAt: string;
  /** Set when the booking was paid in advance (e.g. a grooming plan paid by mobile money). */
  paidAt?: string;
  paymentMethod?: string;
  rating?: number;          // 1-5 stars, set by owner after completion
  ratingComment?: string;   // Optional written review
  routePoints?: [number, number][];  // GPS track [[lat,lng],...] stored at walk end
}

export type PaymentMethod = 'cash' | 'mobile_money' | 'bank' | 'online';

export interface Payment {
  id: string;
  walkerId: string;
  walkId: string;
  amount: number;
  status: PaymentStatus;
  date: string;
  paidAt?: string;
  walkerConfirmed?: boolean;
  paymentMethod?: PaymentMethod;
}

export type BadgeId = 'first_walk' | 'five_walks' | 'ten_walks' | 'twenty_five_walks' | 'top_walker' | 'consistent';

export interface WalkerBadge {
  id: BadgeId;
  label: string;
  description: string;
  earnedAt: string;
  color: string;
  icon: string;
}

export interface WalkerStats {
  walkerId: string;
  points: number;
  streak: number;
  lastWalkDate?: string;
  badges: WalkerBadge[];
}

// ── Shop Owner types ─────────────────────────────────────────

export interface Purchase {
  id: string;
  productId: string;
  productName: string;
  productImg: string;
  quantity: number;
  unitPrice: number;
  total: number;
  buyerId: string;
  buyerName: string;
  shopOwnerId: string;
  purchasedAt: string;
  status: 'pending' | 'confirmed' | 'delivered';
}

export interface ShopNotification {
  id: string;
  shopOwnerId: string;
  type: 'purchase';
  purchase: Purchase;
  read: boolean;
  createdAt: string;
}

// ── Owner gamification ───────────────────────────────────────

export interface OwnerAchievement {
  id: string;
  label: string;
  icon: string;
  description: string;
  earnedAt: string;
}

export interface AppData {
  users: User[];
  dogs: Dog[];
  walks: Walk[];
  payments: Payment[];
  walkerStats: WalkerStats[];
  notifications: AppNotification[];
}

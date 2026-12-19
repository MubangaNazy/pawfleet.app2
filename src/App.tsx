import React, { useState, Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { CartProvider } from './context/CartContext';
import { ShopProvider } from './context/ShopContext';
import { ToastProvider } from './components/ui/Toast';
import SplashScreen from './components/SplashScreen';
import WalkingDog from './components/WalkingDog';
import AndroidBackButton from './components/AndroidBackButton';
import { SafetyHost } from './components/safety/SafetySheet';
// Login / Register / Landing are needed immediately — keep static
import Login from './pages/Login';
import Register from './pages/Register';
import Landing from './pages/Landing';

// ── Lazy-loaded pages (split into separate chunks) ──────────────────────────
const Layout = lazy(() => import('./components/layout/Layout').then(m => ({ default: m.Layout })));
const AdminDashboard   = lazy(() => import('./pages/admin/Dashboard'));
const AdminWalks       = lazy(() => import('./pages/admin/Walks'));
const AdminCreateWalk  = lazy(() => import('./pages/admin/CreateWalk'));
const AdminMapView     = lazy(() => import('./pages/admin/MapView'));
const AdminWalkers     = lazy(() => import('./pages/admin/Walkers'));
const AdminOwners      = lazy(() => import('./pages/admin/Owners'));
const AdminPayments    = lazy(() => import('./pages/admin/Payments'));
const AdminShopManager = lazy(() => import('./pages/admin/ShopManager'));
const AdminPartners    = lazy(() => import('./pages/admin/Partners'));
const AdminAdoptions   = lazy(() => import('./pages/admin/Adoptions'));
const AdminReports     = lazy(() => import('./pages/admin/Reports'));
const AdminApplications = lazy(() => import('./pages/admin/Applications'));
const AdminTrails       = lazy(() => import('./pages/admin/Trails'));
const PlanCheckout      = lazy(() => import('./pages/owner/PlanCheckout'));
const VetServices       = lazy(() => import('./pages/vet/Services'));
const AdminHistory     = lazy(() => import('./pages/admin/History'));
const AdminAnalytics   = lazy(() => import('./pages/admin/Analytics'));
const AdminProfitMgmt  = lazy(() => import('./pages/admin/ProfitManagement'));

const WalkerNav        = lazy(() => import('./pages/walker/WalkerNav'));
const WalkerDashboard  = lazy(() => import('./pages/walker/Dashboard'));
const WalkerMyWalks    = lazy(() => import('./pages/walker/MyWalks'));
const WalkerEarnings   = lazy(() => import('./pages/walker/Earnings'));
const WalkerBadges     = lazy(() => import('./pages/walker/Badges'));
const WalkerWalkDetail = lazy(() => import('./pages/walker/WalkDetail'));
const WalkerHistory    = lazy(() => import('./pages/walker/WalkHistory'));
const WalkerSchedule   = lazy(() => import('./pages/walker/Schedule'));
const WalkerLiveWalk   = lazy(() => import('./pages/walker/LiveWalk'));
const WalkerProfile    = lazy(() => import('./pages/walker/Profile'));
const WalkerDogGuide   = lazy(() => import('./pages/walker/DogGuide'));
const WalkerSettings   = lazy(() => import('./pages/walker/Settings'));
const WalkerPrivacy    = lazy(() => import('./pages/walker/Privacy'));

const AdminProfile     = lazy(() => import('./pages/admin/Profile'));
const AdminDogs        = lazy(() => import('./pages/admin/Dogs'));

const OwnerDashboard   = lazy(() => import('./pages/owner/Dashboard'));
const OwnerRequestWalk = lazy(() => import('./pages/owner/RequestWalk'));
const OwnerHistory     = lazy(() => import('./pages/owner/History'));
const OwnerDogs        = lazy(() => import('./pages/owner/Dogs'));
const DogProfile       = lazy(() => import('./pages/owner/DogProfile'));
const OwnerServices    = lazy(() => import('./pages/owner/Services'));
const OwnerShop        = lazy(() => import('./pages/owner/Shop'));
const OwnerCart        = lazy(() => import('./pages/owner/Cart'));
const OwnerProfile     = lazy(() => import('./pages/owner/Profile'));
const VetBooking       = lazy(() => import('./pages/owner/VetBooking'));
const WalkTracker      = lazy(() => import('./pages/owner/WalkTracker'));
const TrackHub         = lazy(() => import('./pages/owner/TrackHub'));
const HomeGrooming     = lazy(() => import('./pages/owner/HomeGrooming'));
const WalkerMap        = lazy(() => import('./pages/owner/WalkerMap'));
const OwnerSchedule    = lazy(() => import('./pages/owner/Schedule'));
const FavouriteWalkers = lazy(() => import('./pages/owner/FavouriteWalkers'));
const PrivacySafety    = lazy(() => import('./pages/owner/PrivacySafety'));
const PaymentMethods   = lazy(() => import('./pages/owner/PaymentMethods'));
const SelfWalk         = lazy(() => import('./pages/owner/SelfWalk'));
const DogTraining      = lazy(() => import('./pages/owner/DogTraining'));
const AdoptPet         = lazy(() => import('./pages/owner/AdoptPet'));
const PlanDetail       = lazy(() => import('./pages/owner/PlanDetail'));
const PetHealth        = lazy(() => import('./pages/owner/PetHealth'));

const ShopOwnerDashboard     = lazy(() => import('./pages/shopowner/Dashboard'));
const ShopOwnerMyProducts    = lazy(() => import('./pages/shopowner/MyProducts'));
const ShopOwnerOrders        = lazy(() => import('./pages/shopowner/Orders'));
const ShopOwnerNotifications = lazy(() => import('./pages/shopowner/Notifications'));
const ShopOwnerProfile       = lazy(() => import('./pages/shopowner/Profile'));
const ShopOwnerAnalytics     = lazy(() => import('./pages/shopowner/Analytics'));
const ShopDeliveryNav        = lazy(() => import('./pages/shopowner/DeliveryNav'));

const VetDashboard          = lazy(() => import('./pages/vet/Dashboard'));
const VetAppointments       = lazy(() => import('./pages/vet/Appointments'));
const VetAppointmentDetail  = lazy(() => import('./pages/vet/AppointmentDetail'));
const VetSchedule           = lazy(() => import('./pages/vet/Schedule'));
const VetAnalytics          = lazy(() => import('./pages/vet/Analytics'));
const VetProfile            = lazy(() => import('./pages/vet/Profile'));

const NotificationsPage = lazy(() => import('./pages/Notifications'));
const ChatInbox         = lazy(() => import('./pages/ChatInbox'));
const Chat              = lazy(() => import('./pages/Chat'));
const DirectMessage     = lazy(() => import('./pages/DirectMessage'));
const Community         = lazy(() => import('./pages/Community'));
const PrivacyPolicy     = lazy(() => import('./pages/PrivacyPolicy'));
const SharedPetHealth   = lazy(() => import('./pages/SharedPetHealth'));
const DeleteAccountPage = lazy(() => import('./pages/DeleteAccount'));
const ForgotPassword    = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword     = lazy(() => import('./pages/ResetPassword'));
const AuthCallback      = lazy(() => import('./pages/AuthCallback'));

// ── Splash screen shown while Supabase connects ──────────────────────────────
function AppLoadingScreen() {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, overflow: 'hidden', background: 'white' }}>
      <style>{`
        @keyframes pf-logo-pop {
          0%   { opacity: 0; transform: scale(0.25) translateY(50px); }
          55%  { opacity: 1; transform: scale(1.1) translateY(-10px); }
          78%  { transform: scale(0.97) translateY(3px); }
          100% { transform: scale(1) translateY(0); opacity: 1; }
        }
        @keyframes pf-fade-up {
          from { opacity: 0; transform: translateY(18px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes pf-green-exit {
          0%,55%  { transform: translateY(0); }
          100%    { transform: translateY(-108%); }
        }
        .pf-logo-pop   { animation: pf-logo-pop 0.85s cubic-bezier(0.34,1.56,0.64,1) 0.3s both; }
        .pf-text       { animation: pf-fade-up 0.5s ease 1.05s both; }
        .pf-tag        { animation: pf-fade-up 0.5s ease 1.28s both; }
        .pf-green-exit { animation: pf-green-exit 1s cubic-bezier(0.76,0,0.24,1) 2.8s both; }
      `}</style>

      {/* White base — revealed when green lifts */}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <img src="/logo.png" alt="PawFleet" style={{ width: 80, height: 80, borderRadius: '22%' }}/>
        <p style={{ fontWeight: 800, fontSize: 38, color: '#1B4332', marginTop: 18, letterSpacing: '-0.025em' }}>PawFleet</p>
      </div>

      {/* Forest green overlay — springs logo, walks figure, then slides up */}
      <div className="pf-green-exit" style={{ position: 'absolute', inset: 0, background: '#1B4332', overflow: 'hidden', zIndex: 10 }}>
        {/* Decorative radial glows */}
        <div style={{ position: 'absolute', top: '-25%', right: '-15%', width: '65vw', height: '65vw', borderRadius: '50%', background: 'radial-gradient(circle, rgba(82,183,136,0.22) 0%, transparent 70%)' }}/>
        <div style={{ position: 'absolute', bottom: '-20%', left: '-20%', width: '55vw', height: '55vw', borderRadius: '50%', background: 'radial-gradient(circle, rgba(43,138,80,0.28) 0%, transparent 70%)' }}/>

        {/* Logo + name centred */}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <div className="pf-logo-pop">
            <img src="/logo.png" alt="PawFleet" style={{ width: 104, height: 104, borderRadius: '22%', boxShadow: '0 16px 56px rgba(0,0,0,0.35)' }}/>
          </div>
          <p className="pf-text" style={{ fontWeight: 800, fontSize: 44, color: 'white', marginTop: 22, letterSpacing: '-0.025em' }}>PawFleet</p>
          <p className="pf-tag" style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13, marginTop: 6, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Zambia</p>
        </div>

        {/* Person + dog walking in place — centered at the bottom */}
        <WalkingDog />
      </div>
    </div>
  );
}

// ── Page fallback while chunks load ─────────────────────────────────────────
function PageLoader() {
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: '#F4F9F6', zIndex: 40 }}>
      <style>{`
        @keyframes pf-nose-bounce {
          0%, 100% { transform: translateY(0); }
          45%      { transform: translateY(-10px); }
        }
        @keyframes pf-dot-pulse {
          0%, 80%, 100% { opacity: 0.2; transform: scale(0.7); }
          40%           { opacity: 1;   transform: scale(1); }
        }
        .pf-nose { animation: pf-nose-bounce 1.1s ease-in-out infinite; }
        .pf-pdot { animation: pf-dot-pulse 1.2s ease-in-out infinite; }
      `}</style>

      {/* Paw icon bouncing */}
      <div className="pf-nose mb-5">
        <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
          <circle cx="26" cy="26" r="26" fill="#1B4332"/>
          {/* paw pads */}
          <ellipse cx="26" cy="30" rx="8" ry="6.5" fill="white" opacity="0.95"/>
          <ellipse cx="15" cy="24" rx="4" ry="5" fill="white" opacity="0.85"/>
          <ellipse cx="37" cy="24" rx="4" ry="5" fill="white" opacity="0.85"/>
          <ellipse cx="19" cy="16" rx="3" ry="3.8" fill="white" opacity="0.75"/>
          <ellipse cx="33" cy="16" rx="3" ry="3.8" fill="white" opacity="0.75"/>
        </svg>
      </div>

      {/* "Sniffing…" text */}
      <p style={{ fontWeight: 700, fontSize: 15, color: '#1B4332', letterSpacing: '0.02em', marginBottom: 14 }}>
        Sniffing around…
      </p>

      {/* Animated dots */}
      <div style={{ display: 'flex', gap: 7 }}>
        {[0, 1, 2].map(i => (
          <div key={i} className="pf-pdot" style={{
            width: 8, height: 8, borderRadius: '50%',
            background: '#2B8A50',
            animationDelay: `${i * 0.2}s`,
          }} />
        ))}
      </div>
    </div>
  );
}

function ProtectedRoute({ children, role }: { children: React.ReactNode; role?: string | string[] }) {
  const { currentUser } = useApp();
  if (!currentUser) return <Navigate to="/login" replace />;
  if (role) {
    const roles = Array.isArray(role) ? role : [role];
    if (!roles.includes(currentUser.role)) return <Navigate to={ROLE_ROUTES[currentUser.role] || '/owner'} replace />;
  }
  return <>{children}</>;
}

const ROLE_ROUTES: Record<string, string> = {
  admin: '/admin', walker: '/walker', owner: '/owner', shopowner: '/shopowner', vet: '/vet',
};

function RoleRedirect() {
  const { currentUser } = useApp();
  if (!currentUser) return <Navigate to="/login" replace />;
  return <Navigate to={ROLE_ROUTES[currentUser.role] || '/owner'} replace />;
}

function AppContent() {
  const { loading } = useApp();
  const [minDone, setMinDone] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setMinDone(true), 2900);
    // Get the landing puppy ready behind the splash, so it's there on arrival.
    const ready = setTimeout(() => {
      if (!['/', '/landing'].includes(location.pathname)) return;
      const phone = innerWidth < 760;
      if (!phone) import('./components/landing/puppyScene').catch(() => {});
      for (const view of ['front', 'side', 'back', 'quarter', 'top']) new Image().src = phone ? `/landing/sprite-${view}.webp` : `/landing/${view}.webp`;
    }, 800);
    return () => { clearTimeout(t); clearTimeout(ready); };
  }, []);

  if (loading || !minDone) return <AppLoadingScreen />;

  return (
    <Suspense fallback={<PageLoader />}>
      <AppRoutes />
    </Suspense>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login"          element={<Login />} />
      <Route path="/register"       element={<Register />} />
      <Route path="/landing"        element={<Landing />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route path="/shared/pet-health/:token" element={<SharedPetHealth />} />
      <Route path="/delete-account" element={<DeleteAccountPage />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/auth/callback"  element={<AuthCallback />} />
      <Route path="/reset-password"  element={<ResetPassword />} />
      <Route path="/"               element={<RoleRedirect />} />

      {/* ── Admin ── */}
      <Route path="/admin" element={<ProtectedRoute role="admin"><Layout /></ProtectedRoute>}>
        <Route index              element={<AdminDashboard />} />
        <Route path="walks"       element={<AdminWalks />} />
        <Route path="create-walk" element={<AdminCreateWalk />} />
        <Route path="map"         element={<AdminMapView />} />
        <Route path="walkers"     element={<AdminWalkers />} />
        <Route path="owners"      element={<AdminOwners />} />
        <Route path="payments"    element={<AdminPayments />} />
        <Route path="shop"        element={<AdminShopManager />} />
        <Route path="partners"    element={<AdminPartners />} />
        <Route path="adoptions"   element={<AdminAdoptions />} />
        <Route path="reports"     element={<AdminReports />} />
        <Route path="applications" element={<AdminApplications />} />
        <Route path="groomers" element={<AdminApplications key="grooming" lock="grooming" title="Groomers" intro="Everyone who grooms on PawFleet: individuals, grooming businesses and walkers who also groom. Approve applications and see each groomer's answers." />} />
        <Route path="trainers" element={<AdminApplications key="training" lock="training" title="Trainers" intro="Dog trainers: their experience, methods and references. Only approved trainers get training requests." />} />
        <Route path="breeders" element={<AdminApplications key="breeder" lock="breeder" title="Breeders & shelters" intro="Breeders and shelters who can list dogs on Adopt a Pet. Check their kennel details, vet reference and photos before approving. Each dog they list is reviewed again in Adoptions." />} />
        <Route path="trails" element={<AdminTrails />} />
        <Route path="history"     element={<AdminHistory />} />
        <Route path="analytics"   element={<AdminAnalytics />} />
        <Route path="profit"      element={<AdminProfitMgmt />} />
        <Route path="dogs"        element={<AdminDogs />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile"       element={<AdminProfile />} />
        <Route path="chats"         element={<ChatInbox />} />
        <Route path="community"     element={<Community />} />
        <Route path="dashboard"   element={<Navigate to="/admin" replace />} />
      </Route>
      <Route path="/admin/dm/:userId" element={<ProtectedRoute role="admin"><DirectMessage /></ProtectedRoute>} />

      {/* ── Walker ── */}
      <Route path="/walker" element={<ProtectedRoute role="walker"><Layout /></ProtectedRoute>}>
        <Route index              element={<WalkerDashboard />} />
        <Route path="walks"       element={<WalkerMyWalks />} />
        <Route path="schedule"    element={<WalkerSchedule />} />
        <Route path="earnings"    element={<WalkerEarnings />} />
        <Route path="badges"      element={<WalkerBadges />} />
        <Route path="map"         element={<WalkerMap />} />
        <Route path="profile"     element={<WalkerProfile />} />
        <Route path="guide"       element={<WalkerDogGuide />} />
        <Route path="history"     element={<WalkerHistory />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="chats"       element={<ChatInbox />} />
        <Route path="community"   element={<Community />} />
        <Route path="shop"        element={<OwnerShop />} />
        <Route path="cart"        element={<OwnerCart />} />
        <Route path="settings"    element={<WalkerSettings />} />
        <Route path="privacy"     element={<WalkerPrivacy />} />
        <Route path="dashboard"   element={<Navigate to="/walker" replace />} />
        <Route path="my-walks"    element={<Navigate to="/walker/walks" replace />} />
      </Route>

      {/* Walker full-screen (outside Layout) */}
      <Route path="/walker/live/:walkId"  element={<ProtectedRoute role="walker"><WalkerLiveWalk /></ProtectedRoute>} />
      <Route path="/walker/chat/:walkId"  element={<ProtectedRoute role="walker"><Chat /></ProtectedRoute>} />
      <Route path="/walker/dm/:userId"   element={<ProtectedRoute role="walker"><DirectMessage /></ProtectedRoute>} />
      <Route path="/walker/walk/:walkId"  element={<ProtectedRoute role="walker"><WalkerWalkDetail /></ProtectedRoute>} />
      <Route path="/walker/nav/:walkId"   element={<ProtectedRoute role="walker"><WalkerNav /></ProtectedRoute>} />

      {/* ── Shop Owner ── */}
      <Route path="/shopowner" element={<ProtectedRoute role="shopowner"><Layout /></ProtectedRoute>}>
        <Route index                element={<ShopOwnerDashboard />} />
        <Route path="products"      element={<ShopOwnerMyProducts />} />
        <Route path="orders"        element={<ShopOwnerOrders />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="analytics"     element={<ShopOwnerAnalytics />} />
        <Route path="map"           element={<WalkerMap />} />
        <Route path="profile"       element={<ShopOwnerProfile />} />
        <Route path="community"     element={<Community />} />
        <Route path="chats"         element={<ChatInbox />} />
      </Route>
      <Route path="/shopowner/dm/:userId" element={<ProtectedRoute role="shopowner"><DirectMessage /></ProtectedRoute>} />
      <Route path="/shopowner/deliver/:orderId" element={<ProtectedRoute role="shopowner"><ShopDeliveryNav /></ProtectedRoute>} />

      {/* ── Owner ── */}
      <Route path="/owner" element={<ProtectedRoute role="owner"><Layout /></ProtectedRoute>}>
        <Route index              element={<OwnerDashboard />} />
        <Route path="request"     element={<OwnerRequestWalk />} />
        <Route path="schedule"    element={<OwnerSchedule />} />
        <Route path="history"     element={<OwnerHistory />} />
        <Route path="dogs"        element={<OwnerDogs />} />
        <Route path="dogs/:dogId" element={<DogProfile />} />
        <Route path="services"    element={<OwnerServices />} />
        <Route path="shop"        element={<OwnerShop />} />
        <Route path="cart"        element={<OwnerCart />} />
        <Route path="profile"     element={<OwnerProfile />} />
        <Route path="vet-booking" element={<VetBooking />} />
        <Route path="track"           element={<TrackHub />} />
        <Route path="track/:walkId"   element={<WalkTracker />} />
        <Route path="grooming"        element={<HomeGrooming />} />
        <Route path="walker-map"      element={<WalkerMap />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="chats"       element={<ChatInbox />} />
        <Route path="community"   element={<Community />} />
        <Route path="dashboard"   element={<Navigate to="/owner" replace />} />
        <Route path="request-walk" element={<Navigate to="/owner/request" replace />} />
        <Route path="favourites"  element={<FavouriteWalkers />} />
        <Route path="privacy"     element={<PrivacySafety />} />
        <Route path="profile/payment" element={<PaymentMethods />} />
        <Route path="my-walk"      element={<SelfWalk />} />
        <Route path="dog-training" element={<DogTraining />} />
        <Route path="adopt"        element={<AdoptPet />} />
        <Route path="marketplace"  element={<Navigate to="/owner/adopt" replace />} />
        <Route path="plans/:planId" element={<PlanDetail />} />
        <Route path="plans/:planId/checkout" element={<PlanCheckout />} />
        <Route path="pet-health"   element={<PetHealth />} />
      </Route>

      {/* Owner full-screen (outside Layout) */}
      <Route path="/owner/chat/:walkId" element={<ProtectedRoute role="owner"><Chat /></ProtectedRoute>} />
      <Route path="/owner/dm/:userId"   element={<ProtectedRoute role="owner"><DirectMessage /></ProtectedRoute>} />

      {/* ── Vet ── */}
      <Route path="/vet" element={<ProtectedRoute role="vet"><Layout /></ProtectedRoute>}>
        <Route index                          element={<VetDashboard />} />
        <Route path="appointments"            element={<VetAppointments />} />
        <Route path="appointments/:walkId"    element={<VetAppointmentDetail />} />
        <Route path="schedule"               element={<VetSchedule />} />
        <Route path="analytics"              element={<VetAnalytics />} />
        <Route path="map"                    element={<WalkerMap />} />
        <Route path="profile"                 element={<VetProfile />} />
        <Route path="notifications"           element={<NotificationsPage />} />
        <Route path="chats"                   element={<ChatInbox />} />
        <Route path="community"               element={<Community />} />
        <Route path="services"                element={<VetServices />} />
        <Route path="shop"                    element={<OwnerShop />} />
        <Route path="cart"                    element={<OwnerCart />} />
        <Route path="adopt"                   element={<AdoptPet />} />
      </Route>
      <Route path="/vet/dm/:userId" element={<ProtectedRoute role="vet"><DirectMessage /></ProtectedRoute>} />
      <Route path="/vet/chat/:walkId" element={<ProtectedRoute role="vet"><Chat /></ProtectedRoute>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  const [showSplash, setShowSplash] = useState(() => !localStorage.getItem('pawfleet_onboarded'));

  const handleSplashDone = () => {
    localStorage.setItem('pawfleet_onboarded', '1');
    setShowSplash(false);
  };

  return (
    <BrowserRouter>
      <AndroidBackButton />
      <AppProvider>
        <SafetyHost />
        <CartProvider>
          <ShopProvider>
            <ToastProvider>
              {showSplash && <SplashScreen onDone={handleSplashDone} />}
              <AppContent />
            </ToastProvider>
          </ShopProvider>
        </CartProvider>
      </AppProvider>
    </BrowserRouter>
  );
}

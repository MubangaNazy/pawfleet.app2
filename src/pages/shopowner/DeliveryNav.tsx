import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Phone, Truck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import TripNavigator, { type TripStop } from '../../components/map/TripNavigator';
import { geocodeAddress } from '../../lib/geocode';
import { LatLng, isValidCoord } from '../../lib/geo';
import type { TravelMode } from '../../lib/routing';

/**
 * Shop owner delivers an order: route from where they are to the customer, with distance, time and
 * arrival. Uses the customer's GPS point when they shared it at checkout, otherwise finds the typed address.
 */
export default function DeliveryNav() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const { data, currentUser, updateOrderStatus } = useApp();
  const order = data.notifications.find(n => n.id === orderId && n.type === 'shop_order');
  const address = order?.data?.address || '';
  const lat = Number(order?.data?.lat), lng = Number(order?.data?.lng);
  const [found, setFound] = useState<LatLng | null | undefined>(undefined);
  const [mode, setMode] = useState<TravelMode>(() => (localStorage.getItem('pf_trip_mode') as TravelMode) || 'car');

  const shared: LatLng | null = isValidCoord(lat, lng) ? [lat, lng] : null;
  useEffect(() => {
    if (shared || !address) { setFound(null); return; }
    let cancelled = false;
    geocodeAddress(address).then(p => { if (!cancelled) setFound(p); }).catch(() => { if (!cancelled) setFound(null); });
    return () => { cancelled = true; };
  }, [address, shared?.[0], shared?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const customer = shared ?? found ?? null;

  const me = data.users.find(u => u.id === currentUser?.id) ?? currentUser;
  const shopPos: LatLng | null = isValidCoord(me?.serviceLat, me?.serviceLng) ? [me!.serviceLat!, me!.serviceLng!] : null;

  const stops: TripStop[] = useMemo(() => {
    const s: TripStop[] = [];
    if (shopPos) s.push({ id: 'shop', label: 'Your shop', pos: shopPos, kind: 'shop' });
    s.push({ id: 'customer', label: `Deliver to ${order?.data?.buyerName || 'the customer'}`, detail: address || undefined, pos: customer, kind: 'pickup' });
    return s;
  }, [shopPos?.[0], shopPos?.[1], customer?.[0], customer?.[1], address, order?.data?.buyerName]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!order) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-ink-muted">Order not found.</p>
        <button type="button" onClick={() => navigate('/shopowner/orders')} className="text-primary font-semibold underline">Back to orders</button>
      </div>
    );
  }
  const phone = order.data?.phone;
  const delivered = order.data?.deliveryStatus === 'delivered';

  return (
    <TripNavigator
      title="Delivering an order"
      subtitle={address || 'Customer'}
      stops={stops}
      current={stops.length - 1}
      mode={mode}
      onModeChange={m => { setMode(m); localStorage.setItem('pf_trip_mode', m); }}
      sessionKey={`order-${order.id}`}
      banner={() => (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2 mb-2">
          <p className="text-xs font-semibold text-amber-900 truncate">📦 {order.data?.itemSummary}</p>
          {order.data?.payOnDelivery === 'true' && <p className="text-[11px] font-bold text-amber-800">💵 Collect K{order.data?.earned} on delivery</p>}
          {!shared && found === null && address && <p className="text-[11px] text-amber-800 mt-0.5">We couldn't find this address on the map. Call the customer for directions.</p>}
          {!shared && found && <p className="text-[10px] text-amber-700 mt-0.5">Pin found from the typed address, so it may be approximate.</p>}
        </div>
      )}
      footer={
        <div className="flex items-center gap-2">
          {phone && (
            <a href={`tel:${phone}`} aria-label="Call customer" className="w-12 h-12 rounded-2xl flex items-center justify-center bg-[#EBF5EF] shrink-0">
              <Phone className="w-5 h-5" style={{ color: '#2B8A50' }} />
            </a>
          )}
          <button type="button" disabled={delivered}
            onClick={() => { updateOrderStatus(order.id, 'delivered'); navigate('/shopowner/orders'); }}
            className="flex-1 h-12 rounded-2xl flex items-center justify-center gap-2 text-sm font-extrabold text-white disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg,#0D9488,#0F766E)' }}>
            <Truck className="w-4 h-4" /> {delivered ? 'Delivered' : 'Mark delivered'}
          </button>
        </div>
      }
    />
  );
}

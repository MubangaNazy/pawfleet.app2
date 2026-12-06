import { useEffect, useState } from 'react';
import { AlertTriangle, MapPin, Megaphone, Share2, X, Loader2, Check, MessageCircle } from 'lucide-react';
import type { Dog, User } from '../../types';
import { useApp } from '../../context/AppContext';
import { haversineKm, type LatLng } from '../../lib/geo';
import { reverseGeocode } from '../../lib/geocode';
import { isWalker } from '../../lib/providers';

export interface LastSeen { pos: LatLng; at: string; place: string }

const MAX_ALERTS = 30;   // nearest walkers only
const RADIUS_KM = 15;

/**
 * Lost mode (owner's choices): mark where the dog was last seen, alert nearby PawFleet walkers,
 * and make a shareable poster.
 */
export default function LostModeSheet({ dogs, pos, lastSeen, onMark, onClose }: {
  dogs: Dog[];
  pos: LatLng | null;
  lastSeen: LastSeen | null;
  onMark: (s: LastSeen) => void;
  onClose: () => void;
}) {
  const { data, currentUser, sendNotification } = useApp();
  const [marking, setMarking] = useState(false);
  const [alerted, setAlerted] = useState<number | null>(null);
  const [alerting, setAlerting] = useState(false);
  const [poster, setPoster] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState('');
  const names = dogs.map(d => d.name).join(' & ') || 'My dog';

  // Mark last seen right away when lost mode opens, if nothing is marked yet.
  useEffect(() => { if (!lastSeen && pos) mark(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function mark() {
    if (!pos) { setNote('Waiting for GPS. Try again in a moment.'); return; }
    setMarking(true);
    const place = await reverseGeocode(pos[0], pos[1]).catch(() => '');
    onMark({ pos, at: new Date().toISOString(), place: place || `${pos[0].toFixed(5)}, ${pos[1].toFixed(5)}` });
    setMarking(false);
  }

  const alertWalkers = () => {
    const seen = lastSeen ?? (pos ? { pos, at: new Date().toISOString(), place: '' } : null);
    if (!seen || !currentUser) { setNote('Mark the last-seen spot first.'); return; }
    setAlerting(true);
    const where = (u: User): LatLng | null => u.onlineLat != null && u.onlineLng != null ? [u.onlineLat, u.onlineLng]
      : u.serviceLat != null && u.serviceLng != null ? [u.serviceLat, u.serviceLng] : null;
    const near = data.users
      .filter(u => u.id !== currentUser.id && u.role === 'walker' && isWalker(u))
      .map(u => ({ u, p: where(u) }))
      .map(x => ({ ...x, km: x.p ? haversineKm(seen.pos, x.p) : null }))
      .filter(x => x.km == null || x.km <= RADIUS_KM)
      .sort((a, b) => (a.km ?? 99) - (b.km ?? 99))
      .slice(0, MAX_ALERTS);
    const dog = dogs[0];
    const desc = dog ? [dog.breed, dog.sex === 'female' ? 'female' : dog.sex === 'male' ? 'male' : null].filter(Boolean).join(', ') : '';
    near.forEach(({ u }) => sendNotification(u.id, 'lost_dog', `🚨 Lost dog nearby: ${names}`,
      `${names}${desc ? ` (${desc})` : ''} was last seen ${seen.place ? `near ${seen.place}` : 'close to you'} at ${new Date(seen.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. If you see ${dogs.length > 1 ? 'them' : 'it'}, call ${currentUser.phone || currentUser.name}.`,
      { lat: String(seen.pos[0]), lng: String(seen.pos[1]), ownerPhone: currentUser.phone || '', dogId: dog?.id ?? '' }));
    setAlerted(near.length);
    setAlerting(false);
  };

  const makePoster = async () => {
    setMaking(true);
    try { setPoster(await drawPoster(dogs, lastSeen, currentUser)); }
    catch { setNote('Could not make the poster. Try again.'); }
    setMaking(false);
  };

  const sharePoster = async () => {
    if (!poster) return;
    const blob = await (await fetch(poster)).blob();
    const file = new File([blob], `lost-${names.replace(/\W+/g, '-').toLowerCase()}.png`, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: `Lost dog: ${names}`, text: posterText(dogs, lastSeen, currentUser) }).catch(() => {});
    } else {
      const a = document.createElement('a'); a.href = poster; a.download = file.name; a.click();
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-end justify-center" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-t-[28px] max-h-[90dvh] overflow-y-auto" onClick={e => e.stopPropagation()}
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="px-5 pt-5 pb-3 flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 flex items-center justify-center shrink-0"><AlertTriangle className="w-6 h-6 text-red-600" /></div>
          <div className="flex-1">
            <p className="text-lg font-extrabold text-ink">Lost mode</p>
            <p className="text-xs text-ink-muted">Stay calm. Call {names}’s name and stay near the last-seen spot.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full hover:bg-surface-hover flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-5 space-y-3">
          {/* 1. Last seen */}
          <div className="rounded-2xl border-2 border-red-100 p-4">
            <div className="flex items-center gap-2"><MapPin className="w-4 h-4 text-red-600" /><p className="text-sm font-extrabold text-ink">Last seen</p></div>
            {lastSeen ? (
              <p className="text-xs text-ink-secondary mt-1">{lastSeen.place} · {new Date(lastSeen.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Shown as a red pin on the map.</p>
            ) : <p className="text-xs text-ink-muted mt-1">Marks your current spot on the map.</p>}
            <button type="button" onClick={mark} disabled={marking}
              className="mt-3 h-10 px-4 rounded-xl text-xs font-bold text-white bg-red-600 flex items-center gap-1.5 disabled:opacity-60">
              {marking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />} {lastSeen ? 'Update to where I am now' : 'Mark last seen here'}
            </button>
          </div>

          {/* 2. Alert walkers */}
          <div className="rounded-2xl border-2 border-amber-100 p-4">
            <div className="flex items-center gap-2"><Megaphone className="w-4 h-4 text-amber-600" /><p className="text-sm font-extrabold text-ink">Alert nearby walkers</p></div>
            <p className="text-xs text-ink-muted mt-1">PawFleet walkers within {RADIUS_KM} km get a phone alert with the last-seen spot and your number.</p>
            {alerted != null ? (
              <p className="mt-3 text-xs font-bold text-green-700 flex items-center gap-1.5"><Check className="w-4 h-4" /> {alerted > 0 ? `${alerted} walker${alerted === 1 ? '' : 's'} alerted` : 'No walkers nearby right now'}</p>
            ) : (
              <button type="button" onClick={alertWalkers} disabled={alerting}
                className="mt-3 h-10 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-60" style={{ background: '#D97706' }}>
                {alerting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Megaphone className="w-3.5 h-3.5" />} Send alert
              </button>
            )}
          </div>

          {/* 3. Poster */}
          <div className="rounded-2xl border-2 border-[#CFE7D9] p-4">
            <div className="flex items-center gap-2"><Share2 className="w-4 h-4 text-[#2B8A50]" /><p className="text-sm font-extrabold text-ink">Shareable poster</p></div>
            <p className="text-xs text-ink-muted mt-1">A “Lost dog” poster with {names}’s photo, where they were last seen and your number. Share it on WhatsApp and Facebook groups.</p>
            {poster && <img src={poster} alt="Lost dog poster" className="mt-3 w-full rounded-xl border border-surface-border" />}
            <div className="flex flex-wrap gap-2 mt-3">
              {!poster ? (
                <button type="button" onClick={makePoster} disabled={making}
                  className="h-10 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 disabled:opacity-60" style={{ background: '#1B4332' }}>
                  {making ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />} Make poster
                </button>
              ) : (
                <button type="button" onClick={sharePoster} className="h-10 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-1.5" style={{ background: '#1B4332' }}>
                  <Share2 className="w-3.5 h-3.5" /> Share poster
                </button>
              )}
              <a href={`https://wa.me/?text=${encodeURIComponent(posterText(dogs, lastSeen, currentUser))}`} target="_blank" rel="noopener noreferrer"
                className="h-10 px-4 rounded-xl text-xs font-bold text-white flex items-center gap-1.5" style={{ background: '#25D366' }}>
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp text
              </a>
            </div>
          </div>
          {note && <p className="text-xs text-amber-700">{note}</p>}
        </div>
      </div>
    </div>
  );
}

function posterText(dogs: Dog[], seen: LastSeen | null, owner: User | null) {
  const names = dogs.map(d => d.name).join(' & ') || 'My dog';
  const d = dogs[0];
  const desc = d ? [d.breed, d.sex === 'female' ? 'female' : d.sex === 'male' ? 'male' : null].filter(Boolean).join(', ') : '';
  return `🚨 LOST DOG: ${names}${desc ? ` (${desc})` : ''}\n` +
    (seen ? `Last seen ${seen.place ? `near ${seen.place}` : ''} at ${new Date(seen.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}\n` : '') +
    (seen ? `Map: https://maps.google.com/?q=${seen.pos[0].toFixed(5)},${seen.pos[1].toFixed(5)}\n` : '') +
    `Please call ${owner?.phone || owner?.name || 'the owner'} if you see ${dogs.length > 1 ? 'them' : 'this dog'}. 🐾 Shared from PawFleet`;
}

const loadImg = (src: string) => new Promise<HTMLImageElement | null>(res => {
  const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
});

/** 1080x1350 poster drawn on a canvas, returned as a PNG data URL. */
async function drawPoster(dogs: Dog[], seen: LastSeen | null, owner: User | null): Promise<string> {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#DC2626'; g.fillRect(0, 0, W, 200);
  g.fillStyle = '#FFFFFF'; g.textAlign = 'center';
  g.font = '900 120px Inter, Arial, sans-serif'; g.fillText('LOST DOG', W / 2, 145);

  const d = dogs[0];
  const photo = d?.imageUrl ? await loadImg(d.imageUrl) : null;
  const fallback = photo ? null : await loadImg('/landing/front.webp');
  const pic = photo ?? fallback;
  const box = { x: 90, y: 250, w: 900, h: 640 };
  g.save();
  g.beginPath(); (g as CanvasRenderingContext2D & { roundRect: (...a: number[]) => void }).roundRect(box.x, box.y, box.w, box.h, 40); g.clip();
  g.fillStyle = '#EBF5EF'; g.fillRect(box.x, box.y, box.w, box.h);
  if (pic) {
    const s = Math.max(box.w / pic.width, box.h / pic.height) * (photo ? 1 : 0.8);
    const w = pic.width * s, h = pic.height * s;
    g.drawImage(pic, box.x + (box.w - w) / 2, box.y + (box.h - h) / (photo ? 2 : 1), w, h);
  }
  g.restore();

  const names = dogs.map(x => x.name).join(' & ') || 'My dog';
  g.fillStyle = '#1B4332'; g.font = '900 96px Inter, Arial, sans-serif';
  g.fillText(names.length > 16 ? names.slice(0, 16) + '…' : names, W / 2, 1000);
  const desc = d ? [d.breed, d.sex === 'female' ? 'Female' : d.sex === 'male' ? 'Male' : null].filter(Boolean).join(' · ') : '';
  g.fillStyle = '#4B5563'; g.font = '600 44px Inter, Arial, sans-serif';
  if (desc) g.fillText(desc, W / 2, 1065);
  if (seen) {
    const when = new Date(seen.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const place = seen.place.length > 42 ? seen.place.slice(0, 42) + '…' : seen.place;
    g.fillStyle = '#111827'; g.font = '700 40px Inter, Arial, sans-serif';
    g.fillText(`Last seen: ${place}`, W / 2, 1135);
    g.fillStyle = '#6B7280'; g.font = '500 36px Inter, Arial, sans-serif';
    g.fillText(when, W / 2, 1185);
  }
  g.fillStyle = '#1B4332'; g.fillRect(0, 1225, W, 125);
  g.fillStyle = '#FFFFFF'; g.font = '800 54px Inter, Arial, sans-serif';
  g.fillText(`Call ${owner?.phone || owner?.name || 'the owner'}`, W / 2, 1290);
  g.font = '600 28px Inter, Arial, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillText('PawFleet · pawfleetapp.com', W / 2, 1332);
  try { return c.toDataURL('image/png'); }
  catch {
    // The photo's server didn't allow drawing it into a picture: make the poster without it.
    if (photo && d) return drawPoster([{ ...d, imageUrl: '' }, ...dogs.slice(1)], seen, owner);
    throw new Error('poster');
  }
}

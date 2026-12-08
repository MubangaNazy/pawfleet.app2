import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Car, Check, Crosshair, Footprints } from 'lucide-react';
import { format } from 'date-fns';
import LiveRouteMap, { type MapLine, type MapMarker, type MarkerKind } from './LiveRouteMap';
import GuidanceBanner from './GuidanceBanner';
import { useTurnByTurn } from '../../hooks/useTurnByTurn';
import { locationSupported, watchLocation } from '../../lib/nativeLocation';
import { LatLng, LUSAKA, formatKm, haversineKm } from '../../lib/geo';
import { getRoute, type PlannedRoute, type TravelMode } from '../../lib/routing';
import { getVoicePref, setVoicePref, primeVoice, voiceSupported } from '../../lib/voice';

export interface TripStop {
  id: string;
  /** Short name for the stop list, e.g. "Pick up Max". */
  label: string;
  /** Under the label, e.g. the address. */
  detail?: string;
  pos: LatLng | null;
  kind: MarkerKind;
  /** Optional "be there by" time, compared with the estimated arrival. */
  dueAt?: Date | null;
}

export interface LegEstimate { stopId: string; km: number | null; min: number | null; arriveAt: Date | null }

/**
 * Multi-stop navigation (vet trip: pickup → clinic → home; shop delivery: → customer).
 * Routes from your GPS to the current stop with turn-by-turn, previews the later legs as dashed lines,
 * and shows distance, time and arrival for every remaining stop.
 */
export default function TripNavigator({
  title, subtitle, stops, current, mode, onModeChange, sessionKey, onPos, onRoute, footer, banner,
}: {
  title: string;
  subtitle?: string;
  stops: TripStop[];
  /** Index of the stop you are heading to now. Stops before it are done. */
  current: number;
  mode: TravelMode;
  onModeChange: (m: TravelMode) => void;
  sessionKey: string;
  onPos?: (p: LatLng) => void;
  /** The route to the current stop, whenever it changes (e.g. to share it with the owner). */
  onRoute?: (r: PlannedRoute) => void;
  footer: ReactNode;
  /** Extra line above the stop list (appointment time, warnings). */
  banner?: (legs: LegEstimate[], arrived: boolean) => ReactNode;
}) {
  const navigate = useNavigate();
  const [myPos, setMyPos] = useState<LatLng | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const [route, setRoute] = useState<PlannedRoute | null>(null);
  const [later, setLater] = useState<Record<string, PlannedRoute>>({});
  const [fitTick, setFitTick] = useState(0);
  const [voiceOn, setVoiceOn] = useState(getVoicePref);
  const onPosRef = useRef(onPos); onPosRef.current = onPos;
  const onRouteRef = useRef(onRoute); onRouteRef.current = onRoute;
  const routedTo = useRef<{ key: string; target: LatLng } | null>(null);

  const target = stops[current]?.pos ?? null;

  useEffect(() => {
    if (!locationSupported()) { setGpsError(true); return; }
    return watchLocation(
      p => { const pos: LatLng = [p.coords.latitude, p.coords.longitude]; setMyPos(pos); setGpsError(false); onPosRef.current?.(pos); },
      () => setGpsError(true),
    );
  }, []);

  // Route to the current stop: once per stop and mode, again only if the stop itself moves (owner sharing live).
  useEffect(() => {
    if (!myPos || !target) return;
    const key = `${current}|${mode}`;
    const prev = routedTo.current;
    if (prev && prev.key === key && haversineKm(prev.target, target) < 0.08) return;
    routedTo.current = { key, target };
    setRoute(null);
    getRoute(myPos, target, mode).then(r => { setRoute(r); onRouteRef.current?.(r); });
  }, [myPos, target?.[0], target?.[1], current, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // The legs after the current stop, for the preview lines and the totals.
  useEffect(() => {
    let cancelled = false;
    setLater({});
    for (let i = current; i < stops.length - 1; i++) {
      const a = stops[i].pos, b = stops[i + 1].pos;
      if (!a || !b) continue;
      const id = stops[i + 1].id;
      getRoute(a, b, mode).then(r => { if (!cancelled) setLater(prev => ({ ...prev, [id]: r })); });
    }
    return () => { cancelled = true; };
  }, [current, mode, stops.map(s => s.pos?.join(',')).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const tbt = useTurnByTurn({
    route, pos: myPos, enabled: !!route && !!myPos, voice: voiceOn && voiceSupported(),
    mode: 'destination', sessionKey: `${sessionKey}|${current}|${mode}`,
    startText: stops[current] ? `Heading to ${stops[current].label}.` : undefined,
    onRoute: r => { setRoute(r); onRouteRef.current?.(r); },
  });

  const straightKm = myPos && target ? haversineKm(myPos, target) : null;
  const arrived = straightKm != null && straightKm < 0.08;

  // Distance, minutes and arrival clock time for each remaining stop.
  const legs: LegEstimate[] = useMemo(() => {
    const out: LegEstimate[] = [];
    let t = Date.now();
    stops.forEach((s, i) => {
      if (i < current) { out.push({ stopId: s.id, km: null, min: null, arriveAt: null }); return; }
      let km: number | null = null, min: number | null = null;
      if (i === current) {
        if (route) { km = tbt.remainingKm || route.distanceKm; min = tbt.remainingMin || route.durationMin; }
        else if (straightKm != null) { km = straightKm; min = Math.round((straightKm / (mode === 'car' ? 30 : 5)) * 60); }
      } else if (later[s.id]) { km = later[s.id].distanceKm; min = later[s.id].durationMin; }
      if (min != null) t += min * 60000;
      out.push({ stopId: s.id, km, min, arriveAt: min != null ? new Date(t) : null });
    });
    return out;
  }, [stops, current, route, tbt.remainingKm, tbt.remainingMin, later, straightKm, mode]);

  const remaining = legs.slice(current);
  const totalKm = remaining.reduce((s, l) => s + (l.km ?? 0), 0);
  const totalMin = remaining.reduce((s, l) => s + (l.min ?? 0), 0);

  const markers: MapMarker[] = useMemo(() => {
    const m: MapMarker[] = [];
    stops.forEach((s, i) => { if (s.pos) m.push({ id: s.id, lat: s.pos[0], lng: s.pos[1], kind: s.kind, title: s.label, selected: i === current }); });
    if (myPos) m.push({ id: 'me', lat: myPos[0], lng: myPos[1], kind: 'me', title: 'You' });
    return m;
  }, [stops, current, myPos]);

  const lines: MapLine[] = useMemo(() => {
    const l: MapLine[] = [];
    stops.slice(current + 1).forEach(s => {
      const r = later[s.id];
      if (r && r.points.length > 1) l.push({ id: `later-${s.id}`, points: r.points, color: '#0F766E', width: 4, dashed: true, opacity: 0.6 });
    });
    if (route && route.points.length > 1) l.push({ id: 'route', points: route.points, color: '#2B8A50', width: 6 });
    return l;
  }, [route, later, stops, current]);

  return (
    <div className="flex flex-col h-[100dvh] bg-white overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-3 bg-white shrink-0 z-[1001] border-b border-black/5"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
        <button type="button" onClick={() => navigate(-1)} aria-label="Back"
          className="w-10 h-10 flex items-center justify-center rounded-2xl active:scale-95 bg-[#F3F4F6]">
          <ArrowLeft className="w-5 h-5 text-ink" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] text-ink-muted font-bold uppercase tracking-wider truncate">{title}</p>
          <p className="text-sm font-bold text-ink truncate">{subtitle ?? stops[current]?.label}</p>
        </div>
        <div className="flex rounded-xl bg-[#F3F4F6] p-0.5 shrink-0" role="group" aria-label="Travel mode">
          {([['walk', Footprints, 'On foot'], ['car', Car, 'By car']] as const).map(([m, Icon, label]) => (
            <button key={m} type="button" aria-label={label} aria-pressed={mode === m} onClick={() => onModeChange(m)}
              className={`w-9 h-8 rounded-lg flex items-center justify-center ${mode === m ? 'bg-white shadow text-[#1B4332]' : 'text-ink-muted'}`}>
              <Icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 relative overflow-hidden" style={{ minHeight: 0 }}>
        <LiveRouteMap markers={markers} lines={lines} center={target ?? myPos ?? LUSAKA} zoom={14}
          fitKey={`${myPos ? 'me' : ''}|${current}|${fitTick}`} bottomPadding={40} />
        <button type="button" onClick={() => setFitTick(t => t + 1)} aria-label="Fit route"
          className="absolute bottom-3 right-3 z-[1000] w-10 h-10 rounded-2xl bg-white shadow-lg flex items-center justify-center active:scale-95">
          <Crosshair className="w-5 h-5 text-ink" />
        </button>
        {route && (
          <GuidanceBanner className="absolute top-3 left-3 right-3 z-[1001]" tbt={tbt} voiceOn={voiceOn} voiceAvailable={voiceSupported()}
            onToggleVoice={() => { const n = !voiceOn; setVoiceOn(n); setVoicePref(n); if (n) primeVoice('Voice directions on'); }}
            endLabel={stops[current]?.label ?? 'the stop'} />
        )}
        {!target && stops[current] && (
          <div className="absolute inset-x-4 top-3 z-[1000] bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
            <p className="text-xs text-amber-800 font-medium">We couldn't place "{stops[current].detail || stops[current].label}" on the map. Call for directions.</p>
          </div>
        )}
        {gpsError && (
          <div className="absolute inset-x-4 top-16 z-[1000] bg-amber-50 border border-amber-200 rounded-2xl px-4 py-2.5">
            <p className="text-xs text-amber-700 font-medium">⚠️ Turn on GPS to see your position and route.</p>
          </div>
        )}
      </div>

      <div className="bg-white border-t border-surface-border px-4 pt-3 shrink-0 max-h-[50dvh] overflow-y-auto" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        {banner?.(legs, arrived)}
        {/* Stops with distance, time and arrival */}
        <ol className="space-y-1.5 mb-3">
          {stops.map((s, i) => {
            const leg = legs[i];
            const done = i < current;
            const now = i === current;
            const late = s.dueAt && leg?.arriveAt ? Math.round((leg.arriveAt.getTime() - s.dueAt.getTime()) / 60000) : null;
            return (
              <li key={s.id} className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 ${now ? 'bg-[#EBF5EF]' : ''}`}>
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 ${done ? 'bg-[#2B8A50] text-white' : now ? 'bg-[#1B4332] text-white' : 'bg-[#F3F4F6] text-ink-muted'}`}>
                  {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-bold truncate ${done ? 'text-ink-muted line-through' : 'text-ink'}`}>{s.label}</p>
                  {s.detail && !done && <p className="text-[10px] text-ink-muted truncate">{s.detail}</p>}
                </div>
                {!done && (
                  <div className="text-right shrink-0">
                    <p className="text-xs font-extrabold text-[#1B4332]">{leg?.km != null ? formatKm(leg.km) : '—'}{leg?.min != null ? ` · ${leg.min} min` : ''}</p>
                    {leg?.arriveAt && (
                      <p className={`text-[10px] font-semibold ${late != null && late > 0 ? 'text-red-600' : 'text-ink-muted'}`}>
                        Arrive {format(leg.arriveAt, 'HH:mm')}{late != null ? (late > 0 ? ` · ${late} min late` : ' · on time') : ''}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {remaining.length > 1 && totalMin > 0 && (
          <p className="text-[11px] text-ink-muted mb-3">Whole trip from here: <b className="text-ink">{formatKm(totalKm)}</b> · about <b className="text-ink">{totalMin} min</b> {mode === 'car' ? 'by car' : 'on foot'} (plus waiting time)</p>
        )}
        {footer}
      </div>
    </div>
  );
}

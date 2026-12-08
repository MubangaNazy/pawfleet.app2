import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import type { Walk } from '../types';

// Completed bookings and average rating per walker / groomer / vet. Owners can only read their own bookings,
// so the totals come from the database function pf_provider_ratings (20261209_per_person_access.sql).
// Until it exists, they are worked out from the bookings this phone can see.

export interface ProviderRating { completed: number; rated: number; avg: number | null }
type Table = Record<string, ProviderRating>;

let cache: { at: number; table: Table } | null = null;
let inflight: Promise<Table | null> | null = null;

async function load(): Promise<Table | null> {
  if (cache && Date.now() - cache.at < 5 * 60000) return cache.table;
  inflight ??= (async () => {
    const { data, error } = await supabase.rpc('pf_provider_ratings');
    inflight = null;
    if (error || !Array.isArray(data)) return null;
    const table: Table = {};
    data.forEach((r: any) => {
      table[r.provider_id] = { completed: Number(r.completed) || 0, rated: Number(r.rated) || 0, avg: r.avg_rating != null ? Number(r.avg_rating) : null };
    });
    cache = { at: Date.now(), table };
    return table;
  })();
  return inflight;
}

function fromWalks(walks: Walk[], id: string): ProviderRating {
  const done = walks.filter(w => w.walkerId === id && w.status === 'completed');
  const rated = done.filter(w => w.rating != null);
  return {
    completed: done.length, rated: rated.length,
    avg: rated.length ? Math.round((rated.reduce((s, w) => s + (w.rating ?? 0), 0) / rated.length) * 10) / 10 : null,
  };
}

/** `ratingOf(id)` for any provider. */
export function useProviderRatings(walks: Walk[]) {
  const [table, setTable] = useState<Table | null>(cache?.table ?? null);
  useEffect(() => { let on = true; load().then(t => { if (on && t) setTable(t); }); return () => { on = false; }; }, []);
  return (id: string): ProviderRating => table ? (table[id] ?? { completed: 0, rated: 0, avg: null }) : fromWalks(walks, id);
}

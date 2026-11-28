import type { Dog, Walk } from '../types';

// One walk can take up to 3 dogs from the same home. The walk's dog_id is the first dog (so tracking,
// chat, ratings and payments work unchanged); every dog's id is listed in the notes as DOGS:id1,id2|.

export const MAX_DOGS_PER_WALK = 3;
/** Each extra dog adds this share of the walk price (0.5 = +50% per extra dog). */
export const EXTRA_DOG_RATE = 0.5;

export function multiDogPrice(walkPrice: number, dogCount: number, groomPrice = 0, withGrooming = false): number {
  const n = Math.max(1, dogCount);
  const walk = walkPrice * (1 + EXTRA_DOG_RATE * (n - 1));
  return Math.round(walk + (withGrooming ? groomPrice * n : 0));
}

export const dogsTag = (ids: string[]) => (ids.length > 1 ? `DOGS:${ids.join(',')}|` : '');

/** Every dog on this walk, main dog first. */
export function walkDogIds(walk: Pick<Walk, 'dogId' | 'notes'>): string[] {
  const m = (walk.notes ?? '').match(/DOGS:([^|\n]+)/);
  const ids = m ? m[1].split(',').map(s => s.trim()).filter(Boolean) : [];
  return [...new Set([walk.dogId, ...ids].filter(Boolean))] as string[];
}

/** "Max", "Max & Bella", "Max, Bella & Rex". */
export function walkDogNames(walk: Pick<Walk, 'dogId' | 'notes'>, dogs: Dog[], fallback = 'the dog'): string {
  const names = walkDogIds(walk).map(id => dogs.find(d => d.id === id)?.name).filter(Boolean) as string[];
  if (names.length === 0) return fallback;
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

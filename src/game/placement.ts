import type { Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { FLOOR, MUD, tileCentre, type Arena } from './arena';

/** What the shared ground is made of, and where things may stand on it: helpers for placing objects in an arena. */

export const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** The eight tiles around a tile, in order: each is next to the one before it. */
export const RING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/**
 * Whether something solid can stand on this tile without cutting any route: the shared ground around it must be one unbroken
 * arc, so that whatever drove past it can still drive round it.
 */
export function canPlug(a: Arena, ground: Uint8Array, c: number, r: number): boolean {
  const free = (k: number) => ground[(r + RING[k]![1]) * a.cols + c + RING[k]![0]];
  let runs = 0;
  let count = 0;
  for (let k = 0; k < RING.length; k++) {
    if (!free(k)) continue;
    count++;
    if (!free((k + RING.length - 1) % RING.length)) runs++;
  }
  return count === RING.length || runs === 1;
}

/** Open tile centres in the shared part of the arena; `roomy` ones have open shared ground two tiles all around. */
export function openSpots(a: Arena, ground: Uint8Array, roomy: boolean): Vec2[] {
  const out: Vec2[] = [];
  const open = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return false;
    const i = r * a.cols + c;
    const t = a.grid[i]!;
    // All of it must be shared ground: next to a fence, a bumper could plug the gap that leads to a pocket.
    return (t === FLOOR || t === MUD) && (!roomy || ground[i] === 1);
  };
  for (let r = 1; r < a.rows - 1; r++) {
    for (let c = 1; c < a.cols - 1; c++) {
      const i = r * a.cols + c;
      if (!ground[i] || (roomy && !open(c, r))) continue;
      if (roomy) {
        let ok = true;
        for (let dr = -2; dr <= 2 && ok; dr++) for (let dc = -2; dc <= 2 && ok; dc++) if (!open(c + dc, r + dr)) ok = false;
        if (!ok) continue;
      }
      out.push(tileCentre(a, i));
    }
  }
  return out;
}

/** Picks a spot at least `apart` from everything already placed (and adds it to them). */
export function pick<T extends Vec2>(rng: Rng, spots: readonly T[], taken: Vec2[], apart: number): T | null {
  const free = spots.filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) >= apart));
  if (!free.length) return null;
  const s = rng.pick(free);
  taken.push(s);
  return s;
}

/**
 * Like `pick`, but the best of a few random tries: the one farthest from everything already placed, so that a handful of
 * objects end up spread over the arena instead of in a bunch.
 */
export function spread<T extends Vec2>(rng: Rng, spots: readonly T[], taken: Vec2[], apart: number): T | null {
  if (!spots.length) return null;
  let best: T | null = null;
  let bestD = -1;
  for (let k = 0; k < 24; k++) {
    const s = rng.pick(spots);
    let d = Infinity;
    for (const t of taken) d = Math.min(d, Math.hypot(t.x - s.x, t.y - s.y));
    if (d >= apart && d > bestD) {
      best = s;
      bestD = d;
    }
  }
  if (!best) return pick(rng, spots, taken, apart);
  taken.push(best);
  return best;
}

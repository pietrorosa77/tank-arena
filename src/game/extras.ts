import { clamp, type Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { FLOOR, TILE, type Arena } from './arena';
import { canPlug, openSpots, spread } from './placement';

/**
 * Things lying about in the open arena: teleporter pads (a pair is two ends of one gateway, a recall pad sends whoever uses it
 * home) and fuel tanks, which blow up when they are shot and hurt whoever is near.
 */

/** How big a pad is on the ground, and how near its middle a tank must be for it to work. */
export const PAD_R = 26;
export const PAD_TRIGGER = 22;
/** Seconds a tank must stay on a recall pad before it is sent home, and the wait before the same tank may use one again. */
export const RECALL_TIME = 1.2;
export const RECALL_COOLDOWN = 20;
/** The colours of the teleporter pairs, and of the recall pads. */
export const PAD_COLORS = ['#38e1ff', '#ff5fd2', '#8dff5a', '#ffb23d'] as const;
export const RECALL_COLOR = '#f2f5ff';

export type PadKind = 'link' | 'home';

export interface Pad {
  id: number;
  kind: PadKind;
  x: number;
  y: number;
  /** For a link: the index (in the match's pads) of its other end. -1 for a recall pad. */
  twin: number;
  color: string;
  /** 1 right after it was used, fading. */
  flash: number;
}

/** Fuel tanks: solid, with a little armour; when it is gone the tank burns for a moment (the fuse) and then explodes. */
export const FUEL = { r: 15, hp: 30, blast: 96, damage: 70, fuse: 0.2, respawn: 50 } as const;
export const FUEL_COLOR = '#ff8a2b';

export interface FuelTank {
  id: number;
  x: number;
  y: number;
  hp: number;
  alive: boolean;
  /** Seconds until it explodes once it is lit, or -1. */
  fuse: number;
  /** Whoever set it off (credited with the blast), or -1. */
  by: number;
  /** Seconds until a blown tank is replaced. */
  respawnT: number;
  /** 1 right after a hit, fading. */
  flash: number;
}

/** The arena's pairs of teleporters, recall pads and fuel tanks: how many of each there are for its size. */
export function extrasCount(a: Arena): { pairs: number; recalls: number; fuel: number } {
  const tiles = a.cols * a.rows;
  return {
    pairs: clamp(Math.round(tiles / 1100), 1, 4),
    recalls: clamp(Math.round(tiles / 1400), 1, 3),
    fuel: clamp(Math.round(tiles / 190), 6, 22),
  };
}

/**
 * Plans the pads and fuel tanks. They stand on open floor in the shared ground, far from the bases and the locks, and never where
 * they could cut a route (a fuel tank is solid, and the computer tanks keep off pads like they keep off fences). `taken` holds what
 * is already placed (and gets the new things); `reserved` the tiles to leave alone; a solid thing is taken off `ground`.
 */
export function planExtras(
  a: Arena,
  rng: Rng,
  ground: Uint8Array,
  taken: Vec2[],
  keepClear: readonly Vec2[],
  reserved: ReadonlySet<number>,
  nextId: () => number,
): { pads: Pad[]; fuelTanks: FuelTank[] } {
  const count = extrasCount(a);
  const tileOf = (p: Vec2) => Math.floor(p.y / TILE) * a.cols + Math.floor(p.x / TILE);
  const colOf = (p: Vec2) => Math.floor(p.x / TILE);
  const rowOf = (p: Vec2) => Math.floor(p.y / TILE);
  const usable = (p: Vec2) => !reserved.has(tileOf(p)) && a.grid[tileOf(p)] === FLOOR && canPlug(a, ground, colOf(p), rowOf(p));
  const clearOf = (min: number) => (p: Vec2) => keepClear.every((b) => Math.hypot(p.x - b.x, p.y - b.y) >= min);
  const pads: Pad[] = [];
  const fuelTanks: FuelTank[] = [];

  // Pads sit where there is room to drive round them: a 5 x 5 patch of open ground, or any spot that cuts no route in a cramped arena.
  const roomy = openSpots(a, ground, true).filter(usable).filter(clearOf(TILE * 8));
  const anywhere = () => openSpots(a, ground, false).filter(usable).filter(clearOf(TILE * 8));
  const padSpot = (apart: number): Vec2 | null => spread(rng, roomy, taken, apart) ?? spread(rng, anywhere(), taken, apart);

  const minTwin = Math.max(TILE * 10, Math.min(a.w, a.h) * 0.4);
  for (let i = 0; i < count.pairs; i++) {
    const first = padSpot(TILE * 4.5);
    if (!first) break;
    const far = (pool: readonly Vec2[]) => pool.filter((p) => Math.hypot(p.x - first.x, p.y - first.y) >= minTwin);
    const second = spread(rng, far(roomy), taken, TILE * 4.5) ?? spread(rng, far(anywhere()), taken, TILE * 4.5);
    if (!second) {
      taken.splice(taken.indexOf(first), 1);
      break;
    }
    const color = PAD_COLORS[i % PAD_COLORS.length]!;
    const index = pads.length;
    pads.push({ id: nextId(), kind: 'link', x: first.x, y: first.y, twin: index + 1, color, flash: 0 });
    pads.push({ id: nextId(), kind: 'link', x: second.x, y: second.y, twin: index, color, flash: 0 });
  }
  for (let i = 0; i < count.recalls; i++) {
    const p = padSpot(TILE * 4.5);
    if (!p) break;
    pads.push({ id: nextId(), kind: 'home', x: p.x, y: p.y, twin: -1, color: RECALL_COLOR, flash: 0 });
  }

  // Fuel tanks: singly or in twos, anywhere the ground can spare the tile (checked again after each one stands, as it is a solid thing).
  const solid = (p: Vec2) => {
    const i = tileOf(p);
    ground[i] = 0;
    a.reach[i] = 0;
  };
  const farFromPads = (p: Vec2) => pads.every((d) => Math.hypot(p.x - d.x, p.y - d.y) >= TILE * 2.5);
  const shared = openSpots(a, ground, false).filter(clearOf(TILE * 6.5));
  const place = (p: Vec2) => {
    solid(p);
    fuelTanks.push({ id: nextId(), x: p.x, y: p.y, hp: FUEL.hp, alive: true, fuse: -1, by: -1, respawnT: 0, flash: 0 });
  };
  while (fuelTanks.length < count.fuel) {
    const p = spread(rng, shared.filter((s) => usable(s) && farFromPads(s)), taken, TILE * 3.2);
    if (!p) break;
    place(p);
    if (fuelTanks.length >= count.fuel || !rng.chance(0.35)) continue;
    // A second tank right next to it: one shot sets off both.
    const sides: [number, number][] = rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
    const beside = sides
      .map(([dx, dy]) => ({ x: p.x + dx * TILE, y: p.y + dy * TILE }))
      .find((q) => shared.some((s) => s.x === q.x && s.y === q.y) && usable(q) && farFromPads(q));
    if (beside) {
      taken.push(beside);
      place(beside);
    }
  }
  return { pads, fuelTanks };
}

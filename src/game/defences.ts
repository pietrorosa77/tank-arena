import { clamp, type Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { blocksTank, connectRaidApproaches, CRATE, CRATE_HP, FLOOR, MUD, TILE, tileCentre, WALL, type Arena } from './arena';

export const FENCE_DOWN_TIME = 45;
export const KEY_LOCK_TIME = 30;
export const KILL_SHIELD_TIME = 30;
export const SHIELD_R = 36;
export const GEN_R = 14;
export const GEN_HP = 70;
export const LOCK_R = 18;
export const KEY_R = 13;
export const CHICKEN_R = 9;
export const CHICKEN_BOOST_TIME = 7;
export const BUMPER_R = 22;

const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** A crate that may hold the key, with a free tile beside it to shoot it from. */
export interface KeyCache extends Vec2 {
  tile: number;
  approach: Vec2;
}

/**
 * The one key of the arena: inside a crate, on the ground, carried by a tank, or plugged into an enemy lock. `by` still has it
 * then, until it goes back into hiding: destroy that tank and the key drops.
 */
export type RaidKey =
  | { state: 'hidden'; tile: number }
  | ({ state: 'loose' } & Vec2)
  | { state: 'carried'; tank: number }
  | { state: 'inserted'; team: number; by: number; expiresAt: number };

export interface Chicken {
  x: number;
  y: number;
  angle: number;
  alive: boolean;
  turnT: number;
  /** Leg animation. */
  step: number;
}

export interface Generator {
  x: number;
  y: number;
  hp: number;
  alive: boolean;
}

export interface Defence {
  team: number;
  base: Vec2;
  /** Radius of the electric fence. */
  ringR: number;
  fenceUp: boolean;
  /** Seconds until a fence that is down comes back up. */
  fenceT: number;
  /** Key reader outside the fence, with a clear firing lane to both generators. */
  lock: Vec2;
  gens: Generator[];
  /** Seconds of shield downtime due to the owner's tank being destroyed. */
  shieldT: number;
}

export interface Bumper {
  x: number;
  y: number;
  r: number;
  /** 1 right after a hit, fading. */
  flash: number;
}

/** The fence radius of an arena: as big as it can be without two fences overlapping. */
export function ringRadius(a: Arena): number {
  let min = Infinity;
  for (let i = 0; i < a.bases.length; i++) {
    for (let j = i + 1; j < a.bases.length; j++) {
      min = Math.min(min, Math.hypot(a.bases[i]!.x - a.bases[j]!.x, a.bases[i]!.y - a.bases[j]!.y));
    }
  }
  return clamp(min * 0.42, TILE * 2.8, TILE * 4.6);
}

/** Open tile centres in the shared part of the arena. */
function openSpots(a: Arena, ground: Uint8Array, roomy: boolean): Vec2[] {
  const out: Vec2[] = [];
  const open = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return false;
    const i = r * a.cols + c;
    const t = a.grid[i]!;
    // Around a bumper, all of it must be shared ground: next to a fence it could plug the gap that leads to a pocket.
    return (t === FLOOR || t === MUD) && (!roomy || ground[i] === 1);
  };
  for (let r = 1; r < a.rows - 1; r++) {
    for (let c = 1; c < a.cols - 1; c++) {
      const i = r * a.cols + c;
      if (!ground[i] || (roomy && !open(c, r))) continue;
      // A bumper needs open ground two tiles all around, so that it never stands in a corridor.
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

/** Picks a spot at least `apart` from everything already placed. */
function pick<T extends Vec2>(rng: Rng, spots: readonly T[], taken: Vec2[], apart: number): T | null {
  const free = spots.filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) >= apart));
  if (!free.length) return null;
  const s = rng.pick(free);
  taken.push(s);
  return s;
}

/** Plan a clear drive to each lock and two distinct shooting lanes to the generators. */
function placeDefences(a: Arena, avoid: Uint8Array): { defences: Defence[]; drives: Vec2[] } {
  const ringR = ringRadius(a);
  const outside = (p: Vec2) => a.bases.every((b) => Math.hypot(p.x - b.x, p.y - b.y) >= ringR + TILE);
  for (let i = 0; i < avoid.length; i++) avoid[i] = +!outside(tileCentre(a, i));
  const drives: Vec2[] = [];
  const steps = Math.ceil((ringR + TILE * 1.25) / TILE);
  const defences = a.bases.map((base, team) => {
    const at = (dx: number, dy: number, f: number, side = 0): Vec2 => ({
      x: base.x + (dx * f - dy * side) * TILE,
      y: base.y + (dy * f + dx * side) * TILE,
    });
    const onArena = (p: Vec2) => p.x >= TILE && p.x < a.w - TILE && p.y >= TILE && p.y < a.h - TILE;
    const choices = DIRECTIONS.map(([dx, dy]) => ({ dx, dy, lock: at(dx, dy, steps) }))
      .filter(({ lock }) => onArena(lock) && outside(lock))
      .sort((aDir, bDir) => Math.hypot(aDir.lock.x - a.w / 2, aDir.lock.y - a.h / 2) - Math.hypot(bDir.lock.x - a.w / 2, bDir.lock.y - a.h / 2));
    const choice = choices[0];
    if (!choice) throw new Error(`No safe lock location for base ${team + 1}`);
    const { dx, dy, lock } = choice;
    for (let f = 2; f <= steps; f++) {
      for (let side = -1; side <= 1; side++) {
        const p = at(dx, dy, f, side);
        if (onArena(p)) drives.push(p);
      }
    }
    const gens: Generator[] = [-1, 1].map((side) => ({ ...at(dx, dy, 2, side), hp: GEN_HP, alive: true }));
    return { team, base, lock, ringR, fenceUp: true, fenceT: 0, gens, shieldT: 0 };
  });
  return { defences, drives };
}

/** The eight tiles around a tile, in order: each is next to the one before it. */
const RING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/**
 * Whether a crate can stand on this tile without cutting any route: the shared ground around it must be one unbroken arc, so
 * that whatever drove past it can still drive round it.
 */
function canPlug(a: Arena, ground: Uint8Array, c: number, r: number): boolean {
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

/** At least how many crates can hold the key: a bigger arena has more, so that finding it takes a real search. */
function hidingPlaces(a: Arena): number {
  return clamp(Math.round((a.cols * a.rows) / 32), 16, 56);
}

/**
 * Every crate that may hold the key: all of the arena's own in the shared ground (outside the fences), topped up with new crates
 * in the open, or set in a wall, when the layout has too few. Nothing marks the right one: it has to be searched for.
 */
function placeCaches(a: Arena, rng: Rng, ground: Uint8Array, avoid: Uint8Array, taken: Vec2[]): KeyCache[] {
  const caches: KeyCache[] = [];
  const open: KeyCache[] = [];
  const alcoves: KeyCache[] = [];
  for (let r = 1; r < a.rows - 1; r++) {
    for (let c = 1; c < a.cols - 1; c++) {
      const tile = r * a.cols + c;
      if (avoid[tile]) continue;
      const sides = DIRECTIONS.map(([dx, dy]) => (r + dy) * a.cols + c + dx).filter((i) => ground[i]);
      if (!sides.length) continue;
      const cache: KeyCache = { ...tileCentre(a, tile), tile, approach: tileCentre(a, sides[0]!) };
      const kind = a.grid[tile];
      if (kind === CRATE) caches.push(cache);
      else if (kind === WALL) alcoves.push(cache);
      else if (kind === FLOOR && canPlug(a, ground, c, r)) open.push(cache);
    }
  }
  const placed: Vec2[] = [...taken, ...caches];
  for (const pool of [open, alcoves]) {
    while (caches.length < hidingPlaces(a)) {
      const spot = pick(rng, pool, placed, TILE * 2.5);
      if (!spot) break;
      a.grid[spot.tile] = CRATE;
      a.crateHp[spot.tile] = CRATE_HP;
      a.reach[spot.tile] = ground[spot.tile] = 0;
      caches.push(spot);
    }
  }
  if (!caches.length) throw new Error('No accessible key cache can be placed');
  return caches;
}

/** Place the raid objectives and the independent arena bonuses. */
export function planDefences(a: Arena, rng: Rng, enabled: boolean) {
  const avoid = new Uint8Array(a.grid.length);
  const { defences, drives } = enabled ? placeDefences(a, avoid) : { defences: [], drives: [] };
  const raidGround = enabled ? connectRaidApproaches(a, drives, defences.map((d) => d.lock), avoid) : a.reach;
  const taken: Vec2[] = [...a.bases, ...defences.map((d) => d.lock)];
  const keyCaches = enabled ? placeCaches(a, rng, raidGround, avoid, taken) : [];
  const neutral = openSpots(a, raidGround, false);
  const roomy = openSpots(a, raidGround, true);

  const bumpers: Bumper[] = [];
  const wanted = 4 + Math.floor(a.bases.length / 2);
  for (let i = 0; i < wanted; i++) {
    const s = pick(rng, roomy, taken, TILE * 4);
    if (s) bumpers.push({ x: s.x, y: s.y, r: BUMPER_R, flash: 0 });
  }

  const chickens: Chicken[] = [];
  for (let i = 0; i < Math.min(4, a.bases.length); i++) {
    const s = pick(rng, neutral, taken, TILE * 2);
    if (s) chickens.push({ ...s, angle: rng.range(0, Math.PI * 2), alive: true, turnT: 0, step: 0 });
  }
  return { defences, bumpers, chickens, keyCaches, raidGround };
}

/** Moves a chicken: it pecks about, and runs from tanks that come close. It never enters a fence or a wall. */
export function moveChicken(ch: Chicken, a: Arena, defs: Defence[], tanks: { x: number; y: number; alive: boolean }[], rng: Rng, dt: number): void {
  let speed = 55;
  let threat: { x: number; y: number } | null = null;
  let threatD = 170;
  for (const t of tanks) {
    if (!t.alive) continue;
    const d = Math.hypot(t.x - ch.x, t.y - ch.y);
    if (d < threatD) {
      threatD = d;
      threat = t;
    }
  }
  ch.turnT -= dt;
  if (threat) {
    // Flee, zig-zagging.
    speed = 135;
    if (ch.turnT <= 0) {
      ch.angle = Math.atan2(ch.y - threat.y, ch.x - threat.x) + rng.range(-0.9, 0.9);
      ch.turnT = rng.range(0.25, 0.5);
    }
  } else if (ch.turnT <= 0) {
    ch.angle += rng.range(-1.6, 1.6);
    ch.turnT = rng.range(0.8, 2);
    if (rng.chance(0.3)) speed = 0;
  }
  const nx = ch.x + Math.cos(ch.angle) * speed * dt;
  const ny = ch.y + Math.sin(ch.angle) * speed * dt;
  const c = Math.floor(nx / TILE);
  const r = Math.floor(ny / TILE);
  const blocked = c < 0 || r < 0 || c >= a.cols || r >= a.rows || blocksTank(a.grid[r * a.cols + c]!) || defs.some((d) => Math.hypot(d.base.x - nx, d.base.y - ny) < d.ringR + 24);
  if (blocked) {
    ch.angle += Math.PI + rng.range(-0.6, 0.6);
    ch.turnT = rng.range(0.3, 0.8);
    return;
  }
  ch.x = nx;
  ch.y = ny;
  ch.step += speed * dt;
}

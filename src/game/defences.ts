import { clamp, type Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { blocksTank, connectRaidApproaches, CRATE, CRATE_HP, FLOOR, TILE, tileCentre, WALL, type Arena } from './arena';
import { planExtras, planHangars } from './extras';
import { canPlug, DIRECTIONS, openSpots, pick } from './placement';
import { planHazards, planTowers } from './hazards';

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

/** At least how many crates can hold the key: a bigger arena has more, so that finding it takes a real search. */
function hidingPlaces(a: Arena): number {
  return clamp(Math.round((a.cols * a.rows) / 60), 16, 44);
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

/** Place the raid objectives, the hazards and extras of the arena and the independent arena bonuses. */
export function planDefences(a: Arena, rng: Rng, enabled: boolean, hazards = true, towers = true, extras = true) {
  const avoid = new Uint8Array(a.grid.length);
  const { defences, drives } = enabled ? placeDefences(a, avoid) : { defences: [], drives: [] };
  const raidGround = enabled ? connectRaidApproaches(a, drives, defences.map((d) => d.lock), avoid) : a.reach;
  const taken: Vec2[] = [...a.bases, ...defences.map((d) => d.lock)];
  const keyCaches = enabled ? placeCaches(a, rng, raidGround, avoid, taken) : [];

  // Lasers, plasma launchers and cannons out in the open, never on a hiding crate or the tile beside it, and towers on every base.
  let ids = 0;
  const nextId = () => ids++;
  const reserved = new Set<number>();
  for (const c of keyCaches) {
    reserved.add(c.tile);
    reserved.add(Math.floor(c.approach.y / TILE) * a.cols + Math.floor(c.approach.x / TILE));
  }
  const arena = hazards ? planHazards(a, rng, raidGround, taken, defences.map((d) => d.lock), reserved, nextId) : { lasers: [], turrets: [] };
  // The hangars go behind the flags before the towers are set, as the towers keep clear of them.
  const hangars = extras ? planHangars(a, defences) : [];
  const turrets = [...arena.turrets, ...(towers ? planTowers(a, defences, nextId, hangars) : [])];

  const neutral = openSpots(a, raidGround, false);
  const roomy = openSpots(a, raidGround, true);
  const tiles = a.cols * a.rows;

  const bumpers: Bumper[] = [];
  for (let i = 0; i < clamp(Math.round(tiles / 200), 5, 20); i++) {
    const s = pick(rng, roomy, taken, TILE * 4);
    if (s) bumpers.push({ x: s.x, y: s.y, r: BUMPER_R, flash: 0 });
  }

  const chickens: Chicken[] = [];
  for (let i = 0; i < clamp(Math.round(tiles / 420), 3, 10); i++) {
    const s = pick(rng, neutral, taken, TILE * 2);
    if (s) chickens.push({ ...s, angle: rng.range(0, Math.PI * 2), alive: true, turnT: 0, step: 0 });
  }

  // Teleporters, recall pads and fuel tanks come last, so that the layout of everything else stays as it was.
  const more = extras ? planExtras(a, rng, raidGround, taken, [...a.bases, ...defences.map((d) => d.lock)], reserved, nextId) : { pads: [], fuelTanks: [] };
  return { defences, bumpers, chickens, keyCaches, raidGround, lasers: arena.lasers, turrets, pads: more.pads, fuelTanks: more.fuelTanks, hangars };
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

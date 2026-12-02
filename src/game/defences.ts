import { clamp, type Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { blocksTank, FLOOR, MUD, TILE, type Arena } from './arena';

/**
 * Base defences. Every base is ringed by an electric fence and its flag sits under a magnetic shield:
 *
 * - The **fence** kills an enemy tank that touches it from outside (a tank already inside can always drive out; the owner passes
 *   freely). It goes down for FENCE_DOWN_TIME once the base's **task** is done out in the arena: pop its three balloons, or run
 *   over its chicken. Then it comes back up with a new task.
 * - The **shield** kills an enemy tank that touches it. It goes down for KILL_SHIELD_TIME when the owner is destroyed, and for
 *   SHIELD_DOWN_TIME when both of the base's **generators** are destroyed (they are then rebuilt).
 *
 * So a flag can only be stolen with the fence and the shield both down. Bumpers around the arena bounce tanks and shots.
 */

export const FENCE_DOWN_TIME = 45;
export const SHIELD_DOWN_TIME = 45;
export const KILL_SHIELD_TIME = 30;
export const SHIELD_R = 36;
export const GEN_R = 14;
export const GEN_HP = 70;
export const BALLOON_R = 13;
export const BALLOONS = 3;
export const CHICKEN_R = 9;
export const BUMPER_R = 22;

export type Task = 'balloons' | 'chicken';

export interface Balloon {
  x: number;
  y: number;
  alive: boolean;
  phase: number;
}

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
  task: Task;
  balloons: Balloon[];
  chicken: Chicken | null;
  gens: Generator[];
  /** Seconds the shield stays down (0: up, while the flag is home). */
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

/** Open tile centres that tanks can reach, outside every fence. */
function openSpots(a: Arena, ringR: number, margin: number, roomy: boolean): Vec2[] {
  const out: Vec2[] = [];
  const open = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return false;
    const t = a.grid[r * a.cols + c]!;
    return t === FLOOR || t === MUD;
  };
  for (let r = 1; r < a.rows - 1; r++) {
    for (let c = 1; c < a.cols - 1; c++) {
      const i = r * a.cols + c;
      if (!a.reach[i] || !open(c, r)) continue;
      // A bumper needs open ground two tiles all around, so that it never stands in a corridor.
      if (roomy) {
        let ok = true;
        for (let dr = -2; dr <= 2 && ok; dr++) for (let dc = -2; dc <= 2 && ok; dc++) if (!open(c + dc, r + dr)) ok = false;
        if (!ok) continue;
      }
      const x = (c + 0.5) * TILE;
      const y = (r + 0.5) * TILE;
      if (a.bases.some((b) => Math.hypot(b.x - x, b.y - y) < ringR + margin)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

/** Picks a spot from `spots` at least `apart` from everything in `taken`, preferring those `near` a point (within `within`). */
function pick(rng: Rng, spots: Vec2[], taken: Vec2[], apart: number, near?: Vec2, within = Infinity): Vec2 | null {
  const free = spots.filter((s) => taken.every((t) => Math.hypot(t.x - s.x, t.y - s.y) >= apart));
  const close = near ? free.filter((s) => Math.hypot(s.x - near.x, s.y - near.y) <= within) : free;
  const from = close.length ? close : free;
  if (!from.length) return null;
  const s = rng.pick(from);
  taken.push(s);
  return s;
}

/** Where the defences and bumpers of an arena go. The same arena and seed always give the same plan. */
export function planDefences(a: Arena, rng: Rng): { defences: Defence[]; bumpers: Bumper[] } {
  const ringR = ringRadius(a);
  const taken: Vec2[] = [...a.bases];
  const neutral = openSpots(a, ringR, TILE * 1.5, false);
  const roomy = openSpots(a, ringR, TILE * 1.5, true);

  const bumpers: Bumper[] = [];
  const wanted = 4 + Math.floor(a.bases.length / 2);
  for (let i = 0; i < wanted; i++) {
    const s = pick(rng, roomy, taken, TILE * 4);
    if (s) bumpers.push({ x: s.x, y: s.y, r: BUMPER_R, flash: 0 });
  }

  const defences = a.bases.map((base, team) => {
    const toCentre = Math.atan2(a.h / 2 - base.y, a.w / 2 - base.x);
    const gens: Generator[] = [-1.1, 1.1].map((off) => {
      const ang = toCentre + off;
      return { x: base.x + Math.cos(ang) * TILE * 2.2, y: base.y + Math.sin(ang) * TILE * 2.2, hp: GEN_HP, alive: true };
    });
    const d: Defence = { team, base, ringR, fenceUp: true, fenceT: 0, task: 'balloons', balloons: [], chicken: null, gens, shieldT: 0 };
    newTask(d, a, rng, neutral, taken);
    return d;
  });
  return { defences, bumpers };
}

/** Gives a fence a new task: balloons out in the arena, or a chicken, not too far from its base. */
export function newTask(d: Defence, a: Arena, rng: Rng, spots?: Vec2[], taken: Vec2[] = []): void {
  const neutral = spots ?? openSpots(a, d.ringR, TILE * 1.5, false);
  d.task = rng.chance(0.5) ? 'balloons' : 'chicken';
  d.balloons = [];
  d.chicken = null;
  const within = d.ringR + TILE * 9;
  if (d.task === 'balloons') {
    for (let k = 0; k < BALLOONS; k++) {
      const s = pick(rng, neutral, taken, TILE * 3, d.base, within);
      if (s) d.balloons.push({ x: s.x, y: s.y, alive: true, phase: rng.range(0, Math.PI * 2) });
    }
    if (!d.balloons.length) d.task = 'chicken';
  }
  if (d.task === 'chicken') {
    const s = pick(rng, neutral, taken, TILE * 2, d.base, within) ?? neutral[0];
    if (s) d.chicken = { x: s.x, y: s.y, angle: rng.range(0, Math.PI * 2), alive: true, turnT: 0, step: 0 };
  }
}

/** Whether a task is done: every balloon popped, or the chicken run over. */
export function taskDone(d: Defence): boolean {
  if (d.task === 'balloons') return d.balloons.length > 0 && d.balloons.every((b) => !b.alive);
  return !!d.chicken && !d.chicken.alive;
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

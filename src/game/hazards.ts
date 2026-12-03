import { clamp, pointSegmentDist2, wrapAngle, type Vec2 } from '../core/math';
import type { Rng } from '../core/rng';
import { blocksShot, blocksTank, TILE, tileAt, type Arena } from './arena';
import type { Defence } from './defences';
import { hangarGap, type Hangar } from './extras';
import { canPlug, openSpots, spread } from './placement';

/**
 * Things in the arena that shoot: cannon towers that guard each base, and, out in the open, laser pylons, plasma launchers and
 * cannons that fire at everybody.
 */

/** Radius of a turret (a solid thing: tanks drive round it, shots hit it). */
export const TURRET_R = 18;

export type TurretKind = 'cannon' | 'plasma';

export interface Turret {
  id: number;
  kind: TurretKind;
  /** The base it guards (a tank id): it shoots that tank's enemies. -1 for an arena turret, which shoots everybody. */
  team: number;
  x: number;
  y: number;
  /** Where the barrel points. */
  angle: number;
  hp: number;
  /** A turret that is wrecked stays wrecked: it is never rebuilt. */
  alive: boolean;
  cooldown: number;
  /** The tank it is aiming at, or -1. */
  target: number;
  /** Seconds to the next look round for a target. */
  scanT: number;
  /** 1 right after a hit, fading. */
  flash: number;
  /** 1 right after a shot, fading. */
  recoil: number;
}

export interface TurretSpec {
  hp: number;
  /** How far it sees, and how near a target must be (plasma lobs, it cannot hit what is at its feet). */
  range: number;
  minRange: number;
  cooldown: number;
  damage: number;
  /** Shell speed in px/s (plasma orbs fly for a time that grows with the distance instead). */
  speed: number;
  /** How fast the barrel turns, in rad/s: slow enough to be outrun and dodged. */
  turn: number;
}

export const TURRETS = {
  /** The cannon towers of a base. */
  tower: { hp: 100, range: 360, minRange: 0, cooldown: 1.35, damage: 8, speed: 420, turn: 2.4 },
  /** A cannon in the arena. */
  cannon: { hp: 140, range: 400, minRange: 0, cooldown: 1.6, damage: 12, speed: 400, turn: 1.8 },
  /** A plasma launcher in the arena. */
  plasma: { hp: 120, range: 540, minRange: 120, cooldown: 3.4, damage: 34, speed: 0, turn: 1.6 },
} as const satisfies Record<string, TurretSpec>;

/** A base whose fence is down, or whose generators are exposed, is on alert: its towers see farther and fire faster. */
export const ALERT_RANGE = 1.3;
export const ALERT_RATE = 0.6;

/** The plasma orb's blast. */
export const PLASMA_SPLASH = 66;
export const PLASMA_COLOR = '#c46bff';

export function turretSpec(u: Pick<Turret, 'team' | 'kind'>): TurretSpec {
  return u.team >= 0 ? TURRETS.tower : TURRETS[u.kind];
}

/** A laser: a pylon with a beam (or two) that turns round and round, cut short by walls, and burns whatever it sweeps. */
export interface Laser {
  x: number;
  y: number;
  /** Where the first arm points now; the second, if there is one, points the other way. */
  angle: number;
  /** Radians a second, negative to turn the other way. */
  speed: number;
  arms: 1 | 2;
  /** How far each arm reaches now: a wall cuts it short. */
  reach: [number, number];
}

export const LASER = {
  pylonR: 14,
  /** How far an arm reaches in the open. */
  reach: 340,
  /** Width of the beam. */
  width: 12,
  /** Armour a second taken from a tank in the beam: a sweep takes a fraction of a second, standing in it is deadly. */
  dps: 55,
} as const;

export const laserArm = (l: Laser, k: number): number => l.angle + k * Math.PI;

/** How far a beam going from (x, y) at `angle` gets before a wall or a crate stops it. */
export function beamLength(a: Arena, x: number, y: number, angle: number, max: number = LASER.reach): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let d = LASER.pylonR; d <= max; d += 8) {
    if (blocksShot(tileAt(a, x + dx * d, y + dy * d))) return d;
  }
  return max;
}

/** Whether a beam reaches (x, y), for a tank of radius `r`, now or within `ahead` seconds as it turns. */
export function laserThreat(l: Laser, x: number, y: number, r: number, ahead: number): boolean {
  const dx = x - l.x;
  const dy = y - l.y;
  const dist = Math.hypot(dx, dy);
  if (dist < LASER.pylonR + r) return true;
  const bearing = Math.atan2(dy, dx);
  for (let k = 0; k < l.arms; k++) {
    if (dist > l.reach[k]! + r) continue;
    const off = Math.abs(wrapAngle(bearing - laserArm(l, k)));
    const half = Math.asin(Math.min(1, (LASER.width / 2 + r) / dist)) + Math.abs(l.speed) * ahead;
    if (off <= half) return true;
  }
  return false;
}

function newTurret(id: number, kind: TurretKind, team: number, x: number, y: number, angle: number): Turret {
  const spec = turretSpec({ team, kind });
  return { id, kind, team, x, y, angle, hp: spec.hp, alive: true, cooldown: 1 + (id % 5) * 0.25, target: -1, scanT: 0, flash: 0, recoil: 0 };
}

/**
 * Plans the lasers, plasma launchers and cannons of the arena. They stand in the shared ground, well away from the bases and
 * from each other (a handful, spread out rather than in a bunch), and never where they could cut a route. Whatever is solid is
 * taken off `ground`. `taken` holds what is already placed (and gets the new ones); `reserved` the tiles to leave alone.
 */
export function planHazards(a: Arena, rng: Rng, ground: Uint8Array, taken: Vec2[], locks: readonly Vec2[], reserved: ReadonlySet<number>, nextId: () => number): { lasers: Laser[]; turrets: Turret[] } {
  const tiles = a.cols * a.rows;
  const tileOf = (p: Vec2) => Math.floor(p.y / TILE) * a.cols + Math.floor(p.x / TILE);
  const solid = (p: Vec2) => {
    const i = tileOf(p);
    ground[i] = 0;
    a.reach[i] = 0;
  };
  const lasers: Laser[] = [];
  const turrets: Turret[] = [];

  // A laser wants room, so that its beam has somewhere to sweep; in a cramped arena (a maze) it takes any spot that cuts no route.
  const roomy = openSpots(a, ground, true).filter((p) => !reserved.has(tileOf(p)));
  const anywhere = () => openSpots(a, ground, false).filter((p) => !reserved.has(tileOf(p)) && canPlug(a, ground, Math.floor(p.x / TILE), Math.floor(p.y / TILE)));
  for (let i = 0; i < clamp(Math.round(tiles / 1000), 1, 4); i++) {
    const p = spread(rng, roomy, taken, TILE * 7.5) ?? spread(rng, anywhere(), taken, TILE * 7.5);
    if (!p) break;
    solid(p);
    lasers.push({ x: p.x, y: p.y, angle: rng.range(0, Math.PI * 2), speed: rng.range(0.5, 0.8) * rng.sign(), arms: rng.chance(0.5) ? 2 : 1, reach: [LASER.reach, LASER.reach] });
  }

  // Launchers and cannons stand wherever the ground can spare a tile, but out of reach of every base and lock: an arena turret that could
  // hit a spawn would be camping it.
  const clearOfBases = (min: number) => (p: Vec2) => [...a.bases, ...locks].every((b) => Math.hypot(p.x - b.x, p.y - b.y) >= min);
  const spots = openSpots(a, ground, false).filter((p) => !reserved.has(tileOf(p)) && canPlug(a, ground, Math.floor(p.x / TILE), Math.floor(p.y / TILE)));
  for (const kind of ['plasma', 'cannon'] as const) {
    const pool = spots.filter(clearOfBases(TURRETS[kind].range + 60));
    for (let i = 0; i < clamp(Math.round(tiles / 1100), 1, 4); i++) {
      const p = spread(rng, pool, taken, TILE * 6);
      if (!p) break;
      solid(p);
      turrets.push(newTurret(nextId(), kind, -1, p.x, p.y, rng.range(0, Math.PI * 2)));
    }
  }
  return { lasers, turrets };
}

/**
 * Plans the cannon towers of every base: three on the fence, two covering either side of the way in (so that anyone at the lock is
 * in their sights) and one behind, nudged round to wherever there is room. They stay apart and off the lanes from the lock to the
 * generators, so that a raider can still shoot those, and clear of the base's hangar.
 */
export function planTowers(a: Arena, defences: readonly Defence[], nextId: () => number, hangars: readonly Hangar[] = []): Turret[] {
  const out: Turret[] = [];
  const clear = (p: Vec2) => {
    const r = TURRET_R + 4;
    return [[0, 0], [r, r], [-r, r], [r, -r], [-r, -r]].every(([dx, dy]) => !blocksTank(tileAt(a, p.x + dx!, p.y + dy!)));
  };
  const offHangar = (p: Vec2) => hangars.every((h) => hangarGap(h, p) >= TURRET_R + 12);
  // How far to nudge each tower's angle from where it would ideally stand: the two beside the way in may only move out, a little in.
  const sides = [0, 0.2, 0.4, 0.6, 0.8, -0.2, -0.4];
  const behind = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2];
  for (const d of defences) {
    const axis = Math.atan2(d.lock.y - d.base.y, d.lock.x - d.base.x);
    const mine: Vec2[] = [];
    for (const [turn, nudges] of [[0.95, sides], [-0.95, sides], [Math.PI, behind]] as const) {
      let spot: Vec2 | null = null;
      for (const nudge of nudges) {
        for (const back of [30, 50, 70]) {
          if (spot) break;
          const angle = axis + turn + (turn === Math.PI ? nudge : Math.sign(turn) * nudge);
          const p = { x: d.base.x + Math.cos(angle) * (d.ringR - back), y: d.base.y + Math.sin(angle) * (d.ringR - back) };
          const lane = d.gens.some((g) => pointSegmentDist2(p.x, p.y, d.lock.x, d.lock.y, g.x, g.y) < (TURRET_R + 10) ** 2);
          if (clear(p) && offHangar(p) && !lane && mine.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 70)) spot = p;
        }
      }
      if (spot) {
        mine.push(spot);
        out.push(newTurret(nextId(), 'cannon', d.team, spot.x, spot.y, axis));
      }
    }
  }
  return out;
}

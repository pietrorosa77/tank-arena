import { clamp, type Vec2 } from '../core/math';

/**
 * Smoke screens: a tank puts one up where it stands. Nobody can pick out a tank across a cloud, or in it, from afar: the computer
 * tanks, the auto-aim, homing rockets, tesla coils and the cannons and plasma launchers of the arena all lose it. Shells still fly
 * through the smoke and hit, and two tanks that are within `seen` of each other see each other through it.
 */
export const SMOKE = {
  /** How wide a cloud gets, in px, how long it lasts, how long it takes to billow out, and how long it takes to thin away. */
  r: 82,
  life: 9,
  grow: 0.5,
  fade: 1.6,
  /** The share of the radius that blocks the view (the edge is thin). */
  core: 0.85,
  /** Two tanks this close see each other, smoke or not. */
  seen: 120,
} as const;

export interface SmokeCloud {
  id: number;
  /** The tank that put it up. */
  owner: number;
  x: number;
  y: number;
  /** Seconds since it went up. */
  age: number;
}

/** 0 to 1: how far the cloud has billowed out, and how much of it is still there as it thins away at the end. */
export const smokeSpread = (c: SmokeCloud): number => clamp(c.age / SMOKE.grow, 0, 1);
export const smokeThin = (c: SmokeCloud): number => clamp((SMOKE.life - c.age) / SMOKE.fade, 0, 1);

/** How wide the cloud is right now. */
export const smokeRadius = (c: SmokeCloud): number => SMOKE.r * Math.sqrt(smokeSpread(c));

/** The radius that blocks the view: shrinks as the cloud thins. */
export const smokeCover = (c: SmokeCloud): number => smokeRadius(c) * SMOKE.core * smokeThin(c);

/** Whether a point is in the thick of a cloud. */
export const inSmoke = (clouds: readonly SmokeCloud[], p: Vec2): boolean => clouds.some((c) => Math.hypot(p.x - c.x, p.y - c.y) < smokeCover(c));

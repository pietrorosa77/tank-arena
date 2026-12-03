import { wrapAngle, type Vec2 } from '../core/math';
import { lineOfSight } from './arena';
import { WEAPONS } from './data';
import type { Match } from './match';
import type { Tank } from './tank';

/** How far the assist looks for an enemy, in px. */
export const ASSIST_RANGE = 650;

/** A turret has to be this much nearer than a tank to be locked on to before it: a tank in the fight comes first. */
export const TURRET_BIAS = 1.25;

export interface AssistAim {
  /** The tank locked on, or -1 when there is none (the turret then looks where the hull goes). */
  target: number;
  /** The enemy turret (a base's tower, or a cannon or launcher of the arena) locked on instead of a tank, or -1. */
  turret: number;
  angle: number;
  /** For the mortar: how far away the target is. */
  dist: number;
}

/**
 * Turret aim assist for players who drive with the keys and have no hand free to aim: the turret locks on to the enemy in
 * sight that is nearest, favouring the one in front of the hull, and leads it a little. The enemies are the tanks (those hidden in
 * smoke are not seen) and the turrets that shoot at us (the towers of other bases, the cannons and plasma launchers of the arena),
 * a tank a little before a turret that is about as near. Direct shots need a clear lane; the mortar may lock on to enemies behind
 * cover. With no valid target the turret faces where the tank is heading.
 */
export function assistAim(m: Match, t: Tank): AssistAim {
  const w = WEAPONS[t.weapon];
  /** How hard the enemy at `o` is to hit, as a score (lower is better): its distance, more when it is off to the side; null when it cannot be hit. */
  const score = (o: Vec2): number | null => {
    const dx = o.x - t.x;
    const dy = o.y - t.y;
    const d = Math.hypot(dx, dy);
    if (d > ASSIST_RANGE) return null;
    const clear = w.speed > 0 ? m.clearProjectileLane(t, o) : lineOfSight(m.arena, t.x, t.y, o.x, o.y);
    if (!clear && !(t.weapon === 'mortar' && d < w.range)) return null;
    return d * (1 + Math.abs(wrapAngle(Math.atan2(dy, dx) - t.angle)) * 0.5);
  };
  let best: (Vec2 & { vx: number; vy: number }) | null = null;
  let tank = -1;
  let turret = -1;
  let bestScore = Infinity;
  for (const o of m.tanks) {
    // A tank in smoke cannot be picked out.
    if (o === t || !o.alive || m.concealed(o, t)) continue;
    const s = score(o);
    if (s !== null && s < bestScore) {
      bestScore = s;
      best = o;
      tank = o.id;
      turret = -1;
    }
  }
  // The tesla coil jumps from tank to tank, and does nothing to a turret.
  if (t.weapon !== 'tesla') {
    for (const u of m.turrets) {
      if (!u.alive || u.team === t.id) continue;
      const s = score(u);
      if (s !== null && s * TURRET_BIAS < bestScore) {
        bestScore = s * TURRET_BIAS;
        best = { x: u.x, y: u.y, vx: 0, vy: 0 };
        tank = -1;
        turret = u.id;
      }
    }
  }
  if (!best) return { target: -1, turret: -1, angle: t.angle, dist: 320 };
  const d = Math.hypot(best.x - t.x, best.y - t.y);
  const time = w.speed > 0 ? d / w.speed : t.weapon === 'mortar' ? 0.55 + d / 700 : 0;
  const ax = best.x + best.vx * time * 0.6;
  const ay = best.y + best.vy * time * 0.6;
  return { target: tank, turret, angle: Math.atan2(ay - t.y, ax - t.x), dist: Math.hypot(ax - t.x, ay - t.y) };
}

import { wrapAngle } from '../core/math';
import { lineOfSight } from './arena';
import { WEAPONS } from './data';
import type { Match } from './match';
import type { Tank } from './tank';

/** How far the assist looks for an enemy, in px. */
export const ASSIST_RANGE = 650;

export interface AssistAim {
  /** The tank locked on, or -1 when there is none (the turret then looks where the hull goes). */
  target: number;
  angle: number;
  /** For the mortar: how far away the target is. */
  dist: number;
}

/**
 * Turret aim assist for players who drive with the keys and have no hand free to aim: the turret locks on to the enemy in
 * sight that is nearest, favouring the one in front of the hull, and leads it a little. Direct shots need a clear lane;
 * the mortar may lock on to enemies behind cover. With no valid target the turret faces where the tank is heading.
 */
export function assistAim(m: Match, t: Tank): AssistAim {
  let best: Tank | null = null;
  let bestScore = Infinity;
  const w = WEAPONS[t.weapon];
  for (const o of m.tanks) {
    if (o === t || !o.alive) continue;
    const dx = o.x - t.x;
    const dy = o.y - t.y;
    const d = Math.hypot(dx, dy);
    if (d > ASSIST_RANGE) continue;
    const clear = w.speed > 0 ? m.clearProjectileLane(t, o) : lineOfSight(m.arena, t.x, t.y, o.x, o.y);
    if (!clear && !(t.weapon === 'mortar' && d < w.range)) continue;
    const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - t.angle));
    const score = d * (1 + off * 0.5);
    if (score < bestScore) {
      bestScore = score;
      best = o;
    }
  }
  if (!best) return { target: -1, angle: t.angle, dist: 320 };
  const d = Math.hypot(best.x - t.x, best.y - t.y);
  const time = w.speed > 0 ? d / w.speed : t.weapon === 'mortar' ? 0.55 + d / 700 : 0;
  const ax = best.x + best.vx * time * 0.6;
  const ay = best.y + best.vy * time * 0.6;
  return { target: best.id, angle: Math.atan2(ay - t.y, ax - t.x), dist: Math.hypot(ax - t.x, ay - t.y) };
}

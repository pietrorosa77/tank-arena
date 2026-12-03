import { LASER, laserArm, PLASMA_COLOR, TURRET_R, turretSpec, type Laser, type Turret } from '../game/hazards';
import type { Match } from '../game/match';
import { rgba, shade } from './color';

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

const FONT = '"Segoe UI", system-ui, sans-serif';

export const LASER_COLOR = '#ff4d5e';
/** The accent of the cannons and plasma launchers of the arena (a base's towers wear the colour of its owner). */
export const SENTRY_COLOR = '#ff9a4d';

const near = (x: number, y: number, r: number, v: WorldRect) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;

function accent(u: Turret, m: Match): string {
  return u.team >= 0 ? m.tanks[u.team]!.color : u.kind === 'plasma' ? PLASMA_COLOR : SENTRY_COLOR;
}

/** What it is called on the screen. */
export function turretName(u: Turret, m: Match): string {
  if (u.team >= 0) return `${m.tanks[u.team]!.name.toUpperCase()} TOWER`;
  return u.kind === 'plasma' ? 'PLASMA' : 'CANNON';
}

/** What stands on the ground: laser pylons, cannons, plasma launchers and the towers of the bases. */
export function drawHazardsGround(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const l of m.lasers) if (near(l.x, l.y, 40, v)) drawPylon(ctx, l, time);
  for (const u of m.turrets) if (near(u.x, u.y, 60, v)) drawTurret(ctx, m, u, time);
}

function drawPylon(ctx: CanvasRenderingContext2D, l: Laser, time: number): void {
  const r = LASER.pylonR;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(l.x + 3, l.y + 5, r + 2, r, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(l.x - 4, l.y - 4, 2, l.x, l.y, r + 3);
  g.addColorStop(0, '#5a5e6c');
  g.addColorStop(1, '#262830');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(l.x, l.y, r + 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = LASER_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();
  // The emitters, one for every arm, turning with the beams.
  ctx.lineCap = 'round';
  for (let k = 0; k < l.arms; k++) {
    const a = laserArm(l, k);
    ctx.strokeStyle = '#15161b';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(l.x + Math.cos(a) * (r + 4), l.y + Math.sin(a) * (r + 4));
    ctx.stroke();
    ctx.strokeStyle = LASER_COLOR;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(l.x + Math.cos(a) * (r - 2), l.y + Math.sin(a) * (r - 2));
    ctx.lineTo(l.x + Math.cos(a) * (r + 4), l.y + Math.sin(a) * (r + 4));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  // The glowing core.
  ctx.fillStyle = rgba(LASER_COLOR, 0.7 + 0.3 * Math.sin(time * 6 + l.x));
  ctx.beginPath();
  ctx.arc(l.x, l.y, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawTurret(ctx: CanvasRenderingContext2D, m: Match, u: Turret, time: number): void {
  const color = accent(u, m);
  const spec = turretSpec(u);
  if (!u.alive) {
    // A wreck, for good: a scorch mark, the broken plate in the colour of its base, the barrel lying beside it, and scrap.
    ctx.fillStyle = 'rgba(14,11,10,0.6)';
    ctx.beginPath();
    ctx.arc(u.x, u.y, TURRET_R + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.35);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(u.x, u.y, TURRET_R - 2, 0.4, 2.3);
    ctx.stroke();
    ctx.fillStyle = '#2b2927';
    for (let k = 0; k < 6; k++) ctx.fillRect(u.x - 12 + ((k * 7) % 22), u.y - 9 + ((k * 5) % 16), 6, 4);
    ctx.save();
    ctx.translate(u.x, u.y);
    ctx.rotate(u.angle + 0.6);
    ctx.fillStyle = '#1b1c21';
    ctx.fillRect(5, -3, 15, 6);
    ctx.restore();
    return;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(u.x + 3, u.y + 5, TURRET_R + 2, TURRET_R, 0, 0, Math.PI * 2);
  ctx.fill();
  // The base plate, in the colour of whoever owns it.
  const g = ctx.createRadialGradient(u.x - 5, u.y - 5, 3, u.x, u.y, TURRET_R + 2);
  g.addColorStop(0, '#6a6e7c');
  g.addColorStop(1, '#2f3139');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(u.x, u.y, TURRET_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.rotate(u.angle);
  const back = u.recoil * 5;
  if (u.kind === 'plasma' && u.team < 0) {
    // A fat barrel that glows as the next orb gets ready.
    const charge = 1 - Math.min(1, u.cooldown / 1.2);
    ctx.fillStyle = '#23252c';
    ctx.fillRect(2 - back, -6, 19, 12);
    ctx.fillStyle = rgba(PLASMA_COLOR, 0.35 + 0.5 * charge);
    ctx.beginPath();
    ctx.arc(18 - back, 0, 5 + charge * 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#1b1c21';
    ctx.fillRect(2 - back, -3.5, 24, 7);
    ctx.fillStyle = shade(color, -0.1);
    ctx.fillRect(20 - back, -4.5, 6, 9);
  }
  ctx.restore();
  // The turret itself.
  const dome = ctx.createRadialGradient(u.x - 3, u.y - 3, 1, u.x, u.y, 10);
  dome.addColorStop(0, u.kind === 'plasma' && u.team < 0 ? rgba(PLASMA_COLOR, 0.95) : '#8a8e9c');
  dome.addColorStop(1, u.kind === 'plasma' && u.team < 0 ? rgba('#5a1f8a', 1) : '#3b3e48');
  ctx.fillStyle = dome;
  ctx.beginPath();
  ctx.arc(u.x, u.y, 9.5, 0, Math.PI * 2);
  ctx.fill();
  if (u.recoil > 0.6) {
    ctx.fillStyle = rgba('#fff2b0', (u.recoil - 0.6) * 2.2);
    ctx.beginPath();
    ctx.arc(u.x + Math.cos(u.angle) * 30, u.y + Math.sin(u.angle) * 30, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (u.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${u.flash * 0.6})`;
    ctx.beginPath();
    ctx.arc(u.x, u.y, TURRET_R, 0, Math.PI * 2);
    ctx.fill();
  }
  // On alert: a red ring that pulses, and a light on top.
  if (m.turretAlert(u)) {
    ctx.strokeStyle = `rgba(255,70,70,${0.45 + 0.4 * Math.sin(time * 9)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(u.x, u.y, TURRET_R + 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (u.hp < spec.hp) {
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(u.x - 15, u.y - TURRET_R - 11, 30, 5);
    ctx.fillStyle = '#6fe6ff';
    ctx.fillRect(u.x - 15, u.y - TURRET_R - 11, (30 * Math.max(0, u.hp)) / spec.hp, 5);
  }
}

/** What floats over the tanks: the laser beams. */
export function drawHazardsAir(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  if (!m.lasers.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  for (const l of m.lasers) {
    if (!near(l.x, l.y, LASER.reach + 20, v)) continue;
    const flicker = 0.85 + 0.15 * Math.sin(time * 40 + l.x);
    for (let k = 0; k < l.arms; k++) {
      const a = laserArm(l, k);
      const len = l.reach[k]!;
      const ex = l.x + Math.cos(a) * len;
      const ey = l.y + Math.sin(a) * len;
      for (const [w, alpha, color] of [[17, 0.12, LASER_COLOR], [9, 0.3, LASER_COLOR], [3.5, 0.95, '#ffe8ea']] as const) {
        ctx.strokeStyle = rgba(color, alpha * flicker);
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(l.x + Math.cos(a) * LASER.pylonR, l.y + Math.sin(a) * LASER.pylonR);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
      // Where a wall stops the beam it burns the stone.
      if (len < LASER.reach - 1) {
        ctx.fillStyle = rgba('#ffd0d4', 0.8 * flicker);
        ctx.beginPath();
        ctx.arc(ex, ey, 4 + Math.sin(time * 30) * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** Over the arena: the names of what is near the viewer, and how far a turret can hit (outside the ring it cannot). */
export function drawHazardLabels(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, me: number, time: number): void {
  const viewer = me >= 0 ? m.tanks[me] : undefined;
  if (!viewer?.alive) return;
  ctx.textAlign = 'center';
  const label = (text: string, x: number, y: number, color: string) => {
    ctx.font = `bold 11px ${FONT}`;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };
  for (const l of m.lasers) {
    if (near(l.x, l.y, 30, v) && Math.hypot(l.x - viewer.x, l.y - viewer.y) < 520) label('LASER', l.x, l.y - 26, LASER_COLOR);
  }
  for (const u of m.turrets) {
    if (!u.alive || u.team === me || !near(u.x, u.y, 60, v)) continue;
    const d = Math.hypot(u.x - viewer.x, u.y - viewer.y);
    const range = turretSpec(u).range * (m.turretAlert(u) ? 1.3 : 1);
    if (d < range + 320) {
      ctx.save();
      ctx.setLineDash([10, 12]);
      ctx.lineDashOffset = -time * 14;
      ctx.strokeStyle = rgba(accent(u, m), 0.28);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(u.x, u.y, range, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (d < 520) label(turretName(u, m), u.x, u.y - TURRET_R - (u.hp < turretSpec(u).hp ? 17 : 8), accent(u, m));
  }
}

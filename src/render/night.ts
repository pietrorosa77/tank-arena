/**
 * Night mode: the world is drawn as usual and then covered with the dark, which every light cuts open. It only changes how a
 * battle looks (nothing in the simulation knows about it), so it can be switched on and off in the middle of one.
 *
 * Tanks have headlights (longer for the player) and a glow of their own, bases are floodlit in their team's colour, lamps stand
 * on the walls, and bonuses, shots, mines, flames, explosions, beams and lava shine in their own way. The light is painted at a
 * fraction of the size of the view (light is soft, so it loses nothing, and it costs far less); coloured glows go on top.
 */
import { clamp, type Vec2 } from '../core/math';
import { hashInts } from '../core/rng';
import { blocksTank, LIQUID, TILE, WALL, type Arena } from '../game/arena';
import { PICKUP_INFO, WEAPONS } from '../game/data';
import { FUEL_COLOR } from '../game/extras';
import { laserArm, PLASMA_COLOR, PLASMA_SPLASH } from '../game/hazards';
import { LASER_COLOR, SENTRY_COLOR } from './hazardArt';
import type { Cam, MatchView } from './view';

/** How dark it is where no light reaches: 0 would be day and 1 pitch black. */
export const NIGHT_DARKNESS = 0.8;
const NIGHT_COLOR = '4, 8, 30';
/** The light is painted at this share of the size of the view. */
const LIGHT_SCALE = 0.4;
/** Lamps on the walls stand at least this many tiles apart. */
export const LAMP_SPACING = 7;

/**
 * Where the lamps of an arena stand: on wall tiles next to open ground that tanks can reach, at least LAMP_SPACING tiles apart,
 * each pushed to the edge of its wall that faces the open ground. The same arena always gets the same lamps.
 */
export function lampSpots(a: Arena): Vec2[] {
  const candidates: { c: number; r: number; dc: number; dr: number; key: number }[] = [];
  for (let r = 0; r < a.rows; r++) {
    for (let c = 0; c < a.cols; c++) {
      if (a.grid[r * a.cols + c] !== WALL) continue;
      for (const [dc, dr] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
        const cc = c + dc;
        const rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= a.cols || rr >= a.rows) continue;
        const i = rr * a.cols + cc;
        if (blocksTank(a.grid[i]!) || !a.reach[i]) continue;
        candidates.push({ c, r, dc, dr, key: hashInts(a.seed, c, r) });
        break;
      }
    }
  }
  candidates.sort((p, q) => p.key - q.key);
  const out: Vec2[] = [];
  const taken: { c: number; r: number }[] = [];
  for (const k of candidates) {
    if (taken.some((t) => Math.abs(t.c - k.c) < LAMP_SPACING && Math.abs(t.r - k.r) < LAMP_SPACING)) continue;
    taken.push(k);
    out.push({ x: (k.c + 0.5 + k.dc * 0.4) * TILE, y: (k.r + 0.5 + k.dr * 0.4) * TILE });
  }
  return out;
}

export class NightLayer {
  private canvas: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  readonly lamps: Vec2[];

  constructor(arena: Arena) {
    this.canvas = document.createElement('canvas');
    this.lctx = this.canvas.getContext('2d')!;
    this.lamps = lampSpots(arena);
  }

  /** Covers the view of camera `cam` (`w` x `h`, drawn from its own corner) with the night. */
  draw(ctx: CanvasRenderingContext2D, view: MatchView, cam: Cam, w: number, h: number): void {
    const m = view.match;
    const lw = Math.max(1, Math.ceil(w * LIGHT_SCALE));
    const lh = Math.max(1, Math.ceil(h * LIGHT_SCALE));
    if (this.canvas.width !== lw || this.canvas.height !== lh) {
      this.canvas.width = lw;
      this.canvas.height = lh;
    }
    const lc = this.lctx;
    const z = cam.zoom;
    const sx = (x: number) => (x - cam.x) * z + w / 2 + cam.shakeX;
    const sy = (y: number) => (y - cam.y) * z + h / 2 + cam.shakeY;
    const visible = (x: number, y: number, r: number) => {
      const X = sx(x);
      const Y = sy(y);
      const R = r * z;
      return X + R > 0 && X - R < w && Y + R > 0 && Y - R < h;
    };

    const tints: { x: number; y: number; r: number; a: number; color: string }[] = [];

    // The dark, then every light cut out of it.
    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, lw, lh);
    lc.fillStyle = `rgba(${NIGHT_COLOR}, ${NIGHT_DARKNESS})`;
    lc.fillRect(0, 0, lw, lh);
    lc.globalCompositeOperation = 'destination-out';
    const k = LIGHT_SCALE;
    const glow = (x: number, y: number, r: number, a: number, color?: string, tint = 0.25) => {
      if (!visible(x, y, r)) return;
      const X = sx(x) * k;
      const Y = sy(y) * k;
      const R = r * z * k;
      const g = lc.createRadialGradient(X, Y, 0, X, Y, R);
      g.addColorStop(0, `rgba(0,0,0,${clamp(a, 0, 1)})`);
      g.addColorStop(0.55, `rgba(0,0,0,${clamp(a * 0.55, 0, 1)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g;
      lc.beginPath();
      lc.arc(X, Y, R, 0, Math.PI * 2);
      lc.fill();
      if (color) tints.push({ x, y, r, a: a * tint, color });
    };
    const cone = (x: number, y: number, angle: number, len: number, spread: number, a: number) => {
      if (!visible(x, y, len)) return;
      const X = sx(x) * k;
      const Y = sy(y) * k;
      const L = len * z * k;
      const g = lc.createRadialGradient(X, Y, 0, X, Y, L);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(0.6, `rgba(0,0,0,${a * 0.6})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g;
      lc.beginPath();
      lc.moveTo(X, Y);
      lc.arc(X, Y, L, angle - spread, angle + spread);
      lc.closePath();
      lc.fill();
    };

    for (const lamp of this.lamps) glow(lamp.x, lamp.y, 210, 0.75, '#ffd890', 0.18);
    for (const b of m.bumpers) glow(b.x, b.y, 70, 0.6 + 0.4 * b.flash, '#8fd8ff', 0.25);
    for (const d of m.defences) {
      const owner = m.tanks[d.team]!;
      if (owner.out) continue;
      if (d.fenceUp) {
        const n = Math.max(8, Math.ceil((Math.PI * 2 * d.ringR) / 90));
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + view.time * 0.2;
          glow(d.base.x + Math.cos(a) * d.ringR, d.base.y + Math.sin(a) * d.ringR, 60, 0.55, owner.color, 0.25);
        }
      }
      glow(d.lock.x, d.lock.y, 62, 0.65, owner.color, 0.3);
      for (const g of d.gens) if (g.alive) glow(g.x, g.y, 55, 0.6, owner.color, 0.35);
      if (m.shieldUp(d.team)) {
        const f = m.flags[d.team]!;
        glow(f.x, f.y, 70, 0.6, owner.color, 0.3);
      }
    }
    for (const ch of m.chickens) if (ch.alive) glow(ch.x, ch.y, 40, 0.5);
    for (const l of m.lasers) {
      glow(l.x, l.y, 80, 0.65, LASER_COLOR, 0.35);
      for (let k = 0; k < l.arms; k++) {
        const arm = laserArm(l, k);
        for (let d = 50; d < l.reach[k]!; d += 55) glow(l.x + Math.cos(arm) * d, l.y + Math.sin(arm) * d, 70, 0.55, LASER_COLOR, 0.3);
      }
    }
    for (const u of m.turrets) {
      if (!u.alive) continue;
      const color = u.team >= 0 ? m.tanks[u.team]!.color : u.kind === 'plasma' ? PLASMA_COLOR : SENTRY_COLOR;
      glow(u.x, u.y, 75, 0.55, color, 0.25);
      if (m.turretAlert(u)) glow(u.x, u.y, 110, 0.5, '#ff4646', 0.25);
      if (u.recoil > 0.5) glow(u.x + Math.cos(u.angle) * 30, u.y + Math.sin(u.angle) * 30, 110, 0.85, '#fff2b0', 0.35);
    }
    if (m.raidKey?.state === 'loose') glow(m.raidKey.x, m.raidKey.y, 75, 0.75, '#ffd36e', 0.35);
    // Teleporters shine in their colours, and fuel tanks have a dull orange glow (a lit one a bright one).
    for (const p of m.pads) glow(p.x, p.y, 90, 0.6 + p.flash * 0.3, p.color, 0.35);
    for (const f of m.fuelTanks) if (f.alive) glow(f.x, f.y, 55, f.fuse >= 0 ? 0.9 : 0.4, FUEL_COLOR, 0.25);
    // The hangars are lit, and shine green while a tank is being mended.
    for (const h of m.hangars) if (!m.tanks[h.team]!.out) glow(h.x, h.y, 80 + 30 * h.lit, 0.5 + 0.35 * h.lit, '#5dff9a', 0.28);
    for (const t of m.tanks) {
      const b = m.baseOf(t.id);
      if (!t.out) glow(b.x, b.y, 120, 0.7, t.color, 0.3);
    }
    if (m.arena.theme === 'lava') {
      const a = m.arena;
      for (let i = 0; i < a.grid.length; i++) {
        if (a.grid[i] !== LIQUID) continue;
        const c = i % a.cols;
        const r = (i - c) / a.cols;
        glow((c + 0.5) * TILE, (r + 0.5) * TILE, TILE * 1.1, 0.55, '#ff6a1a', 0.12);
      }
    }
    for (const t of m.tanks) {
      if (!t.alive) continue;
      const fx = t.x + Math.cos(t.angle) * t.radius;
      const fy = t.y + Math.sin(t.angle) * t.radius;
      cone(fx, fy, t.angle, t.human ? 430 : 320, 0.42, 0.95);
      glow(t.x, t.y, t.human ? 110 : 75, 0.75);
      tints.push({ x: fx + Math.cos(t.angle) * 60, y: fy + Math.sin(t.angle) * 60, r: 90, a: 0.08, color: '#fff2c8' });
      if (t.burnT > 0) glow(t.x, t.y, 90, 0.7, '#ff7a1a', 0.3);
      if (t.shieldT > 0) glow(t.x, t.y, 60, 0.5, '#37d4ff', 0.2);
    }
    for (const f of m.flags) if (f.state === 'dropped') glow(f.x, f.y, 60, 0.7, m.tanks[f.team]!.color, 0.3);
    for (const p of m.pickups) {
      const color = p.kind === 'weapon' ? WEAPONS[p.weapon!].color : PICKUP_INFO[p.kind].color;
      glow(p.x, p.y, 60, 0.7, color, 0.3);
    }
    for (const mine of m.mines) {
      const lit = mine.armT > 0 || Math.sin(view.time * 6 + mine.x) > 0.6;
      if (lit) glow(mine.x, mine.y, 22, 0.6, '#ff3030', 0.4);
    }
    for (const p of m.projectiles) {
      if (p.weapon === 'mortar') glow(p.tx, p.ty, p.plasma ? PLASMA_SPLASH : WEAPONS.mortar.splash, 0.25, p.plasma ? PLASMA_COLOR : '#ff5050', 0.15);
      glow(p.x, p.y, p.weapon === 'flamer' ? 70 : 45, 0.6, p.tint ?? WEAPONS[p.weapon].color, 0.3);
    }
    view.fx.forEachLight((x, y, r, a, color) => glow(x, y, r, a, color, 0.35));

    lc.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.canvas, 0, 0, lw, lh, 0, 0, w, h);

    // Coloured glows on top.
    ctx.globalCompositeOperation = 'lighter';
    for (const t of tints) {
      const X = sx(t.x);
      const Y = sy(t.y);
      const R = t.r * z;
      const g = ctx.createRadialGradient(X, Y, 0, X, Y, R);
      g.addColorStop(0, hexA(t.color, t.a));
      g.addColorStop(1, hexA(t.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(X, Y, R, 0, Math.PI * 2);
      ctx.fill();
    }
    // The lamps themselves.
    ctx.globalCompositeOperation = 'source-over';
    for (const lamp of this.lamps) {
      if (!visible(lamp.x, lamp.y, 10)) continue;
      ctx.fillStyle = '#2a2d33';
      ctx.beginPath();
      ctx.arc(sx(lamp.x), sy(lamp.y), 6 * z, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff4c8';
      ctx.beginPath();
      ctx.arc(sx(lamp.x), sy(lamp.y), 3.5 * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function hexA(hex: string, a: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1)})`;
}

import { WEAPONS, type TankModelId, type WeaponId } from '../game/data';
import { shade } from './color';

export interface TankLook {
  model: TankModelId;
  radius: number;
  color: string;
  angle: number;
  turret: number;
  treadL: number;
  treadR: number;
  recoil: number;
  weapon: WeaponId;
  /** 0 to 1: how white the tank flashes after a hit. */
  flash: number;
  /** 0 (as new) to 1 (about to blow up): how battered the tank looks. */
  damage?: number;
  /** Places the scars differently on every tank. */
  seed?: number;
  /** 0 (on the ground) to 1 (top of a jump): the tank is drawn higher and bigger, with its shadow left behind. */
  lift?: number;
  /** 0 (cold) to 1 (overheated): the barrels glow. */
  heat?: number;
}

/** Draws a tank centred on (x, y), facing `look.angle`, its turret at `look.turret`. */
export function drawTank(ctx: CanvasRenderingContext2D, look: TankLook, x: number, y: number, time: number): void {
  const r = look.radius;
  const lift = look.lift ?? 0;
  ctx.save();
  ctx.translate(x, y);

  // Shadow: it stays on the ground, and slides away from the tank the higher it goes.
  ctx.save();
  ctx.rotate(look.angle);
  ctx.fillStyle = `rgba(0,0,0,${0.3 + lift * 0.1})`;
  ctx.beginPath();
  ctx.roundRect(-r * 1.15 + 4 + lift * 8, -r * 0.95 + 5 + lift * 18, r * 2.3, r * 1.9, r * 0.3);
  ctx.fill();
  ctx.restore();
  if (lift > 0) {
    ctx.translate(0, -lift * 22);
    ctx.scale(1 + lift * 0.3, 1 + lift * 0.3);
  }

  const damage = look.damage ?? 0;
  const seed = look.seed ?? 0;
  ctx.save();
  ctx.rotate(look.angle);
  HULLS[look.model](ctx, look, r, time);
  if (damage > 0.2) drawScars(ctx, r, damage, seed, time, 1.05);
  ctx.restore();

  ctx.save();
  ctx.rotate(look.turret);
  TURRETS[look.model](ctx, look, r, time);
  if (damage > 0.45) drawScars(ctx, r * 0.5, damage - 0.25, seed + 7, time, 1);
  ctx.restore();

  if (look.flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,255,255,${0.55 * look.flash})`;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

type Part = (ctx: CanvasRenderingContext2D, look: TankLook, r: number, time: number) => void;

/** A track along one side: a dark band with moving cleats. */
function track(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, w: number, offset: number): void {
  ctx.fillStyle = '#26272b';
  ctx.beginPath();
  ctx.roundRect(x, y, len, w, w * 0.45);
  ctx.fill();
  ctx.strokeStyle = '#4a4c52';
  ctx.lineWidth = 1.6;
  const gap = 5;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 1, y, len - 2, w);
  ctx.clip();
  ctx.beginPath();
  // Cleats stay put on the ground, so they slide backwards along a hull that moves forwards.
  for (let k = 0; k <= len / gap; k++) {
    const px = x + ((((k * gap - offset) % len) + len) % len);
    ctx.moveTo(px, y + 1);
    ctx.lineTo(px, y + w - 1);
  }
  ctx.stroke();
  ctx.restore();
}

function tracks(ctx: CanvasRenderingContext2D, look: TankLook, len: number, halfW: number, tw: number): void {
  track(ctx, -len / 2, -halfW, len, tw, look.treadL);
  track(ctx, -len / 2, halfW - tw, len, tw, look.treadR);
}

function barrel(ctx: CanvasRenderingContext2D, look: TankLook, from: number, len: number, w: number, y = 0): void {
  const back = look.recoil * 4;
  ctx.fillStyle = '#2f3237';
  ctx.fillRect(from - back, y - w / 2, len, w);
  ctx.fillStyle = shade(look.color, -0.35);
  ctx.fillRect(from - back + 1, y - w / 2 + 1, len - 2, w - 2);
  // Hot guns glow red from the muzzle back.
  const heat = look.heat ?? 0;
  if (heat > 0.3) {
    const k = Math.min(1, (heat - 0.3) / 0.7);
    ctx.fillStyle = `rgba(255,${Math.round(150 - 110 * k)},40,${0.35 + 0.55 * k})`;
    ctx.fillRect(from - back + 1 + len * (1 - k) * 0.6, y - w / 2 + 1, (len - 2) * (0.4 + 0.6 * k), w - 2);
  }
  // The muzzle carries the colour of the weapon in use.
  ctx.fillStyle = WEAPONS[look.weapon].color;
  ctx.fillRect(from - back + len - 4, y - w / 2 - 1, 4, w + 2);
}

const HULLS: Record<TankModelId, Part> = {
  viper(ctx, look, r) {
    tracks(ctx, look, r * 2.2, r * 0.95, r * 0.42);
    ctx.fillStyle = shade(look.color, -0.25);
    ctx.beginPath();
    ctx.moveTo(r * 1.25, 0);
    ctx.lineTo(r * 0.5, -r * 0.7);
    ctx.lineTo(-r * 1.05, -r * 0.62);
    ctx.lineTo(-r * 1.05, r * 0.62);
    ctx.lineTo(r * 0.5, r * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.moveTo(r * 1.0, 0);
    ctx.lineTo(r * 0.4, -r * 0.5);
    ctx.lineTo(-r * 0.9, -r * 0.45);
    ctx.lineTo(-r * 0.9, r * 0.45);
    ctx.lineTo(r * 0.4, r * 0.5);
    ctx.closePath();
    ctx.fill();
    // Racing stripe.
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(-r * 0.9, -r * 0.08, r * 1.7, r * 0.16);
  },
  bulldog(ctx, look, r) {
    tracks(ctx, look, r * 2.3, r * 1.0, r * 0.42);
    ctx.fillStyle = shade(look.color, -0.3);
    ctx.beginPath();
    ctx.roundRect(-r * 1.05, -r * 0.72, r * 2.15, r * 1.44, 3);
    ctx.fill();
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.moveTo(r * 1.0, -r * 0.45);
    ctx.lineTo(r * 1.0, r * 0.45);
    ctx.lineTo(-r * 0.95, r * 0.6);
    ctx.lineTo(-r * 0.95, -r * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = shade(look.color, 0.3);
    ctx.fillRect(r * 0.75, -r * 0.45, r * 0.22, r * 0.9);
    // Exhausts.
    ctx.fillStyle = '#333';
    ctx.fillRect(-r * 1.1, -r * 0.45, r * 0.15, r * 0.2);
    ctx.fillRect(-r * 1.1, r * 0.25, r * 0.15, r * 0.2);
  },
  mammoth(ctx, look, r) {
    tracks(ctx, look, r * 2.35, r * 1.05, r * 0.4);
    // Side skirts.
    ctx.fillStyle = shade(look.color, -0.45);
    ctx.fillRect(-r * 1.1, -r * 1.08, r * 2.2, r * 0.22);
    ctx.fillRect(-r * 1.1, r * 0.86, r * 2.2, r * 0.22);
    ctx.fillStyle = shade(look.color, -0.2);
    ctx.fillRect(-r * 1.1, -r * 0.7, r * 2.2, r * 1.4);
    ctx.fillStyle = look.color;
    ctx.fillRect(-r * 0.95, -r * 0.58, r * 1.9, r * 1.16);
    // Rivets.
    ctx.fillStyle = shade(look.color, -0.45);
    for (let k = -2; k <= 2; k++) {
      ctx.beginPath();
      ctx.arc(k * r * 0.4, -r * 0.5, 1.5, 0, Math.PI * 2);
      ctx.arc(k * r * 0.4, r * 0.5, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  scorpion(ctx, look, r) {
    tracks(ctx, look, r * 2.2, r * 0.98, r * 0.4);
    ctx.fillStyle = shade(look.color, -0.3);
    ctx.beginPath();
    ctx.moveTo(r * 1.15, -r * 0.3);
    ctx.lineTo(r * 1.15, r * 0.3);
    ctx.lineTo(r * 0.6, r * 0.68);
    ctx.lineTo(-r * 1.1, r * 0.68);
    ctx.lineTo(-r * 1.1, -r * 0.68);
    ctx.lineTo(r * 0.6, -r * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.roundRect(-r * 0.95, -r * 0.5, r * 1.9, r * 1.0, 4);
    ctx.fill();
    // Rear rocket pods (the "tail").
    ctx.fillStyle = '#3a3d44';
    ctx.fillRect(-r * 1.25, -r * 0.55, r * 0.45, r * 0.4);
    ctx.fillRect(-r * 1.25, r * 0.15, r * 0.45, r * 0.4);
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath();
    ctx.arc(-r * 1.05, -r * 0.35, 2, 0, Math.PI * 2);
    ctx.arc(-r * 1.05, r * 0.35, 2, 0, Math.PI * 2);
    ctx.fill();
  },
  rhino(ctx, look, r) {
    tracks(ctx, look, r * 2.1, r * 1.0, r * 0.45);
    ctx.fillStyle = shade(look.color, -0.3);
    ctx.fillRect(-r * 1.05, -r * 0.7, r * 1.9, r * 1.4);
    ctx.fillStyle = look.color;
    ctx.fillRect(-r * 0.9, -r * 0.55, r * 1.6, r * 1.1);
    // The dozer blade.
    ctx.fillStyle = '#9aa0a8';
    ctx.beginPath();
    ctx.moveTo(r * 0.95, -r * 1.15);
    ctx.quadraticCurveTo(r * 1.45, 0, r * 0.95, r * 1.15);
    ctx.lineTo(r * 1.1, r * 1.15);
    ctx.quadraticCurveTo(r * 1.62, 0, r * 1.1, -r * 1.15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#555a62';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r * 0.7, -r * 0.6);
    ctx.lineTo(r * 1.05, -r * 0.7);
    ctx.moveTo(r * 0.7, r * 0.6);
    ctx.lineTo(r * 1.05, r * 0.7);
    ctx.stroke();
    // Hazard stripes on the blade.
    ctx.fillStyle = '#ffcc33';
    for (let k = -2; k <= 1; k++) ctx.fillRect(r * 1.18, k * r * 0.45 + 2, 3, r * 0.2);
  },
  phantom(ctx, look, r, time) {
    // Hover pads instead of tracks.
    const glow = 0.6 + 0.4 * Math.sin(time * 14);
    for (const [px, py] of [[0.7, -0.75], [0.7, 0.75], [-0.75, -0.75], [-0.75, 0.75]] as const) {
      ctx.fillStyle = `rgba(110,230,255,${0.35 * glow})`;
      ctx.beginPath();
      ctx.arc(px * r, py * r, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2b3140';
      ctx.beginPath();
      ctx.arc(px * r, py * r, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#7fe8ff';
      ctx.beginPath();
      ctx.arc(px * r, py * r, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = shade(look.color, -0.3);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.2, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = look.color;
    ctx.beginPath();
    ctx.ellipse(r * 0.05, 0, r * 1.0, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(r * 0.05, 0, r * 0.75, r * 0.35, 0, Math.PI * 0.8, Math.PI * 1.2);
    ctx.stroke();
  },
};

const TURRETS: Record<TankModelId, Part> = {
  viper(ctx, look, r) {
    barrel(ctx, look, r * 0.2, r * 1.25, 4);
    ctx.fillStyle = shade(look.color, 0.15);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = shade(look.color, -0.4);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  },
  bulldog(ctx, look, r) {
    barrel(ctx, look, r * 0.3, r * 1.3, 5.5);
    ctx.fillStyle = '#2f3237';
    ctx.fillRect(r * 1.35 - look.recoil * 4, -4.5, 5, 9);
    ctx.fillStyle = shade(look.color, 0.12);
    octagon(ctx, r * 0.58);
    ctx.fill();
    ctx.strokeStyle = shade(look.color, -0.45);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = shade(look.color, -0.2);
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.15, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
  },
  mammoth(ctx, look, r) {
    barrel(ctx, look, r * 0.3, r * 1.25, 5, -r * 0.22);
    barrel(ctx, look, r * 0.3, r * 1.25, 5, r * 0.22);
    ctx.fillStyle = shade(look.color, 0.1);
    ctx.beginPath();
    ctx.roundRect(-r * 0.6, -r * 0.55, r * 1.1, r * 1.1, 4);
    ctx.fill();
    ctx.strokeStyle = shade(look.color, -0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = shade(look.color, -0.25);
    ctx.fillRect(-r * 0.4, -r * 0.2, r * 0.35, r * 0.4);
  },
  scorpion(ctx, look, r) {
    barrel(ctx, look, r * 0.2, r * 1.0, 4);
    ctx.fillStyle = shade(look.color, 0.1);
    ctx.beginPath();
    ctx.roundRect(-r * 0.55, -r * 0.5, r * 0.95, r * 1.0, 3);
    ctx.fill();
    // Launcher tubes.
    ctx.fillStyle = '#25272c';
    for (const [tx, ty] of [[0.15, -0.25], [0.15, 0.25], [-0.25, -0.25], [-0.25, 0.25]] as const) {
      ctx.beginPath();
      ctx.arc(tx * r, ty * r, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  rhino(ctx, look, r) {
    barrel(ctx, look, r * 0.3, r * 0.95, 7);
    ctx.fillStyle = shade(look.color, 0.12);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = shade(look.color, -0.45);
    ctx.lineWidth = 2;
    ctx.stroke();
    // Fuel tank on the back.
    ctx.fillStyle = '#c0392b';
    ctx.beginPath();
    ctx.roundRect(-r * 0.75, -r * 0.2, r * 0.35, r * 0.4, 3);
    ctx.fill();
  },
  phantom(ctx, look, r, time) {
    barrel(ctx, look, r * 0.25, r * 1.05, 4);
    ctx.fillStyle = shade(look.color, 0.15);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.55, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    // The tesla orb.
    const pulse = 0.7 + 0.3 * Math.sin(time * 9);
    ctx.fillStyle = `rgba(111,230,255,${pulse})`;
    ctx.beginPath();
    ctx.arc(-r * 0.05, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(-r * 0.05, 0, r * 0.09, 0, Math.PI * 2);
    ctx.fill();
  },
};

function octagon(ctx: CanvasRenderingContext2D, rad: number): void {
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 8 + (k * Math.PI) / 4;
    if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
}

/** A team flag on a pole, waving. `x, y` is the foot of the pole. */
export function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, time: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(3, 2, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ddd';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -34);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.strokeStyle = shade(color, -0.4);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -34);
  const segs = 6;
  for (let k = 1; k <= segs; k++) {
    const fx = (k / segs) * 24;
    ctx.lineTo(fx, -34 + Math.sin(time * 6 - k * 0.9) * 2.5 * (k / segs));
  }
  for (let k = segs; k >= 0; k--) {
    const fx = (k / segs) * 24;
    ctx.lineTo(fx, -20 + Math.sin(time * 6 - k * 0.9) * 2.5 * (k / segs));
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.arc(0, -35, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A number from 0 to 1 that is always the same for the same seed and index. */
const scar = (seed: number, i: number): number => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Battle damage, drawn over a hull (or a turret) of radius `r` in its own frame: scorch marks from 20 %, dents, scratches and
 * a torn-off plate from 45 %, cracks with embers and dulled paint from 65 %, and flickering flames from 85 %.
 */
function drawScars(ctx: CanvasRenderingContext2D, r: number, damage: number, seed: number, time: number, extent: number): void {
  const d = Math.min(1, damage);
  const at = (i: number) => ({ x: (scar(seed, i) - 0.5) * 1.7 * r * extent, y: (scar(seed, i + 50) - 0.5) * 1.3 * r * extent });
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-r * 1.1 * extent, -r * 0.75 * extent, r * 2.2 * extent, r * 1.5 * extent, r * 0.25);
  ctx.clip();

  // Paint dulled and blackened as the armour goes.
  if (d > 0.65) {
    ctx.fillStyle = `rgba(20,14,10,${(d - 0.65) * 0.9})`;
    ctx.fillRect(-r * 1.2, -r, r * 2.4, r * 2);
  }
  // Scorch marks.
  const scorches = d > 0.65 ? 4 : d > 0.45 ? 3 : 2;
  for (let i = 0; i < scorches; i++) {
    const p = at(i);
    const rad = r * (0.25 + scar(seed, i + 100) * 0.25);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
    g.addColorStop(0, 'rgba(15,10,6,0.75)');
    g.addColorStop(1, 'rgba(15,10,6,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  if (d > 0.45) {
    // A torn-off plate: bare metal with rivet holes.
    const p = at(10);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(scar(seed, 11) * Math.PI);
    ctx.fillStyle = '#7c8088';
    ctx.fillRect(-r * 0.28, -r * 0.18, r * 0.56, r * 0.36);
    ctx.strokeStyle = '#3a3c40';
    ctx.lineWidth = 1;
    ctx.strokeRect(-r * 0.28, -r * 0.18, r * 0.56, r * 0.36);
    ctx.fillStyle = '#2a2b2e';
    for (const [qx, qy] of [[-0.2, -0.1], [0.2, -0.1], [-0.2, 0.1], [0.2, 0.1]] as const) ctx.fillRect(qx * r - 0.8, qy * r - 0.8, 1.6, 1.6);
    ctx.restore();
    // Dents and scratches.
    ctx.strokeStyle = 'rgba(220,225,235,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const q = at(20 + i);
      const a = scar(seed, 30 + i) * Math.PI;
      const len = r * (0.25 + scar(seed, 40 + i) * 0.3);
      ctx.moveTo(q.x, q.y);
      ctx.lineTo(q.x + Math.cos(a) * len, q.y + Math.sin(a) * len);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 3; i++) {
      const q = at(60 + i);
      ctx.beginPath();
      ctx.ellipse(q.x, q.y, r * 0.12, r * 0.08, scar(seed, 70 + i) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (d > 0.65) {
    // Cracks, with embers glowing in them.
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 2; i++) {
      const q = at(80 + i);
      let x = q.x;
      let y = q.y;
      ctx.strokeStyle = '#120c08';
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (scar(seed, 90 + i * 10 + k) - 0.5) * r * 0.5;
        y += (scar(seed, 120 + i * 10 + k) - 0.5) * r * 0.5;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      const glow = 0.5 + 0.5 * Math.sin(time * 7 + i * 2 + seed);
      ctx.fillStyle = `rgba(255,${120 + Math.round(glow * 80)},40,${0.5 + glow * 0.4})`;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 1.6 + glow, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (d > 0.85) {
    // Small flames licking out of the wreck-to-be.
    const p = at(150);
    const f = 0.6 + 0.4 * Math.sin(time * 18 + seed);
    ctx.fillStyle = `rgba(255,140,30,${0.7 * f})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.22 * f, r * 0.14 * f, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,230,120,${0.8 * f})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 0.07 * f, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
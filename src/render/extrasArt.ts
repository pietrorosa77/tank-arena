import { FUEL, FUEL_COLOR, HANGAR, hangarFrame, inHangar, PAD_R, RECALL_TIME, type FuelTank, type Hangar, type Pad } from '../game/extras';
import type { Match } from '../game/match';
import { rgba } from './color';

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

const FONT = '"Segoe UI", system-ui, sans-serif';
const REPAIR_COLOR = '#5dff9a';

const near = (x: number, y: number, r: number, v: WorldRect) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;

/** What lies on the ground: the hangars, the pads, and the fuel tanks standing on it. */
export function drawExtrasGround(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const h of m.hangars) if (near(h.x, h.y, 70, v)) drawHangarFloor(ctx, m, h, time);
  for (const p of m.pads) if (near(p.x, p.y, 70, v)) drawPad(ctx, m, p, time);
  for (const f of m.fuelTanks) if (near(f.x, f.y, 40, v)) drawFuel(ctx, f, time);
}

/** Over the tanks: the gear of the hangars (the posts and beams, and the repair arm). */
export function drawExtrasAir(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const h of m.hangars) if (near(h.x, h.y, 70, v)) drawHangarGear(ctx, m, h, time);
}

/** A band of hazard stripes, in the frame of the bay. */
function stripes(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#1d212b';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#dcae2e';
  for (let k = -h; k < w + h; k += 10) {
    ctx.beginPath();
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + 5, y + h);
    ctx.lineTo(x + k + 5 + h, y);
    ctx.lineTo(x + k + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** The floor of a hangar: steel plating with hazard stripes along the sides and the back, a green cross, and the open side towards the flag. */
function drawHangarFloor(ctx: CanvasRenderingContext2D, m: Match, h: Hangar, time: number): void {
  const owner = m.tanks[h.team]!;
  const { hd, hw } = HANGAR;
  const lit = h.lit;
  ctx.save();
  ctx.translate(h.x, h.y);
  // The bay's own frame: x runs from the open side (-hd) to the back wall (hd), y across.
  ctx.rotate(h.angle);
  ctx.globalAlpha = owner.out ? 0.35 : 1;
  ctx.fillStyle = 'rgba(8,11,20,0.82)';
  ctx.beginPath();
  ctx.roundRect(-hd - 3, -hw - 3, hd * 2 + 6, hw * 2 + 6, 6);
  ctx.fill();
  ctx.fillStyle = `rgba(${Math.round(40 + 14 * lit)},${Math.round(52 + 46 * lit)},${Math.round(72 + 6 * lit)},0.92)`;
  ctx.beginPath();
  ctx.roundRect(-hd, -hw, hd * 2, hw * 2, 4);
  ctx.fill();
  // Seams between the plates.
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -hd + 14; x < hd - 6; x += 14) {
    ctx.moveTo(x, -hw + 5);
    ctx.lineTo(x, hw - 5);
  }
  ctx.moveTo(-hd, 0);
  ctx.lineTo(hd - 5, 0);
  ctx.stroke();
  stripes(ctx, -hd, -hw, hd * 2, 5);
  stripes(ctx, -hd, hw - 5, hd * 2, 5);
  stripes(ctx, hd - 5, -hw + 5, 5, hw * 2 - 10);
  // The open side: a threshold in the colour of the base, and chevrons that flow in.
  ctx.fillStyle = rgba(owner.color, 0.9);
  ctx.fillRect(-hd - 1, -hw + 5, 3, hw * 2 - 10);
  ctx.strokeStyle = rgba(owner.color, 0.55);
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const x = -hd + 8 + ((k * 14 + time * 18) % 42);
    ctx.globalAlpha = (owner.out ? 0.35 : 1) * Math.min(1, (hd - 8 - x) / 10 + 0.3) * 0.9;
    ctx.beginPath();
    ctx.moveTo(x - 3, -6);
    ctx.lineTo(x + 2, 0);
    ctx.lineTo(x - 3, 6);
    ctx.stroke();
  }
  ctx.globalAlpha = owner.out ? 0.35 : 1;
  // The green cross painted on the floor, which shines while a tank is mended.
  if (lit > 0.02) {
    const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 34);
    g.addColorStop(0, rgba(REPAIR_COLOR, 0.4 * lit));
    g.addColorStop(1, rgba(REPAIR_COLOR, 0));
    ctx.fillStyle = g;
    ctx.fillRect(-34, -34, 68, 68);
  }
  const glow = 0.3 + 0.55 * lit + 0.08 * Math.sin(time * 3);
  ctx.strokeStyle = rgba(REPAIR_COLOR, glow);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = rgba(REPAIR_COLOR, glow);
  ctx.fillRect(-2.5, -9, 5, 18);
  ctx.fillRect(-9, -2.5, 18, 5);
  ctx.restore();
}

/** The posts with their beacons, the beam along the back, and the arm that works on the tank while it is mended. */
function drawHangarGear(ctx: CanvasRenderingContext2D, m: Match, h: Hangar, time: number): void {
  const owner = m.tanks[h.team]!;
  const { hd, hw } = HANGAR;
  const lit = h.lit;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(h.angle);
  ctx.globalAlpha = owner.out ? 0.35 : 1;
  // The beam along the back wall.
  ctx.fillStyle = '#323c50';
  ctx.fillRect(hd - 1, -hw - 3, 9, hw * 2 + 6);
  ctx.fillStyle = '#5a6882';
  ctx.fillRect(hd - 1, -hw - 3, 3, hw * 2 + 6);
  ctx.fillStyle = rgba(owner.color, 0.85);
  ctx.fillRect(hd + 5, -hw + 6, 2, hw * 2 - 12);
  // A scan line sweeps the tank being mended.
  if (lit > 0.05) {
    const x = -hd + 4 + ((time * 46) % (hd * 2 - 8));
    ctx.fillStyle = rgba(REPAIR_COLOR, 0.32 * lit);
    ctx.fillRect(x - 1.5, -hw + 6, 3, hw * 2 - 12);
  }
  // The arm: folded into a corner while nothing is being mended, over the tank while it is.
  const tank = owner.alive && owner.repairing ? hangarFrame(h, owner) : null;
  const park = { x: hd - 12, y: hw - 14 };
  const work = tank ? { x: Math.max(-hd + 8, Math.min(hd - 8, tank.u + Math.sin(time * 3.1) * 7)), y: Math.max(-hw + 8, Math.min(hw - 8, tank.v + Math.cos(time * 2.3) * 6)) } : park;
  const head = { x: park.x + (work.x - park.x) * lit, y: park.y + (work.y - park.y) * lit };
  ctx.strokeStyle = '#2b3345';
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(hd + 3, 0);
  ctx.lineTo(head.x, head.y);
  ctx.stroke();
  ctx.strokeStyle = '#7a879e';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(hd + 3, 0);
  ctx.lineTo(head.x, head.y);
  ctx.stroke();
  ctx.fillStyle = '#2b3345';
  ctx.beginPath();
  ctx.arc(hd + 3, 0, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8bd33';
  ctx.beginPath();
  ctx.arc(head.x, head.y, 4, 0, Math.PI * 2);
  ctx.fill();
  if (lit > 0.3) {
    // A welding spark at the tip, and a few flying off.
    ctx.fillStyle = `rgba(215,255,235,${0.6 + 0.4 * Math.random()})`;
    ctx.beginPath();
    ctx.arc(head.x, head.y, 2.5 + Math.random() * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba('#ffe9a0', 0.8);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = Math.random() * Math.PI * 2;
      const d = 5 + Math.random() * 8;
      ctx.moveTo(head.x + Math.cos(a) * 3, head.y + Math.sin(a) * 3);
      ctx.lineTo(head.x + Math.cos(a) * d, head.y + Math.sin(a) * d);
    }
    ctx.stroke();
  }
  // The four posts, with a beacon each: amber and slow while idle, green and quick while a tank is mended.
  for (const [px, py] of [[-hd, -hw], [-hd, hw], [hd, -hw], [hd, hw]] as const) {
    ctx.fillStyle = '#2b3345';
    ctx.beginPath();
    ctx.arc(px, py, 5.2, 0, Math.PI * 2);
    ctx.fill();
    const busy = lit > 0.05;
    const on = busy ? Math.sin(time * 9 + px + py) > -0.3 : Math.sin(time * 2 + px) > 0.55;
    ctx.fillStyle = busy ? (on ? REPAIR_COLOR : '#1d5a3a') : on ? '#ffb02e' : '#5a4310';
    ctx.beginPath();
    ctx.arc(px, py, 2.7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawPad(ctx: CanvasRenderingContext2D, m: Match, p: Pad, time: number): void {
  const r = PAD_R;
  const home = p.kind === 'home';
  ctx.save();
  ctx.translate(p.x, p.y);
  // The plate, and a glow that breathes.
  ctx.fillStyle = 'rgba(8,12,22,0.6)';
  ctx.beginPath();
  ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
  ctx.fill();
  const pulse = 0.5 + 0.2 * Math.sin(time * 3 + p.x * 0.01) + p.flash * 0.5;
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.95);
  g.addColorStop(0, rgba(p.color, Math.min(0.95, pulse)));
  g.addColorStop(1, rgba(p.color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rgba(p.color, 0.95);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  // Turning dashes: a portal swirls one way, a recall pad the other.
  ctx.save();
  ctx.rotate(time * (home ? -0.9 : 1.6));
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = rgba(p.color, 0.8);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.setLineDash([]);
  if (home) drawHouse(ctx, p.color);
  else drawPortal(ctx, p.color, time);
  // Used a moment ago: a ring that spreads.
  if (p.flash > 0) {
    ctx.strokeStyle = rgba('#ffffff', p.flash * 0.8);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.1 + (1 - p.flash) * 0.9), 0, Math.PI * 2);
    ctx.stroke();
  }
  // A tank charging on a recall pad: a ring fills up.
  if (home) {
    const charging = m.tanks.find((t) => t.alive && t.recallT > 0 && Math.hypot(t.x - p.x, t.y - p.y) <= r + t.radius);
    if (charging) {
      ctx.strokeStyle = rgba(charging.color, 0.95);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, charging.recallT / RECALL_TIME));
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A little house: where a recall pad leads. */
function drawHouse(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = rgba(color, 0.95);
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(-10, -1);
  ctx.lineTo(-7, -1);
  ctx.lineTo(-7, 8);
  ctx.lineTo(7, 8);
  ctx.lineTo(7, -1);
  ctx.lineTo(10, -1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(8,12,22,0.85)';
  ctx.fillRect(-2.5, 2, 5, 6);
}

/** Two swirling arcs: the other end is somewhere else. */
function drawPortal(ctx: CanvasRenderingContext2D, color: string, time: number): void {
  ctx.save();
  ctx.rotate(-time * 2.4);
  ctx.strokeStyle = rgba('#ffffff', 0.85);
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    ctx.rotate(Math.PI);
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 0.85);
    ctx.stroke();
  }
  ctx.fillStyle = rgba(color, 0.95);
  ctx.beginPath();
  ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawFuel(ctx: CanvasRenderingContext2D, f: FuelTank, time: number): void {
  const r = FUEL.r;
  if (!f.alive) {
    // A scorch mark, and a ring that fills up as the tank is replaced.
    ctx.fillStyle = 'rgba(18,14,12,0.2)';
    ctx.beginPath();
    ctx.arc(f.x, f.y, r + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(FUEL_COLOR, 0.5);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(f.x, f.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, 1 - f.respawnT / FUEL.respawn));
    ctx.stroke();
    return;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.beginPath();
  ctx.ellipse(f.x + 3, f.y + 5, r + 1, r - 1, 0, 0, Math.PI * 2);
  ctx.fill();
  // The drum: orange steel with a darker rim and two hoops.
  const g = ctx.createRadialGradient(f.x - 5, f.y - 5, 2, f.x, f.y, r + 2);
  g.addColorStop(0, '#ffb26b');
  g.addColorStop(0.55, '#d9611f');
  g.addColorStop(1, '#7c2f0d');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3b1707';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(60,20,8,0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(f.x, f.y, r * 0.62, 0, Math.PI * 2);
  ctx.stroke();
  // The cap, and the warning flame.
  ctx.fillStyle = '#4a4d55';
  ctx.beginPath();
  ctx.arc(f.x + 6, f.y - 6, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.moveTo(f.x, f.y - 7);
  ctx.bezierCurveTo(f.x + 5, f.y - 2, f.x + 5, f.y + 4, f.x, f.y + 6);
  ctx.bezierCurveTo(f.x - 5, f.y + 4, f.x - 5, f.y - 2, f.x, f.y - 7);
  ctx.fill();
  // Battered: soot, and a small flame licking out.
  if (f.hp < FUEL.hp) {
    ctx.fillStyle = `rgba(20,10,5,${0.5 * (1 - f.hp / FUEL.hp)})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (f.fuse >= 0) {
    // Lit: it flickers white and red, and swells.
    const blink = Math.sin(time * 60) > 0;
    ctx.fillStyle = blink ? 'rgba(255,255,255,0.75)' : 'rgba(255,60,30,0.6)';
    ctx.beginPath();
    ctx.arc(f.x, f.y, r + 2 + (1 - f.fuse / FUEL.fuse) * 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (f.flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${f.flash * 0.6})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Over the arena: the names of what is near the viewer, and how far a fuel tank's blast reaches. */
export function drawExtrasLabels(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, me: number, time: number): void {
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
  for (const p of m.pads) {
    if (!near(p.x, p.y, 50, v) || Math.hypot(p.x - viewer.x, p.y - viewer.y) > 420) continue;
    // The name is for finding a pad: with the viewer's tank on it, it would only sit on top of the tank's own.
    if (Math.hypot(p.x - viewer.x, p.y - viewer.y) < PAD_R + viewer.radius) continue;
    if (p.kind === 'link') label('TELEPORTER', p.x, p.y - PAD_R - 8, p.color);
    else label(viewer.recallCd > 0 ? `RECALL ${Math.ceil(viewer.recallCd)}s` : 'RECALL', p.x, p.y - PAD_R - 8, viewer.recallCd > 0 ? '#9aa4b8' : p.color);
  }
  // The viewer's own hangar, under it: how the repair is going, or what to do to get one.
  const mine = m.hangarOf(viewer.id);
  if (mine && near(mine.x, mine.y, 90, v) && Math.hypot(mine.x - viewer.x, mine.y - viewer.y) < 520) {
    const inside = inHangar(mine, viewer);
    const hurt = viewer.armour < viewer.maxArmour - 0.5;
    const ey = Math.abs(Math.cos(mine.angle)) * HANGAR.hw + Math.abs(Math.sin(mine.angle)) * HANGAR.hd;
    const text = viewer.repairing ? `REPAIRING ${Math.floor((100 * viewer.armour) / viewer.maxArmour)}%` : inside && hurt ? 'HOLD STILL TO REPAIR' : 'HANGAR';
    label(text, mine.x, mine.y + ey + 17, viewer.repairing ? REPAIR_COLOR : inside && hurt ? '#ffd23f' : '#9fb3d8');
  }
  for (const f of m.fuelTanks) {
    if (!f.alive || !near(f.x, f.y, FUEL.blast + 10, v)) continue;
    const d = Math.hypot(f.x - viewer.x, f.y - viewer.y);
    if (d < 360) {
      // How far the blast reaches: stay outside it when somebody shoots.
      ctx.save();
      ctx.setLineDash([8, 10]);
      ctx.lineDashOffset = time * 12;
      ctx.strokeStyle = rgba(FUEL_COLOR, 0.3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(f.x, f.y, FUEL.blast, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (d < 230) label('FUEL', f.x, f.y - FUEL.r - 7, FUEL_COLOR);
  }
}

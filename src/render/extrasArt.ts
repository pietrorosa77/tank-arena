import { FUEL, FUEL_COLOR, PAD_R, RECALL_TIME, type FuelTank, type Pad } from '../game/extras';
import type { Match } from '../game/match';
import { rgba } from './color';

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

const FONT = '"Segoe UI", system-ui, sans-serif';

const near = (x: number, y: number, r: number, v: WorldRect) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;

/** What lies on the ground: the pads, and the fuel tanks standing on it. */
export function drawExtrasGround(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const p of m.pads) if (near(p.x, p.y, 70, v)) drawPad(ctx, m, p, time);
  for (const f of m.fuelTanks) if (near(f.x, f.y, 40, v)) drawFuel(ctx, f, time);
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

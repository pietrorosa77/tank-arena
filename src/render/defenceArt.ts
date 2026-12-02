import type { Match } from '../game/match';
import { BALLOON_R, CHICKEN_R, GEN_HP, GEN_R, SHIELD_R, type Chicken, type Defence } from '../game/defences';
import { blocksTank, tileAt } from '../game/arena';
import { rgba, shade } from './color';

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

const FONT = '"Segoe UI", system-ui, sans-serif';

const near = (x: number, y: number, r: number, v: WorldRect) => x + r > v.x0 && x - r < v.x1 && y + r > v.y0 && y - r < v.y1;

/** The posts of a fence: every ~46 px along the ring, except where a wall stands. */
function posts(m: Match, d: Defence): { x: number; y: number; ok: boolean }[] {
  const n = Math.max(12, Math.ceil((Math.PI * 2 * d.ringR) / 46));
  const out: { x: number; y: number; ok: boolean }[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = d.base.x + Math.cos(a) * d.ringR;
    const y = d.base.y + Math.sin(a) * d.ringR;
    out.push({ x, y, ok: !blocksTank(tileAt(m.arena, x, y)) });
  }
  return out;
}

/** What stands on the ground: bumpers, fences, generators and chickens. */
export function drawDefencesGround(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const b of m.bumpers) {
    if (!near(b.x, b.y, b.r + 10, v)) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.arc(b.x + 4, b.y + 5, b.r, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(b.x - 6, b.y - 6, 2, b.x, b.y, b.r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.5, '#8fd8ff');
    g.addColorStop(1, '#2a6c9c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8f6ff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
    if (b.flash > 0) {
      ctx.strokeStyle = `rgba(160,235,255,${b.flash})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 6 + (1 - b.flash) * 10, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (const d of m.defences) {
    const owner = m.tanks[d.team]!;
    if (owner.out || !near(d.base.x, d.base.y, d.ringR + 20, v)) continue;
    const up = d.fenceUp;
    const ps = posts(m, d);
    // The electric arcs between posts.
    if (up) {
      for (const [w, c] of [[6, rgba(owner.color, 0.35)], [2, 'rgba(230,250,255,0.9)']] as const) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        for (let k = 0; k < ps.length; k++) {
          const p = ps[k]!;
          const q = ps[(k + 1) % ps.length]!;
          if (!p.ok || !q.ok) continue;
          ctx.moveTo(p.x, p.y);
          const mx = (p.x + q.x) / 2;
          const my = (p.y + q.y) / 2;
          const j = Math.sin(time * 40 + k * 3.7) * 4;
          ctx.lineTo(mx + j, my - j);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
      }
    } else {
      ctx.setLineDash([4, 8]);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(d.base.x, d.base.y, d.ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const p of ps) {
      if (!p.ok) continue;
      ctx.fillStyle = '#2b2d33';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = up ? owner.color : '#555';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Generators, beaming power to the shield.
    for (const gen of d.gens) {
      if (gen.alive) {
        if (m.shieldUp(d.team)) {
          ctx.strokeStyle = rgba(owner.color, 0.25 + 0.2 * Math.sin(time * 6 + gen.x));
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(gen.x, gen.y);
          ctx.lineTo(d.base.x, d.base.y);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(gen.x + 3, gen.y + 4, GEN_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a3d44';
        ctx.beginPath();
        ctx.arc(gen.x, gen.y, GEN_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = shade(owner.color, -0.3);
        ctx.lineWidth = 2;
        ctx.stroke();
        // The crystal on top.
        const pulse = 0.7 + 0.3 * Math.sin(time * 5 + gen.y);
        ctx.fillStyle = rgba(owner.color, pulse);
        ctx.beginPath();
        ctx.moveTo(gen.x, gen.y - 9);
        ctx.lineTo(gen.x + 6, gen.y);
        ctx.lineTo(gen.x, gen.y + 9);
        ctx.lineTo(gen.x - 6, gen.y);
        ctx.closePath();
        ctx.fill();
        if (gen.hp < GEN_HP) {
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(gen.x - 14, gen.y - 24, 28, 4);
          ctx.fillStyle = '#6fe6ff';
          ctx.fillRect(gen.x - 14, gen.y - 24, (28 * Math.max(0, gen.hp)) / GEN_HP, 4);
        }
      } else {
        ctx.fillStyle = '#26282d';
        for (let k = 0; k < 5; k++) ctx.fillRect(gen.x - 10 + ((k * 7) % 18), gen.y - 6 + ((k * 5) % 12), 5, 4);
      }
    }
    if (d.fenceUp && d.task === 'chicken' && d.chicken?.alive) drawChicken(ctx, d.chicken, owner.color, time);
  }
}

function drawChicken(ctx: CanvasRenderingContext2D, ch: Chicken, color: string, time: number): void {
  ctx.save();
  ctx.translate(ch.x, ch.y);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(2, 4, CHICKEN_R, CHICKEN_R * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(ch.angle);
  // Legs, running.
  const s = Math.sin(ch.step * 0.25) * 4;
  ctx.strokeStyle = '#e8a020';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2, -3);
  ctx.lineTo(-2 + s, -6);
  ctx.moveTo(-2, 3);
  ctx.lineTo(-2 - s, 6);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(-1, 0, CHICKEN_R, CHICKEN_R * 0.75, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f0f0f0';
  ctx.beginPath();
  ctx.arc(7, 0, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e8a020';
  ctx.beginPath();
  ctx.moveTo(11, -1.5);
  ctx.lineTo(14, 0);
  ctx.lineTo(11, 1.5);
  ctx.fill();
  ctx.fillStyle = '#e53935';
  ctx.beginPath();
  ctx.arc(7, -3, 2, 0, Math.PI * 2);
  ctx.fill();
  // A scarf in its team's colour.
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(7, 0, 5, Math.PI * 0.6, Math.PI * 1.4);
  ctx.stroke();
  ctx.restore();
  void time;
}

/** What floats above: flag shields and balloons. */
export function drawDefencesAir(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const d of m.defences) {
    const owner = m.tanks[d.team]!;
    if (owner.out) continue;
    const f = m.flags[d.team]!;
    if (m.shieldUp(d.team) && near(f.x, f.y, SHIELD_R, v)) {
      const g = ctx.createRadialGradient(f.x, f.y, SHIELD_R * 0.3, f.x, f.y, SHIELD_R);
      g.addColorStop(0, rgba(owner.color, 0.05));
      g.addColorStop(1, rgba(owner.color, 0.32));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, SHIELD_R, 0, Math.PI * 2);
      ctx.fill();
      // A honeycomb shimmer.
      ctx.save();
      ctx.beginPath();
      ctx.arc(f.x, f.y, SHIELD_R, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = rgba('#ffffff', 0.15 + 0.1 * Math.sin(time * 3));
      ctx.lineWidth = 1;
      for (let row = -3; row <= 3; row++) {
        for (let col = -3; col <= 3; col++) {
          const hx = f.x + col * 14 + (row % 2) * 7;
          const hy = f.y + row * 12;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            const px = hx + Math.cos(a) * 7;
            const py = hy + Math.sin(a) * 7;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.strokeStyle = rgba(owner.color, 0.7 + 0.3 * Math.sin(time * 5));
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(f.x, f.y, SHIELD_R, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (d.fenceUp && d.task === 'balloons') {
      for (const b of d.balloons) {
        if (!b.alive || !near(b.x, b.y, 40, v)) continue;
        const bob = Math.sin(time * 2 + b.phase) * 4;
        const y = b.y - 14 + bob;
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(b.x + 6, b.y + 8, 8, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(b.x, y + BALLOON_R);
        ctx.quadraticCurveTo(b.x + 5, y + BALLOON_R + 10, b.x, b.y + 6);
        ctx.stroke();
        const g = ctx.createRadialGradient(b.x - 4, y - 5, 1, b.x, y, BALLOON_R);
        g.addColorStop(0, shade(owner.color, 0.6));
        g.addColorStop(1, owner.color);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(b.x, y, BALLOON_R * 0.85, BALLOON_R, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = shade(owner.color, -0.3);
        ctx.beginPath();
        ctx.moveTo(b.x - 3, y + BALLOON_R + 2);
        ctx.lineTo(b.x + 3, y + BALLOON_R + 2);
        ctx.lineTo(b.x, y + BALLOON_R - 2);
        ctx.fill();
      }
    }
  }
}

/** Over each base: what it takes to get in, as seen by `me` (-1 for nobody in particular). */
export function drawDefenceLabels(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, me: number, time: number): void {
  ctx.textAlign = 'center';
  for (const d of m.defences) {
    const owner = m.tanks[d.team]!;
    if (owner.out || !near(d.base.x, d.base.y, d.ringR + 30, v)) continue;
    const mine = d.team === me;
    const lines: [string, string][] = [];
    if (d.fenceUp) {
      if (mine) lines.push(['YOUR FENCE IS UP', '#5dff9a']);
      else if (d.task === 'balloons') lines.push([`FENCE: POP ${d.balloons.filter((b) => b.alive).length} ${owner.name.toUpperCase()} BALLOONS`, owner.color]);
      else lines.push([`FENCE: RUN OVER ${owner.name.toUpperCase()}'S CHICKEN`, owner.color]);
    } else lines.push([`FENCE DOWN ${Math.ceil(d.fenceT)}s`, mine ? '#ff6b6b' : '#ffd23f']);
    if (m.flags[d.team]!.state === 'home') {
      if (m.shieldUp(d.team)) {
        if (!mine) lines.push([`SHIELD: DESTROY ${d.gens.filter((g) => g.alive).length} GENERATORS OR BEAT ${owner.name.toUpperCase()}`, '#6fe6ff']);
      } else lines.push([`SHIELD DOWN ${Math.ceil(d.shieldT)}s`, mine ? '#ff6b6b' : '#ffd23f']);
    }
    const y0 = d.base.y - d.ringR - 10 - (lines.length - 1) * 14;
    lines.forEach(([text, color], i) => {
      ctx.font = `bold 11px ${FONT}`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(text, d.base.x, y0 + i * 14);
      ctx.globalAlpha = i === 0 && !d.fenceUp ? 0.8 + 0.2 * Math.sin(time * 6) : 1;
      ctx.fillStyle = color;
      ctx.fillText(text, d.base.x, y0 + i * 14);
      ctx.globalAlpha = 1;
    });
  }
}

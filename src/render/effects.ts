import type { Vec2 } from '../core/math';

type Kind = 'smoke' | 'spark' | 'fire' | 'debris' | 'ring' | 'flash' | 'text' | 'snow';

interface Particle {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  rot: number;
  spin: number;
  text?: string;
}

interface Beam {
  weapon: 'railgun' | 'tesla';
  points: Vec2[];
  life: number;
  max: number;
  /** Jagged offsets for lightning, fixed per beam. */
  jag: number[];
}

const MAX_PARTICLES = 1400;

/** Short-lived visual effects in world space. */
export class Effects {
  private ps: Particle[] = [];
  private beams: Beam[] = [];
  /** Screen shake strength in px, decaying. */
  shake = 0;

  private add(p: Omit<Particle, 'rot' | 'spin'> & Partial<Pick<Particle, 'rot' | 'spin'>>): void {
    if (this.ps.length >= MAX_PARTICLES) this.ps.shift();
    this.ps.push({ rot: 0, spin: 0, ...p });
  }

  explosion(x: number, y: number, radius: number, color: string): void {
    const big = radius >= 60;
    this.add({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0.18, max: 0.18, size: radius * 1.3, color: '#fff6d0' });
    this.add({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0.35, max: 0.35, size: radius, color });
    const n = big ? 26 : 12;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * radius * 2.2;
      this.add({ kind: 'fire', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35 + Math.random() * 0.35, max: 0.7, size: 6 + Math.random() * radius * 0.25, color });
    }
    for (let i = 0; i < n / 2; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * radius;
      this.add({ kind: 'smoke', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.8 + Math.random() * 0.9, max: 1.7, size: 8 + Math.random() * radius * 0.3, color: '#3a3a3a' });
    }
    this.sparks(x, y, '#ffd27a', big ? 18 : 8, radius * 5);
    this.shake = Math.min(14, this.shake + radius / (big ? 6 : 12));
  }

  sparks(x: number, y: number, color: string, n: number, speed = 260): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.add({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.15 + Math.random() * 0.25, max: 0.4, size: 2, color });
    }
  }

  debris(x: number, y: number, color: string, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 220;
      this.add({ kind: 'debris', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.5, max: 1, size: 3 + Math.random() * 4, color, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 20 });
    }
  }

  smoke(x: number, y: number, size = 7, color = '#555'): void {
    this.add({ kind: 'smoke', x, y, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20 - 10, life: 0.8 + Math.random() * 0.6, max: 1.4, size, color });
  }

  fire(x: number, y: number, vx: number, vy: number, color?: string): void {
    this.add({ kind: 'fire', x, y, vx, vy, life: 0.25, max: 0.25, size: 7 + Math.random() * 5, color: color ?? (Math.random() < 0.5 ? '#ff7a1a' : '#ffcf3f') });
  }

  /** A ring that spreads from (x, y) to `radius`: a landing, or a pad being used. */
  ring(x: number, y: number, radius: number, color: string): void {
    this.add({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0.4, max: 0.4, size: radius, color });
  }

  muzzle(x: number, y: number, angle: number, color: string, size = 1): void {
    this.add({ kind: 'flash', x: x + Math.cos(angle) * 4, y: y + Math.sin(angle) * 4, vx: 0, vy: 0, life: 0.06, max: 0.06, size: 14 * size, color });
    for (let i = 0; i < 3; i++) this.smoke(x, y, 4 * size, '#777');
  }

  /** A trail puff behind a rocket, or a glint behind a frost orb. */
  trail(x: number, y: number, color: string): void {
    this.add({ kind: 'smoke', x, y, vx: 0, vy: 0, life: 0.45, max: 0.45, size: 4, color });
  }

  text(x: number, y: number, text: string, color: string): void {
    this.add({ kind: 'text', x, y, vx: 0, vy: -40, life: 1.1, max: 1.1, size: 14, color, text });
  }

  beam(weapon: 'railgun' | 'tesla', points: Vec2[]): void {
    const max = weapon === 'railgun' ? 0.35 : 0.18;
    const jag = Array.from({ length: 40 }, () => (Math.random() - 0.5) * 2);
    this.beams.push({ weapon, points, life: max, max, jag });
    if (weapon === 'railgun') this.shake = Math.min(14, this.shake + 3);
  }

  /** The effects that give off light, for the night: flashes, fire, rings and beams. */
  forEachLight(fn: (x: number, y: number, radius: number, alpha: number, color: string) => void): void {
    for (const p of this.ps) {
      const k = p.life / p.max;
      if (p.kind === 'flash') fn(p.x, p.y, p.size * 2.2, k, p.color);
      else if (p.kind === 'fire') fn(p.x, p.y, p.size * 3, k * 0.5, '#ff8a3d');
      else if (p.kind === 'ring') fn(p.x, p.y, p.size * 1.6, k * 0.8, p.color);
    }
    for (const b of this.beams) {
      const k = b.life / b.max;
      const color = b.weapon === 'railgun' ? '#ff6bf2' : '#6fe6ff';
      for (let i = 0; i < b.points.length - 1; i++) {
        const a = b.points[i]!;
        const z = b.points[i + 1]!;
        const n = Math.max(1, Math.ceil(Math.hypot(z.x - a.x, z.y - a.y) / 70));
        for (let s = 0; s <= n; s++) fn(a.x + ((z.x - a.x) * s) / n, a.y + ((z.y - a.y) * s) / n, 60, k * 0.8, color);
      }
    }
  }

  update(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 30);
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.ps.splice(i, 1);
        continue;
      }
      const drag = p.kind === 'smoke' ? 2 : p.kind === 'fire' ? 4 : p.kind === 'debris' ? 3 : 1.5;
      p.vx *= Math.exp(-drag * dt);
      p.vy *= Math.exp(-drag * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i]!;
      b.life -= dt;
      if (b.life <= 0) this.beams.splice(i, 1);
      else if (b.weapon === 'tesla') for (let k = 0; k < b.jag.length; k++) b.jag[k] = (Math.random() - 0.5) * 2;
    }
  }

  /** Smoke and debris go under the tanks; fire, sparks, flashes and text over them. */
  drawUnder(ctx: CanvasRenderingContext2D): void {
    for (const p of this.ps) {
      const k = p.life / p.max;
      if (p.kind === 'smoke') {
        ctx.globalAlpha = 0.35 * k;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.8 - k), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'debris') {
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, (p.size * 2) / 3);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawOver(ctx: CanvasRenderingContext2D): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.ps) {
      const k = p.life / p.max;
      switch (p.kind) {
        case 'fire':
          ctx.globalAlpha = 0.8 * k;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + k * 0.6), 0, Math.PI * 2);
          ctx.fill();
          break;
        case 'spark':
          ctx.globalAlpha = k;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
          ctx.stroke();
          break;
        case 'flash': {
          ctx.globalAlpha = k;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
          g.addColorStop(0, p.color);
          g.addColorStop(1, 'rgba(255,200,120,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'ring':
          ctx.globalAlpha = k * 0.8;
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 3 * k + 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (1.1 - k * 0.7), 0, Math.PI * 2);
          ctx.stroke();
          break;
      }
    }
    for (const b of this.beams) this.drawBeam(ctx, b);
    ctx.globalCompositeOperation = 'source-over';
    for (const p of this.ps) {
      if (p.kind !== 'text') continue;
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 2);
      ctx.font = `bold ${p.size}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(p.text!, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text!, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawBeam(ctx: CanvasRenderingContext2D, b: Beam): void {
    const k = b.life / b.max;
    if (b.weapon === 'railgun') {
      const [p0, p1] = [b.points[0]!, b.points[1]!];
      for (const [w, c] of [[10 * k, 'rgba(255,107,242,0.35)'], [4 * k, 'rgba(255,170,250,0.8)'], [1.5, 'rgba(255,255,255,0.95)']] as const) {
        ctx.globalAlpha = k;
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      return;
    }
    // Lightning: jagged lines between the points.
    ctx.globalAlpha = Math.min(1, k * 2);
    for (const [w, c] of [[6, 'rgba(111,230,255,0.35)'], [2, 'rgba(220,250,255,0.95)']] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      let j = 0;
      for (let i = 0; i < b.points.length - 1; i++) {
        const a = b.points[i]!;
        const z = b.points[i + 1]!;
        const dx = z.x - a.x;
        const dy = z.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const segs = Math.max(3, Math.floor(len / 18));
        ctx.moveTo(a.x, a.y);
        for (let s = 1; s < segs; s++) {
          const t = s / segs;
          const off = b.jag[j++ % b.jag.length]! * 9;
          ctx.lineTo(a.x + dx * t + nx * off, a.y + dy * t + ny * off);
        }
        ctx.lineTo(z.x, z.y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

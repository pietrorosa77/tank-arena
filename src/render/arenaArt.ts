import { hashInts } from '../core/rng';
import { BRIDGE, CRATE, LIQUID, MUD, TILE, WALL, type Arena } from '../game/arena';
import { THEMES, type Theme } from '../game/data';
import { rgba, shade } from './color';

const rnd = (seed: number, ...v: number[]): number => hashInts(seed, ...v) / 4294967296;

/**
 * The arena's ground, walls and crates painted once into an off-screen canvas. Broken crates are repainted tile by tile,
 * and scorch marks and track prints are stamped into it as the match goes on.
 */
export class ArenaCanvas {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private theme: Theme;
  /** The liquid tiles, for the shimmer drawn over them every frame. */
  readonly liquids: number[] = [];

  constructor(readonly arena: Arena) {
    this.theme = THEMES[arena.theme];
    this.canvas = document.createElement('canvas');
    this.canvas.width = arena.w;
    this.canvas.height = arena.h;
    this.ctx = this.canvas.getContext('2d')!;
    for (let i = 0; i < arena.grid.length; i++) if (arena.grid[i] === LIQUID || arena.grid[i] === BRIDGE) this.liquids.push(i);
    this.paintAll();
  }

  private paintAll(): void {
    const a = this.arena;
    for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) this.paintGround(c, r);
    for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) this.paintShadow(c, r);
    for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) this.paintSolid(c, r);
    this.paintBases();
  }

  /** Repaints the tiles that changed (broken crates). */
  refresh(): void {
    const a = this.arena;
    while (a.dirty.length) {
      const i = a.dirty.pop()!;
      const c = i % a.cols;
      const r = (i - c) / a.cols;
      const ctx = this.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.rect(c * TILE, r * TILE, TILE, TILE);
      ctx.clip();
      this.paintGround(c, r);
      for (const [dc, dr] of [[0, 0], [-1, 0], [0, -1], [-1, -1]] as const) this.paintShadow(c + dc, r + dr);
      // Splinters where the crate was.
      for (let k = 0; k < 9; k++) {
        const x = c * TILE + rnd(i, k, 1) * TILE;
        const y = r * TILE + rnd(i, k, 2) * TILE;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rnd(i, k, 3) * Math.PI);
        ctx.fillStyle = k % 2 ? '#7a5230' : '#5c3b20';
        ctx.fillRect(-5, -1.5, 10, 3);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private type(c: number, r: number): number {
    const a = this.arena;
    if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return WALL;
    return a.grid[r * a.cols + c]!;
  }

  private paintGround(c: number, r: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const s = this.arena.seed;
    const x = c * TILE;
    const y = r * TILE;
    const t = this.type(c, r);
    ctx.fillStyle = (c + r) % 2 ? th.ground[0] : th.ground[1];
    if (th.id === 'city') ctx.fillStyle = th.ground[(Math.floor(c / 2) + Math.floor(r / 2)) % 2]!;
    ctx.fillRect(x, y, TILE, TILE);
    // Specks and texture.
    for (let k = 0; k < 7; k++) {
      ctx.fillStyle = rgba(th.speck, 0.5);
      const sz = 1 + rnd(s, c, r, k) * 3;
      ctx.fillRect(x + rnd(s, c, r, k, 1) * TILE, y + rnd(s, c, r, k, 2) * TILE, sz, sz);
    }
    if (th.id === 'jungle' && rnd(s, c, r, 9) < 0.3) {
      // Tufts of grass.
      ctx.strokeStyle = shade(th.ground[0], 0.18);
      ctx.lineWidth = 1.5;
      const gx = x + rnd(s, c, r, 10) * TILE;
      const gy = y + rnd(s, c, r, 11) * TILE;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + k * 3, gy - 6);
        ctx.stroke();
      }
    }
    if (th.id === 'moon' && rnd(s, c, r, 12) < 0.12) {
      const cx = x + 10 + rnd(s, c, r, 13) * (TILE - 20);
      const cy = y + 10 + rnd(s, c, r, 14) * (TILE - 20);
      const rad = 4 + rnd(s, c, r, 15) * 6;
      ctx.fillStyle = shade(th.ground[0], -0.15);
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = shade(th.ground[0], 0.15);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, Math.PI * 0.1, Math.PI * 1.1);
      ctx.stroke();
    }
    if (th.id === 'city' && c % 6 === 0) {
      // Faded road markings.
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x + TILE / 2 - 2, y + 8, 4, TILE - 16);
    }
    if (th.id === 'lava' && rnd(s, c, r, 16) < 0.15) {
      ctx.strokeStyle = 'rgba(255,90,30,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x + rnd(s, c, r, 17) * TILE, y + rnd(s, c, r, 18) * TILE);
      ctx.lineTo(x + rnd(s, c, r, 19) * TILE, y + rnd(s, c, r, 20) * TILE);
      ctx.stroke();
    }

    if (t === MUD) this.paintMud(c, r);
    if (t === LIQUID || t === BRIDGE) this.paintLiquid(c, r);
    if (t === BRIDGE) this.paintBridge(c, r);
  }

  private paintMud(c: number, r: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const x = c * TILE;
    const y = r * TILE;
    const s = this.arena.seed;
    ctx.fillStyle = rgba(th.mud, 0.85);
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 2, TILE - 4, TILE - 4, 14);
    ctx.fill();
    ctx.fillStyle = shade(th.mud, th.id === 'snow' ? 0.4 : -0.2);
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.ellipse(x + 8 + rnd(s, c, r, k, 30) * (TILE - 16), y + 8 + rnd(s, c, r, k, 31) * (TILE - 16), 5, 3, rnd(s, c, r, k) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (th.id === 'snow') {
      // Ice: a shine instead of puddles.
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + TILE - 14);
      ctx.lineTo(x + 22, y + 12);
      ctx.stroke();
    }
  }

  private paintLiquid(c: number, r: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const x = c * TILE;
    const y = r * TILE;
    const g = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
    g.addColorStop(0, th.liquid[0]);
    g.addColorStop(1, shade(th.liquid[0], -0.15));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, TILE, TILE);
    // Shore where the liquid meets the ground.
    const shore = th.id === 'lava' ? '#2a1a14' : shade(th.ground[0], -0.25);
    ctx.fillStyle = shore;
    const isLiquid = (cc: number, rr: number) => {
      const t = this.type(cc, rr);
      return t === LIQUID || t === BRIDGE || t === WALL;
    };
    if (!isLiquid(c, r - 1)) ctx.fillRect(x, y, TILE, 4);
    if (!isLiquid(c, r + 1)) ctx.fillRect(x, y + TILE - 4, TILE, 4);
    if (!isLiquid(c - 1, r)) ctx.fillRect(x, y, 4, TILE);
    if (!isLiquid(c + 1, r)) ctx.fillRect(x + TILE - 4, y, 4, TILE);
  }

  private paintBridge(c: number, r: number): void {
    const ctx = this.ctx;
    const x = c * TILE;
    const y = r * TILE;
    const vertical = this.type(c, r - 1) === BRIDGE || this.type(c, r + 1) === BRIDGE;
    const horizontal = this.type(c - 1, r) === BRIDGE || this.type(c + 1, r) === BRIDGE;
    const stone = this.theme.id === 'city' || this.theme.id === 'moon';
    ctx.fillStyle = stone ? '#8d8f96' : '#8a5a32';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = stone ? '#6c6e75' : '#5e3b1e';
    ctx.lineWidth = 2;
    const planksAcross = vertical && !horizontal;
    for (let k = 0; k <= TILE; k += 8) {
      ctx.beginPath();
      if (planksAcross) {
        ctx.moveTo(x, y + k);
        ctx.lineTo(x + TILE, y + k);
      } else {
        ctx.moveTo(x + k, y);
        ctx.lineTo(x + k, y + TILE);
      }
      ctx.stroke();
    }
  }

  private paintShadow(c: number, r: number): void {
    const t = this.type(c, r);
    if (t !== WALL && t !== CRATE) return;
    if (c <= 0 || r <= 0 || c >= this.arena.cols - 1 || r >= this.arena.rows - 1) {
      if (t === WALL) return;
    }
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    const off = t === WALL ? 9 : 6;
    ctx.fillRect(c * TILE + off, r * TILE + off, TILE, TILE);
  }

  private paintSolid(c: number, r: number): void {
    const t = this.type(c, r);
    if (t === WALL) this.paintWall(c, r);
    else if (t === CRATE) this.paintCrate(c, r);
  }

  private paintWall(c: number, r: number): void {
    const ctx = this.ctx;
    const th = this.theme;
    const s = this.arena.seed;
    const x = c * TILE;
    const y = r * TILE;
    const [mid, dark, light] = th.wall;
    switch (th.id) {
      case 'jungle': {
        // Dense hedges and trees.
        ctx.fillStyle = dark;
        ctx.fillRect(x, y, TILE, TILE);
        for (let k = 0; k < 4; k++) {
          const cx = x + 10 + rnd(s, c, r, k, 40) * (TILE - 20);
          const cy = y + 10 + rnd(s, c, r, k, 41) * (TILE - 20);
          const rad = 12 + rnd(s, c, r, k, 42) * 8;
          ctx.fillStyle = k % 2 ? mid : light;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = rgba(light, 0.5);
        ctx.beginPath();
        ctx.arc(x + 16, y + 14, 6, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      case 'city': {
        ctx.fillStyle = dark;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = mid;
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        ctx.fillStyle = light;
        ctx.fillRect(x + 2, y + 2, TILE - 4, 4);
        // Rooftop details: vents and windows of light.
        ctx.fillStyle = shade(dark, -0.2);
        const k = Math.floor(rnd(s, c, r, 43) * 3);
        if (k === 0) ctx.fillRect(x + 12, y + 14, 14, 10);
        else if (k === 1) {
          ctx.beginPath();
          ctx.arc(x + TILE / 2, y + TILE / 2, 8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(255,220,120,0.35)';
          ctx.fillRect(x + 10, y + 12, 8, 8);
          ctx.fillRect(x + 26, y + 26, 8, 8);
        }
        return;
      }
      case 'snow': {
        const g = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
        g.addColorStop(0, light);
        g.addColorStop(1, mid);
        ctx.fillStyle = g;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.ellipse(x + TILE / 2, y + 10, TILE / 2 - 2, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        return;
      }
      default: {
        // Rock: a bevelled block with cracks.
        ctx.fillStyle = dark;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = mid;
        ctx.fillRect(x + 3, y + 3, TILE - 6, TILE - 6);
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.moveTo(x + 3, y + 3);
        ctx.lineTo(x + TILE - 3, y + 3);
        ctx.lineTo(x + TILE - 8, y + 8);
        ctx.lineTo(x + 8, y + 8);
        ctx.lineTo(x + 8, y + TILE - 8);
        ctx.lineTo(x + 3, y + TILE - 3);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = shade(dark, -0.2);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const sx = x + 12 + rnd(s, c, r, 44) * 20;
        ctx.moveTo(sx, y + 10);
        ctx.lineTo(sx + 6, y + 22);
        ctx.lineTo(sx - 2, y + 34);
        ctx.stroke();
        if (th.id === 'lava') {
          ctx.strokeStyle = 'rgba(255,110,40,0.5)';
          ctx.stroke();
        }
      }
    }
  }

  private paintCrate(c: number, r: number): void {
    const ctx = this.ctx;
    const x = c * TILE + 4;
    const y = r * TILE + 4;
    const w = TILE - 8;
    const metal = this.theme.id === 'moon' || this.theme.id === 'city';
    const base = metal ? '#7b8796' : '#b07a43';
    const edge = metal ? '#4c5563' : '#6e4522';
    ctx.fillStyle = base;
    ctx.fillRect(x, y, w, w);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, w - 3);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 3, y + 3);
    ctx.lineTo(x + w - 3, y + w - 3);
    ctx.moveTo(x + w - 3, y + 3);
    ctx.lineTo(x + 3, y + w - 3);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, y, w, 3);
  }

  private paintBases(): void {
    const ctx = this.ctx;
    for (const b of this.arena.bases) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  /** A burn mark where something blew up. */
  scorch(x: number, y: number, radius: number): void {
    const ctx = this.ctx;
    const t = this.arena.grid[Math.floor(y / TILE) * this.arena.cols + Math.floor(x / TILE)];
    if (t === WALL || t === LIQUID) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, 'rgba(20,12,8,0.45)');
    g.addColorStop(1, 'rgba(20,12,8,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  /** The prints of a tank's tracks. */
  tracks(x: number, y: number, angle: number, halfWidth: number): void {
    const t = this.arena.grid[Math.floor(y / TILE) * this.arena.cols + Math.floor(x / TILE)];
    if (t === BRIDGE || t === LIQUID) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = this.theme.id === 'snow' ? 'rgba(90,110,140,0.16)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(-2, -halfWidth - 2, 4, 5);
    ctx.fillRect(-2, halfWidth - 3, 4, 5);
    ctx.restore();
  }
}

/** A small picture of an arena, for the setup screen and the minimap. */
export function drawArenaMap(ctx: CanvasRenderingContext2D, a: Arena, x: number, y: number, w: number, h: number): void {
  const th = THEMES[a.theme];
  const sx = w / a.cols;
  const sy = h / a.rows;
  ctx.fillStyle = th.ground[0];
  ctx.fillRect(x, y, w, h);
  for (let r = 0; r < a.rows; r++) {
    for (let c = 0; c < a.cols; c++) {
      const t = a.grid[r * a.cols + c];
      if (t === WALL) ctx.fillStyle = th.wall[1];
      else if (t === CRATE) ctx.fillStyle = '#9a6a3a';
      else if (t === LIQUID) ctx.fillStyle = th.liquid[0];
      else if (t === BRIDGE) ctx.fillStyle = '#8a5a32';
      else if (t === MUD) ctx.fillStyle = th.mud;
      else continue;
      ctx.fillRect(x + c * sx, y + r * sy, Math.ceil(sx), Math.ceil(sy));
    }
  }
}

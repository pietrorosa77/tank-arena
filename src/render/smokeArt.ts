import type { Match } from '../game/match';
import { smokeCover, smokeRadius, smokeThin, type SmokeCloud } from '../game/smoke';
import { rgba } from './color';

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

/** How many soft puffs a cloud is made of. */
const PUFFS = 15;

let sprite: HTMLCanvasElement | null = null;

/** One soft grey puff, painted once and stamped everywhere a cloud needs it. */
function puff(): HTMLCanvasElement {
  if (sprite) return sprite;
  const size = 96;
  sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const g = sprite.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(236,239,245,0.95)');
  grad.addColorStop(0.5, 'rgba(206,212,224,0.7)');
  grad.addColorStop(1, 'rgba(176,184,200,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return sprite;
}

/** A steady pseudo-random number from 0 to 1 for a puff of a cloud, so that a cloud keeps its shape from frame to frame. */
const rand = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The clouds, over the tanks and the shells: thick in the middle, drifting and billowing. */
export function drawSmoke(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, time: number): void {
  for (const c of m.smokes) {
    const r = smokeRadius(c);
    if (c.x + r < v.x0 - 40 || c.x - r > v.x1 + 40 || c.y + r < v.y0 - 40 || c.y - r > v.y1 + 40) continue;
    drawCloud(ctx, c, r, time);
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, c: SmokeCloud, r: number, time: number): void {
  const img = puff();
  const thin = smokeThin(c);
  ctx.save();
  for (let i = 0; i < PUFFS; i++) {
    const seed = c.id * 53 + i * 7;
    // Each puff circles slowly round the middle at its own pace, and swells and shrinks a little.
    const ang = rand(seed) * Math.PI * 2 + time * (rand(seed + 1) - 0.5) * 0.9;
    const dist = Math.sqrt(rand(seed + 2)) * r * 0.58;
    const size = r * (0.3 + rand(seed + 3) * 0.24) * (1 + 0.08 * Math.sin(time * 1.7 + i));
    ctx.globalAlpha = 0.78 * thin * (0.75 + rand(seed + 4) * 0.25);
    ctx.drawImage(img, c.x + Math.cos(ang) * dist - size, c.y + Math.sin(ang) * dist - size, size * 2, size * 2);
  }
  ctx.restore();
}

/** Over the arena: how far the cover of the viewer's own cloud reaches. */
export function drawSmokeLabels(ctx: CanvasRenderingContext2D, m: Match, v: WorldRect, me: number, time: number): void {
  const viewer = me >= 0 ? m.tanks[me] : undefined;
  if (!viewer) return;
  for (const c of m.smokes) {
    if (c.owner !== viewer.id || c.x < v.x0 - 100 || c.x > v.x1 + 100 || c.y < v.y0 - 100 || c.y > v.y1 + 100) continue;
    const cover = smokeCover(c);
    if (cover < 8) continue;
    ctx.save();
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -time * 10;
    ctx.strokeStyle = rgba('#dfe6f2', 0.4);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.x, c.y, cover, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

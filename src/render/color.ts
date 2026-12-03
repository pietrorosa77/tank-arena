/** Small colour helpers for the procedural art. */

export function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = Number.parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (v: number): string => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');

/** Lighter (amount > 0) or darker (amount < 0) version of a colour; amount from -1 to 1. */
export function shade(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  return `#${toHex(r + (t - r) * k)}${toHex(g + (t - g) * k)}${toHex(b + (t - b) * k)}`;
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Green to yellow to red as a fraction goes from 1 to 0. */
export function healthColor(f: number): string {
  if (f > 0.6) return '#4dff7a';
  if (f > 0.3) return '#ffd23f';
  return '#ff4d4d';
}

/** Yellow to orange to red as the guns heat up (a fraction from 0 to 1). */
export function heatColor(f: number): string {
  if (f < 0.5) return '#ffd23f';
  if (f < 0.8) return '#ff9a2b';
  return '#ff4030';
}

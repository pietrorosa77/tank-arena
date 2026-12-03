import { clamp, type Vec2 } from '../core/math';
import { hashInts, Rng } from '../core/rng';
import { ARENA_PRESETS, LAYOUT_ORDER, THEME_ORDER, THEMES, type LayoutId, type ThemeId } from './data';

/** The arena is a grid of square tiles of this many pixels. */
export const TILE = 48;

export const FLOOR = 0;
export const WALL = 1;
export const CRATE = 2;
export const LIQUID = 3;
export const MUD = 4;
export const BRIDGE = 5;

export const CRATE_HP = 40;

export interface Arena {
  name: string;
  layout: LayoutId;
  theme: ThemeId;
  seed: number;
  cols: number;
  rows: number;
  /** Size in pixels. */
  w: number;
  h: number;
  grid: Uint8Array;
  crateHp: Float32Array;
  /** Centre of each base, in pixels. */
  bases: Vec2[];
  /** 1 for the tiles a tank can reach from the bases. */
  reach: Uint8Array;
  /** Tiles whose type changed (a crate blown up) since the renderer last looked. */
  dirty: number[];
}

export interface ArenaOptions {
  layout: LayoutId;
  theme: ThemeId;
  seed: number;
  /** How many bases (one per tank). */
  count: number;
  name?: string;
}

export const blocksTank = (t: number): boolean => t === WALL || t === CRATE || t === LIQUID;
export const blocksShot = (t: number): boolean => t === WALL || t === CRATE;

export function arenaSize(count: number): { cols: number; rows: number } {
  if (count <= 2) return { cols: 44, rows: 32 };
  if (count <= 4) return { cols: 54, rows: 38 };
  if (count <= 6) return { cols: 66, rows: 46 };
  return { cols: 76, rows: 54 };
}

/** How big an arena is next to the old four-tank one, for the layouts that scale their features with the room. */
const roomScale = (a: Arena): number => (a.cols * a.rows) / 936;

/** Picks the layout and theme of an arena from a preset id, or at random for 'random'. */
export function resolveArena(presetId: string, seed: number): { layout: LayoutId; theme: ThemeId; name: string } {
  const preset = ARENA_PRESETS.find((p) => p.id === presetId);
  if (preset) return { layout: preset.layout, theme: preset.theme, name: preset.name };
  const rng = new Rng(hashInts(seed, 77));
  const layout = rng.pick(LAYOUT_ORDER);
  const theme = rng.pick(THEME_ORDER);
  const name = `${THEMES[theme].name} ${layout[0]!.toUpperCase()}${layout.slice(1)}`;
  return { layout, theme, name };
}

export function generateArena(opts: ArenaOptions): Arena {
  const { cols, rows } = arenaSize(opts.count);
  const rng = new Rng(hashInts(opts.seed, opts.count, LAYOUT_ORDER.indexOf(opts.layout)));
  const grid = new Uint8Array(cols * rows);
  const a: Arena = {
    name: opts.name ?? `${THEMES[opts.theme].name} ${opts.layout}`,
    layout: opts.layout,
    theme: opts.theme,
    seed: opts.seed,
    cols,
    rows,
    w: cols * TILE,
    h: rows * TILE,
    grid,
    crateHp: new Float32Array(cols * rows),
    bases: [],
    reach: new Uint8Array(cols * rows),
    dirty: [],
  };

  const baseTiles = placeBases(cols, rows, opts.count);
  LAYOUTS[opts.layout](a, rng, baseTiles);

  // The border is always a wall.
  for (let c = 0; c < cols; c++) {
    set(a, c, 0, WALL);
    set(a, c, rows - 1, WALL);
  }
  for (let r = 0; r < rows; r++) {
    set(a, 0, r, WALL);
    set(a, cols - 1, r, WALL);
  }

  // A clean pad around every base.
  for (const b of baseTiles) {
    for (let dr = -3; dr <= 3; dr++) {
      for (let dc = -3; dc <= 3; dc++) {
        if (dc * dc + dr * dr > 11) continue;
        const c = b.c + dc;
        const r = b.r + dr;
        if (c > 0 && r > 0 && c < cols - 1 && r < rows - 1) set(a, c, r, FLOOR);
      }
    }
  }

  connectBases(a, baseTiles);

  for (let i = 0; i < grid.length; i++) if (grid[i] === CRATE) a.crateHp[i] = CRATE_HP;
  a.bases = baseTiles.map((b) => ({ x: (b.c + 0.5) * TILE, y: (b.r + 0.5) * TILE }));
  computeReach(a);
  return a;
}

interface Cell {
  c: number;
  r: number;
}

function placeBases(cols: number, rows: number, count: number): Cell[] {
  const cx = cols / 2;
  const cy = rows / 2;
  const rx = cols / 2 - 4;
  const ry = rows / 2 - 4;
  const out: Cell[] = [];
  for (let i = 0; i < count; i++) {
    const ang = Math.PI + (i * Math.PI * 2) / count + (count === 4 ? Math.PI / 4 : 0);
    // Push the points towards the corners of the rectangle so they use the room well.
    const ex = Math.cos(ang);
    const ey = Math.sin(ang);
    const k = 1 / Math.max(Math.abs(ex), Math.abs(ey));
    const sx = ex * Math.min(k, 1.25);
    const sy = ey * Math.min(k, 1.25);
    out.push({ c: Math.floor(clamp(cx + sx * rx, 3, cols - 4)), r: Math.floor(clamp(cy + sy * ry, 3, rows - 4)) });
  }
  return out;
}

const idx = (a: Arena, c: number, r: number): number => r * a.cols + c;

function set(a: Arena, c: number, r: number, t: number): void {
  if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return;
  a.grid[idx(a, c, r)] = t;
}

function get(a: Arena, c: number, r: number): number {
  if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return WALL;
  return a.grid[idx(a, c, r)]!;
}

function fillRect(a: Arena, c0: number, r0: number, w: number, h: number, t: number): void {
  for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) set(a, c, r, t);
}

function fillCircle(a: Arena, cc: number, cr: number, rad: number, t: number, only?: number): void {
  for (let r = Math.floor(cr - rad); r <= Math.ceil(cr + rad); r++) {
    for (let c = Math.floor(cc - rad); c <= Math.ceil(cc + rad); c++) {
      const dx = c - cc;
      const dy = r - cr;
      if (dx * dx + dy * dy <= rad * rad && (only === undefined || get(a, c, r) === only)) set(a, c, r, t);
    }
  }
}

/** Puts a tile at (c, r) and its mirror images, so that the arena is fair. */
function mirror4(a: Arena, c: number, r: number, t: number): void {
  set(a, c, r, t);
  set(a, a.cols - 1 - c, r, t);
  set(a, c, a.rows - 1 - r, t);
  set(a, a.cols - 1 - c, a.rows - 1 - r, t);
}

function nearBase(bases: Cell[], c: number, r: number, d: number): boolean {
  return bases.some((b) => Math.abs(b.c - c) <= d && Math.abs(b.r - r) <= d);
}

function sprinkle(a: Arena, rng: Rng, bases: Cell[], t: number, chance: number, onlyFloor = true): void {
  for (let r = 1; r < a.rows - 1; r++) {
    for (let c = 1; c < a.cols - 1; c++) {
      if (onlyFloor && get(a, c, r) !== FLOOR) continue;
      if (nearBase(bases, c, r, 4)) continue;
      if (rng.chance(chance)) set(a, c, r, t);
    }
  }
}

function mudPatches(a: Arena, rng: Rng, n: number): void {
  for (let i = 0; i < Math.round(n * roomScale(a)); i++) {
    const c = rng.int(2, a.cols - 3);
    const r = rng.int(2, a.rows - 3);
    fillCircle(a, c, r, rng.range(1.2, 2.4), MUD, FLOOR);
  }
}

type LayoutFn = (a: Arena, rng: Rng, bases: Cell[]) => void;

const LAYOUTS: Record<LayoutId, LayoutFn> = {
  fortress(a, rng, bases) {
    const { cols, rows } = a;
    const fw = Math.floor(cols / 3);
    const fh = Math.floor(rows / 3);
    const c0 = Math.floor((cols - fw) / 2);
    const r0 = Math.floor((rows - fh) / 2);
    fillRect(a, c0, r0, fw, 1, WALL);
    fillRect(a, c0, r0 + fh - 1, fw, 1, WALL);
    fillRect(a, c0, r0, 1, fh, WALL);
    fillRect(a, c0 + fw - 1, r0, 1, fh, WALL);
    // Four gates.
    const mc = Math.floor(cols / 2);
    const mr = Math.floor(rows / 2);
    fillRect(a, mc - 1, r0, 2, 1, FLOOR);
    fillRect(a, mc - 1, r0 + fh - 1, 2, 1, FLOOR);
    fillRect(a, c0, mr - 1, 1, 2, FLOOR);
    fillRect(a, c0 + fw - 1, mr - 1, 1, 2, FLOOR);
    // Corner towers.
    for (const [c, r] of [[c0, r0], [c0 + fw - 2, r0], [c0, r0 + fh - 2], [c0 + fw - 2, r0 + fh - 2]] as const) fillRect(a, c, r, 2, 2, WALL);
    // Crates in the courtyard.
    fillRect(a, mc - 1, mr - 1, 2, 2, CRATE);
    // L-shaped bunkers outside, mirrored: more of them in a bigger arena, but fewer for its size, so there is room between them.
    const n = Math.round(rng.int(3, 5) * Math.sqrt(roomScale(a)));
    for (let i = 0; i < n; i++) {
      const c = rng.int(3, Math.floor(cols / 2) - 3);
      const r = rng.int(3, Math.floor(rows / 2) - 3);
      if (c >= c0 - 1 && r >= r0 - 1) continue;
      const len = rng.int(2, 4);
      for (let k = 0; k < len; k++) {
        mirror4(a, c + k, r, WALL);
        mirror4(a, c, r + k, WALL);
      }
    }
    sprinkle(a, rng, bases, CRATE, 0.025);
    mudPatches(a, rng, 3);
  },

  maze(a, rng, bases) {
    // Pillars every four tiles, and walls between some of them: corridors three tiles wide, with plenty of gaps to slip through.
    const step = 4;
    for (let r = step; r < a.rows - 1; r += step) {
      for (let c = step; c < a.cols - 1; c += step) {
        set(a, c, r, WALL);
        if (rng.chance(0.32) && c + step < a.cols - 1) for (let k = 1; k < step; k++) set(a, c + k, r, rng.chance(0.15) ? CRATE : WALL);
        if (rng.chance(0.32) && r + step < a.rows - 1) for (let k = 1; k < step; k++) set(a, c, r + k, rng.chance(0.15) ? CRATE : WALL);
      }
    }
    sprinkle(a, rng, bases, CRATE, 0.015);
    // Frozen puddles to slide on.
    mudPatches(a, rng, 4);
  },

  islands(a, rng, bases) {
    fillRect(a, 1, 1, a.cols - 2, a.rows - 2, LIQUID);
    const islands: Cell[] = [...bases, { c: Math.floor(a.cols / 2), r: Math.floor(a.rows / 2) }];
    for (const b of bases) fillCircle(a, b.c, b.r, 4.6, FLOOR);
    fillCircle(a, a.cols / 2, a.rows / 2, 5, FLOOR);
    const extra = Math.round(rng.int(3, 6) * Math.sqrt(roomScale(a)) * 1.3);
    for (let i = 0; i < extra; i++) {
      const c = rng.int(4, a.cols - 5);
      const r = rng.int(4, a.rows - 5);
      islands.push({ c, r });
      fillCircle(a, c, r, rng.range(3, 5), FLOOR);
    }
    // Bridges: a spanning tree over the islands, each joined to the nearest one already joined.
    const joined = [islands[0]!];
    const left = islands.slice(1);
    while (left.length) {
      let best = 0;
      let bestJ = joined[0]!;
      let bestD = Infinity;
      for (let i = 0; i < left.length; i++) {
        for (const j of joined) {
          const d = Math.abs(left[i]!.c - j.c) + Math.abs(left[i]!.r - j.r);
          if (d < bestD) {
            bestD = d;
            best = i;
            bestJ = j;
          }
        }
      }
      const from = left.splice(best, 1)[0]!;
      bridge(a, from, bestJ);
      joined.push(from);
    }
    // Extra bridges for loops, so that an island can be left by more than one way.
    const loops = Math.max(2, Math.round(Math.sqrt(roomScale(a)) * 2));
    for (let i = 0; i < loops; i++) bridge(a, rng.pick(islands), rng.pick(islands));
    sprinkle(a, rng, bases, CRATE, 0.035);
    sprinkle(a, rng, bases, WALL, 0.012);
  },

  rubble(a, rng, bases) {
    const clusters = Math.floor((a.cols * a.rows) / 58);
    for (let i = 0; i < clusters; i++) {
      const c = rng.int(2, a.cols - 3);
      const r = rng.int(2, a.rows - 3);
      if (nearBase(bases, c, r, 4)) continue;
      const kind = rng.next();
      if (kind < 0.35) {
        // A ruined building: a broken rectangle of walls.
        const w = rng.int(3, 5);
        const h = rng.int(3, 4);
        for (let k = 0; k < w; k++) {
          if (rng.chance(0.75)) set(a, c + k, r, WALL);
          if (rng.chance(0.75)) set(a, c + k, r + h - 1, WALL);
        }
        for (let k = 0; k < h; k++) {
          if (rng.chance(0.6)) set(a, c, r + k, WALL);
          if (rng.chance(0.6)) set(a, c + w - 1, r + k, WALL);
        }
      } else {
        fillCircle(a, c, r, rng.range(0.6, 1.6), CRATE, FLOOR);
      }
    }
    mudPatches(a, rng, 5);
  },

  pillars(a, rng, bases) {
    // Pillars every six tiles: wide lanes between them.
    for (let r = 3; r < a.rows - 3; r += 6) {
      for (let c = 3; c < a.cols - 3; c += 6) {
        if (nearBase(bases, c, r, 3)) continue;
        const roll = rng.next();
        if (roll < 0.6) fillRect(a, c, r, 2, 2, WALL);
        else if (roll < 0.85) fillCircle(a, c + 0.5, r + 0.5, 1.6, LIQUID);
        else fillRect(a, c, r, 2, 2, CRATE);
      }
    }
    // A pool of lava (or whatever the theme has) in the middle.
    fillCircle(a, a.cols / 2 - 0.5, a.rows / 2 - 0.5, 2.2 + Math.sqrt(roomScale(a)) * 0.6, LIQUID);
    sprinkle(a, rng, bases, CRATE, 0.018);
    mudPatches(a, rng, 3);
  },

  canyon(a, rng, bases) {
    // A winding chasm across the middle, with bridges.
    const vertical = rng.chance(0.5);
    const len = vertical ? a.rows : a.cols;
    const span = vertical ? a.cols : a.rows;
    let pos = span / 2 + rng.range(-2, 2);
    const bridges = new Set<number>();
    const nb = Math.round(rng.int(3, 4) * Math.sqrt(roomScale(a)));
    for (let i = 0; i < nb; i++) bridges.add(Math.floor(((i + 0.5) * len) / nb) + rng.int(-1, 1));
    for (let k = 1; k < len - 1; k++) {
      pos = clamp(pos + rng.range(-0.8, 0.8), span / 2 - 4, span / 2 + 4);
      const p0 = Math.floor(pos - 1.2);
      for (let w = 0; w < 3; w++) {
        const isBridge = bridges.has(k) || bridges.has(k - 1);
        const t = isBridge ? BRIDGE : LIQUID;
        if (vertical) set(a, p0 + w, k, t);
        else set(a, k, p0 + w, t);
      }
    }
    // Rocky outcrops.
    const rocks = Math.floor((a.cols * a.rows) / 95);
    for (let i = 0; i < rocks; i++) {
      const c = rng.int(2, a.cols - 3);
      const r = rng.int(2, a.rows - 3);
      if (nearBase(bases, c, r, 4)) continue;
      fillCircle(a, c, r, rng.range(0.7, 1.8), WALL, FLOOR);
    }
    sprinkle(a, rng, bases, CRATE, 0.022);
    mudPatches(a, rng, 3);
  },
};

function bridge(a: Arena, p: Cell, q: Cell): void {
  // An L-shaped causeway two tiles wide: liquid becomes bridge, the rest is left alone.
  const lay = (c: number, r: number): void => {
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      if (get(a, c + dc, r + dr) === LIQUID) set(a, c + dc, r + dr, BRIDGE);
    }
  };
  const sc = Math.sign(q.c - p.c);
  const sr = Math.sign(q.r - p.r);
  let c = p.c;
  let r = p.r;
  while (c !== q.c) {
    lay(c, r);
    c += sc;
  }
  while (r !== q.r) {
    lay(c, r);
    r += sr;
  }
  lay(c, r);
}

function openTile(a: Arena, i: number): void {
  const t = a.grid[i];
  if (t === LIQUID) a.grid[i] = BRIDGE;
  else if (t === WALL || t === CRATE) {
    a.grid[i] = FLOOR;
    a.crateHp[i] = 0;
  }
}

/** Carves the cheapest way from every point that cannot be reached to the first one. */
function connectBases(a: Arena, bases: Cell[], avoid?: Uint8Array): void {
  for (let guard = 0; guard < bases.length; guard++) {
    const seen = flood(a, bases[0]!, avoid);
    const lost = bases.find((b) => !seen[idx(a, b.c, b.r)]);
    if (!lost) return;
    const path = cheapestPath(a, lost, seen, avoid);
    if (!path.length) throw new Error('No route between arena approaches');
    for (const i of path) {
      const c = i % a.cols;
      const r = Math.floor(i / a.cols);
      for (const [dc, dr] of [[0, 0], [1, 0], [0, 1]] as const) {
        const cc = c + dc;
        const rr = r + dr;
        if (cc <= 0 || rr <= 0 || cc >= a.cols - 1 || rr >= a.rows - 1) continue;
        openTile(a, idx(a, cc, rr));
      }
    }
  }
}

function flood(a: Arena, from: Cell, avoid?: Uint8Array): Uint8Array {
  const seen = new Uint8Array(a.cols * a.rows);
  const stack = [idx(a, from.c, from.r)];
  seen[stack[0]!] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const c = i % a.cols;
    const r = (i - c) / a.cols;
    for (const [dc, dr] of DIR4) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= a.cols || rr >= a.rows) continue;
      const j = idx(a, cc, rr);
      if (seen[j] || avoid?.[j] || blocksTank(a.grid[j]!)) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return seen;
}

const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DIR8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

function cheapestPath(a: Arena, from: Cell, goal: Uint8Array, avoid?: Uint8Array): number[] {
  const n = a.cols * a.rows;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = new MinHeap();
  const s = idx(a, from.c, from.r);
  dist[s] = 0;
  heap.push(s, 0);
  while (heap.size) {
    const i = heap.pop();
    if (goal[i]) {
      const out: number[] = [];
      for (let k = i; k !== -1; k = prev[k]!) out.push(k);
      return out;
    }
    const c = i % a.cols;
    const r = (i - c) / a.cols;
    for (const [dc, dr] of DIR4) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc <= 0 || rr <= 0 || cc >= a.cols - 1 || rr >= a.rows - 1) continue;
      const j = idx(a, cc, rr);
      if (avoid?.[j]) continue;
      const t = a.grid[j]!;
      const cost = t === WALL ? 6 : t === CRATE ? 3 : t === LIQUID ? 4 : 1;
      const d = dist[i]! + cost;
      if (d < dist[j]!) {
        dist[j] = d;
        prev[j] = i;
        heap.push(j, d);
      }
    }
  }
  return [];
}

function computeReach(a: Arena): void {
  const seen = flood(a, { c: Math.floor(a.bases[0]!.x / TILE), r: Math.floor(a.bases[0]!.y / TILE) });
  a.reach.set(seen);
}

/** Clear each base's driveway, and connect the locks without routing through any fenced base. */
export function connectRaidApproaches(a: Arena, drives: readonly Vec2[], locks: readonly Vec2[], avoid: Uint8Array): Uint8Array {
  for (const p of drives) openTile(a, tileIndexAt(a, p.x, p.y));
  const cells = locks.map((p) => ({ c: Math.floor(p.x / TILE), r: Math.floor(p.y / TILE) }));
  connectBases(a, cells, avoid);
  computeReach(a);
  return flood(a, cells[0]!, avoid);
}

/** A binary heap of tile indices by priority. */
class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, p: number): void {
    this.items.push(item);
    this.prio.push(p);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prio[parent]! <= this.prio[i]!) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.items[0]!;
    const last = this.items.length - 1;
    this.swap(0, last);
    this.items.pop();
    this.prio.pop();
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < this.items.length && this.prio[l]! < this.prio[m]!) m = l;
      if (r < this.items.length && this.prio[r]! < this.prio[m]!) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
    return top;
  }

  private swap(i: number, j: number): void {
    const a = this.items[i]!;
    this.items[i] = this.items[j]!;
    this.items[j] = a;
    const p = this.prio[i]!;
    this.prio[i] = this.prio[j]!;
    this.prio[j] = p;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Queries used by the simulation.

export function tileAt(a: Arena, x: number, y: number): number {
  return get(a, Math.floor(x / TILE), Math.floor(y / TILE));
}

export function tileIndexAt(a: Arena, x: number, y: number): number {
  const c = Math.floor(x / TILE);
  const r = Math.floor(y / TILE);
  if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) return -1;
  return idx(a, c, r);
}

export function tileCentre(a: Arena, i: number): Vec2 {
  return { x: (i % a.cols + 0.5) * TILE, y: (Math.floor(i / a.cols) + 0.5) * TILE };
}

/** Damages a crate; returns true when it breaks. */
export function damageCrate(a: Arena, i: number, dmg: number): boolean {
  if (a.grid[i] !== CRATE) return false;
  a.crateHp[i] = a.crateHp[i]! - dmg;
  if (a.crateHp[i]! > 0) return false;
  a.grid[i] = FLOOR;
  a.reach[i] = 1;
  a.dirty.push(i);
  return true;
}

/** Whether a shot can reach another point, optionally allowing the crate it is aiming at. */
export function lineOfSight(a: Arena, x0: number, y0: number, x1: number, y1: number, targetCrate = -1): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.ceil(len / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const j = tileIndexAt(a, x0 + dx * t, y0 + dy * t);
    if (j < 0 || (j !== targetCrate && blocksShot(a.grid[j]!))) return false;
  }
  return true;
}

/** Whether a tank of radius `r` could drive straight from one point to another. */
export function clearPath(a: Arena, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * r;
  const ny = (dx / len) * r;
  const steps = Math.ceil(len / (TILE / 4));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    if (blocksTank(tileAt(a, x, y)) || blocksTank(tileAt(a, x + nx, y + ny)) || blocksTank(tileAt(a, x - nx, y - ny))) return false;
  }
  return true;
}

/** Pushes a circle (moved in place) out of the blocking tiles around it. Returns true when it touched something. */
export function resolveCircle(a: Arena, pos: Vec2, r: number): boolean {
  let hit = false;
  for (let pass = 0; pass < 2; pass++) {
    const c0 = Math.floor((pos.x - r) / TILE);
    const c1 = Math.floor((pos.x + r) / TILE);
    const r0 = Math.floor((pos.y - r) / TILE);
    const r1 = Math.floor((pos.y + r) / TILE);
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        if (!blocksTank(get(a, cc, rr))) continue;
        const nx = clamp(pos.x, cc * TILE, (cc + 1) * TILE);
        const ny = clamp(pos.y, rr * TILE, (rr + 1) * TILE);
        let dx = pos.x - nx;
        let dy = pos.y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 < 1e-6) {
          // The centre is inside the tile: push out along the shortest axis.
          const left = pos.x - cc * TILE;
          const right = (cc + 1) * TILE - pos.x;
          const top = pos.y - rr * TILE;
          const bottom = (rr + 1) * TILE - pos.y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) pos.x -= left + r;
          else if (m === right) pos.x += right + r;
          else if (m === top) pos.y -= top + r;
          else pos.y += bottom + r;
          continue;
        }
        const d = Math.sqrt(d2);
        dx /= d;
        dy /= d;
        pos.x += dx * (r - d);
        pos.y += dy * (r - d);
      }
    }
  }
  return hit;
}

/**
 * A* over the tiles a tank can drive on (8 directions, no cutting corners). Returns tile centres, without the start. Tiles marked
 * in `avoid` (deadly ones, like an enemy fence) are never entered.
 */
export function findPath(a: Arena, from: Vec2, to: Vec2, avoid?: Uint8Array): Vec2[] | null {
  const sc = clamp(Math.floor(from.x / TILE), 0, a.cols - 1);
  const sr = clamp(Math.floor(from.y / TILE), 0, a.rows - 1);
  let gc = clamp(Math.floor(to.x / TILE), 0, a.cols - 1);
  let gr = clamp(Math.floor(to.y / TILE), 0, a.rows - 1);
  if (blocksTank(get(a, gc, gr))) {
    // Aim for the nearest open tile instead.
    let best: Cell | null = null;
    let bestD = Infinity;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        if (blocksTank(get(a, gc + dc, gr + dr))) continue;
        const d = dc * dc + dr * dr;
        if (d < bestD) {
          bestD = d;
          best = { c: gc + dc, r: gr + dr };
        }
      }
    }
    if (!best) return null;
    gc = best.c;
    gr = best.r;
  }
  const n = a.cols * a.rows;
  const s = idx(a, sc, sr);
  const goal = idx(a, gc, gr);
  if (s === goal) return [{ x: to.x, y: to.y }];
  const g = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const heap = new MinHeap();
  g[s] = 0;
  heap.push(s, 0);
  let found = false;
  let expanded = 0;
  while (heap.size) {
    const i = heap.pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (i === goal) {
      found = true;
      break;
    }
    if (++expanded > 4000) break;
    const c = i % a.cols;
    const r = (i - c) / a.cols;
    for (const [dc, dr] of DIR8) {
      const cc = c + dc;
      const rr = r + dr;
      const t = get(a, cc, rr);
      if (blocksTank(t) || (avoid && avoid[rr * a.cols + cc])) continue;
      if (dc !== 0 && dr !== 0 && (blocksTank(get(a, c + dc, r)) || blocksTank(get(a, c, r + dr)))) continue;
      // Hugging walls is slow: tiles next to a wall cost a little more.
      const j = idx(a, cc, rr);
      const step = (dc !== 0 && dr !== 0 ? 1.414 : 1) * (t === MUD ? 1.8 : 1) + wallPenalty(a, cc, rr);
      const ng = g[i]! + step;
      if (ng < g[j]!) {
        g[j] = ng;
        prev[j] = i;
        heap.push(j, ng + Math.hypot(cc - gc, rr - gr));
      }
    }
  }
  if (!found) return null;
  const out: Vec2[] = [];
  for (let k = goal; k !== s && k !== -1; k = prev[k]!) {
    const c = k % a.cols;
    out.push({ x: (c + 0.5) * TILE, y: ((k - c) / a.cols + 0.5) * TILE });
  }
  out.reverse();
  return out;
}

function wallPenalty(a: Arena, c: number, r: number): number {
  let p = 0;
  for (const [dc, dr] of DIR4) if (blocksTank(get(a, c + dc, r + dr))) p += 0.35;
  return p;
}

/** A random open tile centre that tanks can reach, away from the given points. */
export function randomOpenSpot(a: Arena, rng: Rng, avoid: Vec2[], minDist: number): Vec2 | null {
  for (let tries = 0; tries < 60; tries++) {
    const c = rng.int(1, a.cols - 2);
    const r = rng.int(1, a.rows - 2);
    const i = idx(a, c, r);
    const t = a.grid[i]!;
    if (!a.reach[i] || (t !== FLOOR && t !== MUD)) continue;
    const x = (c + 0.5) * TILE;
    const y = (r + 0.5) * TILE;
    if (avoid.some((p) => Math.hypot(p.x - x, p.y - y) < minDist)) continue;
    return { x, y };
  }
  return null;
}

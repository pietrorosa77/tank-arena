import { clamp, wrapAngle, type Vec2 } from '../core/math';
import { hashInts, Rng } from '../core/rng';
import { TankAI } from './ai';
import {
  blocksShot,
  CRATE,
  damageCrate,
  generateArena,
  LIQUID,
  lineOfSight,
  MUD,
  randomOpenSpot,
  resolveArena,
  resolveCircle,
  TILE,
  tileAt,
  tileIndexAt,
  type Arena,
} from './arena';
import { AI_NAMES, FLAG_LOCK_TIME, TANK_ORDER, TEAM_COLORS, THEMES, WEAPON_ORDER, WEAPONS, type Difficulty, type PickupKind, type TankModelId, type WeaponId } from './data';
import { Tank, type TankSpec } from './tank';

export const STEP = 1 / 120;

export interface PlayerSetup {
  name: string;
  model: TankModelId;
  /** Index into TEAM_COLORS. */
  color: number;
}

export interface MatchSetup {
  seed: number;
  /** An arena preset id, or 'random'. */
  arena: string;
  /** How many tanks, the players' included (2 to 8). */
  count: number;
  /** The people playing (0 to 4), one tank each; none for a match among computer tanks only (the attract mode, and tests). */
  players: PlayerSetup[];
  difficulty: Difficulty;
  /** Lives per tank (1 = destroyed means out). */
  lives: number;
}

export interface Projectile {
  weapon: WeaponId;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
  bounces: number;
  /** Rockets: the tank being chased, or -1. */
  target: number;
  /** Mortar: start, landing point, time in the air and total flight time. */
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  t: number;
  dur: number;
}

export interface Mine {
  owner: number;
  x: number;
  y: number;
  armT: number;
  age: number;
  /** Set off by a blast nearby: goes off on the next step. */
  trigger: boolean;
}

export interface Pickup {
  id: number;
  kind: PickupKind;
  weapon: WeaponId | null;
  x: number;
  y: number;
  age: number;
}

export type FlagState = 'home' | 'carried' | 'dropped' | 'gone';

export interface Flag {
  team: number;
  state: FlagState;
  x: number;
  y: number;
  carrier: number;
  /** Seconds until a dropped flag goes back home by itself. */
  dropT: number;
}

export type MatchEvent =
  | { type: 'shot'; weapon: WeaponId; tank: number; x: number; y: number; angle: number }
  | { type: 'hit'; weapon: WeaponId; target: number; x: number; y: number; dmg: number }
  | { type: 'explosion'; x: number; y: number; radius: number; color: string }
  | { type: 'beam'; weapon: 'railgun' | 'tesla'; points: Vec2[] }
  | { type: 'destroyed'; tank: number; by: number; x: number; y: number }
  | { type: 'respawn'; tank: number }
  | { type: 'eliminated'; tank: number; by: number; reason: 'destroyed' | 'flag' }
  | { type: 'flag'; action: 'stolen' | 'dropped' | 'returned' | 'captured'; team: number; tank: number }
  | { type: 'pickup'; tank: number; kind: PickupKind; weapon: WeaponId | null; x: number; y: number }
  | { type: 'crate'; x: number; y: number }
  | { type: 'bounce'; x: number; y: number }
  | { type: 'mine'; x: number; y: number }
  | { type: 'over'; winner: number };

const FLAG_RETURN_TIME = 20;
const FLAG_TOUCH = 20;
const BASE_CAPTURE = 40;
/** An owner this close to its home flag guards it: nobody can take it. */
export const BASE_GUARD = 46;
const RESPAWN_TIME = 3;
const MAX_MINES = 5;
/** A match that nobody wins ends after this long; the tank with the most armour left wins it. */
export const MATCH_TIME_LIMIT = 600;

export class Match {
  readonly setup: MatchSetup;
  readonly arena: Arena;
  readonly tanks: Tank[];
  readonly flags: Flag[];
  readonly projectiles: Projectile[] = [];
  readonly mines: Mine[] = [];
  readonly pickups: Pickup[] = [];
  readonly events: MatchEvent[] = [];
  readonly rng: Rng;
  /** The tanks driven by people, in player order (player 1 first). Empty when only the computer plays. */
  readonly humans: number[];
  time = 0;
  over = false;
  /** The tank that won, or -1 for a draw (or while the match is on). */
  winner = -1;
  private ais: (TankAI | null)[];
  private pickupT = 2;
  private pickupId = 0;
  private placesLeft: number;
  /** Ramming cool-down per pair of tanks, so one shove hurts once. */
  private ramT = new Map<number, number>();

  constructor(setup: MatchSetup) {
    this.setup = setup;
    const count = clamp(Math.floor(Math.max(setup.count, setup.players.length)), 2, 8);
    this.rng = new Rng(hashInts(setup.seed, 991));
    const look = resolveArena(setup.arena, setup.seed);
    this.arena = generateArena({ layout: look.layout, theme: look.theme, seed: setup.seed, count, name: look.name });

    const specs = makeSpecs(setup, count, this.rng);
    // The players' bases are chosen at random, so every arena can be played from every side.
    const order = this.rng.shuffle([...Array(count).keys()]);
    this.tanks = specs.map((s, i) => new Tank(i, s, Math.max(1, setup.lives)));
    // Tanks keep their index; bases are shuffled by swapping arena bases.
    this.arena.bases = order.map((k) => this.arena.bases[k]!);
    this.humans = this.tanks.filter((t) => t.human).map((t) => t.id);
    this.flags = this.tanks.map((t) => {
      const b = this.arena.bases[t.id]!;
      return { team: t.id, state: 'home' as FlagState, x: b.x, y: b.y, carrier: -1, dropT: 0 };
    });
    for (const t of this.tanks) this.spawnAtBase(t);
    this.ais = this.tanks.map((t) => (t.human ? null : new TankAI(t.id, hashInts(setup.seed, t.id, 5))));
    this.placesLeft = count;
  }

  get theme() {
    return THEMES[this.arena.theme];
  }

  /** Tanks still in the match (alive, or waiting to come back). */
  standing(): Tank[] {
    return this.tanks.filter((t) => !t.out);
  }

  baseOf(team: number): Vec2 {
    return this.arena.bases[team]!;
  }

  private spawnAtBase(t: Tank): void {
    const b = this.baseOf(t.id);
    const angle = Math.atan2(this.arena.h / 2 - b.y, this.arena.w / 2 - b.x);
    // Start just in front of the flag, towards the middle of the arena.
    t.spawn(b.x + Math.cos(angle) * 34, b.y + Math.sin(angle) * 34, angle);
  }

  step(dt = STEP): void {
    if (this.over) return;
    this.time += dt;

    for (const t of this.tanks) {
      if (!t.alive) continue;
      const ai = this.ais[t.id];
      if (ai) ai.update(this, t, dt);
      t.handleWeaponSwitch();
    }

    const grip = this.theme.grip;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const tile = tileAt(this.arena, t.x, t.y);
      t.onMud = tile === MUD;
      const px = t.x;
      const py = t.y;
      t.integrate(dt, grip, t.onMud, t.carrying >= 0);
      const hit = resolveCircle(this.arena, t, t.radius);
      if (hit) {
        // The wall took some of the speed away.
        const mx = (t.x - px) / dt;
        const my = (t.y - py) / dt;
        t.vx = mx;
        t.vy = my;
        t.stuckT = Math.abs(t.control.throttle) > 0.3 && Math.hypot(mx, my) < 20 ? t.stuckT + dt : Math.max(0, t.stuckT - dt);
      } else {
        t.stuckT = Math.max(0, t.stuckT - dt);
      }
      if (t.burnT > 0) {
        t.burnT -= dt;
        this.damage(t, 7 * dt, t.burnBy, 'flamer', false);
      }
    }
    this.collideTanks(dt);

    for (const t of this.tanks) if (t.alive) this.fire(t);

    this.updateProjectiles(dt);
    this.updateMines(dt);
    this.updatePickups(dt);
    this.updateFlags(dt);
    this.updateRespawns(dt);
    for (const [k, v] of this.ramT) {
      if (v - dt <= 0) this.ramT.delete(k);
      else this.ramT.set(k, v - dt);
    }
    this.checkEnd();
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Tanks bumping into each other.

  private collideTanks(_dt: number): void {
    const ts = this.tanks;
    for (let i = 0; i < ts.length; i++) {
      const a = ts[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < ts.length; j++) {
        const b = ts[j]!;
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (closing > 0) {
          const ma = a.maxArmour;
          const mb = b.maxArmour;
          const imp = closing * 0.9;
          a.vx -= nx * imp * (mb / (ma + mb));
          a.vy -= ny * imp * (mb / (ma + mb));
          b.vx += nx * imp * (ma / (ma + mb));
          b.vy += ny * imp * (ma / (ma + mb));
        }
        const key = i * 16 + j;
        if (closing > 90 && !this.ramT.has(key)) {
          this.ramT.set(key, 0.6);
          const k = clamp(closing / 200, 0, 1.4);
          // Whoever is driving into the other does the ramming.
          const aInto = a.vx * nx + a.vy * ny;
          const bInto = -(b.vx * nx + b.vy * ny);
          this.damage(b, a.model.ram * k * (aInto > 0 ? 1 : 0.3), a.id, 'cannon', true);
          this.damage(a, b.model.ram * k * (bInto > 0 ? 1 : 0.3), b.id, 'cannon', true);
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Weapons.

  private fire(t: Tank): void {
    const c = t.control;
    if (!c.fire || t.cooldown > 0) return;
    const w = WEAPONS[t.weapon];
    if (t.ammo[t.weapon] <= 0) return;
    const barrel = t.radius + 12;
    const mx = t.x + Math.cos(t.turret) * barrel;
    const my = t.y + Math.sin(t.turret) * barrel;
    // A barrel poking into a wall fires into the wall.
    const ox = blocksShot(tileAt(this.arena, mx, my)) ? t.x : mx;
    const oy = blocksShot(tileAt(this.arena, mx, my)) ? t.y : my;

    let used = true;
    switch (t.weapon) {
      case 'tesla':
        used = this.fireTesla(t);
        break;
      case 'railgun':
        this.fireRail(t, ox, oy);
        break;
      case 'mines':
        used = this.layMine(t);
        break;
      case 'mortar': {
        const dist = clamp(c.aimDist, 90, w.range);
        const tx = t.x + Math.cos(t.turret) * dist;
        const ty = t.y + Math.sin(t.turret) * dist;
        const p = this.newProjectile(t, 'mortar', ox, oy, 0, 0);
        p.sx = ox;
        p.sy = oy;
        p.tx = clamp(tx, TILE, this.arena.w - TILE);
        p.ty = clamp(ty, TILE, this.arena.h - TILE);
        p.dur = 0.55 + dist / 700;
        p.life = p.dur;
        break;
      }
      default: {
        const a = t.turret + (this.rng.next() - 0.5) * 2 * w.spread;
        const speed = w.speed * (t.weapon === 'flamer' ? this.rng.range(0.85, 1.15) : 1);
        const p = this.newProjectile(t, t.weapon, ox, oy, Math.cos(a) * speed + t.vx * 0.5, Math.sin(a) * speed + t.vy * 0.5);
        p.life = w.range / w.speed;
        if (t.weapon === 'flamer') p.damage = w.damage * w.cooldown * 1.6;
        if (t.weapon === 'ricochet') p.bounces = 3;
        if (t.weapon === 'rockets') p.target = this.rocketTarget(t);
      }
    }
    t.cooldown = w.cooldown;
    if (!used) {
      t.cooldown = 0.25;
      return;
    }
    if (t.weapon !== 'cannon') t.ammo[t.weapon] -= 1;
    t.stats.shots++;
    if (t.weapon !== 'mines' && t.weapon !== 'flamer' && t.weapon !== 'minigun') t.recoil = 1;
    this.events.push({ type: 'shot', weapon: t.weapon, tank: t.id, x: ox, y: oy, angle: t.turret });
    if (t.ammo[t.weapon] <= 0) t.weapon = 'cannon';
  }

  private newProjectile(t: Tank, weapon: WeaponId, x: number, y: number, vx: number, vy: number): Projectile {
    const p: Projectile = { weapon, owner: t.id, x, y, vx, vy, life: 1, damage: WEAPONS[weapon].damage, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0 };
    this.projectiles.push(p);
    return p;
  }

  private rocketTarget(t: Tank): number {
    let best = -1;
    let bestScore = Infinity;
    for (const o of this.tanks) {
      if (o === t || !o.alive) continue;
      const dx = o.x - t.x;
      const dy = o.y - t.y;
      const d = Math.hypot(dx, dy);
      if (d > WEAPONS.rockets.range) continue;
      const off = Math.abs(wrapAngle(Math.atan2(dy, dx) - t.turret));
      if (off > 0.9) continue;
      const score = d * (1 + off * 2);
      if (score < bestScore) {
        bestScore = score;
        best = o.id;
      }
    }
    return best;
  }

  private fireTesla(t: Tank): boolean {
    const w = WEAPONS.tesla;
    const hit = new Set<number>();
    const points: Vec2[] = [{ x: t.x + Math.cos(t.turret) * (t.radius + 6), y: t.y + Math.sin(t.turret) * (t.radius + 6) }];
    let from = { x: t.x, y: t.y };
    let reach = w.range;
    let dmg = w.damage;
    for (let link = 0; link < 3; link++) {
      let best: Tank | null = null;
      let bestD = reach;
      for (const o of this.tanks) {
        if (o === t || !o.alive || hit.has(o.id)) continue;
        const dx = o.x - from.x;
        const dy = o.y - from.y;
        const d = Math.hypot(dx, dy) - o.radius;
        if (d > bestD) continue;
        if (link === 0 && Math.abs(wrapAngle(Math.atan2(dy, dx) - t.turret)) > 0.75) continue;
        if (!lineOfSight(this.arena, from.x, from.y, o.x, o.y)) continue;
        best = o;
        bestD = d;
      }
      if (!best) break;
      hit.add(best.id);
      points.push({ x: best.x, y: best.y });
      this.damage(best, dmg, t.id, 'tesla', true);
      from = { x: best.x, y: best.y };
      reach = 150;
      dmg *= 0.75;
    }
    if (hit.size === 0) {
      // A fizzle: a short spark in front of the turret, no charge spent.
      points.push({ x: points[0]!.x + Math.cos(t.turret) * 40, y: points[0]!.y + Math.sin(t.turret) * 40 });
      this.events.push({ type: 'beam', weapon: 'tesla', points });
      return false;
    }
    this.events.push({ type: 'beam', weapon: 'tesla', points });
    return true;
  }

  private fireRail(t: Tank, ox: number, oy: number): void {
    const w = WEAPONS.railgun;
    const dx = Math.cos(t.turret);
    const dy = Math.sin(t.turret);
    let len = 0;
    const stepLen = 6;
    while (len < w.range) {
      const x = ox + dx * len;
      const y = oy + dy * len;
      const i = tileIndexAt(this.arena, x, y);
      if (i < 0 || blocksShot(this.arena.grid[i]!)) {
        if (i >= 0 && damageCrate(this.arena, i, w.damage)) this.crateBroken(x, y);
        break;
      }
      len += stepLen;
    }
    for (const o of this.tanks) {
      if (o === t || !o.alive) continue;
      const rx = o.x - ox;
      const ry = o.y - oy;
      const along = rx * dx + ry * dy;
      if (along < -o.radius || along > len + o.radius) continue;
      const perp = Math.abs(-rx * dy + ry * dx);
      if (perp < o.radius + 4) this.damage(o, w.damage, t.id, 'railgun', true);
    }
    this.events.push({ type: 'beam', weapon: 'railgun', points: [{ x: ox, y: oy }, { x: ox + dx * len, y: oy + dy * len }] });
  }

  private layMine(t: Tank): boolean {
    const mine = this.mines.filter((m) => m.owner === t.id);
    if (mine.length >= MAX_MINES) this.mines.splice(this.mines.indexOf(mine[0]!), 1);
    const back = t.radius + 10;
    const x = t.x - Math.cos(t.angle) * back;
    const y = t.y - Math.sin(t.angle) * back;
    if (tileAt(this.arena, x, y) === LIQUID || blocksShot(tileAt(this.arena, x, y))) return false;
    this.mines.push({ owner: t.id, x, y, armT: 0.9, age: 0, trigger: false });
    this.events.push({ type: 'mine', x, y });
    return true;
  }

  private updateProjectiles(dt: number): void {
    const a = this.arena;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]!;
      if (p.weapon === 'mortar') {
        p.t += dt;
        if (p.t >= p.dur) {
          this.explode(p.tx, p.ty, WEAPONS.mortar.splash, p.damage, p.owner, 'mortar');
          this.projectiles.splice(i, 1);
        } else {
          const k = p.t / p.dur;
          p.x = p.sx + (p.tx - p.sx) * k;
          p.y = p.sy + (p.ty - p.sy) * k;
        }
        continue;
      }
      if (p.weapon === 'rockets') this.steerRocket(p, dt);
      p.life -= dt;
      let dead = p.life <= 0;
      if (dead && (p.weapon === 'rockets' || p.weapon === 'frost')) this.explode(p.x, p.y, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
      // Small sub-steps so fast bullets do not skip through a tile corner.
      const sub = Math.max(1, Math.ceil((Math.hypot(p.vx, p.vy) * dt) / 10));
      for (let s = 0; s < sub && !dead; s++) {
        const px = p.x;
        const py = p.y;
        p.x += (p.vx * dt) / sub;
        p.y += (p.vy * dt) / sub;
        const ti = tileIndexAt(a, p.x, p.y);
        if (ti < 0 || blocksShot(a.grid[ti]!)) {
          if (p.weapon === 'ricochet' && p.bounces > 0 && ti >= 0 && a.grid[ti] !== CRATE) {
            p.bounces--;
            // Reflect on the axis whose crossing put the shell in the wall.
            const xBlocked = blocksShot(tileAt(a, p.x, py));
            const yBlocked = blocksShot(tileAt(a, px, p.y));
            if (xBlocked || !yBlocked) p.vx = -p.vx;
            if (yBlocked || !xBlocked) p.vy = -p.vy;
            p.x = px;
            p.y = py;
            this.events.push({ type: 'bounce', x: p.x, y: p.y });
            continue;
          }
          if (ti >= 0 && damageCrate(a, ti, p.weapon === 'flamer' ? p.damage * 2 : p.damage)) this.crateBroken(p.x, p.y);
          if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
          else if (p.weapon !== 'flamer') this.events.push({ type: 'hit', weapon: p.weapon, target: -1, x: px, y: py, dmg: 0 });
          dead = true;
          break;
        }
        for (const t of this.tanks) {
          if (!t.alive) continue;
          // Your own shells only hit you after a ricochet.
          if (t.id === p.owner && !(p.weapon === 'ricochet' && p.bounces < 3)) continue;
          const dx = t.x - p.x;
          const dy = t.y - p.y;
          const r = t.radius + (p.weapon === 'flamer' ? 8 : 2);
          if (dx * dx + dy * dy > r * r) continue;
          if (p.weapon === 'rockets' || p.weapon === 'frost') {
            this.damage(t, p.damage * 0.45, p.owner, p.weapon, true);
            this.explode(p.x, p.y, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
          } else {
            this.damage(t, p.damage, p.owner, p.weapon, true);
            this.events.push({ type: 'hit', weapon: p.weapon, target: t.id, x: p.x, y: p.y, dmg: p.damage });
          }
          if (p.weapon === 'flamer') {
            t.burnT = 2.2;
            t.burnBy = p.owner;
          }
          dead = true;
          break;
        }
      }
      if (dead) this.projectiles.splice(i, 1);
    }
  }

  private steerRocket(p: Projectile, dt: number): void {
    const target = p.target >= 0 ? this.tanks[p.target] : undefined;
    const speed = Math.min(Math.hypot(p.vx, p.vy) + 380 * dt, 520);
    let ang = Math.atan2(p.vy, p.vx);
    if (target && target.alive) {
      const want = Math.atan2(target.y - p.y, target.x - p.x);
      ang += clamp(wrapAngle(want - ang), -3.2 * dt, 3.2 * dt);
    }
    p.vx = Math.cos(ang) * speed;
    p.vy = Math.sin(ang) * speed;
  }

  private updateMines(dt: number): void {
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i]!;
      m.age += dt;
      if (m.trigger) {
        this.mines.splice(i, 1);
        this.explode(m.x, m.y, WEAPONS.mines.splash, WEAPONS.mines.damage, m.owner, 'mines');
        continue;
      }
      if (m.armT > 0) {
        m.armT -= dt;
        continue;
      }
      for (const t of this.tanks) {
        if (!t.alive || t.id === m.owner) continue;
        const r = t.radius + 10;
        if ((t.x - m.x) ** 2 + (t.y - m.y) ** 2 > r * r) continue;
        this.mines.splice(i, 1);
        this.explode(m.x, m.y, WEAPONS.mines.splash, WEAPONS.mines.damage, m.owner, 'mines');
        break;
      }
    }
  }

  private explode(x: number, y: number, radius: number, dmg: number, owner: number, weapon: WeaponId): void {
    this.events.push({ type: 'explosion', x, y, radius, color: WEAPONS[weapon].color });
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - y) - t.radius;
      if (d > radius) continue;
      const k = clamp(1 - d / radius, 0.35, 1);
      // Your own blasts hurt you, but less.
      this.damage(t, dmg * k * (t.id === owner ? 0.5 : 1), owner, weapon, true);
      if (weapon === 'frost') t.frozenT = Math.max(t.frozenT, 3);
      // A push away from the blast.
      const ang = Math.atan2(t.y - y, t.x - x);
      t.vx += Math.cos(ang) * 140 * k;
      t.vy += Math.sin(ang) * 140 * k;
    }
    // Crates in the blast.
    const a = this.arena;
    const c0 = Math.floor((x - radius) / TILE);
    const c1 = Math.floor((x + radius) / TILE);
    const r0 = Math.floor((y - radius) / TILE);
    const r1 = Math.floor((y + radius) / TILE);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || r < 0 || c >= a.cols || r >= a.rows) continue;
        const cx = (c + 0.5) * TILE;
        const cy = (r + 0.5) * TILE;
        if (Math.hypot(cx - x, cy - y) > radius + TILE / 2) continue;
        if (damageCrate(a, r * a.cols + c, dmg)) this.crateBroken(cx, cy);
      }
    }
    // Mines in the blast go off too, a moment later (on the next step).
    for (const m of this.mines) if (Math.hypot(m.x - x, m.y - y) < radius * 0.8) m.trigger = true;
  }

  private crateBroken(x: number, y: number): void {
    this.events.push({ type: 'crate', x, y });
    // Sometimes a crate held something.
    if (this.rng.chance(0.3)) {
      const c = Math.floor(x / TILE);
      const r = Math.floor(y / TILE);
      this.addPickup((c + 0.5) * TILE, (r + 0.5) * TILE);
    }
  }

  /** Deals damage; the shield takes it first. Returns nothing: kills are handled here. */
  damage(t: Tank, amount: number, by: number, weapon: WeaponId, flash: boolean): void {
    if (!t.alive || amount <= 0 || this.over) return;
    let dmg = amount;
    if (t.shield > 0) {
      const absorbed = Math.min(t.shield, dmg);
      t.shield -= absorbed;
      dmg -= absorbed;
      if (t.shield <= 0) t.shieldT = 0;
    }
    if (dmg <= 0) return;
    t.armour -= dmg;
    if (flash) t.hitT = 0;
    if (by >= 0 && by !== t.id) {
      t.lastHitBy = by;
      this.tanks[by]!.stats.damage += dmg;
    }
    if (t.armour <= 0) this.destroy(t, by >= 0 && by !== t.id ? by : t.lastHitBy, weapon);
  }

  private destroy(t: Tank, by: number, _weapon: WeaponId): void {
    t.armour = 0;
    t.alive = false;
    t.burnT = 0;
    this.events.push({ type: 'destroyed', tank: t.id, by, x: t.x, y: t.y });
    this.events.push({ type: 'explosion', x: t.x, y: t.y, radius: 70, color: '#ffb347' });
    if (by >= 0 && by !== t.id) this.tanks[by]!.stats.kills++;
    this.dropFlag(t);
    t.lives--;
    if (t.lives > 0) t.respawnT = RESPAWN_TIME;
    else this.eliminate(t, by, 'destroyed');
  }

  private dropFlag(t: Tank): void {
    if (t.carrying < 0) return;
    const f = this.flags[t.carrying]!;
    t.carrying = -1;
    if (f.state !== 'carried') return;
    f.state = 'dropped';
    f.carrier = -1;
    f.x = t.x;
    f.y = t.y;
    f.dropT = FLAG_RETURN_TIME;
    this.events.push({ type: 'flag', action: 'dropped', team: f.team, tank: t.id });
  }

  private eliminate(t: Tank, by: number, reason: 'destroyed' | 'flag'): void {
    if (t.out) return;
    t.out = true;
    t.place = this.placesLeft--;
    if (t.alive) {
      t.alive = false;
      this.dropFlag(t);
      this.events.push({ type: 'explosion', x: t.x, y: t.y, radius: 70, color: '#ffb347' });
    }
    // The flag of a team that is out goes with it; so do its mines.
    const f = this.flags[t.id]!;
    if (f.state === 'carried' && f.carrier >= 0) this.tanks[f.carrier]!.carrying = -1;
    f.state = 'gone';
    f.carrier = -1;
    for (let i = this.mines.length - 1; i >= 0; i--) if (this.mines[i]!.owner === t.id) this.mines.splice(i, 1);
    this.events.push({ type: 'eliminated', tank: t.id, by, reason });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Flags.

  private updateFlags(dt: number): void {
    for (const f of this.flags) {
      if (f.state === 'gone') continue;
      if (f.state === 'carried') {
        const c = this.tanks[f.carrier]!;
        f.x = c.x;
        f.y = c.y;
        // Home with the enemy flag: that team is out.
        const home = this.baseOf(c.id);
        if (Math.hypot(c.x - home.x, c.y - home.y) < BASE_CAPTURE) {
          c.carrying = -1;
          c.stats.flags++;
          f.state = 'gone';
          f.carrier = -1;
          this.events.push({ type: 'flag', action: 'captured', team: f.team, tank: c.id });
          const loser = this.tanks[f.team]!;
          this.eliminate(loser, c.id, 'flag');
        }
        continue;
      }
      if (f.state === 'dropped') {
        f.dropT -= dt;
        if (f.dropT <= 0) {
          this.returnFlag(f, -1);
          continue;
        }
      }
      for (const t of this.tanks) {
        if (!t.alive) continue;
        const r = t.radius + FLAG_TOUCH;
        if ((t.x - f.x) ** 2 + (t.y - f.y) ** 2 > r * r) continue;
        if (t.id === f.team) {
          if (f.state === 'dropped') this.returnFlag(f, t.id);
        } else if (t.carrying < 0 && this.flagTakeable(f)) {
          f.state = 'carried';
          f.carrier = t.id;
          t.carrying = f.team;
          this.events.push({ type: 'flag', action: 'stolen', team: f.team, tank: t.id });
          break;
        }
      }
    }
  }

  /** Whether an enemy may grab this flag now: not while flags are locked, nor from under its guarding owner. */
  flagTakeable(f: Flag): boolean {
    if (this.time < FLAG_LOCK_TIME) return false;
    if (f.state !== 'home') return true;
    const owner = this.tanks[f.team]!;
    return !(owner.alive && Math.hypot(owner.x - f.x, owner.y - f.y) < BASE_GUARD);
  }

  private returnFlag(f: Flag, by: number): void {
    const b = this.baseOf(f.team);
    f.state = 'home';
    f.x = b.x;
    f.y = b.y;
    f.carrier = -1;
    this.events.push({ type: 'flag', action: 'returned', team: f.team, tank: by });
  }

  private updateRespawns(dt: number): void {
    for (const t of this.tanks) {
      if (t.alive || t.out) continue;
      t.respawnT -= dt;
      if (t.respawnT <= 0) {
        this.spawnAtBase(t);
        this.events.push({ type: 'respawn', tank: t.id });
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Pickups.

  private updatePickups(dt: number): void {
    const cap = 3 + this.tanks.length;
    this.pickupT -= dt;
    if (this.pickupT <= 0) {
      this.pickupT = this.rng.range(2.5, 5);
      if (this.pickups.length < cap) {
        const avoid: Vec2[] = [...this.arena.bases, ...this.pickups];
        const spot = randomOpenSpot(this.arena, this.rng, avoid, TILE * 3);
        if (spot) this.addPickup(spot.x, spot.y);
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]!;
      p.age += dt;
      for (const t of this.tanks) {
        if (!t.alive) continue;
        const r = t.radius + 14;
        if ((t.x - p.x) ** 2 + (t.y - p.y) ** 2 > r * r) continue;
        if (!this.collect(t, p)) continue;
        this.pickups.splice(i, 1);
        break;
      }
    }
  }

  private addPickup(x: number, y: number): void {
    const roll = this.rng.next();
    const kind: PickupKind = roll < 0.42 ? 'weapon' : roll < 0.64 ? 'repair' : roll < 0.78 ? 'ammo' : roll < 0.89 ? 'shield' : 'boost';
    const weapon = kind === 'weapon' ? this.rng.pick(WEAPON_ORDER.filter((w) => w !== 'cannon')) : null;
    this.pickups.push({ id: ++this.pickupId, kind, weapon, x, y, age: 0 });
  }

  /** Gives a pickup to a tank. Returns false when the tank has no use for it (it stays on the ground). */
  collect(t: Tank, p: Pickup): boolean {
    switch (p.kind) {
      case 'weapon': {
        const w = WEAPONS[p.weapon!];
        if (t.ammo[w.id] >= w.maxAmmo) return false;
        const had = t.ammo[w.id] > 0;
        t.ammo[w.id] = Math.min(w.maxAmmo, t.ammo[w.id] + w.pickupAmmo);
        // A new weapon goes straight into the turret for the computer; the player keeps what they had chosen.
        if (!had && !t.human) t.weapon = w.id;
        break;
      }
      case 'repair':
        if (t.armour >= t.maxArmour) return false;
        t.armour = Math.min(t.maxArmour, t.armour + 60);
        t.burnT = 0;
        break;
      case 'shield':
        t.shield = 80;
        t.shieldT = 10;
        break;
      case 'boost':
        t.boostT = 7;
        break;
      case 'ammo': {
        let any = false;
        for (const w of WEAPON_ORDER) {
          const def = WEAPONS[w];
          if (w === 'cannon' || t.ammo[w] <= 0 || t.ammo[w] >= def.maxAmmo) continue;
          t.ammo[w] = Math.min(def.maxAmmo, t.ammo[w] + Math.ceil(def.maxAmmo / 2));
          any = true;
        }
        if (!any) {
          // Nothing to refill: a random weapon instead.
          const w = this.rng.pick(WEAPON_ORDER.filter((k) => k !== 'cannon' && t.ammo[k] <= 0));
          if (!w) return false;
          t.ammo[w] = WEAPONS[w].pickupAmmo;
        }
        break;
      }
    }
    t.stats.pickups++;
    this.events.push({ type: 'pickup', tank: t.id, kind: p.kind, weapon: p.weapon, x: p.x, y: p.y });
    return true;
  }

  // -------------------------------------------------------------------------------------------------------------------

  private checkEnd(): void {
    const left = this.standing();
    if (left.length <= 1) {
      this.finish(left[0]?.id ?? -1);
      return;
    }
    // With every person out, a match among the computer tanks is not worth waiting for: the results come straight away.
    if (this.humans.length > 0 && this.humans.every((id) => this.tanks[id]!.out)) {
      const best = left.reduce((a, b) => (b.armour + b.lives * 1000 > a.armour + a.lives * 1000 ? b : a));
      this.finish(best.id);
      return;
    }
    if (this.time >= MATCH_TIME_LIMIT) {
      const best = left.reduce((a, b) => (b.lives * 1000 + b.armour > a.lives * 1000 + a.armour ? b : a));
      this.finish(best.id);
    }
  }

  private finish(winner: number): void {
    this.over = true;
    this.winner = winner;
    // Everybody still in gets a place: the winner first, the rest by armour.
    const left = this.standing().sort((a, b) => (a.id === winner ? -1 : b.id === winner ? 1 : b.lives * 1000 + b.armour - (a.lives * 1000 + a.armour)));
    let place = 1;
    for (const t of left) t.place = place++;
    this.events.push({ type: 'over', winner });
  }

  /** The events since the last call; the renderer and the sound read them once per frame. */
  drainEvents(): MatchEvent[] {
    return this.events.splice(0, this.events.length);
  }
}

function makeSpecs(setup: MatchSetup, count: number, rng: Rng): TankSpec[] {
  const specs: TankSpec[] = [];
  const colors = [...TEAM_COLORS.keys()];
  const names = rng.shuffle([...AI_NAMES]);
  setup.players.slice(0, count).forEach((p, i) => {
    // Two players who chose the same colour: the second gets the next one still free.
    let ci = clamp(p.color, 0, TEAM_COLORS.length - 1);
    while (!colors.includes(ci)) ci = (ci + 1) % TEAM_COLORS.length;
    colors.splice(colors.indexOf(ci), 1);
    specs.push({ name: p.name || `Player ${i + 1}`, model: p.model, color: TEAM_COLORS[ci]!, human: true, difficulty: setup.difficulty });
  });
  while (specs.length < count) {
    const ci = colors.shift()!;
    specs.push({ name: names.pop()!, model: rng.pick(TANK_ORDER), color: TEAM_COLORS[ci]!, human: false, difficulty: setup.difficulty });
  }
  return specs;
}

import { clamp, pointSegmentDist2, wrapAngle, type Vec2 } from '../core/math';
import { hashInts, Rng } from '../core/rng';
import { TankAI } from './ai';
import {
  blocksShot,
  blocksTank,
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
  tileCentre,
  tileIndexAt,
  type Arena,
} from './arena';
import { AI_NAMES, FLAG_LOCK_TIME, TANK_ORDER, TEAM_COLORS, THEMES, WEAPON_ORDER, WEAPONS, type Difficulty, type PickupKind, type TankModelId, type WeaponId } from './data';
import { CHICKEN_BOOST_TIME, CHICKEN_R, FENCE_DOWN_TIME, GEN_HP, GEN_R, KEY_LOCK_TIME, KEY_R, KILL_SHIELD_TIME, LOCK_R, moveChicken, planDefences, SHIELD_R, type Bumper, type Chicken, type Defence, type KeyCache, type RaidKey } from './defences';
import { FUEL, FUEL_COLOR, HANGAR, inHangar, PAD_TRIGGER, RECALL_COOLDOWN, RECALL_TIME, type FuelTank, type Hangar, type Pad, type PadKind } from './extras';
import { ALERT_RANGE, ALERT_RATE, beamLength, LASER, laserArm, laserThreat, PLASMA_COLOR, PLASMA_SPLASH, TURRET_R, turretSpec, type Laser, type Turret, type TurretKind } from './hazards';
import { SMOKE, smokeCover, type SmokeCloud } from './smoke';
import { JUMP_RANGE, SMOKE_COOLDOWN, SPAWN_SHIELD, Tank, type TankSpec } from './tank';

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
  /** Lives per tank (1 = destroyed means out): how many times a tank must be destroyed to be beaten. */
  lives: number;
  /** Electric fences, flag shields, the key and the cannon towers around the bases (on unless false). */
  defences?: boolean;
  /** Lasers, plasma launchers and cannons out in the arena, firing at everybody (on unless false). */
  hazards?: boolean;
  /** The cannon towers of the bases (on with the defences unless false). */
  towers?: boolean;
  /** Teleporters, recall pads, fuel tanks and the hangars of the bases (on unless false). */
  extras?: boolean;
  /** Jump, nitro, smoke screens and the overheating of the guns (on unless false). */
  abilities?: boolean;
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
  /** A plasma orb (a lobbed shell with its own blast and burn) rather than a mortar shell. */
  plasma?: boolean;
  /** A colour of its own, for the shells of turrets. */
  tint?: string;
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
  | { type: 'over'; winner: number }
  | { type: 'fence'; team: number; up: boolean; by: number }
  | { type: 'shield'; team: number; up: boolean; reason: 'generators' | 'kill' | 'back' }
  | { type: 'zap'; tank: number; team: number; kind: 'fence' | 'shield'; x: number; y: number }
  | { type: 'key'; action: 'revealed'; x: number; y: number }
  /** `team` is the base whose lock the key was pulled out of, or -1 when it was only carried; `rearmed` when that locked its generators again; `by` destroyed the holder. */
  | { type: 'key'; action: 'dropped'; x: number; y: number; team: number; rearmed: boolean; by: number }
  | { type: 'key'; action: 'picked'; tank: number }
  | { type: 'key'; action: 'inserted'; tank: number; team: number }
  | { type: 'key'; action: 'reset'; hidden: boolean }
  | { type: 'chicken'; tank: number; x: number; y: number }
  | { type: 'turret'; action: 'shot'; id: number; kind: TurretKind; team: number; x: number; y: number; angle: number }
  | { type: 'turret'; action: 'down'; id: number; team: number; x: number; y: number; by: number }
  /** A tank is being burned by a laser, or scorched by a plasma blast (at most a few times a second). */
  | { type: 'hazard'; kind: 'laser' | 'plasma'; tank: number; x: number; y: number }
  | { type: 'generator'; team: number; by: number; x: number; y: number; left: number }
  | { type: 'bumper'; x: number; y: number }
  | { type: 'reflect'; tank: number; x: number; y: number }
  /** A jump from (x, y) to (tx, ty), the landing, and a jump that had nowhere to land (a person's only). */
  | { type: 'jump'; tank: number; x: number; y: number; tx: number; ty: number }
  | { type: 'land'; tank: number; x: number; y: number }
  | { type: 'jumpFailed'; tank: number }
  /** The guns overheated, and are ready again. */
  | { type: 'overheat'; tank: number }
  | { type: 'cooled'; tank: number }
  /** A tank went through a pad: to the other end of a teleporter, or home from a recall pad. */
  | { type: 'teleport'; tank: number; kind: PadKind; x: number; y: number; tx: number; ty: number }
  /** A recall pad said no: the tank has a flag, or has used one too lately (`left` seconds to go). */
  | { type: 'recall'; tank: number; refused: 'flag' | 'wait'; left: number }
  | { type: 'fuel'; action: 'boom'; id: number; x: number; y: number; by: number }
  | { type: 'fuel'; action: 'up'; id: number; x: number; y: number }
  /** A tank put up a smoke screen at (x, y). */
  | { type: 'smoke'; tank: number; x: number; y: number }
  /** A tank began to be mended in its hangar (at x, y), and was mended all the way. */
  | { type: 'repair'; action: 'start' | 'done'; tank: number; x: number; y: number };

const FLAG_RETURN_TIME = 20;
const FLAG_TOUCH = 20;
const BASE_CAPTURE = 40;
/** An owner this close to its home flag guards it: nobody can take it. */
export const BASE_GUARD = 46;
const RESPAWN_TIME = 3;
const MAX_MINES = 5;
const PROP_SHOT_MARGIN = 3;
const GEN_HIT2 = (GEN_R + PROP_SHOT_MARGIN) ** 2;
const PYLON_HIT2 = (LASER.pylonR + PROP_SHOT_MARGIN) ** 2;
const TURRET_HIT2 = (TURRET_R + PROP_SHOT_MARGIN) ** 2;
const FUEL_HIT2 = (FUEL.r + PROP_SHOT_MARGIN) ** 2;
/** A match that nobody wins ends after this long; the tank with the most armour left wins it. */
export const MATCH_TIME_LIMIT = 600;
/** How long the reflector sends shots back. */
export const REFLECT_TIME = 8;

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
  /** One per team, or none when the setup has no defences. */
  readonly defences: Defence[];
  readonly bumpers: Bumper[];
  readonly chickens: Chicken[];
  readonly keyCaches: readonly KeyCache[];
  /** Laser pylons out in the arena. */
  readonly lasers: Laser[];
  /** Cannon towers on the bases, and the cannons and plasma launchers of the arena. */
  readonly turrets: Turret[];
  /** Teleporter pads (in pairs), and recall pads that send a tank home. */
  readonly pads: Pad[];
  /** Fuel tanks, which explode when they are shot. */
  readonly fuelTanks: FuelTank[];
  /** The hangar behind the flag of every base that has room for one: its owner is mended lying in it. */
  readonly hangars: Hangar[];
  /** The smoke screens that are up. */
  readonly smokes: SmokeCloud[] = [];
  /** Whether tanks can jump, burn nitro, put up smoke and overheat their guns. */
  readonly abilities: boolean;
  /** One shared key, not inventory or loot per team. */
  raidKey: RaidKey | null;
  private readonly raidGround: Uint8Array;
  private ais: (TankAI | null)[];
  private pickupT = 2;
  private pickupId = 0;
  private smokeId = 0;
  private placesLeft: number;
  /** Ramming cool-down per pair of tanks, so one shove hurts once. */
  private ramT = new Map<number, number>();
  /** When a tank may next be told it is being burned by a laser or a plasma blast (so the events stay a few a second). */
  private hazardT = new Map<number, number>();
  /** Seconds until the lasers next measure how far their beams get. */
  private beamT = 0;
  /** When a tank may next be told by a recall pad that it was refused. */
  private padNoteT = new Map<number, number>();
  /** When a tank may next be told (with a sound) that it began to be mended: a hit stops the repair, and it starts again at once. */
  private repairNoteT = new Map<number, number>();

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
    const raidRng = new Rng(hashInts(setup.seed, 4242));
    const plan = planDefences(this.arena, raidRng, setup.defences !== false, setup.hazards !== false, setup.towers !== false, setup.extras !== false);
    this.defences = plan.defences;
    this.bumpers = plan.bumpers;
    this.chickens = plan.chickens;
    this.keyCaches = plan.keyCaches;
    this.lasers = plan.lasers;
    this.turrets = plan.turrets;
    this.pads = plan.pads;
    this.fuelTanks = plan.fuelTanks;
    this.hangars = plan.hangars;
    this.abilities = setup.abilities !== false;
    this.raidGround = plan.raidGround;
    this.raidKey = plan.keyCaches.length ? { state: 'hidden', tile: raidRng.pick(plan.keyCaches).tile } : null;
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
      this.abilityControls(t, dt);
    }

    const grip = this.theme.grip;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      const wasFlying = t.air > 0;
      const tile = tileAt(this.arena, t.x, t.y);
      t.onMud = !wasFlying && tile === MUD;
      const px = t.x;
      const py = t.y;
      t.integrate(dt, grip, t.onMud, t.carrying >= 0);
      // Nothing on the ground touches a tank in the air.
      if (t.air > 0) continue;
      if (wasFlying) this.events.push({ type: 'land', tank: t.id, x: t.x, y: t.y });
      const wall = resolveCircle(this.arena, t, t.radius);
      const hit = this.collideProps(t) || wall;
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
    this.updateDefences(dt);
    this.updateRaidKey();
    this.updateChickens(dt);
    this.updateHazards(dt);
    this.updateTurrets(dt);
    this.updatePads(dt);
    this.updateHangars(dt);
    this.updateFuel(dt);
    this.updateSmoke(dt);
    this.updateFlags(dt);
    this.updateRespawns(dt);
    for (const [k, v] of this.ramT) {
      if (v - dt <= 0) this.ramT.delete(k);
      else this.ramT.set(k, v - dt);
    }
    this.checkEnd();
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Abilities: the guns cool down, a jump or a smoke screen is asked for, nitro is held.

  private abilityControls(t: Tank, dt: number): void {
    const c = t.control;
    if (t.cool(dt)) this.events.push({ type: 'cooled', tank: t.id });
    if (!this.abilities) {
      c.jump = false;
      c.nitro = false;
      c.smoke = false;
      return;
    }
    if (c.smoke) {
      c.smoke = false;
      this.trySmoke(t);
    }
    if (!c.jump) return;
    c.jump = false;
    this.tryJump(t);
  }

  /** Puts up a smoke screen where the tank stands (not while it is in the air). */
  private trySmoke(t: Tank): void {
    if (t.air > 0 || t.smokeCd > 0) return;
    t.smokeCd = SMOKE_COOLDOWN;
    this.smokes.push({ id: this.smokeId++, owner: t.id, x: t.x, y: t.y, age: 0 });
    this.events.push({ type: 'smoke', tank: t.id, x: t.x, y: t.y });
  }

  private updateSmoke(dt: number): void {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const c = this.smokes[i]!;
      c.age += dt;
      if (c.age >= SMOKE.life) this.smokes.splice(i, 1);
    }
  }

  /**
   * Whether smoke blocks the view between two points: the line between them crosses the thick of a cloud (or starts in it), and they
   * are not near enough to see through it. The computer tanks, the auto-aim, homing rockets, tesla coils and the arena's turrets (not
   * the towers of the bases) cannot pick out a tank like that; shells fly on and hit it all the same.
   */
  concealed(a: Vec2, b: Vec2): boolean {
    if (!this.smokes.length || Math.hypot(a.x - b.x, a.y - b.y) <= SMOKE.seen) return false;
    return this.smokes.some((c) => pointSegmentDist2(c.x, c.y, a.x, a.y, b.x, b.y) < smokeCover(c) ** 2);
  }

  /**
   * A jump along the hull (backwards when the tank is reversing): as far as it can go, to a landing that is free. Nothing touches
   * the tank in the air, which is what makes it an escape; but the enemy fences and shields are not something to jump over.
   */
  private tryJump(t: Tank): void {
    if (t.air > 0 || t.jumpCd > 0 || t.frozenT > 0) return;
    const dir = t.control.throttle < -0.3 ? t.angle + Math.PI : t.angle;
    for (let d = JUMP_RANGE; d >= 50; d -= 12) {
      const x = t.x + Math.cos(dir) * d;
      const y = t.y + Math.sin(dir) * d;
      if (!this.canLand(t, x, y)) continue;
      this.events.push({ type: 'jump', tank: t.id, x: t.x, y: t.y, tx: x, ty: y });
      t.startJump({ x, y });
      return;
    }
    if (t.human) this.events.push({ type: 'jumpFailed', tank: t.id });
  }

  /** Whether a tank could come down with its hull at (x, y): open ground it can reach, nobody and nothing solid there, and nothing deadly. */
  canLand(t: Tank, x: number, y: number): boolean {
    const a = this.arena;
    const r = t.radius;
    if (x < r + 4 || y < r + 4 || x > a.w - r - 4 || y > a.h - r - 4) return false;
    for (let k = 0; k < 8; k++) {
      if (blocksTank(tileAt(a, x + Math.cos((k * Math.PI) / 4) * r, y + Math.sin((k * Math.PI) / 4) * r))) return false;
    }
    const i = tileIndexAt(a, x, y);
    if (i < 0 || blocksTank(a.grid[i]!) || !a.reach[i]) return false;
    const free = (p: Vec2, size: number) => Math.hypot(p.x - x, p.y - y) >= size + r + 2;
    if (this.tanks.some((o) => o !== t && o.alive && o.air <= 0 && !free(o, o.radius))) return false;
    if (this.bumpers.some((b) => !free(b, b.r))) return false;
    if (this.lasers.some((l) => !free(l, LASER.pylonR))) return false;
    if (this.turrets.some((u) => u.alive && !free(u, TURRET_R))) return false;
    if (this.fuelTanks.some((f) => f.alive && !free(f, FUEL.r))) return false;
    if (this.defences.some((d) => d.gens.some((g) => g.alive && !free(g, GEN_R)))) return false;
    if (this.deadlyAt(t.id, x, y, r + 4)) return false;
    // From outside an enemy fence that is up, a tank may not land inside it.
    return this.defences.every((d) => {
      if (d.team === t.id || !this.fenceUp(d.team)) return true;
      return Math.hypot(x - d.base.x, y - d.base.y) >= d.ringR + r + 4 || Math.hypot(t.x - d.base.x, t.y - d.base.y) < d.ringR;
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Tanks bumping into each other.

  private collideTanks(_dt: number): void {
    const ts = this.tanks;
    for (let i = 0; i < ts.length; i++) {
      const a = ts[i]!;
      if (!a.alive || a.air > 0) continue;
      for (let j = i + 1; j < ts.length; j++) {
        const b = ts[j]!;
        if (!b.alive || b.air > 0) continue;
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
    if (!c.fire || t.cooldown > 0 || t.air > 0) return;
    // Overheated guns jam until they have vented.
    if (this.abilities && t.overheated) return;
    const w = WEAPONS[t.weapon];
    if (t.ammo[t.weapon] <= 0) return;
    const barrel = t.muzzleDistance;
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
    if (this.abilities && t.heatUp(w.heat)) this.events.push({ type: 'overheat', tank: t.id });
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
      if (o === t || !o.alive || o.air > 0 || this.concealed(o, t)) continue;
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
        if (o === t || !o.alive || o.air > 0 || hit.has(o.id) || this.concealed(o, from)) continue;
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
      if (best.reflectT > 0) {
        // The lightning goes back where it came from.
        points.push({ x: t.x, y: t.y });
        this.events.push({ type: 'reflect', tank: best.id, x: best.x, y: best.y });
        this.damage(t, dmg, best.id, 'tesla', true);
        break;
      }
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
        if (i >= 0 && damageCrate(this.arena, i, w.damage)) this.crateBroken(i, x, y);
        break;
      }
      len += stepLen;
    }
    for (const o of this.tanks) {
      if (o === t || !o.alive || o.air > 0) continue;
      const rx = o.x - ox;
      const ry = o.y - oy;
      const along = rx * dx + ry * dy;
      if (along < -o.radius || along > len + o.radius) continue;
      const perp = Math.abs(-rx * dy + ry * dx);
      if (perp < o.radius + 4) {
        if (o.reflectT > 0) {
          this.events.push({ type: 'reflect', tank: o.id, x: o.x, y: o.y });
          this.damage(t, w.damage, o.id, 'railgun', true);
        } else this.damage(o, w.damage, t.id, 'railgun', true);
      }
    }
    // The beam can damage exposed generators too.
    for (const d of this.defences) {
      if (d.team === t.id) continue;
      const near = (x: number, y: number, r: number) => {
        const along = (x - ox) * dx + (y - oy) * dy;
        return along > 0 && along < len && Math.abs(-(x - ox) * dy + (y - oy) * dx) < r;
      };
      for (const g of d.gens) if (g.alive && near(g.x, g.y, GEN_R + 4)) this.hitGenerator(d, g, w.damage, t.id);
    }
    // And the turrets in line (not the ones of its own base).
    for (const u of this.turrets) {
      if (!u.alive || u.team === t.id) continue;
      const along = (u.x - ox) * dx + (u.y - oy) * dy;
      if (along > 0 && along < len && Math.abs(-(u.x - ox) * dy + (u.y - oy) * dx) < TURRET_R + 4) this.hitTurret(u, w.damage, t.id);
    }
    // And the fuel tanks.
    for (const f of this.fuelTanks) {
      if (!f.alive) continue;
      const along = (f.x - ox) * dx + (f.y - oy) * dy;
      if (along > 0 && along < len && Math.abs(-(f.x - ox) * dy + (f.y - oy) * dx) < FUEL.r + 4) this.hitFuel(f, w.damage, t.id);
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
          this.explode(p.tx, p.ty, p.plasma ? PLASMA_SPLASH : WEAPONS.mortar.splash, p.damage, p.owner, 'mortar', { plasma: p.plasma });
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
          if (ti >= 0 && damageCrate(a, ti, p.weapon === 'flamer' ? p.damage * 2 : p.damage)) this.crateBroken(ti, p.x, p.y);
          if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
          else if (p.weapon !== 'flamer') this.events.push({ type: 'hit', weapon: p.weapon, target: -1, x: px, y: py, dmg: 0 });
          dead = true;
          break;
        }
        const prop = this.shotVsProps(p, px, py);
        if (prop === 'dead') {
          dead = true;
          break;
        }
        if (prop === 'bounced') continue;
        for (const t of this.tanks) {
          if (!t.alive || t.air > 0) continue;
          // Your own shells only hit you after a ricochet.
          if (t.id === p.owner && !(p.weapon === 'ricochet' && p.bounces < 3)) continue;
          const dx = t.x - p.x;
          const dy = t.y - p.y;
          const r = t.radius + (p.weapon === 'flamer' ? 8 : 2);
          if (dx * dx + dy * dy > r * r) continue;
          if (t.reflectT > 0 && t.id !== p.owner) {
            this.reflectShot(p, t);
            break;
          }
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

  // -------------------------------------------------------------------------------------------------------------------
  // Base defences, bumpers and the reflector.

  /** Whether the flag of `team` is under its shield (deadly to enemies). */
  shieldUp(team: number): boolean {
    const d = this.defences[team];
    return !!d && d.fenceUp && !this.tanks[team]!.out && this.flags[team]!.state === 'home' && d.shieldT <= 0;
  }

  /** Whether the fence around the base of `team` is up (deadly to enemies coming in). */
  fenceUp(team: number): boolean {
    const d = this.defences[team];
    return !!d && !this.tanks[team]!.out && d.fenceUp;
  }

  generatorsExposed(team: number): boolean {
    const key = this.raidKey;
    return key?.state === 'inserted' && key.team === team && key.expiresAt > this.time && this.fenceUp(team);
  }

  /** The tank that has the key: carrying it, or the one it is plugged in for, until it goes back into hiding. -1 when nobody. */
  keyHolder(): number {
    const key = this.raidKey;
    return key?.state === 'carried' ? key.tank : key?.state === 'inserted' ? key.by : -1;
  }

  /** Clear lane for a direct projectile, including the bumpers, pylons, turrets and generators that can intercept it. */
  clearProjectileLane(from: Tank, to: Vec2, targetCrate?: number): boolean {
    return this.laneClear(from.x, from.y, to, from.id, targetCrate);
  }

  /** Whether a shell fired by `owner` from (x, y) can fly to `to`; `except` is the shooter itself, when it is one of the obstacles. */
  laneClear(x: number, y: number, to: Vec2, owner: number, targetCrate?: number, except?: Vec2): boolean {
    if (!lineOfSight(this.arena, x, y, to.x, to.y, targetCrate)) return false;
    const blocks = (p: Vec2, r: number) =>
      p !== to && p !== except && pointSegmentDist2(p.x, p.y, x, y, to.x, to.y) <= (r + PROP_SHOT_MARGIN) ** 2;
    if (this.bumpers.some((b) => blocks(b, b.r))) return false;
    if (this.lasers.some((l) => blocks(l, LASER.pylonR))) return false;
    if (this.turrets.some((u) => u.alive && blocks(u, TURRET_R))) return false;
    if (this.fuelTanks.some((f) => f.alive && blocks(f, FUEL.r))) return false;
    return !this.defences.some((d) => d.team !== owner && !this.tanks[d.team]!.out && d.gens.some((g) => g.alive && blocks(g, GEN_R)));
  }

  /** Whether (x, y) is on a pad, as far as a computer driver that does not want to be sent anywhere is concerned. */
  padAt(x: number, y: number): boolean {
    return this.pads.some((p) => Math.hypot(x - p.x, y - p.y) < PAD_TRIGGER + 8);
  }

  /**
   * Whether a tank of team `me` and radius `r` at (x, y) would be blown up by an enemy fence or shield. Lasers and plasma are counted
   * too, as the places a driver should keep out of.
   */
  deadlyAt(me: number, x: number, y: number, r: number): boolean {
    for (const d of this.defences) {
      if (d.team === me) continue;
      const dist = Math.hypot(x - d.base.x, y - d.base.y);
      if (this.fenceUp(d.team) && dist > d.ringR && dist - r < d.ringR) return true;
      const f = this.flags[d.team]!;
      if (this.shieldUp(d.team) && Math.hypot(x - f.x, y - f.y) < SHIELD_R + r) return true;
    }
    return this.hazardAt(x, y, r);
  }

  /**
   * Whether a tank of radius `r` at (x, y) is about to be burned by a laser (the beam is there, or turning that way), or caught by a
   * plasma orb coming down: what a driver should keep out of.
   */
  hazardAt(x: number, y: number, r: number): boolean {
    for (const l of this.lasers) if (laserThreat(l, x, y, r, 0.35)) return true;
    for (const p of this.projectiles) {
      if (p.plasma && Math.hypot(p.tx - x, p.ty - y) < PLASMA_SPLASH + r + 24) return true;
    }
    return false;
  }

  /**
   * The tiles a tank must not drive into: bumpers, the band of every enemy fence that is up (unless the tank is already inside
   * it, and may drive out), and every enemy shield that is up.
   */
  dangerMap(t: Tank): Uint8Array {
    const a = this.arena;
    const out = new Uint8Array(a.cols * a.rows);
    const mark = (test: (x: number, y: number) => boolean, cx: number, cy: number, reach: number) => {
      const c0 = Math.max(0, Math.floor((cx - reach) / TILE));
      const c1 = Math.min(a.cols - 1, Math.floor((cx + reach) / TILE));
      const r0 = Math.max(0, Math.floor((cy - reach) / TILE));
      const r1 = Math.min(a.rows - 1, Math.floor((cy + reach) / TILE));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (test((c + 0.5) * TILE, (r + 0.5) * TILE)) out[r * a.cols + c] = 1;
    };
    // A bumper takes its own tile; tanks can drive past it on either side. So do the solid pylons, turrets and fuel tanks.
    for (const b of this.bumpers) mark((x, y) => Math.hypot(x - b.x, y - b.y) < TILE * 0.5, b.x, b.y, TILE);
    for (const l of this.lasers) mark((x, y) => Math.hypot(x - l.x, y - l.y) < TILE * 0.5, l.x, l.y, TILE);
    for (const u of this.turrets) if (u.alive) mark((x, y) => Math.hypot(x - u.x, y - u.y) < TILE * 0.5, u.x, u.y, TILE);
    for (const f of this.fuelTanks) if (f.alive) mark((x, y) => Math.hypot(x - f.x, y - f.y) < TILE * 0.5, f.x, f.y, TILE);
    // Nor does a computer tank drive over a pad by accident (it would be sent somewhere): a recall pad is where it goes on purpose.
    for (const p of this.pads) mark((x, y) => Math.hypot(x - p.x, y - p.y) < TILE * 0.5, p.x, p.y, TILE);
    for (const d of this.defences) {
      if (d.team === t.id) continue;
      if (this.fenceUp(d.team) && Math.hypot(t.x - d.base.x, t.y - d.base.y) > d.ringR) {
        mark((x, y) => Math.abs(Math.hypot(x - d.base.x, y - d.base.y) - d.ringR) < TILE * 0.9, d.base.x, d.base.y, d.ringR + TILE);
      }
      if (this.shieldUp(d.team)) {
        const f = this.flags[d.team]!;
        mark((x, y) => Math.hypot(x - f.x, y - f.y) < SHIELD_R + TILE * 0.8, f.x, f.y, SHIELD_R + TILE * 2);
      }
    }
    return out;
  }

  /** Bumpers bounce a tank back; generators are solid. Returns true when the tank touched one. */
  private collideProps(t: Tank): boolean {
    let hit = false;
    for (const b of this.bumpers) {
      const dx = t.x - b.x;
      const dy = t.y - b.y;
      const d2 = dx * dx + dy * dy;
      const min = b.r + t.radius;
      if (d2 >= min * min || d2 < 1e-12) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      t.x = b.x + nx * min;
      t.y = b.y + ny * min;
      const vn = t.vx * nx + t.vy * ny;
      // A pinball kick: the speed into the bumper comes back, and then some.
      if (vn < 0) {
        t.vx -= 2 * vn * nx;
        t.vy -= 2 * vn * ny;
      }
      t.vx += nx * 170;
      t.vy += ny * 170;
      if (b.flash < 0.5) this.events.push({ type: 'bumper', x: b.x + nx * b.r, y: b.y + ny * b.r });
      b.flash = 1;
    }
    for (const d of this.defences) {
      if (this.tanks[d.team]!.out) continue;
      for (const g of d.gens) {
        if (!g.alive) continue;
        const dx = t.x - g.x;
        const dy = t.y - g.y;
        const dist = Math.hypot(dx, dy);
        const min = GEN_R + t.radius;
        if (dist >= min || dist < 1e-6) continue;
        t.x = g.x + (dx / dist) * min;
        t.y = g.y + (dy / dist) * min;
        hit = true;
      }
    }
    for (const l of this.lasers) if (this.pushOut(t, l.x, l.y, LASER.pylonR)) hit = true;
    for (const u of this.turrets) if (u.alive && this.pushOut(t, u.x, u.y, TURRET_R)) hit = true;
    for (const f of this.fuelTanks) if (f.alive && this.pushOut(t, f.x, f.y, FUEL.r)) hit = true;
    return hit;
  }

  /** Pushes a tank out of a solid circle; true when it was touching it. */
  private pushOut(t: Tank, x: number, y: number, r: number): boolean {
    const dx = t.x - x;
    const dy = t.y - y;
    const d2 = dx * dx + dy * dy;
    const min = r + t.radius;
    if (d2 >= min * min || d2 < 1e-12) return false;
    const dist = Math.sqrt(d2);
    t.x = x + (dx / dist) * min;
    t.y = y + (dy / dist) * min;
    return true;
  }

  /** A shot against bumpers and generators: it bounces, it is spent, or it flies on. */
  private shotVsProps(p: Projectile, px: number, py: number): 'bounced' | 'dead' | null {
    for (const b of this.bumpers) {
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > (b.r + PROP_SHOT_MARGIN) ** 2) continue;
      const d = Math.sqrt(d2);
      if (p.weapon === 'flamer') return 'dead';
      const nx = dx / (d || 1);
      const ny = dy / (d || 1);
      const vn = p.vx * nx + p.vy * ny;
      if (vn < 0) {
        p.vx -= 2 * vn * nx;
        p.vy -= 2 * vn * ny;
      }
      p.x = b.x + nx * (b.r + 4);
      p.y = b.y + ny * (b.r + 4);
      // A deflected shell can hit anybody, its owner too.
      if (p.weapon === 'ricochet') p.bounces = Math.min(p.bounces, 2);
      b.flash = 1;
      this.events.push({ type: 'bounce', x: p.x, y: p.y });
      return 'bounced';
    }
    for (const d of this.defences) {
      if (d.team === p.owner || this.tanks[d.team]!.out) continue;
      for (const g of d.gens) {
        const gx = p.x - g.x;
        const gy = p.y - g.y;
        if (!g.alive || gx * gx + gy * gy > GEN_HIT2) continue;
        if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
        this.hitGenerator(d, g, p.weapon === 'flamer' ? p.damage * 2 : p.damage, p.owner);
        return 'dead';
      }
    }
    for (const l of this.lasers) {
      const lx = p.x - l.x;
      const ly = p.y - l.y;
      if (lx * lx + ly * ly > PYLON_HIT2) continue;
      if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
      else if (p.weapon !== 'flamer') this.events.push({ type: 'hit', weapon: p.weapon, target: -1, x: px, y: py, dmg: 0 });
      return 'dead';
    }
    for (const u of this.turrets) {
      const ux = p.x - u.x;
      const uy = p.y - u.y;
      if (!u.alive || ux * ux + uy * uy > TURRET_HIT2) continue;
      // The shells of a base's own tank and towers fly past its towers, and the turrets of the arena do not shoot each other.
      if (u.team >= 0 ? p.owner === u.team : p.owner < 0) continue;
      if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
      this.hitTurret(u, p.weapon === 'flamer' ? p.damage * 2 : p.damage, p.owner);
      return 'dead';
    }
    for (const f of this.fuelTanks) {
      const fx = p.x - f.x;
      const fy = p.y - f.y;
      if (!f.alive || fx * fx + fy * fy > FUEL_HIT2) continue;
      if (p.weapon === 'rockets' || p.weapon === 'frost') this.explode(px, py, WEAPONS[p.weapon].splash, p.damage * 0.6, p.owner, p.weapon);
      this.hitFuel(f, p.weapon === 'flamer' ? p.damage * 2 : p.damage, p.owner);
      return 'dead';
    }
    return null;
  }

  /** A shell, a beam or a blast against a turret: it loses armour, and when it has none left it is wrecked for good. */
  private hitTurret(u: Turret, dmg: number, by: number): void {
    if (!u.alive) return;
    u.hp -= dmg;
    u.flash = 1;
    this.events.push({ type: 'hit', weapon: 'cannon', target: -1, x: u.x, y: u.y, dmg: 0 });
    if (u.hp > 0) return;
    u.alive = false;
    u.hp = 0;
    u.target = -1;
    this.events.push({ type: 'turret', action: 'down', id: u.id, team: u.team, x: u.x, y: u.y, by });
    this.events.push({ type: 'explosion', x: u.x, y: u.y, radius: 56, color: '#ffb347' });
  }

  private hitGenerator(d: Defence, g: Defence['gens'][number], dmg: number, by: number): void {
    if (!g.alive || this.tanks[d.team]!.out) return;
    this.events.push({ type: 'hit', weapon: 'cannon', target: -1, x: g.x, y: g.y, dmg: 0 });
    if (!this.generatorsExposed(d.team)) return;
    g.hp -= dmg;
    if (g.hp > 0) return;
    g.alive = false;
    const left = d.gens.filter((k) => k.alive).length;
    this.events.push({ type: 'generator', team: d.team, by, x: g.x, y: g.y, left });
    this.events.push({ type: 'explosion', x: g.x, y: g.y, radius: 40, color: '#6fe6ff' });
    if (left === 0) {
      if (this.shieldUp(d.team)) this.events.push({ type: 'shield', team: d.team, up: false, reason: 'generators' });
      d.fenceUp = false;
      d.fenceT = FENCE_DOWN_TIME;
      this.events.push({ type: 'fence', team: d.team, up: false, by });
    }
  }

  /** A shot that hits a tank with the reflector on flies back at whoever fired it, and now belongs to the reflector. */
  private reflectShot(p: Projectile, t: Tank): void {
    const shooter = this.tanks[p.owner];
    const speed = Math.max(200, Math.hypot(p.vx, p.vy));
    const ang = shooter?.alive ? Math.atan2(shooter.y - t.y, shooter.x - t.x) : Math.atan2(-p.vy, -p.vx);
    p.vx = Math.cos(ang) * speed;
    p.vy = Math.sin(ang) * speed;
    p.x = t.x + Math.cos(ang) * (t.radius + 6);
    p.y = t.y + Math.sin(ang) * (t.radius + 6);
    if (p.weapon === 'rockets') p.target = shooter?.id ?? -1;
    p.owner = t.id;
    p.life = Math.max(p.life, 1.2);
    this.events.push({ type: 'reflect', tank: t.id, x: p.x, y: p.y });
  }

  /** Blows up a tank that touched an enemy fence or shield. The owner of the base gets the kill. */
  private zap(t: Tank, team: number, kind: 'fence' | 'shield'): void {
    this.events.push({ type: 'zap', tank: t.id, team, kind, x: t.x, y: t.y });
    t.shield = 0;
    this.damage(t, t.armour + 1, team, 'tesla', true);
  }

  private updateDefences(dt: number): void {
    for (const b of this.bumpers) b.flash = Math.max(0, b.flash - dt * 3);
    for (const d of this.defences) {
      const owner = this.tanks[d.team]!;
      if (owner.out) continue;
      const shieldWasUp = this.shieldUp(d.team);
      d.shieldT = Math.max(0, d.shieldT - dt);
      if (!d.fenceUp) {
        d.fenceT = Math.max(0, d.fenceT - dt);
        if (d.fenceT === 0) {
          d.fenceUp = true;
          this.resetRaid(d);
          this.events.push({ type: 'fence', team: d.team, up: true, by: -1 });
        }
      } else if (this.raidKey?.state === 'inserted' && this.raidKey.team === d.team && this.raidKey.expiresAt <= this.time) {
        this.resetRaid(d);
      }
      if (!shieldWasUp && this.shieldUp(d.team)) {
        this.events.push({ type: 'shield', team: d.team, up: true, reason: 'back' });
      }
      // Enemies touching the fence from outside, or the shield, blow up.
      for (const t of this.tanks) {
        if (!t.alive || t.air > 0 || t.id === d.team) continue;
        const dist = Math.hypot(t.x - d.base.x, t.y - d.base.y);
        if (d.fenceUp && dist > d.ringR && dist - t.radius < d.ringR) this.zap(t, d.team, 'fence');
        else if (this.shieldUp(d.team)) {
          const f = this.flags[d.team]!;
          if (Math.hypot(t.x - f.x, t.y - f.y) < SHIELD_R + t.radius) this.zap(t, d.team, 'shield');
        }
      }
    }
  }

  private updateRaidKey(): void {
    const key = this.raidKey;
    if (key?.state === 'loose') {
      let closest: Tank | undefined;
      let distance = Infinity;
      for (const t of this.tanks) {
        if (!t.alive || t.air > 0) continue;
        const d = Math.hypot(t.x - key.x, t.y - key.y);
        if (d > t.radius + KEY_R || d >= distance) continue;
        closest = t;
        distance = d;
      }
      if (closest) {
        this.raidKey = { state: 'carried', tank: closest.id };
        this.events.push({ type: 'key', action: 'picked', tank: closest.id });
      }
    } else if (key?.state === 'carried') {
      const t = this.tanks[key.tank]!;
      const d = t.air > 0 ? undefined : this.defences.find((base) =>
        base.team !== t.id && this.fenceUp(base.team) && Math.hypot(t.x - base.lock.x, t.y - base.lock.y) <= t.radius + LOCK_R);
      if (d) {
        this.raidKey = { state: 'inserted', team: d.team, by: t.id, expiresAt: this.time + KEY_LOCK_TIME };
        this.events.push({ type: 'key', action: 'inserted', tank: t.id, team: d.team });
      }
    }
  }

  /**
   * Whoever destroys the holder gets the key: it drops where the holder died. Pulled out of a lock whose generators are exposed, it
   * leaves them armoured again; after a breach the fence stays down for its time, but the key is free to be taken.
   */
  private dropRaidKey(t: Tank, by: number): void {
    if (this.keyHolder() !== t.id) return;
    const key = this.raidKey;
    const lock = key?.state === 'inserted' ? this.defences[key.team] : undefined;
    const rearmed = !!lock && this.generatorsExposed(lock.team);
    if (lock && rearmed) this.rearm(lock);
    const spot = this.keyDropSpot(t);
    this.raidKey = { state: 'loose', ...spot };
    this.events.push({ type: 'key', action: 'dropped', ...spot, team: lock?.team ?? -1, rearmed, by });
  }

  private rearm(d: Defence): void {
    for (const g of d.gens) {
      g.hp = GEN_HP;
      g.alive = true;
    }
  }

  /** Place a dropped key outside closed fences, including the carrier's own. */
  private keyDropSpot(from: Vec2): Vec2 {
    const a = this.arena;
    const clear = (p: Vec2) => !this.bumpers.some((b) => Math.hypot(p.x - b.x, p.y - b.y) < b.r + KEY_R);
    const here = tileIndexAt(a, from.x, from.y);
    if (this.raidGround[here] && !blocksTank(a.grid[here]!) && clear(from)
      && this.defences.every((d) => Math.hypot(from.x - d.base.x, from.y - d.base.y) >= d.ringR + TILE)) {
      return { x: from.x, y: from.y };
    }
    let best: Vec2 | undefined;
    let distance = Infinity;
    for (let i = 0; i < this.raidGround.length; i++) {
      if (!this.raidGround[i] || blocksTank(a.grid[i]!)) continue;
      const p = tileCentre(a, i);
      const d = Math.hypot(from.x - p.x, from.y - p.y);
      if (d >= distance || !clear(p)) continue;
      best = p;
      distance = d;
    }
    if (!best) throw new Error('No accessible ground for the arena key');
    return best;
  }

  /** A raid on `d` is over: its generators are rebuilt, and a key still plugged into its lock goes back into hiding. */
  private resetRaid(d: Defence): void {
    this.rearm(d);
    if (this.raidKey?.state !== 'inserted' || this.raidKey.team !== d.team) return;
    const intact = this.keyCaches.filter((c) => this.arena.grid[c.tile] === CRATE);
    this.raidKey = intact.length
      ? { state: 'hidden', tile: this.rng.pick(intact).tile }
      : { state: 'loose', ...this.keyDropSpot(this.keyCaches[0]!.approach) };
    this.events.push({ type: 'key', action: 'reset', hidden: this.raidKey.state === 'hidden' });
  }

  private updateChickens(dt: number): void {
    for (const chicken of this.chickens) {
      if (!chicken.alive) continue;
      moveChicken(chicken, this.arena, this.defences, this.tanks, this.rng, dt);
      const t = this.tanks.find((t) => t.alive && t.air <= 0 && Math.hypot(t.x - chicken.x, t.y - chicken.y) <= t.radius + CHICKEN_R);
      if (!t) continue;
      chicken.alive = false;
      t.boostT = Math.max(t.boostT, CHICKEN_BOOST_TIME);
      t.stats.pickups++;
      this.events.push({ type: 'chicken', tank: t.id, x: chicken.x, y: chicken.y });
    }
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Lasers and turrets.

  /** Tells a tank it is being hurt by a laser or a plasma blast, at most a few times a second (for sparks, sound and rumble). */
  private hazardHurt(kind: 'laser' | 'plasma', t: Tank, x: number, y: number): void {
    const key = t.id * 2 + (kind === 'laser' ? 0 : 1);
    if ((this.hazardT.get(key) ?? -1) > this.time) return;
    this.hazardT.set(key, this.time + 0.25);
    this.events.push({ type: 'hazard', kind, tank: t.id, x, y });
  }

  /** Turns every beam, cuts it short at the first wall, and burns the tanks it sweeps. It hurts everybody the same. */
  private updateHazards(dt: number): void {
    // A beam moves a couple of pixels a step: working out where a wall stops it every few steps is plenty.
    this.beamT -= dt;
    const remeasure = this.beamT <= 0;
    if (remeasure) this.beamT = 0.03;
    for (const l of this.lasers) {
      l.angle = wrapAngle(l.angle + l.speed * dt);
      if (remeasure) for (let k = 0; k < l.arms; k++) l.reach[k] = beamLength(this.arena, l.x, l.y, laserArm(l, k));
      for (const t of this.tanks) {
        if (!t.alive || t.air > 0) continue;
        const dx = t.x - l.x;
        const dy = t.y - l.y;
        const far = LASER.reach + t.radius + LASER.width;
        if (dx * dx + dy * dy > far * far) continue;
        for (let k = 0; k < l.arms; k++) {
          const a = laserArm(l, k);
          const ex = l.x + Math.cos(a) * l.reach[k]!;
          const ey = l.y + Math.sin(a) * l.reach[k]!;
          const half = LASER.width / 2 + t.radius * 0.7;
          if (pointSegmentDist2(t.x, t.y, l.x, l.y, ex, ey) > half * half) continue;
          this.damage(t, LASER.dps * dt, -1, 'tesla', false);
          this.hazardHurt('laser', t, t.x, t.y);
          break;
        }
      }
    }
  }

  /** Whether a turret can hit this tank right now: in its range (longer on alert), with a clear line. */
  turretCanHit(u: Turret, t: Tank): boolean {
    return u.alive && this.turretSees(u, t, turretSpec(u).range * (this.turretAlert(u) ? ALERT_RANGE : 1));
  }

  /**
   * Whether a laser beam is on this tank right now, or a plasma orb is about to come down on it: no time left to drive out of the way
   * (a jump gets it out at once).
   */
  hazardImminent(t: Tank): boolean {
    for (const l of this.lasers) if (laserThreat(l, t.x, t.y, t.radius, 0)) return true;
    for (const p of this.projectiles) {
      if (p.plasma && p.dur - p.t < 0.5 && Math.hypot(p.tx - t.x, p.ty - t.y) < PLASMA_SPLASH + t.radius) return true;
    }
    return false;
  }

  /** The way out for a tank in a laser's way or under a plasma orb coming down: the angle to drive at, or null when it is safe. */
  hazardEscape(t: Tank): number | null {
    for (const p of this.projectiles) {
      if (p.plasma && Math.hypot(p.tx - t.x, p.ty - t.y) < PLASMA_SPLASH + t.radius + 20) return Math.atan2(t.y - p.ty, t.x - p.tx);
    }
    for (const l of this.lasers) {
      if (!laserThreat(l, t.x, t.y, t.radius, 0.2)) continue;
      // Against the way the beam turns, so that it is over the tank for as short a time as possible.
      return Math.atan2(t.y - l.y, t.x - l.x) - Math.sign(l.speed) * (Math.PI / 2);
    }
    return null;
  }

  /** A base whose fence is down, or whose generators are exposed, is on alert: its towers see farther and shoot faster. */
  turretAlert(u: Turret): boolean {
    const d = u.team >= 0 ? this.defences[u.team] : undefined;
    return !!d && (!d.fenceUp || this.generatorsExposed(u.team));
  }

  private updateTurrets(dt: number): void {
    for (const u of this.turrets) {
      // A wrecked turret stays wrecked; and a base that is out has no towers left to defend it.
      if (!u.alive) continue;
      if (u.team >= 0 && this.tanks[u.team]!.out) {
        u.alive = false;
        continue;
      }
      const spec = turretSpec(u);
      u.flash = Math.max(0, u.flash - dt * 3);
      u.recoil = Math.max(0, u.recoil - dt * 5);
      u.cooldown = Math.max(0, u.cooldown - dt);
      const alert = this.turretAlert(u);
      const range = spec.range * (alert ? ALERT_RANGE : 1);
      let target = u.target >= 0 ? this.tanks[u.target] : undefined;
      if (target && !this.turretSees(u, target, range)) target = undefined;
      // Look round now and then for a better target (the flag thief, say), not at every step.
      u.scanT -= dt;
      if (u.scanT <= 0) {
        u.scanT = 0.3;
        target = this.turretTarget(u, range) ?? target;
      }
      u.target = target?.id ?? -1;
      if (!target) continue;
      // The barrel turns, not instantly, towards where the target will be; it fires once it is on it.
      const diff = wrapAngle(this.turretAim(u, target) - u.angle);
      u.angle = wrapAngle(u.angle + clamp(diff, -spec.turn * dt, spec.turn * dt));
      if (u.cooldown <= 0 && Math.abs(diff) < 0.08) this.fireTurret(u, target, alert ? ALERT_RATE : 1);
    }
  }

  /** Whether a turret can see and hit this tank: an enemy, in range, with a clear line (a plasma launcher only needs to see it). */
  private turretSees(u: Turret, t: Tank, range: number): boolean {
    if (!t.alive || t.air > 0 || t.id === u.team) return false;
    // The cannons and launchers of the arena cannot see into smoke (the towers of a base know their ground too well).
    if (u.team < 0 && this.concealed(t, u)) return false;
    const d = Math.hypot(t.x - u.x, t.y - u.y);
    if (d > range || d < turretSpec(u).minRange) return false;
    return u.kind === 'plasma' && u.team < 0 ? lineOfSight(this.arena, u.x, u.y, t.x, t.y) : this.laneClear(u.x, u.y, t, u.team, undefined, u);
  }

  /** The tank a turret goes for: the nearest it sees, but a base's towers want the flag thief, and the raider with the key, first. */
  private turretTarget(u: Turret, range: number): Tank | undefined {
    const key = this.raidKey;
    let best: Tank | undefined;
    let bestScore = Infinity;
    for (const t of this.tanks) {
      if (!this.turretSees(u, t, range)) continue;
      let score = Math.hypot(t.x - u.x, t.y - u.y);
      if (u.team >= 0) {
        if (t.carrying === u.team) score *= 0.4;
        else if (key?.state === 'inserted' && key.team === u.team && key.by === t.id) score *= 0.6;
      }
      if (t.id === u.target) score *= 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  /** The angle to aim at: a little ahead of a moving target, as far as the shell takes to get there. */
  private turretAim(u: Turret, t: Tank): number {
    const spec = turretSpec(u);
    const d = Math.hypot(t.x - u.x, t.y - u.y);
    const time = u.kind === 'plasma' && u.team < 0 ? 0.7 + d / 700 : d / spec.speed;
    return Math.atan2(t.y + t.vy * time * 0.7 - u.y, t.x + t.vx * time * 0.7 - u.x);
  }

  private fireTurret(u: Turret, target: Tank, rate: number): void {
    const spec = turretSpec(u);
    u.cooldown = spec.cooldown * rate;
    u.recoil = 1;
    if (u.kind === 'plasma' && u.team < 0) {
      // An orb is lobbed over everything to where the target is heading, and takes a moment to come down.
      const dist = clamp(Math.hypot(target.x - u.x, target.y - u.y), spec.minRange, spec.range);
      const dur = 0.7 + dist / 700;
      const tx = clamp(target.x + target.vx * dur * 0.7, TILE, this.arena.w - TILE);
      const ty = clamp(target.y + target.vy * dur * 0.7, TILE, this.arena.h - TILE);
      this.projectiles.push({ weapon: 'mortar', owner: -1, x: u.x, y: u.y, vx: 0, vy: 0, life: dur, damage: spec.damage, bounces: 0, target: -1, sx: u.x, sy: u.y, tx, ty, t: 0, dur, plasma: true, tint: PLASMA_COLOR });
    } else {
      const a = u.angle + (this.rng.next() - 0.5) * 0.06;
      this.projectiles.push({
        weapon: 'cannon',
        owner: u.team,
        x: u.x + Math.cos(a) * (TURRET_R + 10),
        y: u.y + Math.sin(a) * (TURRET_R + 10),
        vx: Math.cos(a) * spec.speed,
        vy: Math.sin(a) * spec.speed,
        life: (spec.range * ALERT_RANGE) / spec.speed,
        damage: spec.damage,
        bounces: 0,
        target: -1,
        sx: 0,
        sy: 0,
        tx: 0,
        ty: 0,
        t: 0,
        dur: 0,
        tint: u.team >= 0 ? this.tanks[u.team]!.color : '#ff8a5a',
      });
    }
    this.events.push({ type: 'turret', action: 'shot', id: u.id, kind: u.kind, team: u.team, x: u.x, y: u.y, angle: u.angle });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Pads and fuel tanks.

  /** A teleporter sends a tank that drives onto it to its other end at once; a recall pad sends it home once it has stayed on it long enough. */
  private updatePads(dt: number): void {
    if (!this.pads.length) return;
    for (const p of this.pads) p.flash = Math.max(0, p.flash - dt * 2);
    const reach2 = PAD_TRIGGER ** 2;
    for (const t of this.tanks) {
      const on = t.alive && t.air <= 0 ? this.pads.find((p) => (t.x - p.x) ** 2 + (t.y - p.y) ** 2 <= reach2) : undefined;
      if (!on) {
        // Off the pads: the charge is lost, and a tank that was just sent somewhere may use a pad again.
        t.recallT = 0;
        t.padLock = false;
      } else if (!t.padLock) {
        if (on.kind === 'link') this.teleport(t, on);
        else this.recall(t, on, dt);
      }
    }
  }

  /** Moves a tank to a spot at once, still and facing the same way; whoever was driving it plans a new route. */
  private moveTo(t: Tank, x: number, y: number): void {
    t.x = x;
    t.y = y;
    t.vx = 0;
    t.vy = 0;
    t.stuckT = 0;
    t.recallT = 0;
    t.padLock = true;
    this.ais[t.id]?.reset();
  }

  private teleport(t: Tank, from: Pad): void {
    const to = this.pads[from.twin]!;
    this.events.push({ type: 'teleport', tank: t.id, kind: 'link', x: from.x, y: from.y, tx: to.x, ty: to.y });
    from.flash = 1;
    to.flash = 1;
    this.moveTo(t, to.x, to.y);
  }

  private recall(t: Tank, pad: Pad, dt: number): void {
    // A flag is too heavy to beam home, or the pads would make stealing one too easy.
    if (t.carrying >= 0) {
      t.recallT = 0;
      this.padNote(t, 'flag', 0);
      return;
    }
    if (t.recallCd > 0) {
      this.padNote(t, 'wait', t.recallCd);
      return;
    }
    t.recallT += dt;
    if (t.recallT < RECALL_TIME) return;
    // Home is the hangar, facing the way out, when the base has one: arriving hurt, the tank is mended there. Otherwise just in front of the flag.
    const bay = this.hangarOf(t.id);
    const b = this.baseOf(t.id);
    const angle = Math.atan2(this.arena.h / 2 - b.y, this.arena.w / 2 - b.x);
    const x = bay ? bay.x : b.x + Math.cos(angle) * 34;
    const y = bay ? bay.y : b.y + Math.sin(angle) * 34;
    this.events.push({ type: 'teleport', tank: t.id, kind: 'home', x: t.x, y: t.y, tx: x, ty: y });
    pad.flash = 1;
    this.moveTo(t, x, y);
    if (bay) {
      t.angle = wrapAngle(bay.angle + Math.PI);
      t.turret = t.angle;
    }
    t.recallCd = RECALL_COOLDOWN;
    // Some cover on arrival, as after a respawn.
    t.shield = Math.max(t.shield, SPAWN_SHIELD);
    t.shieldT = Math.max(t.shieldT, 3);
  }

  /** Tells a person why a recall pad did nothing, now and then. */
  private padNote(t: Tank, refused: 'flag' | 'wait', left: number): void {
    if (!t.human || (this.padNoteT.get(t.id) ?? -1) > this.time) return;
    this.padNoteT.set(t.id, this.time + 2.5);
    this.events.push({ type: 'recall', tank: t.id, refused, left });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Hangars.

  /** The hangar of a team's base, when it has one. */
  hangarOf(team: number): Hangar | undefined {
    return this.hangars.find((h) => h.team === team);
  }

  /**
   * A tank that lies still in its own hangar is mended, little by little: it must be on the ground, slow, and not have been hit for a
   * moment. Fires go out as soon as it is inside.
   */
  private updateHangars(dt: number): void {
    for (const h of this.hangars) {
      const t = this.tanks[h.team]!;
      const inside = t.alive && !t.out && t.air <= 0 && inHangar(h, t);
      if (inside) t.burnT = 0;
      if (inside && t.armour < t.maxArmour && t.speed < HANGAR.still && t.hitT >= HANGAR.calm) {
        if (!t.repairing && (this.repairNoteT.get(t.id) ?? -1) <= this.time) {
          this.repairNoteT.set(t.id, this.time + 5);
          this.events.push({ type: 'repair', action: 'start', tank: t.id, x: h.x, y: h.y });
        }
        t.repairing = true;
        t.armour = Math.min(t.maxArmour, t.armour + t.maxArmour * HANGAR.rate * dt);
        if (t.armour >= t.maxArmour) {
          t.repairing = false;
          this.events.push({ type: 'repair', action: 'done', tank: t.id, x: h.x, y: h.y });
        }
      } else t.repairing = false;
      h.lit = clamp(h.lit + (t.repairing ? 3 : -3) * dt, 0, 1);
    }
  }

  /** A shot, a beam or a blast against a fuel tank: it loses armour, and when that is gone it is lit, and explodes as the fuse burns down. */
  private hitFuel(f: FuelTank, dmg: number, by: number): void {
    if (!f.alive || f.fuse >= 0) return;
    f.hp -= dmg;
    f.flash = 1;
    this.events.push({ type: 'hit', weapon: 'cannon', target: -1, x: f.x, y: f.y, dmg: 0 });
    if (f.hp > 0) return;
    f.fuse = FUEL.fuse;
    f.by = by;
  }

  private updateFuel(dt: number): void {
    for (const f of this.fuelTanks) {
      f.flash = Math.max(0, f.flash - dt * 3);
      if (f.alive) {
        if (f.fuse < 0) continue;
        f.fuse -= dt;
        if (f.fuse <= 0) this.blowFuel(f);
        continue;
      }
      f.respawnT -= dt;
      if (f.respawnT > 0) continue;
      // Replaced once nobody stands where it goes.
      if (this.tanks.some((t) => t.alive && Math.hypot(t.x - f.x, t.y - f.y) < t.radius + FUEL.r + 6)) {
        f.respawnT = 1;
        continue;
      }
      f.alive = true;
      f.hp = FUEL.hp;
      f.fuse = -1;
      f.by = -1;
      f.flash = 0;
      this.events.push({ type: 'fuel', action: 'up', id: f.id, x: f.x, y: f.y });
    }
  }

  private blowFuel(f: FuelTank): void {
    f.alive = false;
    f.fuse = -1;
    f.respawnT = FUEL.respawn;
    this.events.push({ type: 'fuel', action: 'boom', id: f.id, x: f.x, y: f.y, by: f.by });
    this.explode(f.x, f.y, FUEL.blast, FUEL.damage, f.by, 'mortar', { fuel: true });
  }

  private steerRocket(p: Projectile, dt: number): void {
    // A rocket loses the tank it chases when that disappears into smoke.
    if (p.target >= 0 && this.concealed(this.tanks[p.target]!, p)) p.target = -1;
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
        if (!t.alive || t.air > 0 || t.id === m.owner) continue;
        const r = t.radius + 10;
        if ((t.x - m.x) ** 2 + (t.y - m.y) ** 2 > r * r) continue;
        this.mines.splice(i, 1);
        this.explode(m.x, m.y, WEAPONS.mines.splash, WEAPONS.mines.damage, m.owner, 'mines');
        break;
      }
    }
  }

  /**
   * A blast: hurts the tanks in it (the more, the nearer; your own blasts hurt you less, a fuel tank's no less than anybody's), breaks
   * crates, hits generators, turrets and mines, and sets off any fuel tank in reach.
   */
  private explode(x: number, y: number, radius: number, dmg: number, owner: number, weapon: WeaponId, opts: { plasma?: boolean; fuel?: boolean } = {}): void {
    const { plasma = false, fuel = false } = opts;
    this.events.push({ type: 'explosion', x, y, radius, color: fuel ? FUEL_COLOR : plasma ? PLASMA_COLOR : WEAPONS[weapon].color });
    for (const t of this.tanks) {
      if (!t.alive || t.air > 0) continue;
      const d = Math.hypot(t.x - x, t.y - y) - t.radius;
      if (d > radius) continue;
      const k = clamp(1 - d / radius, 0.35, 1);
      const dealt = dmg * k * (t.id === owner && !fuel ? 0.5 : 1);
      this.damage(t, dealt, owner, weapon, true);
      // So that the people hurt by a fuel tank see how much.
      if (fuel) this.events.push({ type: 'hit', weapon, target: t.id, x: t.x, y: t.y, dmg: dealt });
      if (weapon === 'frost') t.frozenT = Math.max(t.frozenT, 3);
      if (plasma || fuel) {
        // Plasma clings, and burning fuel: the tank burns for a while.
        t.burnT = Math.max(t.burnT, fuel ? 2.2 : 2);
        t.burnBy = owner;
        if (plasma) this.hazardHurt('plasma', t, t.x, t.y);
      }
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
        const i = r * a.cols + c;
        if (damageCrate(a, i, dmg)) this.crateBroken(i, cx, cy);
      }
    }
    for (const d of this.defences) {
      if (d.team === owner) continue;
      for (const g of d.gens) if (g.alive && Math.hypot(g.x - x, g.y - y) < radius + GEN_R) this.hitGenerator(d, g, dmg, owner);
    }
    for (const u of this.turrets) {
      if (u.alive && (u.team >= 0 ? owner !== u.team : owner >= 0) && Math.hypot(u.x - x, u.y - y) < radius + TURRET_R) this.hitTurret(u, dmg, owner);
    }
    // The fuel tanks in the blast catch (one that is not lit yet), and blow up in their turn.
    for (const f of this.fuelTanks) if (f.alive && f.fuse < 0 && Math.hypot(f.x - x, f.y - y) < radius + FUEL.r) this.hitFuel(f, dmg, owner);
    // Mines in the blast go off too, a moment later (on the next step).
    for (const m of this.mines) if (Math.hypot(m.x - x, m.y - y) < radius * 0.8) m.trigger = true;
  }

  private crateBroken(tile: number, x: number, y: number): void {
    this.events.push({ type: 'crate', x, y });
    if (this.keyCaches.some((c) => c.tile === tile)) this.raidGround[tile] = 1;
    if (this.raidKey?.state === 'hidden' && this.raidKey.tile === tile) {
      const spot = tileCentre(this.arena, tile);
      this.raidKey = { state: 'loose', ...spot };
      this.events.push({ type: 'key', action: 'revealed', ...spot });
    } else if (this.rng.chance(0.3)) {
      const spot = tileCentre(this.arena, tile);
      this.addPickup(spot.x, spot.y);
    }
  }

  /** Deals damage; the shield takes it first. Returns nothing: kills are handled here. */
  damage(t: Tank, amount: number, by: number, weapon: WeaponId, flash: boolean): void {
    // Nothing touches a tank in the air.
    if (!t.alive || amount <= 0 || this.over || t.air > 0) return;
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
      t.lastHitAt = this.time;
      this.tanks[by]!.stats.damage += dmg;
    }
    // A laser or a plasma blast has no owner: whoever hit the tank last, a moment ago, gets the kill.
    if (t.armour <= 0) this.destroy(t, by >= 0 && by !== t.id ? by : this.time - t.lastHitAt < 6 ? t.lastHitBy : -1, weapon);
  }

  private destroy(t: Tank, by: number, _weapon: WeaponId): void {
    t.armour = 0;
    t.alive = false;
    t.burnT = 0;
    this.events.push({ type: 'destroyed', tank: t.id, by, x: t.x, y: t.y });
    this.events.push({ type: 'explosion', x: t.x, y: t.y, radius: 70, color: '#ffb347' });
    if (by >= 0 && by !== t.id) this.tanks[by]!.stats.kills++;
    this.dropFlag(t);
    this.dropRaidKey(t, by);
    t.lives--;
    const def = this.defences[t.id];
    if (def && t.lives > 0) {
      if (this.shieldUp(t.id)) this.events.push({ type: 'shield', team: t.id, up: false, reason: 'kill' });
      def.shieldT = Math.max(def.shieldT, KILL_SHIELD_TIME);
    }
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
      this.dropRaidKey(t, by);
      this.events.push({ type: 'explosion', x: t.x, y: t.y, radius: 70, color: '#ffb347' });
    }
    const defence = this.defences[t.id];
    if (defence) this.resetRaid(defence);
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
        if (c.air <= 0 && Math.hypot(c.x - home.x, c.y - home.y) < BASE_CAPTURE) {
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
        if (!t.alive || t.air > 0) continue;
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
    if (this.fenceUp(f.team) || this.shieldUp(f.team)) return false;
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
    const cap = 3 + this.tanks.length + Math.round((this.arena.cols * this.arena.rows) / 600);
    this.pickupT -= dt;
    if (this.pickupT <= 0) {
      this.pickupT = this.rng.range(2.5, 5);
      if (this.pickups.length < cap) {
        const avoid: Vec2[] = [...this.arena.bases, ...this.pickups, ...this.lasers, ...this.turrets, ...this.pads];
        const spot = randomOpenSpot(this.arena, this.rng, avoid, TILE * 3);
        if (spot) this.addPickup(spot.x, spot.y);
      }
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i]!;
      p.age += dt;
      for (const t of this.tanks) {
        if (!t.alive || t.air > 0) continue;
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
    const kind: PickupKind = roll < 0.4 ? 'weapon' : roll < 0.6 ? 'repair' : roll < 0.72 ? 'ammo' : roll < 0.82 ? 'shield' : roll < 0.91 ? 'reflector' : 'boost';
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
      case 'reflector':
        t.reflectT = REFLECT_TIME;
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

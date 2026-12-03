import { clamp, moveToward, wrapAngle, type Vec2 } from '../core/math';
import { TANKS, WEAPON_ORDER, WEAPONS, type Difficulty, type TankModel, type TankModelId, type WeaponId } from './data';

/** What a driver (a person or the computer) asks of a tank for one step. */
export interface TankControl {
  /** -1 (reverse) to 1 (full ahead). */
  throttle: number;
  /** -1 (left) to 1 (right). */
  turn: number;
  /** The world angle the turret should point to, or null to turn it with `turretTurn`. */
  aim: number | null;
  /** -1 to 1, used when `aim` is null. */
  turretTurn: number;
  /** For the mortar: how far away the shell should land, in px. */
  aimDist: number;
  fire: boolean;
  /** +1 / -1 to cycle weapons once (consumed by the tank). */
  weaponDelta: number;
  /** A weapon to switch to (consumed by the tank). */
  selectWeapon: WeaponId | null;
  /** A jump was asked for (consumed by the match). */
  jump: boolean;
  /** Nitro is held down. */
  nitro: boolean;
  /** A smoke screen was asked for (consumed by the match). */
  smoke: boolean;
}

/** The shield every tank starts (and restarts) with, for a few seconds. */
export const SPAWN_SHIELD = 60;

/**
 * The guns heat up with every shot (each weapon has its own `heat`). They cool by `HEAT_COOL` a second; once full they are
 * overheated: they cannot fire until they have vented down to `HEAT_RESUME`, which goes faster (`HEAT_VENT`).
 */
export const HEAT_COOL = 0.2;
export const HEAT_VENT = 0.25;
export const HEAT_RESUME = 0.4;

/**
 * Nitro: the hull is `NITRO_SPEED` times faster while it burns fuel (`NITRO_BURN` of a tank a second, only while driving). It
 * refills by `NITRO_REFILL` a second once it has been idle for `NITRO_DELAY`; a tank that ran dry waits until `NITRO_UNLOCK`.
 */
export const NITRO_SPEED = 1.7;
export const NITRO_BURN = 0.4;
export const NITRO_REFILL = 0.16;
export const NITRO_DELAY = 0.6;
export const NITRO_UNLOCK = 0.3;

/** A jump: how long it lasts, how far it can carry the tank, and how long before the next one. */
export const JUMP_TIME = 0.55;
export const JUMP_RANGE = 170;
export const JUMP_COOLDOWN = 6;

/** Seconds before a tank can put up another smoke screen. */
export const SMOKE_COOLDOWN = 16;

export const emptyControl = (): TankControl => ({ throttle: 0, turn: 0, aim: null, turretTurn: 0, aimDist: 300, fire: false, weaponDelta: 0, selectWeapon: null, jump: false, nitro: false, smoke: false });

export interface TankStats {
  kills: number;
  damage: number;
  flags: number;
  shots: number;
  pickups: number;
}

export interface TankSpec {
  name: string;
  model: TankModelId;
  color: string;
  human: boolean;
  difficulty: Difficulty;
}

export class Tank {
  readonly id: number;
  readonly name: string;
  readonly color: string;
  readonly model: TankModel;
  readonly human: boolean;
  readonly difficulty: Difficulty;

  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  angle = 0;
  turret = 0;
  armour: number;
  readonly maxArmour: number;
  shield = 0;
  shieldT = 0;
  boostT = 0;
  /** Seconds left of the reflector, which sends shots back. */
  reflectT = 0;
  frozenT = 0;
  burnT = 0;
  burnBy = -1;
  /** Ammunition of every weapon; a weapon is carried when it has some. */
  ammo: Record<WeaponId, number>;
  weapon: WeaponId = 'cannon';
  cooldown = 0;
  alive = true;
  /** Out of the match for good. */
  out = false;
  lives: number;
  respawnT = 0;
  /** The team whose flag this tank carries, or -1. */
  carrying = -1;
  lastHitBy = -1;
  /** When (match time) it was last hit by another tank. */
  lastHitAt = -99;
  /** Seconds since last hit, for the flash and the AI. */
  hitT = 99;
  recoil = 0;
  treadL = 0;
  treadR = 0;
  /** Seconds the tank has been spinning its tracks against something. */
  stuckT = 0;
  onMud = false;
  /** How hot the guns are, 0 to 1. At 1 they are overheated and cannot fire until they have cooled to HEAT_RESUME. */
  heat = 0;
  overheated = false;
  /** Nitro fuel, 0 to 1; `nitroOn` while it is being burned this step; `nitroLocked` once it ran dry, until it has refilled a little. */
  nitro = 1;
  nitroOn = false;
  nitroLocked = false;
  private nitroIdle = 0;
  /** Seconds of a jump left (0 on the ground), where it started and where it lands. Nothing touches a tank in the air. */
  air = 0;
  readonly jumpFrom: Vec2 = { x: 0, y: 0 };
  readonly jumpTo: Vec2 = { x: 0, y: 0 };
  /** Seconds until the next jump. */
  jumpCd = 0;
  /** Seconds spent on a recall pad (it takes the tank home when the charge is full), and until the next recall. */
  recallT = 0;
  recallCd = 0;
  /** Just teleported: the tank has to drive off the pad it stands on before any pad takes it again. */
  padLock = false;
  /** Seconds until the next smoke screen. */
  smokeCd = 0;
  /** Lying in its hangar, being mended (set by the match every step). */
  repairing = false;
  readonly control: TankControl = emptyControl();
  readonly stats: TankStats = { kills: 0, damage: 0, flags: 0, shots: 0, pickups: 0 };
  /** Where the match placed the tank when it was eliminated (1 is the winner). */
  place = 0;

  constructor(id: number, spec: TankSpec, lives: number) {
    this.id = id;
    this.name = spec.name;
    this.color = spec.color;
    this.model = TANKS[spec.model];
    this.human = spec.human;
    this.difficulty = spec.difficulty;
    this.maxArmour = this.model.armour;
    this.armour = this.maxArmour;
    this.lives = lives;
    this.ammo = freshAmmo(this.model);
  }

  get radius(): number {
    return this.model.radius;
  }

  get muzzleDistance(): number {
    return this.radius + 12;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }

  /** 0 on the ground, up to 1 at the top of a jump: how high the tank is. */
  get lift(): number {
    return this.air > 0 ? Math.sin(Math.PI * (1 - this.air / JUMP_TIME)) : 0;
  }

  /** The weapons the tank carries, in the HUD order. */
  owned(): WeaponId[] {
    return WEAPON_ORDER.filter((w) => this.ammo[w] > 0);
  }

  /** Resets the tank for a new life at a base. */
  spawn(x: number, y: number, angle: number): void {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.angle = angle;
    this.turret = angle;
    this.armour = this.maxArmour;
    // A short spawn shield, so nobody is destroyed before they can move.
    this.shield = SPAWN_SHIELD;
    this.shieldT = 3;
    this.boostT = 0;
    this.reflectT = 0;
    this.frozenT = 0;
    this.burnT = 0;
    this.alive = true;
    this.carrying = -1;
    this.cooldown = 0.5;
    this.ammo = freshAmmo(this.model);
    this.weapon = 'cannon';
    this.hitT = 99;
    this.heat = 0;
    this.overheated = false;
    this.nitro = 1;
    this.nitroOn = false;
    this.nitroLocked = false;
    this.nitroIdle = 0;
    this.air = 0;
    this.jumpCd = 0;
    this.recallT = 0;
    this.padLock = false;
    this.smokeCd = 0;
    this.repairing = false;
  }

  /** Cools the guns for `dt` seconds; true on the step they are ready to fire again after an overheat. */
  cool(dt: number): boolean {
    if (this.overheated) {
      this.heat = Math.max(0, this.heat - HEAT_VENT * dt);
      if (this.heat <= HEAT_RESUME) {
        this.overheated = false;
        return true;
      }
    } else this.heat = Math.max(0, this.heat - HEAT_COOL * dt);
    return false;
  }

  /** Heats the guns by a shot's worth; true when that is what made them overheat. */
  heatUp(amount: number): boolean {
    if (amount <= 0) return false;
    this.heat = Math.min(1, this.heat + amount);
    if (this.heat < 1 || this.overheated) return false;
    this.overheated = true;
    return true;
  }

  /** Starts a jump to `to`. */
  startJump(to: Vec2): void {
    this.jumpFrom.x = this.x;
    this.jumpFrom.y = this.y;
    this.jumpTo.x = to.x;
    this.jumpTo.y = to.y;
    this.air = JUMP_TIME;
    this.jumpCd = JUMP_COOLDOWN;
    this.vx = 0;
    this.vy = 0;
  }

  /** Switches weapons as the control asks. */
  handleWeaponSwitch(): void {
    const c = this.control;
    if (c.selectWeapon) {
      if (this.ammo[c.selectWeapon] > 0) this.weapon = c.selectWeapon;
      c.selectWeapon = null;
    }
    if (c.weaponDelta !== 0) {
      const list = this.owned();
      const i = list.indexOf(this.weapon);
      const n = list.length;
      this.weapon = list[(((i + c.weaponDelta) % n) + n) % n] ?? 'cannon';
      c.weaponDelta = 0;
    }
    if (this.ammo[this.weapon] <= 0) this.weapon = 'cannon';
  }

  /**
   * Moves the hull and the turret for one step. `grip` is the ground's grip (ice slides), `mud` whether it is on mud.
   * Collisions are done afterwards by the match.
   */
  integrate(dt: number, grip: number, mud: boolean, carryingFlag: boolean): void {
    const c = this.control;
    const m = this.model;
    const hover = m.id === 'phantom';
    const flying = this.air > 0;
    this.updateNitro(dt, flying);
    let speedMul = 1;
    if (mud && !hover) speedMul *= 0.55;
    if (this.boostT > 0) speedMul *= 1.4;
    if (this.nitroOn) speedMul *= NITRO_SPEED;
    if (this.frozenT > 0) speedMul *= 0.5;
    if (carryingFlag) speedMul *= 0.8;
    const turnMul = (this.boostT > 0 ? 1.25 : 1) * (this.frozenT > 0 ? 0.6 : 1);

    const throttle = clamp(c.throttle, -1, 1);
    const turn = clamp(c.turn, -1, 1);
    if (flying) this.fly(dt);
    else {
      this.angle = wrapAngle(this.angle + turn * m.turn * turnMul * dt);

      const hx = Math.cos(this.angle);
      const hy = Math.sin(this.angle);
      let fwd = this.vx * hx + this.vy * hy;
      let lat = -this.vx * hy + this.vy * hx;
      const top = m.speed * speedMul * (throttle < 0 ? 0.6 : 1);
      // Nitro kicks in hard.
      const accel = m.speed * (throttle === 0 ? 4 : 2.6) * (this.nitroOn ? 1.8 : 1);
      fwd = moveToward(fwd, throttle * top, accel * dt);
      const g = hover ? 0.5 : grip;
      lat *= Math.exp(-14 * g * dt);
      this.vx = hx * fwd - hy * lat;
      this.vy = hy * fwd + hx * lat;
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      // Track animation: each side rolls with the forward speed, plus or minus the turn.
      const spin = turn * m.turn * turnMul * m.radius;
      this.treadL += (fwd + spin) * dt;
      this.treadR += (fwd - spin) * dt;
    }

    // Turret.
    const tr = m.turret * turnMul * dt;
    if (c.aim !== null) {
      const d = wrapAngle(c.aim - this.turret);
      this.turret = wrapAngle(this.turret + clamp(d, -tr, tr));
    } else if (c.turretTurn !== 0) {
      this.turret = wrapAngle(this.turret + clamp(c.turretTurn, -1, 1) * tr);
    }

    this.cooldown = Math.max(0, this.cooldown - dt);
    this.jumpCd = Math.max(0, this.jumpCd - dt);
    this.smokeCd = Math.max(0, this.smokeCd - dt);
    this.recallCd = Math.max(0, this.recallCd - dt);
    this.recoil = Math.max(0, this.recoil - dt * 4);
    this.hitT += dt;
    if (this.shieldT > 0) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) this.shield = 0;
    }
    if (this.boostT > 0) this.boostT -= dt;
    if (this.reflectT > 0) this.reflectT -= dt;
    if (this.frozenT > 0) this.frozenT -= dt;
  }

  /** Burns nitro while it is asked for and the tank is driving, and refills it when it is not. */
  private updateNitro(dt: number, flying: boolean): void {
    const c = this.control;
    const burning = c.nitro && !flying && !this.nitroLocked && this.nitro > 0 && Math.abs(c.throttle) > 0.1;
    this.nitroOn = burning;
    if (burning) {
      this.nitro = Math.max(0, this.nitro - NITRO_BURN * dt);
      this.nitroIdle = 0;
      if (this.nitro <= 0) this.nitroLocked = true;
      return;
    }
    this.nitroIdle += dt;
    if (this.nitroIdle >= NITRO_DELAY) this.nitro = Math.min(1, this.nitro + NITRO_REFILL * dt);
    if (this.nitroLocked && this.nitro >= NITRO_UNLOCK) this.nitroLocked = false;
  }

  /** A jump in progress: the tank glides to where it lands, and carries some of the speed on. */
  private fly(dt: number): void {
    this.air = Math.max(0, this.air - dt);
    const k = 1 - this.air / JUMP_TIME;
    this.x = this.jumpFrom.x + (this.jumpTo.x - this.jumpFrom.x) * k;
    this.y = this.jumpFrom.y + (this.jumpTo.y - this.jumpFrom.y) * k;
    if (this.air > 0) return;
    this.vx = ((this.jumpTo.x - this.jumpFrom.x) / JUMP_TIME) * 0.4;
    this.vy = ((this.jumpTo.y - this.jumpFrom.y) / JUMP_TIME) * 0.4;
  }
}

function freshAmmo(model: TankModel): Record<WeaponId, number> {
  const ammo = {} as Record<WeaponId, number>;
  for (const w of WEAPON_ORDER) ammo[w] = 0;
  ammo.cannon = Infinity;
  ammo[model.signature] = WEAPONS[model.signature].pickupAmmo;
  return ammo;
}

/**
 * Sets throttle and turn to drive in a world direction: turns the hull towards it, and backs up when it is behind
 * (when `reverse` is allowed). `amount` (0 to 1) scales the throttle.
 */
export function steerTo(tank: Tank, angle: number, amount: number, reverse: boolean): void {
  const c = tank.control;
  let d = wrapAngle(angle - tank.angle);
  let dir = 1;
  if (reverse && Math.abs(d) > 2.2) {
    d = wrapAngle(d + Math.PI);
    dir = -1;
  }
  c.turn = clamp(d * 2.5, -1, 1);
  const ad = Math.abs(d);
  const t = ad < 0.35 ? 1 : ad < 1.1 ? 0.55 : ad < 1.6 ? 0.15 : 0;
  c.throttle = t * dir * clamp(amount, 0, 1);
}

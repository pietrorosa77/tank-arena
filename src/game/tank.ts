import { clamp, moveToward, wrapAngle } from '../core/math';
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
}

/** The shield every tank starts (and restarts) with, for a few seconds. */
export const SPAWN_SHIELD = 60;

export const emptyControl = (): TankControl => ({ throttle: 0, turn: 0, aim: null, turretTurn: 0, aimDist: 300, fire: false, weaponDelta: 0, selectWeapon: null });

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
    let speedMul = 1;
    if (mud && !hover) speedMul *= 0.55;
    if (this.boostT > 0) speedMul *= 1.4;
    if (this.frozenT > 0) speedMul *= 0.5;
    if (carryingFlag) speedMul *= 0.8;
    const turnMul = (this.boostT > 0 ? 1.25 : 1) * (this.frozenT > 0 ? 0.6 : 1);

    const throttle = clamp(c.throttle, -1, 1);
    const turn = clamp(c.turn, -1, 1);
    this.angle = wrapAngle(this.angle + turn * m.turn * turnMul * dt);

    const hx = Math.cos(this.angle);
    const hy = Math.sin(this.angle);
    let fwd = this.vx * hx + this.vy * hy;
    let lat = -this.vx * hy + this.vy * hx;
    const top = m.speed * speedMul * (throttle < 0 ? 0.6 : 1);
    const accel = m.speed * (throttle === 0 ? 4 : 2.6);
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

    // Turret.
    const tr = m.turret * turnMul * dt;
    if (c.aim !== null) {
      const d = wrapAngle(c.aim - this.turret);
      this.turret = wrapAngle(this.turret + clamp(d, -tr, tr));
    } else if (c.turretTurn !== 0) {
      this.turret = wrapAngle(this.turret + clamp(c.turretTurn, -1, 1) * tr);
    }

    this.cooldown = Math.max(0, this.cooldown - dt);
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

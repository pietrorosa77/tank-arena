import { clamp, wrapAngle, type Vec2 } from '../core/math';
import { Rng } from '../core/rng';
import { blocksShot, clearPath, CRATE, findPath, lineOfSight, TILE, tileAt } from './arena';
import { FLAG_LOCK_TIME, WEAPONS, type WeaponId } from './data';
import type { Generator, KeyCache } from './defences';
import { FUEL, type FuelTank, type Pad } from './extras';
import type { Turret } from './hazards';
import type { Match } from './match';
import { HEAT_RESUME, steerTo, type Tank } from './tank';

type GoalKind = 'home' | 'chase' | 'return' | 'pickup' | 'recall' | 'repair' | 'flag' | 'task' | 'hunt' | 'defend' | 'roam';

type Objective = { kind: 'cache'; target: KeyCache } | { kind: 'generator'; target: Generator; team: number } | { kind: 'turret'; target: Turret };

// Close enough to hit a small stationary target with the cannon's spread.
const OBJECTIVE_RANGE = 440;
/** Where to stand to shoot a turret: the cannon still hits from here, and a base's towers (360) cannot hit back. */
const SIEGE_RANGE = 400;
/** A bot holds its fire when its guns are this hot (unless the kill is near), and goes on when they have cooled to this. */
const HEAT_HOLD = 0.86;
const HEAT_GO = HEAT_RESUME + 0.15;
/** A bot only shoots a fuel tank from this far outside its blast, and no farther than this. */
const FUEL_SAFE = FUEL.blast + 50;
const FUEL_RANGE = 520;
/** A bot takes a teleporter only when it saves at least this much driving. */
const PAD_GAIN = 450;
/** A bot goes to its hangar when it is below this share of its armour (and nobody is near), and stays until it is above the other one. */
const MEND_BELOW = 0.45;
const MEND_UNTIL = 0.9;
/** The hangar is only worth the drive from this far, and nobody may be this close to the bot, or this close to its flag. */
const MEND_RANGE = 1100;
const MEND_QUIET = 240;
const MEND_GUARD = 300;
/** A bot puts up smoke against an enemy this near that can see it. */
const SMOKE_RANGE = 430;

/** How each difficulty plays: aiming error (rad), reaction time (s), how much it leads a moving target, thinking interval (s). */
const SKILL = [
  { aimErr: 0.2, react: 0.75, lead: 0.35, think: 0.6, fireRange: 0.75 },
  { aimErr: 0.09, react: 0.4, lead: 0.75, think: 0.4, fireRange: 0.9 },
  { aimErr: 0.035, react: 0.15, lead: 1, think: 0.25, fireRange: 1 },
] as const;

/** The computer driver of one tank. */
export class TankAI {
  readonly tankId: number;
  private rng: Rng;
  private thinkT = 0;
  goal: Vec2 | null = null;
  goalKind: GoalKind = 'roam';
  private goalTank = -1;
  private path: Vec2[] = [];
  private pathT = 0;
  private pathGoal: Vec2 | null = null;
  private targetId = -1;
  private reactT = 0;
  private reverseT = 0;
  private aimErr = 0;
  private aimErrT = 0;
  private strafe: 1 | -1 = 1;
  private strafeT = 0;
  /** How keen this driver is on stealing flags rather than hunting tanks (0 to 1). */
  private aggression: number;
  /** How keen it is on breaking crates open to look for the key, rather than getting on with the fight (0 to 1). */
  private curiosity: number;
  /** The plan (flag or hunt) sticks for a while so the tank does not dither. */
  private planT = 0;
  private planFlag = false;
  private seeking = false;
  private roamPoint: Vec2 | null = null;
  private objective: Objective | null = null;
  /** Crates (by tile) that had no route to them, until when the bot does not try them again. */
  private unreachable = new Map<number, number>();
  /** The guns are cooling after getting too hot: no shooting until they are down to HEAT_GO. */
  private cooling = false;
  /** Seconds to the next look for a shell to jump over, and for a fuel tank to shoot. */
  private dodgeT = 0;
  private fuelT = 0;
  private fuelAim: FuelTank | null = null;
  /** The teleporter it is driving to, as a shortcut to where it is going, and until when it does not try again after finding no way to one. */
  private via: Pad | null = null;
  private viaBanUntil = 0;
  /** On its way to the hangar, or mending in it: it carries on until the tank is nearly whole. */
  private mending = false;
  /** Seconds to the next look at whether to put up smoke. */
  private smokeT = 0;

  constructor(tankId: number, seed: number) {
    this.tankId = tankId;
    this.rng = new Rng(seed);
    this.aggression = this.rng.range(0.35, 0.85);
    this.curiosity = this.rng.range(0.4, 0.75);
  }

  /** The tank was moved (teleported): the route it had is no good, so it plans a new one at once. */
  reset(): void {
    this.path = [];
    this.pathT = 0;
    this.thinkT = 0;
    this.via = null;
  }

  update(m: Match, t: Tank, dt: number): void {
    const skill = SKILL[t.difficulty];
    this.thinkT -= dt;
    this.planT -= dt;
    this.pathT -= dt;
    this.reactT -= dt;
    this.strafeT -= dt;
    this.aimErrT -= dt;
    if (this.aimErrT <= 0) {
      this.aimErrT = this.rng.range(0.3, 0.8);
      this.aimErr = this.rng.normal() * skill.aimErr;
    }
    if (this.strafeT <= 0) {
      this.strafeT = this.rng.range(1.2, 3);
      this.strafe = this.rng.sign();
    }
    if (this.thinkT <= 0 || (this.objective && !this.objectiveAvailable(m, this.objective))) {
      this.thinkT = skill.think * this.rng.range(0.8, 1.2);
      this.think(m, t);
    }

    // A laser beam coming over us, or a plasma orb coming down, comes before everything: get out of the way.
    const flee = m.hazardEscape(t);
    const c = t.control;
    c.nitro = false;
    const objective = this.objective;
    if (flee === null && objective && this.objectiveAvailable(m, objective) && this.canShootObjective(m, t, objective.target, objective.kind === 'cache' ? objective.target.tile : undefined)) {
      this.shootObjective(t, objective.target);
      return;
    }

    const target = this.pickTarget(m, t);
    if (flee !== null) steerTo(t, flee, 1, true);
    else this.drive(m, t, target, dt);
    if (m.abilities) {
      this.useNitro(t, flee !== null, target);
      this.useJump(m, t, flee, dt);
      this.useSmoke(m, t, dt);
    }
    // A fuel tank beside an enemy, and well away from us: a shot sets it off.
    this.aimAndFire(m, t, target, flee === null ? this.fuelShot(m, t, dt) : null);
  }

  // -------------------------------------------------------------------------------------------------------------------

  private think(m: Match, t: Tank): void {
    const enemies = m.tanks.filter((o) => o.alive && o.id !== t.id);
    const near = (p: Vec2) => Math.hypot(p.x - t.x, p.y - t.y);
    const myFlag = m.flags[t.id]!;
    const home = m.baseOf(t.id);

    const set = (kind: GoalKind, p: Vec2, tankId = -1, objective: Objective | null = null) => {
      this.goalKind = kind;
      this.goal = { x: p.x, y: p.y };
      this.goalTank = tankId;
      this.objective = objective;
    };

    // 1. Carrying a flag: go home, nothing else matters.
    if (t.carrying >= 0) return set('home', home);

    // 2. Our flag has been taken: chase the thief, or pick it up where it fell.
    if (myFlag.state === 'carried' && myFlag.carrier >= 0) {
      const thief = m.tanks[myFlag.carrier]!;
      return set('chase', thief, thief.id);
    }
    if (myFlag.state === 'dropped' && near(myFlag) < 1100) return set('return', myFlag);

    const key = m.raidKey;

    // The key is plugged into our lock: destroy its holder, and the key drops and our generators are armoured again.
    if (key?.state === 'inserted' && key.team === t.id) {
      const holder = m.tanks[key.by];
      if (holder?.alive) return set('hunt', holder, holder.id);
    }

    const attackLock = (team: number): boolean => {
      const d = m.defences[team]!;
      if (team === t.id || m.tanks[team]!.out) return false;
      if (m.generatorsExposed(team)) {
        const gens = d.gens.filter((g) => g.alive);
        const g = nearest(gens.filter((g) => this.canShootObjective(m, t, g)), t, Infinity) ?? nearest(gens, t, Infinity);
        if (g) {
          set('task', d.lock, -1, { kind: 'generator', team, target: g });
          return true;
        }
      }
      const flag = m.flags[team]!;
      if (m.time >= FLAG_LOCK_TIME - 4 && !m.fenceUp(team) && (flag.state === 'home' || flag.state === 'dropped')) {
        set('flag', flag);
        return true;
      }
      return false;
    };

    // A bot holding the key commits to an enemy lock, takes out that base's towers from beyond their reach on the way, and follows
    // through on its own breach.
    if (key?.state === 'carried' && key.tank === t.id) {
      const base = m.defences
        .filter((d) => d.team !== t.id && m.fenceUp(d.team))
        .sort((p, q) => Math.hypot(p.lock.x - t.x, p.lock.y - t.y) - Math.hypot(q.lock.x - t.x, q.lock.y - t.y))[0];
      if (base) {
        const tower = t.armour > t.maxArmour * 0.35 ? nearest(m.turrets.filter((u) => u.alive && u.team === base.team), t, Infinity) : null;
        if (tower) return set('task', this.siegePoint(tower, t), -1, { kind: 'turret', target: tower });
        return set('task', base.lock);
      }
    }
    if (key?.state === 'inserted' && key.by === t.id && attackLock(key.team)) return;

    // A turret that is hitting us: unless it is a fight with a tank, or the way to a flag is open, shoot it from where it cannot hit back.
    const flagOpen = m.defences.some((d) => d.team !== t.id && !m.fenceUp(d.team) && m.flags[d.team]!.state !== 'carried');
    const threat = this.turretThreat(m, t);
    if (threat && !flagOpen && t.armour > t.maxArmour * 0.4 && !enemies.some((o) => near(o) < 320)) {
      return set('task', this.siegePoint(threat, t), -1, { kind: 'turret', target: threat });
    }

    // 3. Grab anything lying right next to us.
    const handy = m.pickups.find((p) => near(p) < 150 && this.wants(t, p.kind, p.weapon));
    if (handy) return set('pickup', handy);

    // 4. Hurt: lie in the hangar until the tank is nearly whole, when nobody is near (neither us nor our flag) and it is not too far.
    // Badly hurt and no hangar to go to: a repair kit, or (when nobody is on our tail, as the pad takes a moment) a recall pad that sends us home.
    const bay = m.hangarOf(t.id);
    const wasMending = this.mending;
    this.mending = false;
    if (bay && t.armour < t.maxArmour * (wasMending ? MEND_UNTIL : MEND_BELOW) && (wasMending || near(bay) < MEND_RANGE)) {
      const crowded = enemies.some((o) => near(o) < MEND_QUIET || Math.hypot(o.x - home.x, o.y - home.y) < MEND_GUARD);
      if (!crowded) {
        this.mending = true;
        return set('repair', bay);
      }
    }
    if (t.armour < t.maxArmour * 0.4) {
      const kit = nearest(m.pickups.filter((p) => p.kind === 'repair' || p.kind === 'shield'), t, 800);
      const pad = t.armour < t.maxArmour * 0.35 && t.recallCd <= 0 ? nearest(m.pads.filter((p) => p.kind === 'home'), t, 750) : null;
      const quiet = pad && !enemies.some((o) => near(o) < 150 || Math.hypot(o.x - pad.x, o.y - pad.y) < 200);
      if (pad && quiet && (!kit || near(pad) <= near(kit))) return set('recall', pad);
      if (kit) return set('pickup', kit);
    }

    // 5. Only the cannon: fetch a weapon if one is not too far.
    if (t.owned().length === 1) {
      const crate = nearest(m.pickups.filter((p) => p.kind === 'weapon' || p.kind === 'ammo'), t, 520);
      if (crate) return set('pickup', crate);
    }

    // 6. Someone is at our flag: defend it.
    if (myFlag.state === 'home') {
      const raider = enemies.find((o) => Math.hypot(o.x - home.x, o.y - home.y) < 260);
      if (raider && near(home) < 900) return set('defend', raider, raider.id);
    }

    // 7. The plan: steal a flag or hunt a tank.
    if (this.planT <= 0) {
      this.planT = this.rng.range(5, 10);
      this.planFlag = this.rng.chance(this.aggression);
      this.seeking = this.rng.chance(this.curiosity);
    }
    if (this.planFlag) {
      if (m.time >= FLAG_LOCK_TIME - 4) {
        const flags = m.flags.filter((f) => f.team !== t.id && (f.state === 'dropped' || (f.state === 'home' && !m.fenceUp(f.team))));
        const flag = nearest(flags, t, Infinity);
        if (flag) return set('flag', flag);
      }
      if (key?.state === 'hidden') {
        // Nothing marks the crate that holds the key: now and then, search them one after the other, the nearest first, as a player would.
        const caches = this.seeking ? m.keyCaches.filter((cache) => m.arena.grid[cache.tile] === CRATE && (this.unreachable.get(cache.tile) ?? 0) <= m.time) : [];
        const sought = this.objective;
        const current = sought?.kind === 'cache' && this.objectiveAvailable(m, sought) ? sought.target : undefined;
        const cache = this.seeking ? current ?? nearest(caches.filter((c) => this.canShootObjective(m, t, c, c.tile)), t, Infinity) ?? nearest(caches, t, Infinity) : null;
        if (cache) return set('task', cache.approach, -1, { kind: 'cache', target: cache });
      } else if (key?.state === 'loose') {
        return set('task', key);
      } else if (key?.state === 'carried' && key.tank !== t.id) {
        const carrier = m.tanks[key.tank]!;
        return set('hunt', carrier, carrier.id);
      } else if (key?.state === 'inserted' && attackLock(key.team)) {
        return;
      }
    }
    const prey = nearest(enemies, t, Infinity);
    if (prey) return set('hunt', prey, prey.id);

    if (!this.roamPoint || near(this.roamPoint) < 60) this.roamPoint = { x: this.rng.range(TILE * 2, m.arena.w - TILE * 2), y: this.rng.range(TILE * 2, m.arena.h - TILE * 2) };
    set('roam', this.roamPoint);
  }

  private wants(t: Tank, kind: string, weapon: WeaponId | null): boolean {
    if (kind === 'repair') return t.armour < t.maxArmour * 0.9;
    if (kind === 'weapon') return weapon !== null && t.ammo[weapon] < WEAPONS[weapon].maxAmmo;
    return true;
  }

  /** The enemy to shoot at: the one we are after, or the nearest we can see (not across smoke). */
  private pickTarget(m: Match, t: Tank): Tank | null {
    let best: Tank | null = null;
    let bestScore = Infinity;
    for (const o of m.tanks) {
      if (!o.alive || o.id === t.id) continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d > 760 || m.concealed(o, t)) continue;
      const los = lineOfSight(m.arena, t.x, t.y, o.x, o.y);
      const lob = !los && t.ammo.mortar > 0 && d < WEAPONS.mortar.range;
      if (!los && !lob) continue;
      let score = d;
      if (o.id === this.goalTank) score *= 0.5;
      if (o.carrying === t.id) score *= 0.3;
      if (o.id === this.targetId) score *= 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = o;
      }
    }
    if (best && best.id !== this.targetId) {
      this.targetId = best.id;
      this.reactT = SKILL[t.difficulty].react * this.rng.range(0.7, 1.3);
    }
    if (!best) this.targetId = -1;
    return best;
  }

  // -------------------------------------------------------------------------------------------------------------------

  private drive(m: Match, t: Tank, target: Tank | null, _dt: number): void {
    const c = t.control;
    if (this.goalTank >= 0) {
      const g = m.tanks[this.goalTank]!;
      if (g.alive && this.goal) {
        this.goal.x = g.x;
        this.goal.y = g.y;
      }
    }
    if (t.stuckT > 0.5 && this.reverseT <= 0) {
      this.reverseT = this.rng.range(0.4, 0.8);
      this.strafe = this.strafe === 1 ? -1 : 1;
      this.pathT = 0;
    }
    if (this.reverseT > 0) {
      this.reverseT -= _dt;
      c.throttle = -1;
      c.turn = this.strafe;
      this.keepSafe(m, t);
      return;
    }

    // In a fight with a clear view, circle the enemy at a comfortable range instead of following the path.
    const fighting = target && (this.goalKind === 'hunt' || this.goalKind === 'defend' || this.goalKind === 'roam' || this.goalKind === 'chase');
    if (target && fighting && lineOfSight(m.arena, t.x, t.y, target.x, target.y)) {
      const dx = target.x - t.x;
      const dy = target.y - t.y;
      const d = Math.hypot(dx, dy);
      const want = this.preferredRange(t);
      if (d < want * 1.4 && this.goalKind !== 'chase') {
        const toward = Math.atan2(dy, dx);
        const bias = clamp((d - want) / want, -1, 1) * 0.9;
        const ang = toward + this.strafe * (Math.PI / 2 - bias);
        const ahead = 70;
        const ax = t.x + Math.cos(ang) * ahead;
        const ay = t.y + Math.sin(ang) * ahead;
        if (!clearPath(m.arena, t.x, t.y, ax, ay, t.radius * 0.9) || m.deadlyAt(t.id, ax, ay, t.radius + 8) || m.padAt(ax, ay)) {
          this.strafe = this.strafe === 1 ? -1 : 1;
        }
        steerTo(t, ang, 0.85, true);
        this.keepSafe(m, t);
        return;
      }
    }

    if (!this.goal) {
      c.throttle = 0;
      c.turn = 0;
      return;
    }

    const moved = this.pathGoal ? Math.hypot(this.pathGoal.x - this.goal.x, this.pathGoal.y - this.goal.y) : Infinity;
    if (this.pathT <= 0 || moved > TILE * 2) {
      this.pathT = this.rng.range(0.8, 1.4);
      this.pathGoal = { x: this.goal.x, y: this.goal.y };
      const danger = m.dangerMap(t);
      const tileOf = (p: Vec2) => Math.floor(p.y / TILE) * m.arena.cols + Math.floor(p.x / TILE);
      // The pads are kept off, except the recall pad it is going to, and the teleporter it takes as a shortcut.
      if (this.goalKind === 'recall') danger[tileOf(this.goal)] = 0;
      this.via = this.goalKind === 'recall' || m.time < this.viaBanUntil ? null : this.padVia(m, t, this.goal);
      if (this.via) danger[tileOf(this.via)] = 0;
      const route = findPath(m.arena, t, reachable(m, t, this.via ?? this.goal), danger);
      if (!route && this.via) {
        // No way to that teleporter: forget the shortcut for a while, and plan the long way round.
        this.viaBanUntil = m.time + 20;
        this.via = null;
        this.pathT = 0;
      }
      if (!route && this.objective?.kind === 'cache') {
        // A crate that cannot be reached is not worth waiting for: look at it again later, and search another one now.
        this.unreachable.set(this.objective.target.tile, m.time + 30);
        this.thinkT = 0;
      }
      this.path = route ?? [];
    }
    while (this.path.length > 1 && Math.hypot(this.path[0]!.x - t.x, this.path[0]!.y - t.y) < TILE * 0.6) this.path.shift();
    if (this.path.length === 0) {
      c.throttle = 0;
      c.turn = 0;
      return;
    }
    // Look ahead to the farthest waypoint we can drive to in a straight line.
    let next = this.path[0]!;
    for (let k = Math.min(this.path.length - 1, 4); k > 0; k--) {
      const p = this.path[k]!;
      if (clearPath(m.arena, t.x, t.y, p.x, p.y, t.radius * 0.95)) {
        next = p;
        break;
      }
    }
    const last = this.path.length === 1;
    const dist = Math.hypot(next.x - t.x, next.y - t.y);
    if (last && dist < 12) {
      c.throttle = 0;
      c.turn = 0;
      return;
    }
    steerTo(t, Math.atan2(next.y - t.y, next.x - t.x), last ? clamp(dist / 80, 0.3, 1) : 1, false);
    this.keepSafe(m, t);
  }

  /** A last look ahead: about to touch an enemy fence or shield, back off instead. */
  private keepSafe(m: Match, t: Tank): void {
    const c = t.control;
    const ahead = 0.3;
    const dir = Math.sign(c.throttle) || 1;
    const x = t.x + t.vx * ahead + Math.cos(t.angle) * dir * 24;
    const y = t.y + t.vy * ahead + Math.sin(t.angle) * dir * 24;
    if (!m.deadlyAt(t.id, x, y, t.radius + 6)) return;
    c.throttle = -dir;
    c.turn = this.strafe;
    this.pathT = Math.min(this.pathT, 0.3);
  }

  private preferredRange(t: Tank): number {
    switch (t.weapon) {
      case 'flamer':
        return 110;
      case 'tesla':
        return 150;
      case 'minigun':
        return 260;
      case 'mortar':
        return 330;
      case 'railgun':
        return 420;
      default:
        return 300;
    }
  }

  // -------------------------------------------------------------------------------------------------------------------

  private objectiveAvailable(m: Match, obj: Objective): boolean {
    if (obj.kind === 'turret') return obj.target.alive;
    return obj.kind === 'cache'
      ? m.raidKey?.state === 'hidden' && m.arena.grid[obj.target.tile] === CRATE
      : obj.target.alive && m.generatorsExposed(obj.team);
  }

  /** The nearest turret that is hitting this tank now (not one of the base it belongs to). */
  private turretThreat(m: Match, t: Tank): Turret | null {
    let best: Turret | null = null;
    let bestD = Infinity;
    for (const u of m.turrets) {
      if (u.team === t.id || !m.turretCanHit(u, t)) continue;
      const d = Math.hypot(u.x - t.x, u.y - t.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  /** Where to drive to shoot a turret: on the way from here, but no closer than a safe distance from it. */
  private siegePoint(u: Turret, t: Tank): Vec2 {
    const angle = Math.atan2(t.y - u.y, t.x - u.x);
    const dist = Math.min(Math.hypot(t.x - u.x, t.y - u.y), SIEGE_RANGE);
    return { x: u.x + Math.cos(angle) * dist, y: u.y + Math.sin(angle) * dist };
  }

  /**
   * A teleporter whose twin is much nearer to where the tank is going, for a goal that stays put (not a tank to hunt): worth driving to.
   * It has to save PAD_GAIN, which also means a tank never goes back and forth between the two ends.
   */
  private padVia(m: Match, t: Tank, goal: Vec2): Pad | null {
    if (t.padLock || !m.pads.length || this.goalKind === 'hunt' || this.goalKind === 'defend' || this.goalKind === 'chase') return null;
    let best: Pad | null = null;
    let bestCost = Math.hypot(goal.x - t.x, goal.y - t.y) - PAD_GAIN;
    for (const p of m.pads) {
      if (p.kind !== 'link') continue;
      const twin = m.pads[p.twin]!;
      // The drive to the pad counts a little extra, as it is hardly ever a straight line.
      const cost = Math.hypot(p.x - t.x, p.y - t.y) * 1.25 + Math.hypot(twin.x - goal.x, twin.y - goal.y);
      if (cost < bestCost) {
        best = p;
        bestCost = cost;
      }
    }
    return best;
  }

  private canShootObjective(m: Match, t: Tank, target: Vec2, crate?: number): boolean {
    const d = Math.hypot(target.x - t.x, target.y - t.y);
    return d >= t.muzzleDistance && d <= OBJECTIVE_RANGE && m.clearProjectileLane(t, target, crate);
  }

  private shootObjective(t: Tank, target: Vec2): void {
    const c = t.control;
    const aim = Math.atan2(target.y - t.y, target.x - t.x);
    // Let the tank settle so its movement does not carry the shell past the target.
    c.throttle = 0;
    c.turn = 0;
    c.selectWeapon = 'cannon';
    c.aim = aim;
    c.fire = t.speed < 8 && Math.abs(wrapAngle(t.turret - aim)) < 0.01 && this.gunsReady(t, null);
  }

  /** Fires in bursts: the guns are held when they are nearly overheated (so that they never jam in the middle of a fight), unless the kill is near. */
  private gunsReady(t: Tank, target: Tank | null): boolean {
    if (t.overheated) return false;
    if (this.cooling) {
      if (t.heat > HEAT_GO) return false;
      this.cooling = false;
    }
    if (t.heat >= HEAT_HOLD && !(target && target.armour <= WEAPONS[t.weapon].damage * 1.5)) {
      this.cooling = true;
      return false;
    }
    return true;
  }

  /** Nitro for a run: away from a laser, home with a flag, after a flag thief, hurt and heading for help, or a long way to go with nobody to shoot. Never in a fight. */
  private useNitro(t: Tank, fleeing: boolean, target: Tank | null): void {
    const c = t.control;
    if (t.nitro < 0.25 || t.nitroLocked || Math.abs(c.throttle) < 0.85 || Math.abs(c.turn) > 0.35) return;
    const far = this.goal ? Math.hypot(this.goal.x - t.x, this.goal.y - t.y) > 520 : false;
    c.nitro =
      fleeing ||
      t.carrying >= 0 ||
      this.goalKind === 'chase' ||
      (t.armour < t.maxArmour * 0.4 && (this.goalKind === 'pickup' || this.goalKind === 'recall' || this.goalKind === 'repair')) ||
      (!target && far && t.nitro > 0.7);
  }

  /**
   * A jump is for getting out of trouble: out of a laser beam or a plasma blast that is on the tank, over whatever it is stuck against,
   * or (the best drivers only, once they are hurt) over a shell that is about to hit. Rookies do not jump.
   */
  private useJump(m: Match, t: Tank, flee: number | null, dt: number): void {
    const c = t.control;
    this.dodgeT -= dt;
    if (t.difficulty < 1 || t.jumpCd > 0 || t.air > 0) return;
    const dir = c.throttle < -0.3 ? t.angle + Math.PI : t.angle;
    if (flee !== null) {
      if (m.hazardImminent(t) && Math.abs(wrapAngle(flee - dir)) < 0.6) c.jump = true;
      return;
    }
    if (t.stuckT > 1.2) {
      c.jump = true;
      return;
    }
    if (t.difficulty >= 2 && t.armour < t.maxArmour * 0.75 && this.dodgeT <= 0) {
      this.dodgeT = 0.2;
      if (this.shellComing(m, t) && this.rng.chance(0.75)) c.jump = true;
    }
  }

  /**
   * A smoke screen to break contact: when hurt and under fire, or running a flag home with the enemy close behind (and not when the
   * enemy cannot see it anyway). Rookies do not bother.
   */
  private useSmoke(m: Match, t: Tank, dt: number): void {
    this.smokeT -= dt;
    if (t.difficulty < 1 || t.smokeCd > 0 || t.air > 0 || this.smokeT > 0) return;
    this.smokeT = 0.25;
    const hunters = m.tanks.filter((o) => {
      if (!o.alive || o.id === t.id || o.air > 0) return false;
      return Math.hypot(o.x - t.x, o.y - t.y) < SMOKE_RANGE && lineOfSight(m.arena, o.x, o.y, t.x, t.y) && !m.concealed(o, t);
    });
    if (!hunters.length) return;
    const hurt = t.armour < t.maxArmour * 0.5 && t.hitT < 2;
    const running = t.carrying >= 0 && hunters.some((o) => Math.hypot(o.x - t.x, o.y - t.y) < 340);
    if ((hurt || running) && this.rng.chance(0.6)) t.control.smoke = true;
  }

  /** Whether a heavy shell is on course to hit this tank within the next moments. */
  private shellComing(m: Match, t: Tank): boolean {
    for (const p of m.projectiles) {
      if (p.owner === t.id || p.weapon === 'mortar' || p.weapon === 'flamer' || p.damage < 12) continue;
      const rx = t.x - p.x;
      const ry = t.y - p.y;
      const speed2 = p.vx * p.vx + p.vy * p.vy;
      if (speed2 < 1) continue;
      const tca = (rx * p.vx + ry * p.vy) / speed2;
      if (tca < 0.05 || tca > 0.3) continue;
      const cx = rx - p.vx * tca;
      const cy = ry - p.vy * tca;
      if (cx * cx + cy * cy < (t.radius + 5) ** 2) return true;
    }
    return false;
  }

  /**
   * A fuel tank worth shooting: well away from us (outside its blast), in range, with a clear shot, and with enemies in its blast
   * (more of them, nearer, and a flag carrier, are worth more). Looked for a few times a second.
   */
  private fuelShot(m: Match, t: Tank, dt: number): FuelTank | null {
    this.fuelT -= dt;
    if (this.fuelT > 0) return this.fuelAim?.alive && this.fuelAim.fuse < 0 ? this.fuelAim : null;
    this.fuelT = 0.2;
    const before = this.fuelAim;
    this.fuelAim = null;
    let bestValue = 0;
    for (const f of m.fuelTanks) {
      if (!f.alive || f.fuse >= 0) continue;
      const d = Math.hypot(f.x - t.x, f.y - t.y);
      if (d < FUEL_SAFE || d > FUEL_RANGE) continue;
      let value = 0;
      for (const o of m.tanks) {
        if (!o.alive || o.id === t.id || o.air > 0) continue;
        const od = Math.hypot(o.x - f.x, o.y - f.y);
        if (od < FUEL.blast - 8) value += 1 + (1 - od / FUEL.blast) + (o.carrying >= 0 ? 1 : 0);
      }
      if (value > bestValue && m.clearProjectileLane(t, f)) {
        bestValue = value;
        this.fuelAim = f;
      }
    }
    // A new find is looked at for a moment before the trigger is pulled, as with any new target.
    if (this.fuelAim && this.fuelAim !== before) this.reactT = Math.max(this.reactT, SKILL[t.difficulty].react * this.rng.range(0.7, 1.3));
    return this.fuelAim;
  }

  private chooseWeapon(m: Match, t: Tank, target: Tank, d: number, los: boolean): WeaponId {
    const has = (w: WeaponId) => t.ammo[w] > 0;
    if (!los) return has('mortar') ? 'mortar' : 'cannon';
    if (has('flamer') && d < 150) return 'flamer';
    if (has('tesla') && d < 190) return 'tesla';
    if (has('railgun') && d > 220) return 'railgun';
    if (has('frost') && target.frozenT <= 0 && d < 500) return 'frost';
    if (has('rockets') && d > 160) return 'rockets';
    if (has('minigun') && d < 480) return 'minigun';
    if (has('ricochet')) return 'ricochet';
    if (has('mortar') && d > 150 && d < WEAPONS.mortar.range && target.speed < 60) return 'mortar';
    void m;
    return 'cannon';
  }

  private aimAndFire(m: Match, t: Tank, target: Tank | null, barrel: FuelTank | null = null): void {
    const c = t.control;
    const skill = SKILL[t.difficulty];
    c.fire = false;

    // Blocked by a crate: shoot it out of the way.
    if (t.stuckT > 0.3 || this.reverseT > 0) {
      const fx = t.x + Math.cos(t.angle) * (t.radius + 20);
      const fy = t.y + Math.sin(t.angle) * (t.radius + 20);
      if (tileAt(m.arena, fx, fy) === CRATE) {
        c.aim = t.angle;
        c.selectWeapon = 'cannon';
        c.fire = Math.abs(wrapAngle(t.turret - t.angle)) < 0.2;
        return;
      }
    }

    // A fuel tank that will take enemies with it: the cannon, as soon as the turret is on it.
    if (barrel) {
      const aim = Math.atan2(barrel.y - t.y, barrel.x - t.x);
      c.selectWeapon = 'cannon';
      c.aim = aim;
      c.aimDist = Math.hypot(barrel.x - t.x, barrel.y - t.y);
      c.fire = this.reactT <= 0 && Math.abs(wrapAngle(t.turret - aim)) < 0.05 && this.gunsReady(t, null);
      return;
    }

    // Leave mines behind when someone is on our tail, or when running home with a flag.
    if (t.ammo.mines > 0) {
      const tail = m.tanks.find((o) => o.alive && o.id !== t.id && Math.hypot(o.x - t.x, o.y - t.y) < 260 && Math.abs(wrapAngle(Math.atan2(o.y - t.y, o.x - t.x) - t.angle)) > 2.2);
      if (tail && (t.carrying >= 0 || this.rng.chance(0.01))) {
        c.selectWeapon = 'mines';
        c.fire = true;
        return;
      }
    }

    if (!target) {
      // Nothing to shoot: look where we are going.
      c.aim = Math.atan2(t.vy, t.vx);
      if (t.speed < 20) c.aim = t.angle;
      return;
    }

    const dx = target.x - t.x;
    const dy = target.y - t.y;
    const d = Math.hypot(dx, dy);
    const los = lineOfSight(m.arena, t.x, t.y, target.x, target.y);
    const weapon = this.chooseWeapon(m, t, target, d, los);
    if (weapon !== t.weapon) c.selectWeapon = weapon;
    const w = WEAPONS[t.weapon];

    // Lead the target by the time the shot takes to get there.
    let ax = target.x;
    let ay = target.y;
    if (w.speed > 0) {
      const time = d / w.speed;
      ax += target.vx * time * skill.lead;
      ay += target.vy * time * skill.lead;
    } else if (t.weapon === 'mortar') {
      const time = 0.55 + d / 700;
      ax += target.vx * time * skill.lead;
      ay += target.vy * time * skill.lead;
    }
    const aim = Math.atan2(ay - t.y, ax - t.x) + this.aimErr;
    c.aim = aim;
    c.aimDist = Math.hypot(ax - t.x, ay - t.y);

    if (this.reactT > 0) return;
    const tolerance = t.weapon === 'flamer' || t.weapon === 'minigun' ? 0.25 : t.weapon === 'tesla' ? 0.6 : 0.12;
    const range = t.weapon === 'mines' ? 0 : w.range * skill.fireRange;
    const aimed = Math.abs(wrapAngle(t.turret - aim)) < tolerance;
    // Don't waste a shot into a wall right in front of the turret.
    const muzzleX = t.x + Math.cos(t.turret) * (t.radius + 14);
    const muzzleY = t.y + Math.sin(t.turret) * (t.radius + 14);
    const clear = t.weapon === 'mortar' || !blocksShot(tileAt(m.arena, muzzleX, muzzleY));
    c.fire = aimed && clear && d < range && (los || t.weapon === 'mortar') && this.gunsReady(t, target);
  }
}

/**
 * Where to drive to get at `goal`: behind an enemy fence that is up (with us outside it) or a shield that is up, the nearest
 * safe spot outside it instead, to fight from there (shots fly over fences).
 */
function reachable(m: Match, t: Tank, goal: Vec2): Vec2 {
  for (const d of m.defences) {
    if (d.team === t.id) continue;
    const out = Math.hypot(t.x - d.base.x, t.y - d.base.y) > d.ringR;
    if (m.fenceUp(d.team) && out && Math.hypot(goal.x - d.base.x, goal.y - d.base.y) < d.ringR + TILE) {
      const a = Math.atan2(t.y - d.base.y, t.x - d.base.x);
      return { x: d.base.x + Math.cos(a) * (d.ringR + TILE * 1.6), y: d.base.y + Math.sin(a) * (d.ringR + TILE * 1.6) };
    }
    const f = m.flags[d.team]!;
    if (m.shieldUp(d.team) && Math.hypot(goal.x - f.x, goal.y - f.y) < 36 + TILE) {
      const a = Math.atan2(t.y - f.y, t.x - f.x);
      return { x: f.x + Math.cos(a) * (36 + TILE * 1.5), y: f.y + Math.sin(a) * (36 + TILE * 1.5) };
    }
  }
  return goal;
}

function nearest<T extends Vec2>(items: T[], from: Vec2, max: number): T | null {
  let best: T | null = null;
  let bestD = max;
  for (const it of items) {
    const d = Math.hypot(it.x - from.x, it.y - from.y);
    if (d < bestD) {
      bestD = d;
      best = it;
    }
  }
  return best;
}

import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../src/core/math';
import { findPath, FLOOR, TILE, WALL } from '../src/game/arena';
import { ARENA_PRESETS, FLAG_LOCK_TIME } from '../src/game/data';
import { LASER, laserArm, PLASMA_COLOR, TURRET_R, TURRETS, type Turret } from '../src/game/hazards';
import { Match, STEP, type MatchSetup, type Projectile } from '../src/game/match';
import type { Tank } from '../src/game/tank';

/** Three tanks driven by nobody (so they stand where a test puts them), with the towers and hazards on. */
const make = (over: Partial<MatchSetup> = {}): Match =>
  new Match({
    seed: 31,
    arena: 'urban-rubble',
    count: 3,
    players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })),
    difficulty: 1,
    lives: 3,
    extras: false,
    abilities: false,
    ...over,
  });

/** An open field: no walls, crates or bumpers, so that a test decides what is in the way. */
function field(m: Match): void {
  m.arena.grid.fill(FLOOR);
  m.bumpers.splice(0);
}

const steps = (m: Match, seconds: number) => {
  for (let i = 0; i < seconds / STEP; i++) m.step(STEP);
};

/** Puts a tank somewhere with nothing to protect it, and returns it. */
function place(t: Tank, x: number, y: number): Tank {
  Object.assign(t, { x, y, vx: 0, vy: 0, shield: 0, shieldT: 0 });
  return t;
}

/** Keeps just the given turret in the match. */
function only(m: Match, u: Turret): void {
  m.turrets.splice(0, m.turrets.length, u);
  m.lasers.splice(0);
}

/** +1 or -1: along which way there is room in x, whatever the arena (a test must not put things outside it). */
const room = (m: Match, x: number): number => (x < m.arena.w / 2 ? 1 : -1);

const shell = (over: Partial<Projectile>): Projectile => ({ weapon: 'cannon', owner: 0, x: 0, y: 0, vx: 500, vy: 0, life: 1, damage: 10, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0, ...over });

describe('cannon towers', () => {
  it('guard every base, three on the fence, off the lanes from the lock to the generators', () => {
    for (const arena of ARENA_PRESETS.map((p) => p.id)) {
      for (let count = 2; count <= 8; count++) {
        const m = make({ count, arena, players: [], hazards: false });
        for (const d of m.defences) {
          const towers = m.turrets.filter((u) => u.team === d.team);
          expect(towers.length).toBeGreaterThanOrEqual(2);
          for (const u of towers) {
            expect(Math.hypot(u.x - d.base.x, u.y - d.base.y)).toBeLessThan(d.ringR);
            expect(Math.hypot(u.x - d.base.x, u.y - d.base.y)).toBeGreaterThan(60);
          }
          const raider = m.tanks[(d.team + 1) % count]!;
          Object.assign(raider, d.lock);
          for (const g of d.gens) expect(m.clearProjectileLane(raider, g)).toBe(true);
        }
      }
    }
  });

  it('shoot an enemy that comes into range, but never the owner of the base', () => {
    const m = make({ hazards: false });
    field(m);
    const tower = m.turrets.find((u) => u.team === 1)!;
    only(m, tower);
    const s = room(m, tower.x);
    const owner = place(m.tanks[1]!, tower.x + s * 90, tower.y);
    const enemy = place(m.tanks[0]!, tower.x + s * 250, tower.y + 20);
    place(m.tanks[2]!, tower.x, tower.y + 3000);
    steps(m, 4);
    expect(enemy.armour).toBeLessThan(enemy.maxArmour);
    expect(owner.armour).toBe(owner.maxArmour);
  });

  it('see farther and shoot faster while their base is on alert (fence down)', () => {
    const m = make({ hazards: false });
    field(m);
    const tower = m.turrets.find((u) => u.team === 1)!;
    only(m, tower);
    const range = TURRETS.tower.range;
    const enemy = place(m.tanks[0]!, tower.x + room(m, tower.x) * range * 1.15, tower.y);
    place(m.tanks[2]!, tower.x, tower.y + 3000);
    steps(m, 3);
    expect(m.turretAlert(tower)).toBe(false);
    expect(enemy.armour).toBe(enemy.maxArmour);
    const d = m.defences[1]!;
    d.fenceUp = false;
    d.fenceT = 45;
    expect(m.turretAlert(tower)).toBe(true);
    steps(m, 3);
    expect(enemy.armour).toBeLessThan(enemy.maxArmour);
  });

  it('credit the owner of the base with the kill, and are wrecked for good', () => {
    const m = make({ hazards: false });
    field(m);
    const tower = m.turrets.find((u) => u.team === 1)!;
    only(m, tower);
    const enemy = place(m.tanks[0]!, tower.x + room(m, tower.x) * 200, tower.y);
    place(m.tanks[2]!, tower.x, tower.y + 3000);
    enemy.armour = 4;
    steps(m, 3);
    expect(enemy.alive).toBe(false);
    expect(m.tanks[1]!.stats.kills).toBe(1);

    // The owner's own shells fly past the tower; an enemy's wreck it, and it stays wrecked.
    const s = room(m, tower.x);
    m.projectiles.push(shell({ owner: 1, x: tower.x + s * 30, y: tower.y, vx: -s * 500, damage: 500 }));
    steps(m, 0.1);
    expect(tower.alive).toBe(true);
    m.projectiles.push(shell({ owner: 0, x: tower.x + s * 30, y: tower.y, vx: -s * 500, damage: 500 }));
    steps(m, 0.1);
    expect(tower.alive).toBe(false);
    expect(m.drainEvents()).toContainEqual(expect.objectContaining({ type: 'turret', action: 'down', id: tower.id, by: 0 }));
    steps(m, 120);
    expect(tower.alive).toBe(false);
    expect(tower.hp).toBe(0);
  });

  it('are solid: a tank is pushed out of one and a railgun beam wrecks it', () => {
    const m = make({ hazards: false });
    field(m);
    const tower = m.turrets.find((u) => u.team === 1)!;
    only(m, tower);
    const t = place(m.tanks[1]!, tower.x + 5, tower.y);
    m.step(STEP);
    expect(Math.hypot(t.x - tower.x, t.y - tower.y)).toBeGreaterThanOrEqual(TURRET_R + t.radius - 0.01);

    const gunner = place(m.tanks[0]!, tower.x + room(m, tower.x) * 300, tower.y);
    gunner.weapon = 'railgun';
    gunner.ammo.railgun = 6;
    gunner.turret = room(m, tower.x) > 0 ? Math.PI : 0;
    gunner.cooldown = 0;
    tower.hp = 30;
    gunner.control.fire = true;
    m.step(STEP);
    expect(tower.alive).toBe(false);
  });

  it('go dark when their base is out', () => {
    const m = make({ hazards: false });
    const tower = m.turrets.find((u) => u.team === 1)!;
    m.tanks[1]!.out = true;
    m.step(STEP);
    expect(tower.alive).toBe(false);
    steps(m, 60);
    expect(tower.alive).toBe(false);
  });
});

describe('arena hazards', () => {
  it('the cannons and plasma launchers of the arena stay wrecked once they are, whoever wrecks them', () => {
    const m = make({ towers: false });
    field(m);
    const turrets = m.turrets.filter((u) => u.team < 0);
    expect(turrets.length).toBeGreaterThan(0);
    m.lasers.splice(0);
    m.turrets.splice(0, m.turrets.length, ...turrets);
    m.tanks.forEach((t, i) => place(t, 100 + i * 60, 100));
    const s = room(m, turrets[0]!.x);
    // Just one is wrecked: a shell from a tank flies in beside it.
    m.projectiles.push(shell({ owner: 0, x: turrets[0]!.x + s * 30, y: turrets[0]!.y, vx: -s * 500, damage: 500 }));
    steps(m, 0.1);
    expect(turrets[0]!.alive).toBe(false);
    const alive = m.turrets.filter((u) => u.alive).length;
    steps(m, 120);
    expect(turrets[0]!.alive).toBe(false);
    expect(turrets[0]!.hp).toBe(0);
    expect(m.turrets.filter((u) => u.alive).length).toBe(alive);
  });

  it('a laser burns a tank in its beam, but not one behind a wall, and a shield takes the burn first', () => {
    const m = make({ towers: false });
    field(m);
    const l = m.lasers[0]!;
    expect(m.lasers.length).toBeGreaterThan(0);
    m.lasers.splice(1);
    m.turrets.splice(0);
    const a = laserArm(l, 0);
    const tank = place(m.tanks[0]!, l.x + Math.cos(a) * 150, l.y + Math.sin(a) * 150);
    place(m.tanks[1]!, l.x, l.y + 3000);
    place(m.tanks[2]!, l.x, l.y - 3000);
    m.step(STEP);
    expect(tank.maxArmour - tank.armour).toBeCloseTo(LASER.dps * STEP, 2);

    // A shield takes it first.
    tank.armour = tank.maxArmour;
    tank.shield = 30;
    tank.shieldT = 5;
    m.step(STEP);
    expect(tank.armour).toBe(tank.maxArmour);
    expect(tank.shield).toBeLessThan(30);

    // A wall between the pylon and the tank cuts the beam short (the beams are measured again every few steps).
    const wall = { x: l.x + Math.cos(laserArm(l, 0)) * 80, y: l.y + Math.sin(laserArm(l, 0)) * 80 };
    m.arena.grid[Math.floor(wall.y / TILE) * m.arena.cols + Math.floor(wall.x / TILE)] = WALL;
    tank.shield = 0;
    tank.shieldT = 0;
    steps(m, 0.05);
    const behind = tank.armour;
    steps(m, 0.1);
    expect(tank.armour).toBe(behind);
  });

  it('a laser turns round and round', () => {
    const m = make({ towers: false });
    field(m);
    const l = m.lasers[0]!;
    const before = l.angle;
    steps(m, 0.5);
    expect(Math.abs(Math.atan2(Math.sin(l.angle - before), Math.cos(l.angle - before)))).toBeCloseTo(Math.abs(l.speed) * 0.5, 1);
  });

  it('a plasma launcher lobs an orb that burns a tank that stays where it is', () => {
    const m = make({ towers: false });
    field(m);
    const u = m.turrets.find((t) => t.kind === 'plasma' && t.team < 0)!;
    expect(u).toBeDefined();
    only(m, u);
    const tank = place(m.tanks[0]!, u.x + room(m, u.x) * 300, u.y);
    place(m.tanks[1]!, u.x, u.y + 3000);
    place(m.tanks[2]!, u.x, u.y - 3000);
    steps(m, 7);
    const events = m.drainEvents();
    expect(tank.armour).toBeLessThan(tank.maxArmour);
    expect(events).toContainEqual(expect.objectContaining({ type: 'explosion', color: PLASMA_COLOR }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'hazard', kind: 'plasma', tank: 0 }));
  });

  it('a cannon in the arena shoots the nearest tank, whoever it belongs to', () => {
    const m = make({ towers: false });
    field(m);
    const u = m.turrets.find((t) => t.kind === 'cannon' && t.team < 0)!;
    expect(u).toBeDefined();
    only(m, u);
    u.cooldown = 0;
    const s = room(m, u.x);
    const near = place(m.tanks[0]!, u.x + s * 200, u.y);
    const far = place(m.tanks[1]!, u.x + s * 300, u.y + 150);
    place(m.tanks[2]!, u.x, u.y + 3000);
    steps(m, 2);
    expect(near.armour).toBeLessThan(near.maxArmour);
    expect(far.armour).toBe(far.maxArmour);
  });

  it('the turrets of the arena do not shoot each other, but their shells do stop at one', () => {
    const m = make({ towers: false });
    field(m);
    const [u, v] = m.turrets.filter((t) => t.team < 0);
    expect(v).toBeDefined();
    m.turrets.splice(0, m.turrets.length, u!, v!);
    m.lasers.splice(0);
    const s = room(m, u!.x);
    for (const t of m.tanks) place(t, u!.x, u!.y + 3000);
    place(m.tanks[1]!, v!.x + 3000, v!.y);
    v!.x = u!.x + s * 300;
    v!.y = u!.y;
    m.projectiles.push(shell({ owner: -1, x: u!.x + s * 40, y: u!.y, vx: s * 500 }));
    steps(m, 0.6);
    expect(v!.hp).toBe(TURRETS[v!.kind].hp);
    // A tank's shell is stopped by the same turret and hurts it.
    m.projectiles.push(shell({ owner: 0, x: v!.x - s * 40, y: v!.y, vx: s * 500, damage: 20 }));
    steps(m, 0.2);
    expect(v!.hp).toBe(TURRETS[v!.kind].hp - 20);
  });

  it('no kill is credited to a laser, but the tank that hit the victim a moment ago gets it', () => {
    const m = make({ towers: false });
    field(m);
    const l = m.lasers[0]!;
    m.lasers.splice(1);
    m.turrets.splice(0);
    const a = laserArm(l, 0);
    const victim = place(m.tanks[0]!, l.x + Math.cos(a) * 150, l.y + Math.sin(a) * 150);
    place(m.tanks[1]!, l.x, l.y + 3000);
    place(m.tanks[2]!, l.x, l.y - 3000);
    victim.armour = 0.2;
    m.time = 20;
    victim.lastHitBy = 2;
    victim.lastHitAt = 18;
    m.step(STEP);
    expect(victim.alive).toBe(false);
    expect(m.tanks[2]!.stats.kills).toBe(1);

    const loner = place(m.tanks[1]!, l.x + Math.cos(laserArm(l, 0)) * 150, l.y + Math.sin(laserArm(l, 0)) * 150);
    loner.armour = 0.2;
    loner.lastHitBy = 2;
    loner.lastHitAt = 1;
    m.step(STEP);
    expect(loner.alive).toBe(false);
    expect(m.tanks[2]!.stats.kills).toBe(1);
  });
});

describe('computer tanks among the hazards', () => {
  it('know the way out from under a plasma orb or out of a laser beam', () => {
    const m = make({ towers: false });
    field(m);
    const t = place(m.tanks[0]!, 1000, 1000);
    expect(m.hazardEscape(t)).toBeNull();
    m.projectiles.push(shell({ weapon: 'mortar', owner: -1, plasma: true, x: 800, y: 1000, tx: 1020, ty: 1000, dur: 1, t: 0.2 }));
    const out = m.hazardEscape(t)!;
    expect(Math.cos(out)).toBeLessThan(-0.9);

    m.projectiles.splice(0);
    const l = m.lasers[0]!;
    const a = laserArm(l, 0);
    place(t, l.x + Math.cos(a) * 120, l.y + Math.sin(a) * 120);
    expect(m.hazardEscape(t)).not.toBeNull();
  });

  it('with the key, take the towers of the base they raid out from beyond their reach, before going for its lock', () => {
    const m = make({ players: [], difficulty: 2, hazards: false });
    m.time = FLAG_LOCK_TIME + 5;
    const raider = m.tanks[0]!;
    m.raidKey = { state: 'carried', tank: raider.id };
    steps(m, 0.6);
    const ai = (m as unknown as { ais: { goal: Vec2 | null; goalKind: string; objective: { kind: string; target: Turret } | null }[] }).ais[raider.id]!;
    expect(ai.goalKind).toBe('task');
    expect(ai.objective?.kind).toBe('turret');
    const tower = ai.objective!.target;
    expect(tower.team).not.toBe(raider.id);
    expect(Math.hypot(ai.goal!.x - tower.x, ai.goal!.y - tower.y)).toBeGreaterThan(TURRETS.tower.range);
  });
});

describe('hazard placement', () => {
  it.each(ARENA_PRESETS.map((p) => p.id))('keeps the %s hazards off the bases, locks and hiding crates, and every route open', (arena) => {
    for (let count = 2; count <= 8; count++) {
      for (const seed of [12, 31]) {
        const m = make({ count, arena, seed, players: [] });
        const neutral = m.turrets.filter((u) => u.team < 0);
        const hazards: Vec2[] = [...m.lasers, ...neutral];
        expect(hazards.length).toBeGreaterThanOrEqual(1);
        const hideouts = new Set(m.keyCaches.flatMap((c) => [c.tile, Math.floor(c.approach.y / TILE) * m.arena.cols + Math.floor(c.approach.x / TILE)]));
        for (const h of hazards) {
          const tile = Math.floor(h.y / TILE) * m.arena.cols + Math.floor(h.x / TILE);
          expect(hideouts.has(tile)).toBe(false);
          for (const d of m.defences) {
            expect(Math.hypot(h.x - d.base.x, h.y - d.base.y)).toBeGreaterThan(d.ringR + TILE * 2);
            expect(Math.hypot(h.x - d.lock.x, h.y - d.lock.y)).toBeGreaterThan(TILE * 5);
          }
        }
        // A turret of the arena is out of reach of every spawn and lock, so that it cannot camp them.
        for (const u of neutral) {
          for (const d of m.defences) {
            expect(Math.hypot(u.x - d.base.x, u.y - d.base.y)).toBeGreaterThanOrEqual(TURRETS[u.kind].range + 60);
            expect(Math.hypot(u.x - d.lock.x, u.y - d.lock.y)).toBeGreaterThanOrEqual(TURRETS[u.kind].range + 60);
          }
        }
        const first = m.tanks[0]!;
        const last = m.tanks[count - 1]!;
        for (const t of [first, last]) {
          const danger = m.dangerMap(t);
          for (const d of m.defences) expect(findPath(m.arena, t, d.lock, danger)).not.toBeNull();
          for (const c of m.keyCaches) expect(findPath(m.arena, t, c.approach, danger)).not.toBeNull();
        }
      }
    }
  });
});

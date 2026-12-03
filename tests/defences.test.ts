import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../src/core/math';
import { CRATE, findPath, tileAt } from '../src/game/arena';
import { ARENA_PRESETS, FLAG_LOCK_TIME } from '../src/game/data';
import { CHICKEN_BOOST_TIME, FENCE_DOWN_TIME, GEN_HP, KEY_LOCK_TIME, KILL_SHIELD_TIME, SHIELD_R } from '../src/game/defences';
import { Match, STEP, type MatchSetup } from '../src/game/match';
import type { Tank } from '../src/game/tank';

/** Three tanks driven by nobody (people who do not touch the keys), so that a test can place them as it likes. No towers or hazards unless asked for. */
const idle = (over: Partial<MatchSetup> = {}): Match =>
  new Match({
    seed: 31,
    arena: 'urban-rubble',
    count: 3,
    players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })),
    difficulty: 1,
    lives: 3,
    towers: false,
    hazards: false,
    extras: false,
    abilities: false,
    ...over,
  });

const steps = (m: Match, seconds: number) => {
  for (let i = 0; i < seconds / STEP; i++) m.step(STEP);
};

/** Puts a tank at a distance from the base of `team`, on the side towards the middle of the arena. */
function placeNear(m: Match, t: Tank, team: number, dist: number): void {
  const b = m.baseOf(team);
  const a = Math.atan2(m.arena.h / 2 - b.y, m.arena.w / 2 - b.x);
  t.x = b.x + Math.cos(a) * dist;
  t.y = b.y + Math.sin(a) * dist;
  t.shield = 0;
  t.shieldT = 0;
}

describe('base defences', () => {
  it('can be switched off: the classic rules', () => {
    const m = idle({ defences: false });
    expect(m.defences).toHaveLength(0);
    expect(m.raidKey).toBeNull();
    expect(m.keyCaches).toHaveLength(0);
    expect(m.shieldUp(0)).toBe(false);
  });

  it('blows up an enemy touching the fence from outside, lets one inside drive out, and lets the owner through', () => {
    const m = idle();
    const d = m.defences[0]!;
    const enemy = m.tanks[1]!;
    placeNear(m, enemy, 0, d.ringR + enemy.radius - 2);
    const lives = enemy.lives;
    m.step(STEP);
    expect(enemy.alive).toBe(false);
    expect(enemy.lives).toBe(lives - 1);

    const other = m.tanks[2]!;
    placeNear(m, other, 0, d.ringR - 3);
    m.step(STEP);
    expect(other.alive).toBe(true);

    const owner = m.tanks[0]!;
    placeNear(m, owner, 0, d.ringR);
    m.step(STEP);
    expect(owner.alive).toBe(true);
  });

  it('zaps an enemy at the flag and does not let a kill bypass the locked fence', () => {
    const m = idle();
    m.time = 20;
    const f = m.flags[0]!;
    expect(m.shieldUp(0)).toBe(true);
    expect(m.flagTakeable(f)).toBe(false);
    const enemy = m.tanks[1]!;
    enemy.x = f.x + SHIELD_R + enemy.radius - 2;
    enemy.y = f.y;
    enemy.shield = 0;
    m.step(STEP);
    expect(enemy.alive).toBe(false);
    // Beat the owner once: the shield drops for a while.
    const owner = m.tanks[0]!;
    owner.shield = 0;
    m.damage(owner, 9999, 2, 'cannon', true);
    expect(m.shieldUp(0)).toBe(false);
    expect(m.defences[0]!.shieldT).toBe(KILL_SHIELD_TIME);
    expect(m.flagTakeable(f)).toBe(false);
    expect(m.fenceUp(0)).toBe(true);
  });

  it.each(ARENA_PRESETS.map((preset) => preset.id))('provides a route to the key and a clear shot from the %s locks', (arena) => {
    for (let count = 2; count <= 8; count++) {
      for (const seed of [12, 31, 83]) {
        const m = idle({ count, arena, seed, players: [] });
        const key = m.raidKey;
        if (key?.state !== 'hidden') throw new Error('The one arena key should start hidden');
        // Nothing marks the right crate, so there have to be plenty to search, all of them within reach.
        expect(m.keyCaches.length).toBeGreaterThanOrEqual(8);
        const first = m.tanks[0]!;
        for (const c of m.keyCaches) {
          expect(m.arena.grid[c.tile]).toBe(CRATE);
          expect(findPath(m.arena, first, c.approach, m.dangerMap(first))).not.toBeNull();
        }
        expect(m.keyCaches.some((c) => c.tile === key.tile)).toBe(true);
        for (const t of m.tanks) {
          const d = m.defences[(t.id + 1) % count]!;
          expect(findPath(m.arena, t, d.lock, m.dangerMap(t))).not.toBeNull();
          Object.assign(t, d.lock);
          for (const gen of d.gens) expect(m.clearProjectileLane(t, gen)).toBe(true);
        }
      }
    }
  });
});

function shootAt(m: Match, t: Tank, target: Vec2) {
  t.ammo.railgun = 6;
  t.weapon = 'railgun';
  t.turret = Math.atan2(target.y - t.y, target.x - t.x);
  t.cooldown = 0;
  t.control.fire = true;
  m.step(STEP);
  t.control.fire = false;
}

function findKey(m: Match, t: Tank) {
  const key = m.raidKey;
  if (key?.state !== 'hidden') throw new Error('Expected the key to be in a cache');
  const cache = m.keyCaches.find((c) => c.tile === key.tile)!;
  Object.assign(t, cache.approach);
  shootAt(m, t, cache);
  expect(m.raidKey).toMatchObject({ state: 'loose', x: cache.x, y: cache.y });
  Object.assign(t, { x: cache.x, y: cache.y });
  m.step(STEP);
  expect(m.raidKey).toEqual({ state: 'carried', tank: t.id });
}

describe('the shared raid key', () => {
  it('must go in an enemy lock before either generator can fall, then allows a capture', () => {
    const m = idle();
    m.time = FLAG_LOCK_TIME;
    const raider = m.tanks[0]!;
    const defender = m.tanks[1]!;
    const d = m.defences[defender.id]!;
    const [left, right] = d.gens;
    Object.assign(raider, d.lock);
    for (let i = 0; i < 2; i++) shootAt(m, raider, left!);
    expect(left!.hp).toBe(GEN_HP);
    findKey(m, raider);
    Object.assign(raider, m.defences[raider.id]!.lock);
    m.step(STEP);
    expect(m.raidKey).toEqual({ state: 'carried', tank: raider.id });
    Object.assign(raider, d.lock);
    m.step(STEP);
    expect(m.raidKey).toMatchObject({ state: 'inserted', team: d.team, by: raider.id });
    expect(m.fenceUp(d.team)).toBe(true);
    const other = m.defences[2]!;
    Object.assign(raider, other.lock);
    shootAt(m, raider, other.gens[0]!);
    expect(other.gens[0]!.hp).toBe(GEN_HP);
    Object.assign(raider, d.lock);
    shootAt(m, raider, left!);
    shootAt(m, raider, left!);
    expect(left!.alive).toBe(false);
    expect(m.fenceUp(d.team)).toBe(true);
    shootAt(m, raider, right!);
    shootAt(m, raider, right!);
    expect(m.fenceUp(d.team)).toBe(false);
    expect(m.shieldUp(d.team)).toBe(false);
    expect(d.fenceT).toBeCloseTo(FENCE_DOWN_TIME - STEP);
    expect(m.raidKey?.state).toBe('inserted');
    Object.assign(defender, d.lock);
    Object.assign(raider, d.base);
    m.step(STEP);
    expect(raider.carrying).toBe(d.team);
    Object.assign(raider, m.baseOf(raider.id));
    m.step(STEP);
    expect(defender.out).toBe(true);
    expect(m.raidKey?.state).toBe('hidden');
  });

  it('drops the key at the destroyed tank when it is on reachable ground', () => {
    const m = idle();
    const t = m.tanks[0]!;
    findKey(m, t);
    m.damage(t, 999, 1, 'cannon', true);
    expect(m.raidKey).toEqual({ state: 'loose', x: t.x, y: t.y });
  });

  it('makes the tank that plugged the key into a lock let go of it when destroyed, so the killer can take it', () => {
    const m = idle();
    m.time = FLAG_LOCK_TIME;
    const [raider, defender, killer] = m.tanks;
    const d = m.defences[defender!.id]!;
    findKey(m, raider!);
    Object.assign(raider!, d.lock);
    m.step(STEP);
    expect(m.keyHolder()).toBe(raider!.id);
    shootAt(m, raider!, d.gens[0]!);
    shootAt(m, raider!, d.gens[0]!);
    expect(d.gens[0]!.alive).toBe(false);
    m.drainEvents();

    raider!.shield = 0;
    m.damage(raider!, 9999, killer!.id, 'cannon', true);
    expect(m.raidKey).toEqual({ state: 'loose', x: raider!.x, y: raider!.y });
    expect(m.keyHolder()).toBe(-1);
    // The lock lets go: the fallen generator is back and both are armoured again.
    expect(m.generatorsExposed(d.team)).toBe(false);
    expect(m.fenceUp(d.team)).toBe(true);
    expect(d.gens.every((g) => g.alive && g.hp === GEN_HP)).toBe(true);
    expect(m.drainEvents()).toContainEqual(expect.objectContaining({ type: 'key', action: 'dropped', team: d.team, rearmed: true, by: killer!.id }));

    // Whoever destroyed the holder can drive over the key and take it.
    Object.assign(killer!, { x: raider!.x, y: raider!.y });
    m.step(STEP);
    expect(m.raidKey).toEqual({ state: 'carried', tank: killer!.id });
  });

  it('still drops the key when its holder is destroyed after the breach opened, and rebuilds the generators when the fence returns', () => {
    const m = idle();
    m.time = FLAG_LOCK_TIME;
    const [raider, defender, killer] = m.tanks;
    const d = m.defences[defender!.id]!;
    findKey(m, raider!);
    Object.assign(raider!, d.lock);
    m.step(STEP);
    for (const gen of d.gens) {
      shootAt(m, raider!, gen);
      shootAt(m, raider!, gen);
    }
    expect(m.fenceUp(d.team)).toBe(false);
    expect(m.keyHolder()).toBe(raider!.id);
    m.drainEvents();

    raider!.shield = 0;
    m.damage(raider!, 9999, killer!.id, 'cannon', true);
    expect(m.raidKey?.state).toBe('loose');
    expect(m.drainEvents()).toContainEqual(expect.objectContaining({ type: 'key', action: 'dropped', team: d.team, rearmed: false }));
    // The breach is not undone by the kill...
    expect(m.fenceUp(d.team)).toBe(false);
    expect(d.gens.every((g) => !g.alive)).toBe(true);
    // ...but it ends on time, with the generators back even though the key has moved on.
    steps(m, FENCE_DOWN_TIME);
    expect(m.fenceUp(d.team)).toBe(true);
    expect(d.gens.every((g) => g.alive && g.hp === GEN_HP)).toBe(true);
    expect(m.raidKey?.state).toBe('loose');
  });

  it("drops the same key outside the carrier's closed fence when it would otherwise be trapped", () => {
    const m = idle();
    const [carrier, opponent] = m.tanks;
    findKey(m, carrier!);
    Object.assign(carrier!, m.baseOf(carrier!.id));
    m.damage(carrier!, 999, opponent!.id, 'cannon', true);
    const key = m.raidKey;
    if (key?.state !== 'loose') throw new Error('The destroyed tank kept the key');
    const d = m.defences[carrier!.id]!;
    expect(Math.hypot(key.x - d.base.x, key.y - d.base.y)).toBeGreaterThan(d.ringR + opponent!.radius);
    expect(findPath(m.arena, opponent!, key, m.dangerMap(opponent!))).not.toBeNull();
    Object.assign(opponent!, { x: key.x, y: key.y });
    steps(m, 3.2);
    expect(carrier!.alive).toBe(true);
    expect(m.raidKey).toEqual({ state: 'carried', tank: opponent!.id });
  });

  it('re-arms the generators and releases the key when the unlock window expires', () => {
    const m = idle();
    const t = m.tanks[0]!;
    const d = m.defences[1]!;
    findKey(m, t);
    Object.assign(t, d.lock);
    m.step(STEP);
    shootAt(m, t, d.gens[0]!);
    expect(d.gens[0]!.hp).toBeLessThan(GEN_HP);
    steps(m, KEY_LOCK_TIME + 0.1);
    expect(m.raidKey?.state).toBe('hidden');
    expect(m.fenceUp(d.team)).toBe(true);
    expect(d.gens.every((g) => g.alive && g.hp === GEN_HP)).toBe(true);
  });

  it('returns the key to reachable ground when a breach closes and all caches are spent', () => {
    const m = idle();
    const raider = m.tanks[0]!;
    const d = m.defences[1]!;
    findKey(m, raider);
    for (const cache of m.keyCaches) {
      if (m.arena.grid[cache.tile] !== CRATE) continue;
      Object.assign(raider, cache.approach);
      shootAt(m, raider, cache);
    }
    expect(m.keyCaches.every((c) => m.arena.grid[c.tile] !== CRATE)).toBe(true);
    Object.assign(raider, d.lock);
    m.step(STEP);
    for (const gen of d.gens) {
      shootAt(m, raider, gen);
      shootAt(m, raider, gen);
    }
    expect(m.fenceUp(d.team)).toBe(false);
    steps(m, FENCE_DOWN_TIME + 0.1);
    expect(m.fenceUp(d.team)).toBe(true);
    expect(m.shieldUp(d.team)).toBe(true);
    expect(d.gens.every((g) => g.alive && g.hp === GEN_HP)).toBe(true);
    const key = m.raidKey;
    if (key?.state !== 'loose') throw new Error('The key should be on the ground now that no caches remain');
    const rival = m.tanks[2]!;
    expect(findPath(m.arena, rival, key, m.dangerMap(rival))).not.toBeNull();
    Object.assign(rival, key);
    m.step(STEP);
    expect(m.raidKey).toEqual({ state: 'carried', tank: rival.id });
  });

  it('awards a chicken boost without moving the key or changing a fence', () => {
    const m = idle();
    const key = m.raidKey;
    const t = m.tanks[0]!;
    const ch = m.chickens[0]!;
    Object.assign(t, { x: ch.x, y: ch.y });
    m.step(STEP);
    expect(ch.alive).toBe(false);
    expect(t.boostT).toBe(CHICKEN_BOOST_TIME);
    expect(t.stats.pickups).toBe(1);
    expect(m.defences.every((d) => d.fenceUp)).toBe(true);
    expect(m.raidKey).toEqual(key);
    expect(tileAt(m.arena, t.x, t.y)).not.toBe(CRATE);
  });
});

describe('bumpers and the reflector', () => {
  it('a bumper throws a tank back', () => {
    const m = idle();
    const b = m.bumpers[0]!;
    const t = m.tanks[1]!;
    t.x = b.x - b.r - t.radius + 2;
    t.y = b.y;
    t.vx = 150;
    t.vy = 0;
    m.step(STEP);
    expect(t.vx).toBeLessThan(0);
    expect(Math.hypot(t.x - b.x, t.y - b.y)).toBeGreaterThanOrEqual(b.r + t.radius - 0.01);
  });

  it('a bumper deflects a shot', () => {
    const m = idle();
    const b = m.bumpers[0]!;
    m.projectiles.push({ weapon: 'cannon', owner: 0, x: b.x - b.r - 8, y: b.y, vx: 500, vy: 0, life: 1, damage: 10, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0 });
    m.step(STEP);
    m.step(STEP);
    expect(m.projectiles[0]!.vx).toBeLessThan(0);
  });

  it('the reflector sends a shot back at whoever fired it', () => {
    const m = idle({ defences: false });
    m.arena.grid.fill(0);
    const shooter = m.tanks[0]!;
    const target = m.tanks[1]!;
    shooter.x = 300;
    shooter.y = 300;
    target.x = 400;
    target.y = 300;
    shooter.shield = target.shield = 0;
    target.reflectT = 5;
    m.projectiles.push({ weapon: 'cannon', owner: 0, x: 370, y: 300, vx: 500, vy: 0, life: 1, damage: 10, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0 });
    steps(m, 0.3);
    expect(target.armour).toBe(target.maxArmour);
    expect(shooter.armour).toBe(shooter.maxArmour - 10);
  });
});

describe('computer defenders', () => {
  it('go after the tank that has the key plugged into their lock', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 3, players: [], difficulty: 2, lives: 3 });
    m.time = FLAG_LOCK_TIME + 5;
    const [raider, defender] = m.tanks;
    const d = m.defences[defender!.id]!;
    m.raidKey = { state: 'inserted', team: d.team, by: raider!.id, expiresAt: m.time + KEY_LOCK_TIME };
    Object.assign(raider!, d.lock);
    steps(m, 0.5);
    const ai = (m as unknown as { ais: { goalKind: string; goal: Vec2 | null }[] }).ais[defender!.id]!;
    expect(ai.goalKind).toBe('hunt');
    expect(Math.hypot(ai.goal!.x - raider!.x, ai.goal!.y - raider!.y)).toBeLessThan(5);
  });
});

import { describe, expect, it } from 'vitest';
import { findPath, FLOOR, TILE, tileAt, tileIndexAt, WALL } from '../src/game/arena';
import { SHIELD_R } from '../src/game/defences';
import { ARENA_PRESETS } from '../src/game/data';
import { extrasCount, FUEL, HANGAR, hangarFrame, hangarGap, inHangar, PAD_TRIGGER, RECALL_COOLDOWN, RECALL_TIME, type FuelTank, type Pad } from '../src/game/extras';
import { TURRET_R } from '../src/game/hazards';
import { Match, STEP, type MatchEvent, type MatchSetup, type Projectile } from '../src/game/match';
import { SPAWN_SHIELD, type Tank } from '../src/game/tank';

/** Three people, so that nobody drives by itself, in an open field with no pads or fuel tanks until a test puts some there. */
function make(over: Partial<MatchSetup> = {}): Match {
  const m = new Match({
    seed: 31,
    arena: 'urban-rubble',
    count: 3,
    players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })),
    difficulty: 1,
    lives: 3,
    defences: false,
    hazards: false,
    abilities: false,
    ...over,
  });
  return m;
}

/** An open field: no walls, crates, bumpers, pads or fuel tanks, and open ground everywhere. */
function field(m: Match): void {
  m.arena.grid.fill(FLOOR);
  m.arena.reach.fill(1);
  m.bumpers.splice(0);
  m.pads.splice(0);
  m.fuelTanks.splice(0);
}

function place(t: Tank, x: number, y: number, angle = 0): Tank {
  Object.assign(t, { x, y, vx: 0, vy: 0, angle, turret: angle, shield: 0, shieldT: 0 });
  return t;
}

function park(m: Match, ...keep: Tank[]): void {
  m.tanks.filter((t) => !keep.includes(t)).forEach((t, i) => place(t, 200 + i * 80, 200));
}

function run(m: Match, seconds: number, on: (e: MatchEvent, time: number) => void = () => {}): void {
  for (let i = 0; i < seconds / STEP; i++) {
    m.step(STEP);
    for (const e of m.drainEvents()) on(e, m.time);
  }
}

const pad = (over: Partial<Pad>): Pad => ({ id: 900, kind: 'link', x: 0, y: 0, twin: -1, color: '#ffffff', flash: 0, ...over });
const drum = (m: Match, x: number, y: number): FuelTank => {
  const f: FuelTank = { id: 800 + m.fuelTanks.length, x, y, hp: FUEL.hp, alive: true, fuse: -1, by: -1, respawnT: 0, flash: 0 };
  m.fuelTanks.push(f);
  return f;
};
const shell = (over: Partial<Projectile>): Projectile => ({ weapon: 'cannon', owner: 0, x: 0, y: 0, vx: 560, vy: 0, life: 1, damage: 16, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0, ...over });

/** A pair of teleporters (pads 0 and 1) and a recall pad (pad 2) in an open field, on tile centres like the real ones. */
function withPads(m: Match): { a: Pad; b: Pad; home: Pad } {
  field(m);
  const a = pad({ id: 900, x: 600, y: 600, twin: 1, color: '#38e1ff' });
  const b = pad({ id: 901, x: 1800, y: 1224, twin: 0, color: '#38e1ff' });
  const home = pad({ id: 902, kind: 'home', x: 984, y: 1512 });
  m.pads.push(a, b, home);
  return { a, b, home };
}

describe('pad and fuel tank placement', () => {
  it('puts pairs of teleporters far apart, recall pads and fuel tanks on open floor well away from the bases and locks, on every layout', () => {
    for (const arena of ARENA_PRESETS.map((p) => p.id)) {
      for (const count of [2, 4, 8]) {
        const m = make({ arena, count, players: [], defences: true, hazards: true, extras: true });
        const want = extrasCount(m.arena);
        const links = m.pads.filter((p) => p.kind === 'link');
        expect(links.length % 2).toBe(0);
        expect(links.length).toBeGreaterThanOrEqual(2);
        expect(links.length).toBeLessThanOrEqual(want.pairs * 2);
        expect(m.pads.filter((p) => p.kind === 'home').length).toBeGreaterThanOrEqual(1);
        expect(m.fuelTanks.length).toBeGreaterThanOrEqual(Math.min(want.fuel, 6) - 2);
        m.pads.forEach((p, i) => {
          if (p.kind !== 'link') return;
          const twin = m.pads[p.twin]!;
          expect(twin.twin).toBe(i);
          expect(twin.color).toBe(p.color);
          expect(Math.hypot(p.x - twin.x, p.y - twin.y)).toBeGreaterThanOrEqual(TILE * 10);
        });
        const keep = [...m.arena.bases, ...m.defences.map((d) => d.lock)];
        for (const p of m.pads) for (const k of keep) expect(Math.hypot(p.x - k.x, p.y - k.y)).toBeGreaterThanOrEqual(TILE * 8 - 1);
        for (const f of m.fuelTanks) {
          for (const k of keep) expect(Math.hypot(f.x - k.x, f.y - k.y)).toBeGreaterThanOrEqual(TILE * 6.5 - 1);
          expect(m.arena.grid[Math.floor(f.y / TILE) * m.arena.cols + Math.floor(f.x / TILE)]).toBe(FLOOR);
          for (const c of m.keyCaches) expect(Math.hypot(f.x - c.approach.x, f.y - c.approach.y)).toBeGreaterThan(1);
        }
      }
    }
  });

  it('never cuts a route: the locks and the hiding crates can still be reached, with the pads and fuel tanks kept off', () => {
    for (const arena of ['frozen-maze', 'jungle-islands', 'urban-rubble']) {
      const m = make({ arena, count: 6, players: [], defences: true, hazards: true, extras: true });
      for (const d of m.defences) {
        const t = m.tanks[(d.team + 1) % m.tanks.length]!;
        const danger = m.dangerMap(t);
        const targets = [d.lock, ...m.keyCaches.filter((_, i) => i % 5 === 0).map((c) => c.approach)];
        for (const target of targets) expect(findPath(m.arena, t, target, danger), `${arena}: ${target.x},${target.y}`).not.toBeNull();
      }
    }
  });

  it('can be left out', () => {
    const m = make({ extras: false });
    expect(m.pads).toHaveLength(0);
    expect(m.fuelTanks).toHaveLength(0);
  });
});

describe('teleporters', () => {
  it('send a tank that drives onto one to its twin, at once, and not back until it has driven off', () => {
    const m = make({ extras: true });
    const { a, b } = withPads(m);
    const t = place(m.tanks[0]!, a.x, a.y, 1.2);
    park(m, t);
    t.vx = 100;
    let event: MatchEvent | undefined;
    run(m, 0.1, (e) => {
      if (e.type === 'teleport') event = e;
    });
    expect(event).toMatchObject({ type: 'teleport', kind: 'link', tank: 0 });
    expect(t.x).toBeCloseTo(b.x, 0);
    expect(t.y).toBeCloseTo(b.y, 0);
    expect(t.angle).toBeCloseTo(1.2);
    expect(t.speed).toBeLessThan(5);
    // Still on the twin: it stays there.
    run(m, 1);
    expect(Math.hypot(t.x - b.x, t.y - b.y)).toBeLessThan(2);
    // Drive off, and onto it again: it goes back.
    t.x = b.x + 80;
    run(m, 0.1);
    t.x = b.x;
    t.y = b.y;
    run(m, 0.1);
    expect(Math.hypot(t.x - a.x, t.y - a.y)).toBeLessThan(2);
  });

  it('need the middle of the pad, and take a flag or the key through', () => {
    const m = make({ extras: true });
    const { a, b } = withPads(m);
    const t = place(m.tanks[0]!, a.x + PAD_TRIGGER + 8, a.y);
    park(m, t);
    run(m, 0.5);
    expect(Math.hypot(t.x - a.x, t.y - a.y)).toBeLessThan(PAD_TRIGGER + 12);
    t.carrying = 1;
    m.flags[1]!.state = 'carried';
    m.flags[1]!.carrier = 0;
    t.x = a.x;
    t.y = a.y;
    run(m, 0.1);
    expect(Math.hypot(t.x - b.x, t.y - b.y)).toBeLessThan(2);
    expect(t.carrying).toBe(1);
    expect(m.flags[1]!.carrier).toBe(0);
  });

  it('do nothing to a tank in the air, and are kept off by the routes of the computer tanks', () => {
    const m = make({ extras: true });
    const { a } = withPads(m);
    const t = place(m.tanks[0]!, a.x, a.y);
    park(m, t);
    t.air = 0.3;
    t.jumpFrom.x = a.x;
    t.jumpFrom.y = a.y;
    t.jumpTo.x = a.x;
    t.jumpTo.y = a.y;
    m.step(STEP);
    expect(m.drainEvents().some((e) => e.type === 'teleport')).toBe(false);
    const danger = m.dangerMap(m.tanks[1]!);
    for (const p of m.pads) expect(danger[Math.floor(p.y / TILE) * m.arena.cols + Math.floor(p.x / TILE)]).toBe(1);
  });

  it('are taken by a computer tank when the twin lands it much nearer to where it is going, and kept off otherwise', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 1, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    field(m);
    (m as unknown as { pickupT: number }).pickupT = 1e9;
    // Its own flag lies on the ground 1040 px away, and the twin of a teleporter 200 px from the tank lands right beside it.
    m.pads.push(pad({ id: 900, x: 1200, y: 888, twin: 1 }), pad({ id: 901, x: 1992, y: 888, twin: 0 }));
    const bot = place(m.tanks[0]!, 1000, 888, 0);
    place(m.tanks[1]!, m.arena.w - 200, m.arena.h - 200);
    Object.assign(m.flags[0]!, { state: 'dropped', x: 2040, y: 888, carrier: -1, dropT: 20 });
    let teleportedAt = -1;
    let returnedAt = -1;
    run(m, 6, (e, time) => {
      if (e.type === 'teleport' && e.kind === 'link' && e.tank === 0 && teleportedAt < 0) teleportedAt = time;
      if (e.type === 'flag' && e.action === 'returned' && e.tank === 0) returnedAt = time;
    });
    expect(teleportedAt).toBeGreaterThan(0);
    expect(teleportedAt).toBeLessThan(3);
    expect(returnedAt).toBeGreaterThan(teleportedAt);
    expect(bot.alive).toBe(true);

    // With the pads far from anywhere it goes, it drives the whole way instead (and never steps on one).
    const m2 = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 1, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    field(m2);
    (m2 as unknown as { pickupT: number }).pickupT = 1e9;
    m2.pads.push(pad({ id: 900, x: 1200, y: 360, twin: 1 }), pad({ id: 901, x: 600, y: 1560, twin: 0 }));
    place(m2.tanks[0]!, 1000, 888, 0);
    place(m2.tanks[1]!, m2.arena.w - 200, m2.arena.h - 200);
    Object.assign(m2.flags[0]!, { state: 'dropped', x: 2040, y: 888, carrier: -1, dropT: 20 });
    let teleports = 0;
    run(m2, 8, (e) => {
      if (e.type === 'teleport') teleports++;
    });
    expect(teleports).toBe(0);
  });
});

describe('recall pads', () => {
  it('send a tank that stays on one home, with a shield, and need a rest before they do it again', () => {
    const m = make({ extras: true });
    const { home } = withPads(m);
    const t = place(m.tanks[0]!, home.x, home.y);
    park(m, t);
    let teleports = 0;
    run(m, RECALL_TIME * 0.6);
    expect(t.recallT).toBeGreaterThan(0.5);
    expect(Math.hypot(t.x - home.x, t.y - home.y)).toBeLessThan(2);
    run(m, RECALL_TIME * 0.6, (e) => {
      if (e.type === 'teleport' && e.kind === 'home') teleports++;
    });
    const bay = m.hangarOf(0)!;
    expect(teleports).toBe(1);
    // It lands in its hangar (the base has one), facing the way out.
    expect(Math.hypot(t.x - bay.x, t.y - bay.y)).toBeLessThan(2);
    expect(inHangar(bay, t)).toBe(true);
    expect(Math.cos(t.angle - bay.angle - Math.PI)).toBeGreaterThan(0.99);
    expect(t.shield).toBeGreaterThan(SPAWN_SHIELD - 5);
    expect(t.recallCd).toBeGreaterThan(RECALL_COOLDOWN - 1);
    // Straight back to the pad: nothing happens until the wait is over.
    t.x = home.x;
    t.y = home.y;
    const refused: MatchEvent[] = [];
    run(m, 3, (e) => {
      if (e.type === 'recall') refused.push(e);
    });
    expect(Math.hypot(t.x - home.x, t.y - home.y)).toBeLessThan(2);
    expect(refused[0]).toMatchObject({ refused: 'wait', tank: 0 });
    run(m, RECALL_COOLDOWN);
    expect(Math.hypot(t.x - bay.x, t.y - bay.y)).toBeLessThan(2);
  });

  it('send a tank to the front of its flag when its base has no hangar', () => {
    const m = make({ extras: true });
    const { home } = withPads(m);
    m.hangars.splice(0);
    const t = place(m.tanks[0]!, home.x, home.y);
    park(m, t);
    run(m, RECALL_TIME * 1.3);
    const base = m.baseOf(0);
    expect(Math.hypot(t.x - base.x, t.y - base.y)).toBeLessThan(40);
  });

  it('lose the charge of a tank that drives off, and are no way to take a flag home', () => {
    const m = make({ extras: true });
    const { home } = withPads(m);
    const t = place(m.tanks[0]!, home.x, home.y);
    park(m, t);
    run(m, 0.8);
    t.x = home.x + 100;
    run(m, 0.1);
    expect(t.recallT).toBe(0);
    t.x = home.x;
    run(m, 0.8);
    expect(Math.hypot(t.x - home.x, t.y - home.y)).toBeLessThan(2);

    // A flag is too heavy.
    t.carrying = 1;
    m.flags[1]!.state = 'carried';
    m.flags[1]!.carrier = 0;
    const events: MatchEvent[] = [];
    run(m, RECALL_TIME * 2, (e) => events.push(e));
    expect(Math.hypot(t.x - home.x, t.y - home.y)).toBeLessThan(2);
    expect(events.some((e) => e.type === 'recall' && e.refused === 'flag')).toBe(true);
    expect(t.carrying).toBe(1);
  });

  it('are used by a computer tank that is badly hurt and has nobody on its tail', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 2, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    const { home } = withPads(m);
    // With no hangar to drive to, the pad is the way home.
    m.hangars.splice(0);
    (m as unknown as { pickupT: number }).pickupT = 1e9;
    const bot = place(m.tanks[0]!, home.x - 400, home.y, 0);
    place(m.tanks[1]!, m.arena.w - 200, 200);
    bot.armour = bot.maxArmour * 0.25;
    let home1 = false;
    run(m, 14, (e) => {
      if (e.type === 'teleport' && e.kind === 'home' && e.tank === 0) home1 = true;
    });
    expect(home1).toBe(true);
  });
});

describe('fuel tanks', () => {
  it('take a couple of shells, are lit, and explode: the tank beside one is hurt, burns and is not saved by distance alone', () => {
    const m = make({ extras: true });
    field(m);
    const f = drum(m, 1000, 900);
    const shooter = place(m.tanks[0]!, 640, 900, 0);
    const near = place(m.tanks[1]!, 1040, 900);
    const far = place(m.tanks[2]!, 1400, 900);
    m.projectiles.push(shell({ x: shooter.x + 30, y: shooter.y }));
    run(m, 0.9);
    // One shell does not do it.
    expect(f.alive).toBe(true);
    expect(f.hp).toBeLessThan(FUEL.hp);
    m.projectiles.push(shell({ x: shooter.x + 30, y: shooter.y }));
    const events: MatchEvent[] = [];
    run(m, 1.2, (e) => events.push(e));
    expect(f.alive).toBe(false);
    expect(events.find((e) => e.type === 'fuel' && e.action === 'boom')).toMatchObject({ by: 0 });
    expect(events.find((e) => e.type === 'explosion' && e.radius === FUEL.blast)).toBeDefined();
    expect(near.armour).toBeLessThan(near.maxArmour - 40);
    expect(near.burnT).toBeGreaterThan(0);
    expect(far.armour).toBe(far.maxArmour);
    expect(shooter.armour).toBe(shooter.maxArmour);
  });

  it('hurt the one who shot it as much as anybody, credit the shooter with a kill, and miss a tank in the air', () => {
    const m = make({ extras: true });
    field(m);
    const f = drum(m, 1000, 900);
    f.hp = 1;
    const shooter = place(m.tanks[0]!, 1060, 900);
    const other = place(m.tanks[1]!, 940, 900);
    const flying = place(m.tanks[2]!, 1000, 960);
    flying.air = 1;
    flying.jumpFrom.x = flying.jumpTo.x = 1000;
    flying.jumpFrom.y = flying.jumpTo.y = 960;
    m.projectiles.push(shell({ x: 1060, y: 900, vx: -560, owner: 0 }));
    // The shell flies from the shooter (60 px from the drum) into it.
    run(m, 0.6);
    expect(f.alive).toBe(false);
    // Both 60 px away: the same hurt, the shooter's blast not halved.
    expect(shooter.maxArmour - shooter.armour).toBeCloseTo(other.maxArmour - other.armour, 0);
    expect(shooter.maxArmour - shooter.armour).toBeGreaterThan(30);
    expect(flying.armour).toBe(flying.maxArmour);

    // A tank that the blast finishes is the shooter's kill.
    const m2 = make({ extras: true });
    field(m2);
    const f2 = drum(m2, 1000, 900);
    f2.hp = 1;
    const gun = place(m2.tanks[0]!, 640, 900);
    const victim = place(m2.tanks[1]!, 1040, 900);
    park(m2, gun, victim);
    victim.armour = 20;
    m2.projectiles.push(shell({ x: gun.x + 30, y: gun.y }));
    run(m2, 1.4);
    expect(victim.alive).toBe(false);
    expect(gun.stats.kills).toBe(1);
  });

  it('go off together in a chain, and are replaced after a while (but not under a tank)', () => {
    const m = make({ extras: true });
    field(m);
    const first = drum(m, 1000, 900);
    const second = drum(m, 1000 + TILE, 900);
    const apart = drum(m, 1000 + TILE * 6, 900);
    first.hp = 1;
    const shooter = place(m.tanks[0]!, 640, 900);
    park(m, shooter);
    m.projectiles.push(shell({ x: shooter.x + 30, y: shooter.y }));
    run(m, 1.6);
    expect(first.alive).toBe(false);
    expect(second.alive).toBe(false);
    expect(apart.alive).toBe(true);
    // Replaced after its time, once nobody stands on it.
    const blocker = place(m.tanks[1]!, first.x, first.y);
    run(m, FUEL.respawn + 0.5);
    expect(first.alive).toBe(false);
    blocker.x = 200;
    blocker.y = 400;
    run(m, 2);
    expect(first.alive).toBe(true);
    expect(first.hp).toBe(FUEL.hp);
  });

  it('are solid: tanks drive round them, shells stop at them, and no shot is clear through one', () => {
    const m = make({ extras: true });
    field(m);
    const f = drum(m, 1000, 900);
    const t = place(m.tanks[0]!, 800, 900);
    park(m, t);
    t.control.throttle = 1;
    run(m, 2);
    expect(t.x).toBeLessThan(f.x - FUEL.r);
    const behind = place(m.tanks[1]!, 1200, 900);
    expect(m.laneClear(t.x, t.y, behind, 0)).toBe(false);
    expect(m.laneClear(t.x, t.y, f, 0)).toBe(true);
    expect(m.clearProjectileLane(t, f)).toBe(true);
    t.control.throttle = 0;
    m.projectiles.push(shell({ x: 900, y: 900, owner: 0, damage: 4 }));
    run(m, 0.5);
    expect(f.hp).toBeLessThan(FUEL.hp);
    expect(behind.armour).toBe(behind.maxArmour);
  });

  it('are shot by a computer tank when an enemy is beside one that it cannot hit itself', () => {
    // Tank 0 is a person standing still in a tile walled in on all four sides, so that the computer tank 1 can neither see nor reach
    // them (and stays where it is); it can see the drum at the corner of that tile, 430 px away, and a blast does not mind walls.
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [{ name: 'P', model: 'bulldog', color: 0 }], difficulty: 2, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    field(m);
    const cell = (col: number, row: number) => ({ x: (col + 0.5) * TILE, y: (row + 0.5) * TILE });
    for (const [c, r] of [[19, 16], [21, 16], [20, 15], [20, 17]] as const) m.arena.grid[r * m.arena.cols + c] = WALL;
    const f = drum(m, cell(19, 15).x, cell(19, 15).y);
    const person = place(m.tanks[0]!, cell(20, 16).x, cell(20, 16).y);
    const bot = place(m.tanks[1]!, cell(10, 15).x, cell(10, 15).y, 0);
    (m as unknown as { pickupT: number }).pickupT = 1e9;
    let boom: MatchEvent | undefined;
    run(m, 8, (e) => {
      if (e.type === 'fuel' && e.action === 'boom') boom = e;
    });
    expect(boom).toMatchObject({ by: 1 });
    expect(f.alive).toBe(false);
    expect(person.armour).toBeLessThan(person.maxArmour);
    expect(bot.armour).toBe(bot.maxArmour);
  });
});

/** Where a point of a bay's own frame (u along it, v across) lies in the world. */
const inBay = (h: { x: number; y: number; angle: number }, u: number, v: number) => ({
  x: h.x + u * Math.cos(h.angle) - v * Math.sin(h.angle),
  y: h.y + u * Math.sin(h.angle) + v * Math.cos(h.angle),
});

describe('hangars', () => {
  it('stand behind the flag of every base, on plain floor and clear of the shield, the fence and the towers, on every layout', () => {
    for (const arena of ARENA_PRESETS.map((p) => p.id)) {
      for (const count of [2, 4, 8]) {
        for (const defences of [true, false]) {
          const m = make({ arena, count, players: [], defences, hazards: true, extras: true });
          const plain = make({ arena, count, players: [], defences, hazards: true, extras: false });
          const where = `${arena} x${count}${defences ? '' : ' (no defences)'}`;
          expect(m.hangars.map((h) => h.team), where).toEqual([...m.tanks.keys()]);
          for (const h of m.hangars) {
            const base = m.baseOf(h.team);
            expect(Math.hypot(h.x - base.x, h.y - base.y)).toBeCloseTo(HANGAR.dist, 5);
            // The flag is in front of the open side, clear of the bay and of its shield.
            expect(hangarFrame(h, base).u, where).toBeCloseTo(-HANGAR.dist, 5);
            expect(hangarGap(h, base), where).toBeGreaterThan(SHIELD_R + 6);
            const lock = m.defences[h.team]?.lock;
            if (lock) expect(hangarFrame(h, lock).u, where).toBeLessThanOrEqual(-HANGAR.dist + 1);
            // Every spot of the bay is plain floor that tanks can reach.
            for (const u of [-1, -0.5, 0, 0.5, 1]) {
              for (const v of [-1, -0.5, 0, 0.5, 1]) {
                const p = inBay(h, u * HANGAR.hd, v * HANGAR.hw);
                expect(tileAt(m.arena, p.x, p.y), where).toBe(FLOOR);
                expect(m.arena.reach[tileIndexAt(m.arena, p.x, p.y)], where).toBe(1);
              }
            }
            // Inside the fence, with its far corners well clear of it.
            const d = m.defences[h.team];
            if (d) {
              for (const u of [-1, 1]) {
                for (const v of [-1, 1]) {
                  const p = inBay(h, u * HANGAR.hd, v * HANGAR.hw);
                  expect(Math.hypot(p.x - base.x, p.y - base.y), where).toBeLessThan(d.ringR - 10);
                }
              }
              // The base keeps all the towers it would have without a hangar, off the bay.
              const towers = m.turrets.filter((u) => u.team === h.team);
              expect(towers, where).toHaveLength(plain.turrets.filter((u) => u.team === h.team).length);
              for (const u of towers) expect(hangarGap(h, u), where).toBeGreaterThanOrEqual(TURRET_R + 12);
            }
          }
        }
      }
    }
  });

  it('can be left out with the other extras', () => {
    expect(make({ extras: false }).hangars).toHaveLength(0);
    expect(make({ extras: false, defences: true }).hangars).toHaveLength(0);
  });

  it('mend the owner lying still in them, a little every second, and put its fire out', () => {
    const m = make({ extras: true });
    field(m);
    const t = m.tanks[0]!;
    const h = m.hangarOf(0)!;
    place(t, h.x, h.y);
    park(m, t);
    t.armour = t.maxArmour * 0.5;
    t.burnT = 3;
    const events: MatchEvent[] = [];
    run(m, 3, (e) => events.push(e));
    expect(t.repairing).toBe(true);
    expect(t.burnT).toBe(0);
    expect(t.armour).toBeCloseTo(t.maxArmour * (0.5 + 3 * HANGAR.rate), 0);
    expect(events.filter((e) => e.type === 'repair' && e.action === 'start')).toHaveLength(1);
    expect(events.some((e) => e.type === 'repair' && e.action === 'done')).toBe(false);
    // Left alone, it is whole again after about a quarter of a minute in all.
    run(m, 0.5 / HANGAR.rate - 3 + 0.2, (e) => events.push(e));
    expect(t.armour).toBe(t.maxArmour);
    expect(t.repairing).toBe(false);
    expect(events.filter((e) => e.type === 'repair' && e.action === 'done')).toHaveLength(1);
  });

  it('do not mend a tank that is moving, was hit a moment ago, is in the air, or is outside, nor anyone but the owner', () => {
    const m = make({ extras: true });
    field(m);
    const t = m.tanks[0]!;
    const h = m.hangarOf(0)!;
    park(m, t);
    const hurt = (x = h.x, y = h.y) => {
      place(t, x, y);
      t.armour = t.maxArmour * 0.5;
      t.hitT = 99;
    };

    // Still moving: nothing while it is faster than HANGAR.still, then the repair begins.
    hurt();
    t.vx = 100;
    m.step(STEP);
    expect(t.repairing).toBe(false);
    run(m, 0.5);
    expect(t.repairing).toBe(true);

    // Hit a moment ago: the repair waits for HANGAR.calm.
    hurt();
    t.hitT = 0;
    run(m, HANGAR.calm - 0.3);
    expect(t.repairing).toBe(false);
    expect(t.armour).toBe(t.maxArmour * 0.5);
    run(m, 0.6);
    expect(t.repairing).toBe(true);

    // In the air over the bay: nothing until it has landed.
    hurt();
    t.startJump({ x: h.x, y: h.y });
    run(m, 0.3);
    expect(t.repairing).toBe(false);
    expect(t.armour).toBe(t.maxArmour * 0.5);

    // Beside the bay, and in it but somebody else's.
    place(t, ...Object.values(inBay(h, HANGAR.hd + 12, 0)) as [number, number]);
    t.air = 0;
    t.armour = t.maxArmour * 0.5;
    run(m, 0.5);
    expect(t.armour).toBe(t.maxArmour * 0.5);
    const other = m.tanks[1]!;
    place(other, h.x, h.y);
    other.armour = other.maxArmour * 0.5;
    run(m, 1);
    expect(other.repairing).toBe(false);
    expect(other.armour).toBe(other.maxArmour * 0.5);
  });

  it('are driven to by a computer tank that is hurt and has nobody near, which stays until it is nearly whole', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 2, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    field(m);
    (m as unknown as { pickupT: number }).pickupT = 1e9;
    const h = m.hangarOf(0)!;
    const base = m.baseOf(0);
    // 330 px from the flag, on the side away from the bay: it has to pass the flag to get there. The enemy is walled in.
    const bot = place(m.tanks[0]!, base.x - Math.cos(h.angle) * 330, base.y - Math.sin(h.angle) * 330, h.angle);
    const enemy = place(m.tanks[1]!, 20.5 * TILE, 20.5 * TILE);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dc || dr) m.arena.grid[(20 + dr) * m.arena.cols + 20 + dc] = WALL;
    bot.armour = bot.maxArmour * 0.25;
    let mendedAt = -1;
    run(m, 18, (e, time) => {
      if (e.type === 'repair' && e.action === 'start' && e.tank === 0 && mendedAt < 0) mendedAt = time;
    });
    expect(enemy.alive).toBe(true);
    expect(mendedAt).toBeGreaterThan(0);
    expect(mendedAt).toBeLessThan(6);
    expect(bot.armour).toBeGreaterThanOrEqual(bot.maxArmour * 0.9);

    // With an enemy beside it (walled in 160 px away, so that it stays there), it does not retreat to mend.
    const busy = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 2, lives: 3, defences: false, hazards: false, extras: true, abilities: false });
    field(busy);
    (busy as unknown as { pickupT: number }).pickupT = 1e9;
    const bay = busy.hangarOf(0)!;
    const start = busy.baseOf(0);
    const hurtBot = place(busy.tanks[0]!, start.x - Math.cos(bay.angle) * 330, start.y - Math.sin(bay.angle) * 330, bay.angle);
    const col = Math.floor(hurtBot.x / TILE);
    const row = Math.floor(hurtBot.y / TILE) + 3;
    place(busy.tanks[1]!, (col + 0.5) * TILE, (row + 0.5) * TILE);
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (dc || dr) busy.arena.grid[(row + dr) * busy.arena.cols + col + dc] = WALL;
    hurtBot.armour = hurtBot.maxArmour * 0.25;
    let repaired = false;
    run(busy, 8, (e) => {
      if (e.type === 'repair' && e.tank === 0) repaired = true;
    });
    expect(repaired).toBe(false);
    expect(hurtBot.armour).toBe(hurtBot.maxArmour * 0.25);
  });
});

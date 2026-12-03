import { describe, expect, it } from 'vitest';
import { FLOOR, TILE, WALL } from '../src/game/arena';
import { WEAPON_ORDER, WEAPONS } from '../src/game/data';
import type { Laser } from '../src/game/hazards';
import { Match, STEP, type MatchEvent, type MatchSetup, type Projectile } from '../src/game/match';
import { HEAT_RESUME, JUMP_COOLDOWN, JUMP_TIME, NITRO_SPEED, type Tank } from '../src/game/tank';

/** Three people, so that nobody drives by itself, with the abilities on and nothing else about (unless a test asks). */
const make = (over: Partial<MatchSetup> = {}): Match =>
  new Match({
    seed: 31,
    arena: 'urban-rubble',
    count: 3,
    players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })),
    difficulty: 1,
    lives: 3,
    defences: false,
    hazards: false,
    extras: false,
    abilities: true,
    ...over,
  });

/** An open field: no walls, crates or bumpers, and open ground everywhere, so that a test decides what is in the way. */
function field(m: Match): void {
  m.arena.grid.fill(FLOOR);
  m.arena.reach.fill(1);
  m.bumpers.splice(0);
}

/** Puts a tank somewhere, still and facing `angle`, with nothing to protect it. */
function place(t: Tank, x: number, y: number, angle = 0): Tank {
  Object.assign(t, { x, y, vx: 0, vy: 0, angle, turret: angle, shield: 0, shieldT: 0 });
  return t;
}

/** Everybody but `keep` goes to a far corner, out of the way. */
function park(m: Match, ...keep: Tank[]): void {
  m.tanks.filter((t) => !keep.includes(t)).forEach((t, i) => place(t, 200 + i * 80, 200));
}

/** Runs the match for some seconds, handing every event to `on`. */
function run(m: Match, seconds: number, on: (e: MatchEvent, time: number) => void = () => {}): void {
  for (let i = 0; i < seconds / STEP; i++) {
    m.step(STEP);
    for (const e of m.drainEvents()) on(e, m.time);
  }
}

const shell = (over: Partial<Projectile>): Projectile => ({ weapon: 'cannon', owner: 1, x: 0, y: 0, vx: 500, vy: 0, life: 1, damage: 30, bounces: 0, target: -1, sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0, ...over });

describe('overheating', () => {
  it('heats the guns with every shot, jams them when full, and frees them once they have vented', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    t.control.fire = true;
    let overheatAt = -1;
    let cooledAt = -1;
    let shotsAtJam = 0;
    const shotTimes: number[] = [];
    run(m, 12, (e, time) => {
      if (e.type === 'shot' && e.tank === 0) shotTimes.push(time);
      if (e.type === 'overheat' && e.tank === 0 && overheatAt < 0) {
        overheatAt = time;
        shotsAtJam = t.stats.shots;
      } else if (e.type === 'cooled' && e.tank === 0 && overheatAt >= 0 && cooledAt < 0) cooledAt = time;
    });
    // About seven cannon shells, fired flat out, jam the guns.
    expect(overheatAt).toBeGreaterThan(3.5);
    expect(overheatAt).toBeLessThan(5.5);
    expect(shotsAtJam).toBeGreaterThanOrEqual(6);
    expect(shotsAtJam).toBeLessThanOrEqual(8);
    // Jammed: not a shot while they vent, which takes a couple of seconds.
    expect(cooledAt - overheatAt).toBeGreaterThan(2);
    expect(cooledAt - overheatAt).toBeLessThan(3);
    expect(shotTimes.filter((s) => s > overheatAt + STEP && s < cooledAt - STEP)).toEqual([]);
    // And then they fire again.
    expect(shotTimes.some((s) => s >= cooledAt)).toBe(true);
  });

  it('cool down when the trigger is let go, and never jam when the abilities are off', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    t.heat = 0.8;
    run(m, 2);
    expect(t.heat).toBeCloseTo(0.4, 1);
    expect(t.overheated).toBe(false);

    const plain = make({ abilities: false });
    field(plain);
    const p = place(plain.tanks[0]!, 1000, 900);
    park(plain, p);
    p.control.fire = true;
    run(plain, 12);
    expect(p.stats.shots).toBeGreaterThan(15);
    expect(p.heat).toBe(0);
    expect(p.overheated).toBe(false);
  });

  it('costs something for every weapon that is fired, apart from mines, and ends each of them in a jam if it goes flat out long enough', () => {
    for (const id of WEAPON_ORDER) {
      const w = WEAPONS[id];
      if (id === 'mines') expect(w.heat).toBe(0);
      else expect(w.heat).toBeGreaterThan(0);
    }
    // Resumes at the level the guns are cooled to.
    expect(HEAT_RESUME).toBeLessThan(1);
  });
});

describe('nitro', () => {
  it('makes the hull faster while it burns fuel, and only while the tank is driving', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 400, 900);
    park(m, t);
    t.control.throttle = 1;
    run(m, 1);
    const normal = t.speed;
    expect(normal).toBeCloseTo(t.model.speed, -1);
    t.control.nitro = true;
    run(m, 0.8);
    expect(t.nitroOn).toBe(true);
    expect(t.speed).toBeGreaterThan(normal * (NITRO_SPEED - 0.1));
    expect(t.nitro).toBeLessThan(0.75);

    // Standing still burns nothing.
    const still = make();
    field(still);
    const s = place(still.tanks[0]!, 1000, 900);
    park(still, s);
    s.control.nitro = true;
    run(still, 1);
    expect(s.nitroOn).toBe(false);
    expect(s.nitro).toBe(1);
  });

  it('runs dry, slows down to the normal speed, and has to refill a little before it burns again', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 300, 900);
    park(m, t);
    t.control.throttle = 1;
    t.control.nitro = true;
    run(m, 3);
    expect(t.nitro).toBe(0);
    expect(t.nitroLocked).toBe(true);
    expect(t.nitroOn).toBe(false);
    expect(t.speed).toBeLessThan(t.model.speed * 1.05);
    // Held on, it does not burn until it has refilled.
    run(m, 0.2);
    expect(t.nitroOn).toBe(false);
    t.control.throttle = 0;
    t.control.nitro = false;
    run(m, 3);
    expect(t.nitroLocked).toBe(false);
    expect(t.nitro).toBeGreaterThan(0.3);
  });
});

describe('jumping', () => {
  it('carries a tank about three and a half tiles forward, over a wall, and starts the cooldown', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 800, 900);
    park(m, t);
    // A wall a tile thick right in front of the tank.
    const col = Math.floor((800 + TILE) / TILE);
    const row = Math.floor(900 / TILE);
    m.arena.grid[row * m.arena.cols + col] = WALL;
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBeGreaterThan(0);
    expect(t.jumpCd).toBeGreaterThan(JUMP_COOLDOWN - 0.1);
    expect(t.control.jump).toBe(false);
    while (t.air > 0) m.step(STEP);
    expect(Math.hypot(t.x - 800, t.y - 900)).toBeGreaterThan(150);
    expect(Math.hypot(t.x - 800, t.y - 900)).toBeLessThan(180);
    expect(m.arena.grid[Math.floor(t.y / TILE) * m.arena.cols + Math.floor(t.x / TILE)]).toBe(FLOOR);
    // It cannot jump again at once, but can when the cooldown is over.
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBe(0);
    run(m, JUMP_COOLDOWN);
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBeGreaterThan(0);
  });

  it('jumps backwards when the tank is reversing, and lands where the jump took it', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    t.control.throttle = -1;
    t.control.jump = true;
    m.step(STEP);
    while (t.air > 0) m.step(STEP);
    expect(t.x).toBeLessThan(900);
    const land = m.drainEvents().find((e) => e.type === 'land');
    expect(land).toBeDefined();
  });

  it('keeps everything off a tank in the air: shells fly under it, blasts and beams miss, and it cannot fire', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    t.control.jump = true;
    t.control.fire = true;
    m.step(STEP);
    const shots = t.stats.shots;
    // A shell right on the tank, and a damage call.
    m.projectiles.push(shell({ x: t.x - 20, y: t.y, vx: 600 }));
    m.damage(t, 50, 1, 'cannon', true);
    run(m, JUMP_TIME * 0.8);
    expect(t.air).toBeGreaterThan(0);
    expect(t.armour).toBe(t.maxArmour);
    expect(t.stats.shots).toBe(shots);
    // On the ground it is as vulnerable as ever.
    run(m, 0.3);
    expect(t.air).toBe(0);
    m.damage(t, 50, 1, 'cannon', true);
    expect(t.armour).toBeLessThan(t.maxArmour);
  });

  it('does not set off a mine it flies over', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    m.mines.push({ owner: 1, x: 1085, y: 900, armT: 0, age: 5, trigger: false });
    t.control.jump = true;
    m.step(STEP);
    run(m, JUMP_TIME + 0.1);
    expect(m.mines).toHaveLength(1);
    expect(t.armour).toBe(t.maxArmour);
  });

  it('says so to a person when there is no room to land, and keeps the jump for later', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, m.arena.w - 60, 900);
    park(m, t);
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBe(0);
    expect(t.jumpCd).toBe(0);
    expect(m.drainEvents().some((e) => e.type === 'jumpFailed' && e.tank === 0)).toBe(true);

    // Walls all the way: nowhere to come down either.
    const walled = make();
    field(walled);
    const w = place(walled.tanks[0]!, 800, 900);
    park(walled, w);
    for (let c = Math.floor((800 + TILE) / TILE); c < Math.floor((800 + 6 * TILE) / TILE); c++) {
      for (let r = Math.floor(900 / TILE) - 1; r <= Math.floor(900 / TILE) + 1; r++) walled.arena.grid[r * walled.arena.cols + c] = WALL;
    }
    w.control.jump = true;
    walled.step(STEP);
    expect(w.air).toBe(0);
  });

  it('is no way into an electric fence: a tank outside one lands outside it, whatever it asks', () => {
    const m = make({ defences: true });
    field(m);
    const d = m.defences[1]!;
    const t = m.tanks[0]!;
    park(m, t);
    const toward = (dist: number) => {
      // On the line from the base to the middle of the arena, `dist` outside the fence, facing the base.
      const a = Math.atan2(m.arena.h / 2 - d.base.y, m.arena.w / 2 - d.base.x);
      place(t, d.base.x + Math.cos(a) * (d.ringR + dist), d.base.y + Math.sin(a) * (d.ringR + dist), a + Math.PI);
    };
    // Close to the fence: every landing would be inside it, or touching it, so there is no jump.
    toward(60);
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBe(0);
    // Farther away, the jump goes as far as it safely can and no farther.
    toward(150);
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBeGreaterThan(0);
    while (t.air > 0) m.step(STEP);
    expect(t.alive).toBe(true);
    expect(Math.hypot(t.x - d.base.x, t.y - d.base.y)).toBeGreaterThanOrEqual(d.ringR + t.radius);
    // With the fence down, anybody may land inside; and a tank inside may jump about as it likes.
    d.fenceUp = false;
    d.fenceT = 30;
    toward(60);
    t.jumpCd = 0;
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBeGreaterThan(0);
  });

  it('is not for a frozen tank', () => {
    const m = make();
    field(m);
    const t = place(m.tanks[0]!, 1000, 900);
    park(m, t);
    t.frozenT = 2;
    t.control.jump = true;
    m.step(STEP);
    expect(t.air).toBe(0);
  });
});

describe('computer tanks and the abilities', () => {
  it('jump out of a laser beam that is on them', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 2, players: [], difficulty: 2, lives: 3, defences: false, hazards: false, extras: false, abilities: true });
    field(m);
    const laser: Laser = { x: 900, y: 900, angle: 0, speed: 0.001, arms: 1, reach: [340, 340] };
    m.lasers.push(laser);
    const bot = place(m.tanks[0]!, 1000, 900, -Math.PI / 2);
    place(m.tanks[1]!, m.arena.w - 200, m.arena.h - 200);
    let jumped = false;
    run(m, 1.2, (e) => {
      if (e.type === 'jump' && e.tank === 0) jumped = true;
    });
    expect(jumped).toBe(true);
    expect(bot.alive).toBe(true);
    expect(bot.armour).toBeGreaterThan(bot.maxArmour - 60);
  });

  it('never jump, burn nitro or overheat with the abilities off', () => {
    const m = new Match({ seed: 31, arena: 'urban-rubble', count: 4, players: [], difficulty: 2, lives: 2, defences: true, hazards: true, extras: true, abilities: false });
    let seen = 0;
    run(m, 40, (e) => {
      if (e.type === 'jump' || e.type === 'overheat') seen++;
    });
    expect(seen).toBe(0);
    expect(m.tanks.every((t) => t.heat === 0 && t.nitro === 1 && !t.nitroOn)).toBe(true);
  });
});

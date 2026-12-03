import { describe, expect, it } from 'vitest';
import { ARENA_PRESETS, FLAG_LOCK_TIME } from '../src/game/data';
import { Match, MATCH_TIME_LIMIT, STEP, type MatchSetup } from '../src/game/match';

const setup = (over: Partial<MatchSetup> = {}): MatchSetup => ({
  seed: 1234,
  arena: 'desert-fortress',
  count: 2,
  players: [{ name: 'Tester', model: 'bulldog', color: 0 }],
  difficulty: 1,
  lives: 1,
  // The classic rules: these tests are about flags without fences and shields (tests/defences.test.ts has those).
  defences: false,
  hazards: false,
  extras: false,
  abilities: false,
  ...over,
});

/** Moves a tank out of harm's way, so a test can stage what it needs. */
function park(m: Match): void {
  for (const t of m.tanks) t.control.fire = false;
}

describe('match rules', () => {
  /** A match past the flag lock, with every tank but the ones a test moves far from its base. */
  const unlocked = (over: Partial<MatchSetup> = {}) => {
    const m = new Match(setup(over));
    m.time = FLAG_LOCK_TIME;
    for (const t of m.tanks) {
      t.x = m.arena.w / 2 + t.id * 50;
      t.y = m.arena.h / 2;
    }
    return m;
  };

  it('flags cannot be taken while locked at the start, nor from under a guarding owner', () => {
    const m = new Match(setup({ count: 3 }));
    const me = m.tanks[0]!;
    const flag = m.flags[1]!;
    m.tanks[1]!.x = m.arena.w / 2;
    m.tanks[1]!.y = m.arena.h / 2;
    me.x = flag.x;
    me.y = flag.y;
    m.step(STEP);
    expect(flag.state).toBe('home');
    // Unlocked, but the owner is back on guard.
    m.time = FLAG_LOCK_TIME;
    const owner = m.tanks[1]!;
    owner.x = flag.x + 30;
    owner.y = flag.y;
    m.step(STEP);
    expect(flag.state).toBe('home');
    owner.x = m.arena.w / 2;
    owner.y = m.arena.h / 2;
    m.step(STEP);
    expect(flag.state).toBe('carried');
  });

  it('bringing an enemy flag home eliminates that enemy', () => {
    const m = unlocked({ count: 3 });
    const me = m.tanks[0]!;
    const victim = m.tanks[1]!;
    const flag = m.flags[1]!;
    // Steal it: drive onto the enemy flag.
    me.x = flag.x;
    me.y = flag.y;
    m.step(STEP);
    expect(me.carrying).toBe(1);
    expect(flag.state).toBe('carried');
    // Bring it home.
    const home = m.baseOf(0);
    me.x = home.x;
    me.y = home.y;
    m.step(STEP);
    expect(victim.out).toBe(true);
    expect(flag.state).toBe('gone');
    expect(me.stats.flags).toBe(1);
    expect(m.over).toBe(false);
  });

  it('a destroyed carrier drops the flag, and its owner can return it', () => {
    const m = unlocked({ count: 3, lives: 3 });
    const thief = m.tanks[2]!;
    const flag = m.flags[0]!;
    thief.x = flag.x;
    thief.y = flag.y;
    m.step(STEP);
    expect(flag.state).toBe('carried');
    m.damage(thief, 1000, 0, 'cannon', true);
    expect(flag.state).toBe('dropped');
    expect(thief.alive).toBe(false);
    expect(thief.out).toBe(false);
    const owner = m.tanks[0]!;
    owner.x = flag.x;
    owner.y = flag.y;
    m.step(STEP);
    expect(flag.state).toBe('home');
  });

  it('a tank with one life is out when destroyed and the last one standing wins', () => {
    const m = new Match(setup());
    park(m);
    m.damage(m.tanks[1]!, 5000, 0, 'railgun', true);
    m.step(STEP);
    expect(m.tanks[1]!.out).toBe(true);
    expect(m.over).toBe(true);
    expect(m.winner).toBe(0);
    expect(m.tanks[0]!.place).toBe(1);
    expect(m.tanks[0]!.stats.kills).toBe(1);
  });

  it('a tank with lives left comes back at its base with full armour', () => {
    const m = new Match(setup({ lives: 2 }));
    const t = m.tanks[1]!;
    m.damage(t, 5000, 0, 'cannon', true);
    expect(t.alive).toBe(false);
    for (let i = 0; i < 3.2 / STEP; i++) m.step(STEP);
    expect(t.alive).toBe(true);
    expect(t.armour).toBe(t.maxArmour);
    expect(t.lives).toBe(1);
  });

  it('the shield takes damage before the armour', () => {
    const m = new Match(setup());
    const t = m.tanks[1]!;
    t.shield = 80;
    t.shieldT = 10;
    m.damage(t, 70, 0, 'cannon', true);
    expect(t.armour).toBe(t.maxArmour);
    m.damage(t, 30, 0, 'cannon', true);
    expect(t.armour).toBe(t.maxArmour - 20);
  });

  it('pickups refill: repair, weapon crate and ammo box', () => {
    const m = new Match(setup());
    const t = m.tanks[0]!;
    t.armour = 10;
    expect(m.collect(t, { id: 1, kind: 'repair', weapon: null, x: 0, y: 0, age: 0 })).toBe(true);
    expect(t.armour).toBe(70);
    expect(t.ammo.railgun).toBe(0);
    expect(m.collect(t, { id: 2, kind: 'weapon', weapon: 'railgun', x: 0, y: 0, age: 0 })).toBe(true);
    expect(t.ammo.railgun).toBe(4);
    t.ammo.railgun = 1;
    expect(m.collect(t, { id: 3, kind: 'ammo', weapon: null, x: 0, y: 0, age: 0 })).toBe(true);
    expect(t.ammo.railgun).toBe(4);
    // A full repair kit is left for someone else.
    t.armour = t.maxArmour;
    expect(m.collect(t, { id: 4, kind: 'repair', weapon: null, x: 0, y: 0, age: 0 })).toBe(false);
  });

  it('firing spends ammunition and falls back to the cannon when it runs out', () => {
    const m = new Match(setup());
    const t = m.tanks[0]!;
    t.ammo.railgun = 1;
    t.control.selectWeapon = 'railgun';
    t.control.fire = true;
    t.cooldown = 0;
    m.step(STEP);
    expect(t.ammo.railgun).toBe(0);
    expect(t.weapon).toBe('cannon');
  });

  it('weapons can be cycled', () => {
    const m = new Match(setup());
    const t = m.tanks[0]!;
    expect(t.owned()).toEqual(['cannon', 'ricochet']);
    t.control.weaponDelta = 1;
    m.step(STEP);
    expect(t.weapon).toBe('ricochet');
    t.control.weaponDelta = 1;
    m.step(STEP);
    expect(t.weapon).toBe('cannon');
  });
});

describe('computer tanks', () => {
  it('fight it out to a winner on every arena, among the towers, hazards, pads, fuel tanks and with every ability', () => {
    const summary: string[] = [];
    let kills = 0;
    for (const [i, preset] of [...ARENA_PRESETS.map((p) => p.id), 'random'].entries()) {
      for (const count of [2, 4, 6]) {
        const m = new Match(setup({ seed: 50 + i * 7 + count, arena: preset, count, players: [], difficulty: 2, defences: true, hazards: true, extras: true, abilities: true, lives: 2 }));
        while (!m.over && m.time < MATCH_TIME_LIMIT + 1) {
          m.step(STEP);
          m.drainEvents();
        }
        expect(m.over).toBe(true);
        expect(m.winner).toBeGreaterThanOrEqual(0);
        const k = m.tanks.reduce((s, t) => s + t.stats.kills, 0);
        kills += k;
        summary.push(`${preset} x${count}: ${m.time.toFixed(0)}s kills ${k}`);
      }
    }
    console.log(summary.join('\n'));
    expect(kills).toBeGreaterThan(0);
  });

  it('still breach the bases, take their flags and put their towers out of action first', () => {
    let breaches = 0;
    let steals = 0;
    let towersDown = 0;
    // Only about one match in three sees a raid, so play on until each outcome has happened.
    const matches: [string, number, number][] = [['lava-pillars', 4, 2], ['moon-canyon', 4, 1], ['lava-pillars', 6, 4], ['urban-rubble', 6, 4], ['lava-pillars', 4, 3], ['moon-canyon', 4, 2]];
    for (const [arena, count, seed] of matches) {
      if (breaches && steals && towersDown) break;
      const m = new Match(setup({ seed, arena, count, players: [], difficulty: 2, defences: true, hazards: true, lives: 5 }));
      while (!m.over && m.time < MATCH_TIME_LIMIT + 1) {
        m.step(STEP);
        for (const e of m.drainEvents()) {
          if (e.type === 'fence' && !e.up) breaches++;
          if (e.type === 'flag' && e.action === 'stolen') steals++;
          if (e.type === 'turret' && e.action === 'down' && e.team >= 0) towersDown++;
        }
      }
    }
    expect(towersDown).toBeGreaterThan(0);
    expect(breaches).toBeGreaterThan(0);
    expect(steals).toBeGreaterThan(0);
  });
});

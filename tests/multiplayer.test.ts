import { describe, expect, it } from 'vitest';
import { FLAG_GUIDE_KEY, KEYSETS, SOLO_KEYS, type KeyScheme } from '../src/core/controls';
import { loadSettings } from '../src/core/storage';
import { assistAim } from '../src/game/aim';
import { TILE, WALL } from '../src/game/arena';
import { BUMPER_R } from '../src/game/defences';
import { Match, STEP, type MatchSetup } from '../src/game/match';

const versus = (over: Partial<MatchSetup> = {}): MatchSetup => ({
  seed: 77,
  arena: 'desert-fortress',
  count: 2,
  players: [
    { name: 'Anna', model: 'viper', color: 0 },
    { name: 'Bruno', model: 'mammoth', color: 0 },
  ],
  difficulty: 1,
  lives: 1,
  extras: false,
  abilities: false,
  ...over,
});

describe('several players', () => {
  it('two people alone in the arena: no computer tanks, distinct colours, the last one standing wins', () => {
    const m = new Match(versus());
    expect(m.humans).toEqual([0, 1]);
    expect(m.tanks.every((t) => t.human)).toBe(true);
    expect(m.tanks[0]!.color).not.toBe(m.tanks[1]!.color);
    m.damage(m.tanks[1]!, 5000, 0, 'cannon', true);
    m.step(STEP);
    expect(m.over).toBe(true);
    expect(m.winner).toBe(0);
  });

  it('the battle goes on while one person is still in it, and ends when every person is out', () => {
    const m = new Match(versus({ count: 4 }));
    expect(m.tanks.filter((t) => !t.human)).toHaveLength(2);
    m.damage(m.tanks[0]!, 5000, 2, 'cannon', true);
    m.step(STEP);
    expect(m.over).toBe(false);
    m.damage(m.tanks[1]!, 5000, 2, 'cannon', true);
    m.step(STEP);
    expect(m.over).toBe(true);
    expect(m.humans).not.toContain(m.winner);
  });

  it('always has room for every person', () => {
    const m = new Match(versus({ count: 1, players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })) }));
    expect(m.tanks).toHaveLength(3);
  });
});

describe('aim assist', () => {
  /** Two tanks facing each other across open ground, far from any wall. */
  function duel(): Match {
    const m = new Match(versus({ arena: 'urban-rubble', count: 2 }));
    m.arena.grid.fill(0);
    m.bumpers.length = 0;
    const [a, b] = m.tanks as [NonNullable<(typeof m.tanks)[0]>, NonNullable<(typeof m.tanks)[0]>];
    a.x = 400;
    a.y = 400;
    a.angle = 0;
    b.x = 700;
    b.y = 400;
    return m;
  }

  it('locks on to an enemy in sight', () => {
    const m = duel();
    const aim = assistAim(m, m.tanks[0]!);
    expect(aim.target).toBe(1);
    expect(aim.angle).toBeCloseTo(0, 1);
  });

  it('does not see through walls, and then looks where the hull goes', () => {
    const m = duel();
    const t = m.tanks[0]!;
    t.angle = 1;
    const c = Math.floor(550 / TILE);
    for (let r = 0; r < m.arena.rows; r++) m.arena.grid[r * m.arena.cols + c] = WALL;
    const aim = assistAim(m, t);
    expect(aim.target).toBe(-1);
    expect(aim.angle).toBe(1);
  });

  it('picks the enemy back up after a bumper no longer blocks the shot', () => {
    const m = duel();
    const t = m.tanks[0]!;
    const enemy = m.tanks[1]!;
    m.bumpers.push({ x: 550, y: 400, r: BUMPER_R, flash: 0 });
    expect(assistAim(m, t).target).toBe(-1);
    enemy.y += 100;
    expect(assistAim(m, t).target).toBe(enemy.id);
  });

  it('lobs the mortar over walls', () => {
    const m = duel();
    const t = m.tanks[0]!;
    t.weapon = 'mortar';
    const c = Math.floor(550 / TILE);
    for (let r = 0; r < m.arena.rows; r++) m.arena.grid[r * m.arena.cols + c] = WALL;
    expect(assistAim(m, t).target).toBe(1);
  });
});

describe('controls', () => {
  it('gives each key set its own keys without conflicting with battle shortcuts', () => {
    const seen = new Map<string, KeyScheme>();
    for (const [name, set] of Object.entries(KEYSETS) as [KeyScheme, (typeof KEYSETS)[KeyScheme]][]) {
      for (const key of Object.values(set).flat()) {
        expect(seen.get(key), `${key} in ${name} and ${seen.get(key)}`).toBeUndefined();
        expect(['Escape', 'KeyP', 'KeyM', FLAG_GUIDE_KEY]).not.toContain(key);
        seen.set(key, name);
      }
    }
  });

  it('lets a player alone use the first two sets', () => {
    for (const k of Object.keys(SOLO_KEYS) as (keyof typeof SOLO_KEYS)[]) {
      expect(SOLO_KEYS[k]).toEqual(expect.arrayContaining([...KEYSETS.wasd[k], ...KEYSETS.arrows[k]]));
    }
  });

  it('keeps the tank of a setup saved before there were several players', () => {
    const s = loadSettings({ getItem: () => JSON.stringify({ setup: { name: 'Old', model: 'rhino', color: 3, count: 5 } }) });
    expect(s.setup.players[0]).toMatchObject({ name: 'Old', model: 'rhino', color: 3 });
    expect(s.setup.players).toHaveLength(4);
    expect(s.setup.humans).toBe(1);
    expect(s.setup.count).toBe(5);
    expect(s.setup.players[0]!.aim).toBe('auto');
  });

  it("turns the old aim assist switch into each player's aim", () => {
    const s = loadSettings({ getItem: () => JSON.stringify({ aimAssist: false, setup: { players: [{ aim: 'auto' }, {}] } }) });
    // A choice already made is kept; the others follow the old switch.
    expect(s.setup.players.map((p) => p.aim)).toEqual(['auto', 'manual', 'manual', 'manual']);
  });
});

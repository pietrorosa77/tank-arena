import { describe, expect, it } from 'vitest';
import { FLAG_LOCK_TIME } from '../src/game/data';
import { BALLOONS, BUMPER_R, FENCE_DOWN_TIME, GEN_HP, KILL_SHIELD_TIME, SHIELD_DOWN_TIME, SHIELD_R } from '../src/game/defences';
import { Match, STEP, type MatchSetup } from '../src/game/match';
import type { Tank } from '../src/game/tank';

/** Three tanks driven by nobody (people who do not touch the keys), so that a test can place them as it likes. */
const idle = (over: Partial<MatchSetup> = {}): Match =>
  new Match({
    seed: 31,
    arena: 'urban-rubble',
    count: 3,
    players: [0, 1, 2].map((c) => ({ name: `P${c}`, model: 'bulldog', color: c })),
    difficulty: 1,
    lives: 3,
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
  it('plans a fence, two generators and a task for every base, and bumpers in the open', () => {
    const m = idle({ count: 6, players: [] });
    expect(m.defences).toHaveLength(6);
    for (const d of m.defences) {
      expect(d.fenceUp).toBe(true);
      expect(d.gens).toHaveLength(2);
      if (d.task === 'balloons') expect(d.balloons.length).toBe(BALLOONS);
      else expect(d.chicken?.alive).toBe(true);
    }
    // Fences never overlap.
    for (const a of m.defences) for (const b of m.defences) if (a !== b) expect(Math.hypot(a.base.x - b.base.x, a.base.y - b.base.y)).toBeGreaterThan(a.ringR + b.ringR);
    expect(m.bumpers.length).toBeGreaterThan(3);
  });

  it('can be switched off: the classic rules', () => {
    const m = idle({ defences: false });
    expect(m.defences).toHaveLength(0);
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

  it('opens the fence when the chicken is run over (by an enemy, not by the owner), and closes it again with a new task', () => {
    const m = idle();
    const d = m.defences[0]!;
    d.task = 'chicken';
    d.balloons = [];
    d.chicken = { x: m.arena.w / 2, y: m.arena.h / 2, angle: 0, alive: true, turnT: 99, step: 0 };
    const owner = m.tanks[0]!;
    owner.x = d.chicken.x;
    owner.y = d.chicken.y;
    m.step(STEP);
    expect(d.chicken.alive).toBe(true);
    const enemy = m.tanks[1]!;
    owner.x = 99999;
    enemy.x = d.chicken.x;
    enemy.y = d.chicken.y;
    m.step(STEP);
    expect(d.chicken.alive).toBe(false);
    expect(d.fenceUp).toBe(false);
    steps(m, FENCE_DOWN_TIME + 0.1);
    expect(d.fenceUp).toBe(true);
    const task = d.task as string;
    expect(task === 'balloons' ? d.balloons.some((b) => b.alive) : d.chicken?.alive).toBe(true);
  });

  it('opens the fence when every balloon is popped by enemy shots; the owner shoots through its own', () => {
    const m = idle();
    const d = m.defences[0]!;
    d.task = 'balloons';
    d.chicken = null;
    const cx = m.arena.w / 2;
    const cy = m.arena.h / 2;
    m.arena.grid.fill(0);
    d.balloons = [{ x: cx + 100, y: cy, alive: true, phase: 0 }];
    const owner = m.tanks[0]!;
    const enemy = m.tanks[1]!;
    for (const [t, y] of [[owner, cy], [enemy, cy]] as const) {
      t.x = cx;
      t.y = y;
      t.turret = 0;
      t.angle = 0;
    }
    // Out of the line of fire, in the open.
    enemy.y = cy + 150;
    owner.control.fire = true;
    owner.cooldown = 0;
    steps(m, 0.4);
    owner.control.fire = false;
    expect(d.balloons[0]!.alive).toBe(true);
    owner.y = cy - 150;
    enemy.x = cx;
    enemy.y = cy;
    enemy.turret = 0;
    enemy.control.fire = true;
    enemy.cooldown = 0;
    steps(m, 0.4);
    expect(d.balloons[0]!.alive).toBe(false);
    expect(d.fenceUp).toBe(false);
  });

  it('keeps the flag under a shield that blows up enemies, until its owner is destroyed', () => {
    const m = idle();
    m.time = 20;
    const f = m.flags[0]!;
    expect(m.shieldUp(0)).toBe(true);
    expect(m.flagTakeable(f)).toBe(false);
    const enemy = m.tanks[1]!;
    m.defences[0]!.fenceUp = false;
    m.defences[0]!.fenceT = 999;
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
    expect(m.flagTakeable(f)).toBe(true);
  });

  it('drops the shield when both generators are destroyed, and rebuilds them', () => {
    const m = idle();
    const d = m.defences[0]!;
    for (const g of d.gens) {
      g.hp = 0;
      g.alive = false;
    }
    m.step(STEP);
    expect(m.shieldUp(0)).toBe(false);
    expect(d.shieldT).toBeCloseTo(SHIELD_DOWN_TIME, 0);
    steps(m, SHIELD_DOWN_TIME + 0.1);
    expect(m.shieldUp(0)).toBe(true);
    expect(d.gens.every((g) => g.alive && g.hp === GEN_HP)).toBe(true);
  });
});

describe('CPU balloon tasks', () => {
  function raid() {
    const m = idle({ seed: 4, count: 2, players: [{ name: 'Defender', model: 'bulldog', color: 0 }] });
    m.time = FLAG_LOCK_TIME;
    m.arena.grid.fill(0);
    m.bumpers.length = 0;
    const x = m.arena.w / 2;
    const y = m.arena.h / 2;
    const owner = m.tanks[0]!;
    const cpu = m.tanks[1]!;
    Object.assign(owner, { x, y: y + 310 });
    Object.assign(cpu, { x, y, angle: 0, turret: 0, cooldown: 0 });
    const defence = m.defences[owner.id]!;
    defence.task = 'balloons';
    defence.chicken = null;
    return { m, cpu, defence, x, y };
  }

  it('finishes the balloon task even with the defending tank in sight', () => {
    const { m, cpu, defence, x, y } = raid();
    defence.balloons = [-60, 0, 60].map((dy) => ({ x: x + 180, y: y + dy, alive: true, phase: 0 }));
    steps(m, 3.5);
    const pops = m.events.filter((e) => e.type === 'pop' && e.by === cpu.id && e.team === defence.team);
    expect(pops).toHaveLength(3);
    expect(m.fenceUp(defence.team)).toBe(false);
  });

  it('pops a clear balloon before a closer one that a bumper blocks', () => {
    const { m, cpu, defence, x, y } = raid();
    const blocked = { x: x + 120, y, alive: true, phase: 0 };
    const open = { x: x + 180, y: y - 120, alive: true, phase: 0 };
    m.bumpers.push({ x: x + 65, y, r: BUMPER_R, flash: 0 });
    defence.balloons = [blocked, open];
    steps(m, 1);
    expect(m.events.find((e) => e.type === 'pop')).toMatchObject({ by: cpu.id, x: open.x, y: open.y });
    expect(blocked.alive).toBe(true);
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

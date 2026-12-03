import { describe, expect, it } from 'vitest';
import { BUTTON, PadInput, readPad, readStick, type PadLike } from '../src/core/gamepad';
import { Haptics, pulseFor, type RumblePad } from '../src/core/haptics';
import { loadSettings } from '../src/core/storage';
import { generateArena, TILE, WALL } from '../src/game/arena';
import { lampSpots, LAMP_SPACING } from '../src/render/night';

function pad(over: { axes?: number[]; down?: number[]; mapping?: string; index?: number } = {}): PadLike {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: !!over.down?.includes(i), value: over.down?.includes(i) ? 1 : 0 }));
  return { index: over.index ?? 0, id: 'Test pad', connected: true, mapping: over.mapping ?? 'standard', axes: over.axes ?? [0, 0, 0, 0], buttons };
}

describe('game pad', () => {
  it('reads the twin sticks with a dead zone, the d-pad and the fire buttons', () => {
    expect(readStick(0.1, 0.1).amount).toBe(0);
    const s = readPad(pad({ axes: [1, 0, 0, -1], down: [BUTTON.rt, BUTTON.up] }))!;
    expect(s.move.amount).toBe(1);
    expect(s.move.angle).toBeCloseTo(0);
    expect(s.aim.amount).toBe(1);
    expect(s.aim.angle).toBeCloseTo(-Math.PI / 2);
    expect(s.fire).toBe(true);
    expect(s.throttle).toBe(1);
    expect(readPad(pad({ down: [BUTTON.a] }))!.fire).toBe(true);
    expect(readPad(pad())!.fire).toBe(false);
  });

  it('ignores pads without the standard layout', () => {
    expect(readPad(pad({ mapping: '' }))).toBeNull();
  });

  it('burns nitro with the left trigger (which no longer fires), jumps with B and puts up smoke with a click of the right stick, as presses', () => {
    expect(readPad(pad({ down: [BUTTON.lt] }))).toMatchObject({ nitro: true, fire: false });
    expect(readPad(pad())!.nitro).toBe(false);
    const input = new PadInput(() => [pad({ down: [BUTTON.b] })]);
    // B jumps in battle and goes back in a menu: the same press, read by whichever is on screen.
    expect(input.poll(0).map((e) => e.press).sort()).toEqual(['back', 'jump']);
    expect(input.poll(50)).toEqual([]);
    const smoke = new PadInput(() => [pad({ down: [BUTTON.r3] })]);
    expect(smoke.poll(0)).toEqual([{ press: 'smoke', pad: 0 }]);
    expect(smoke.poll(50)).toEqual([]);
  });

  it('turns button downs into presses once, and repeats a held menu direction', () => {
    let current = [pad({ down: [BUTTON.rb] })];
    const input = new PadInput(() => current);
    expect(input.poll(0)).toEqual([{ press: 'nextWeapon', pad: 0 }]);
    expect(input.poll(50)).toEqual([]);
    current = [pad({ down: [BUTTON.down] })];
    expect(input.poll(100)).toEqual([{ press: 'down', pad: 0 }]);
    expect(input.poll(300)).toEqual([]);
    expect(input.poll(600)).toEqual([{ press: 'down', pad: 0 }]);
    expect(input.poll(800)).toEqual([{ press: 'down', pad: 0 }]);
    current = [pad()];
    expect(input.poll(900)).toEqual([]);
  });

  it('plays with the pad that was used last', () => {
    let current = [pad({ index: 0 }), pad({ index: 1, axes: [0, 0, 1, 0] })];
    const input = new PadInput(() => current);
    input.poll(0);
    expect(input.state?.index).toBe(1);
    // Let go: still the same pad, with its stick centred.
    current = [pad({ index: 0 }), pad({ index: 1 })];
    input.poll(10);
    expect(input.state?.index).toBe(1);
    expect(input.state?.aim.amount).toBe(0);
  });
});

describe('rumble', () => {
  it('feels nothing for a scratch and grows with the impact', () => {
    expect(pulseFor(0.5)).toBeNull();
    const knock = pulseFor(2)!;
    const blast = pulseFor(12)!;
    expect(blast.strong).toBeGreaterThan(knock.strong);
    expect(blast.ms).toBeGreaterThan(knock.ms);
  });

  it('does not cut a heavy rumble short with a light one, and stays quiet when switched off', () => {
    const played: number[] = [];
    const rumblePad: RumblePad = { vibrationActuator: { playEffect: (_t, p) => played.push(p.strongMagnitude) } };
    let now = 0;
    let on = true;
    const h = new Haptics(() => rumblePad, () => on, () => now);
    h.impact(0, 12);
    now = 50;
    h.impact(0, 2);
    // Another player's pad rumbles on its own.
    h.impact(1, 2);
    expect(played).toHaveLength(2);
    now = 1000;
    h.impact(0, 2);
    expect(played).toHaveLength(3);
    on = false;
    now = 5000;
    h.impact(0, 12);
    expect(played).toHaveLength(3);
  });
});

describe('night lamps', () => {
  it('stand on walls next to open ground, spread apart, on every layout', () => {
    for (const layout of ['fortress', 'maze', 'islands', 'rubble', 'pillars', 'canyon'] as const) {
      const a = generateArena({ layout, theme: 'city', seed: 11, count: 4 });
      const lamps = lampSpots(a);
      expect(lamps.length).toBeGreaterThan(3);
      for (const l of lamps) expect(a.grid[Math.floor(l.y / TILE) * a.cols + Math.floor(l.x / TILE)]).toBe(WALL);
      for (let i = 0; i < lamps.length; i++) {
        for (let j = i + 1; j < lamps.length; j++) {
          const far = Math.abs(lamps[i]!.x - lamps[j]!.x) >= (LAMP_SPACING - 1) * TILE || Math.abs(lamps[i]!.y - lamps[j]!.y) >= (LAMP_SPACING - 1) * TILE;
          expect(far).toBe(true);
        }
      }
      expect(lampSpots(a)).toEqual(lamps);
    }
  });
});

describe('settings', () => {
  it('has night off and rumble on by default, and keeps what was saved', () => {
    const d = loadSettings(null);
    expect(d.night).toBe(false);
    expect(d.rumble).toBe(true);
    const saved = loadSettings({ getItem: () => JSON.stringify({ night: true, rumble: false }) });
    expect(saved.night).toBe(true);
    expect(saved.rumble).toBe(false);
  });

  it('has the wide view and the arena hazards on by default, keeps what was saved, and mends what is not valid', () => {
    const d = loadSettings(null);
    expect(d.view).toBe('wide');
    expect(d.setup.hazards).toBe(true);
    const saved = loadSettings({ getItem: () => JSON.stringify({ view: 'close', setup: { hazards: false } }) });
    expect(saved.view).toBe('close');
    expect(saved.setup.hazards).toBe(false);
    const broken = loadSettings({ getItem: () => JSON.stringify({ view: 'huge', setup: { hazards: 'yes' } }) });
    expect(broken.view).toBe('wide');
    expect(broken.setup.hazards).toBe(true);
  });

  it('has the arena extras and the tank abilities on by default, keeps what was saved, and mends what is not valid', () => {
    const d = loadSettings(null);
    expect(d.setup.extras).toBe(true);
    expect(d.setup.abilities).toBe(true);
    const saved = loadSettings({ getItem: () => JSON.stringify({ setup: { extras: false, abilities: false } }) });
    expect(saved.setup.extras).toBe(false);
    expect(saved.setup.abilities).toBe(false);
    const broken = loadSettings({ getItem: () => JSON.stringify({ setup: { extras: 1, abilities: 'no' } }) });
    expect(broken.setup.extras).toBe(true);
    expect(broken.setup.abilities).toBe(true);
  });
});

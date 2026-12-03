/**
 * Game pads, read from the browser's Gamepad API. Only pads with the standard layout (every Xbox, PlayStation and Switch pad
 * the browsers know) are used. In battle it is a twin-stick: the left stick drives (the tank heads where it points), the right
 * stick aims the turret, the right trigger (or A) fires, the left trigger burns nitro while it is held, B jumps, a click of the right
 * stick puts up a smoke screen, the bumpers (or X / Y) switch weapons and START pauses. The d-pad drives like the keyboard: up and
 * down move, left and right turn. In the menus the d-pad or the left stick moves, A presses, B goes back.
 */

/** The parts of a browser Gamepad this needs, so that tests can make one up. */
export interface PadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

/** Button numbers of the standard layout. */
export const BUTTON = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, r3: 11, up: 12, down: 13, left: 14, right: 15 } as const;

/** A stick closer to the middle than this is not touched. */
export const DEADZONE = 0.18;
/** How far a stick must go to count as a menu direction. */
const NAV_LEVEL = 0.55;
/** How far a trigger must go to count as pressed. */
const TRIGGER_LEVEL = 0.25;
/** A menu direction held down repeats after this long, then at this rate (milliseconds). */
const REPEAT_FIRST = 420;
const REPEAT_NEXT = 120;

/** What a pad press means: the buttons that act once, not while held. */
export type PadPress = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'pause' | 'prevWeapon' | 'nextWeapon' | 'jump' | 'smoke';

const REPEATING: ReadonlySet<PadPress> = new Set<PadPress>(['up', 'down', 'left', 'right']);

export interface Stick {
  /** Direction, in radians (0 is right, y grows downwards like the screen). */
  angle: number;
  /** 0 (centred) to 1 (pushed all the way), with the dead zone taken out. */
  amount: number;
}

export interface PadState {
  readonly index: number;
  /** The left stick. */
  readonly move: Stick;
  /** The right stick. */
  readonly aim: Stick;
  /** The d-pad as keyboard driving: -1, 0 or 1. */
  readonly throttle: number;
  readonly turn: number;
  readonly fire: boolean;
  /** The left trigger: nitro while it is held. */
  readonly nitro: boolean;
  /** What is down right now, for the presses. */
  readonly held: ReadonlySet<PadPress>;
}

/** A stick with the dead zone taken out, so that a worn stick resting slightly off centre does nothing. */
export function readStick(x: number, y: number): Stick {
  const d = Math.hypot(x, y);
  if (d < DEADZONE) return { angle: 0, amount: 0 };
  return { angle: Math.atan2(y, x), amount: Math.min(1, (d - DEADZONE) / (1 - DEADZONE)) };
}

/** What a pad is asking for, or null when it is gone or does not use the standard layout. */
export function readPad(pad: PadLike): PadState | null {
  if (!pad.connected || pad.mapping !== 'standard') return null;
  const down = (i: number, level = 0.5): boolean => {
    const b = pad.buttons[i];
    return !!b && (b.pressed || b.value > level);
  };
  const lx = pad.axes[0] ?? 0;
  const ly = pad.axes[1] ?? 0;
  const held = new Set<PadPress>();
  const hold = (p: PadPress, on: boolean): void => {
    if (on) held.add(p);
  };
  hold('up', ly < -NAV_LEVEL || down(BUTTON.up));
  hold('down', ly > NAV_LEVEL || down(BUTTON.down));
  hold('left', lx < -NAV_LEVEL || down(BUTTON.left));
  hold('right', lx > NAV_LEVEL || down(BUTTON.right));
  hold('confirm', down(BUTTON.a));
  hold('back', down(BUTTON.b));
  hold('pause', down(BUTTON.start));
  hold('prevWeapon', down(BUTTON.lb) || down(BUTTON.x));
  hold('nextWeapon', down(BUTTON.rb) || down(BUTTON.y));
  // B goes back in a menu and jumps in a battle.
  hold('jump', down(BUTTON.b));
  hold('smoke', down(BUTTON.r3));
  return {
    index: pad.index,
    move: readStick(lx, ly),
    aim: readStick(pad.axes[2] ?? 0, pad.axes[3] ?? 0),
    throttle: (down(BUTTON.up) ? 1 : 0) - (down(BUTTON.down) ? 1 : 0),
    turn: (down(BUTTON.right) ? 1 : 0) - (down(BUTTON.left) ? 1 : 0),
    fire: down(BUTTON.rt, TRIGGER_LEVEL) || down(BUTTON.a),
    nitro: down(BUTTON.lt, TRIGGER_LEVEL),
    held,
  };
}

/** A press and the pad (its browser number) it came from. */
export interface PadEvent {
  press: PadPress;
  pad: number;
}

/**
 * Looks at the pads once a frame. `states` holds what every pad holds; alone, the game plays with whichever pad was used last
 * (`state`). `poll` returns the presses since the last frame (the moment a button goes down, with key repeat for the menu
 * directions), each with its pad.
 */
export class PadInput {
  private memory = new Map<number, { held: ReadonlySet<PadPress>; next: Map<PadPress, number> }>();
  /** The pad used last, or null when none has been touched. */
  state: PadState | null = null;
  /** Every pad with the standard layout, by its browser number. */
  readonly states = new Map<number, PadState>();
  /** When a pad was last used (ms), so the game knows whether the pad or the mouse is aiming. */
  usedAt = -1e9;

  constructor(private read: () => readonly (PadLike | null)[]) {}

  poll(now: number): PadEvent[] {
    const presses: PadEvent[] = [];
    this.states.clear();
    let pads: readonly (PadLike | null)[] = [];
    try {
      pads = this.read();
    } catch {
      pads = [];
    }
    let active: PadState | null = null;
    for (const pad of pads) {
      if (!pad) continue;
      const s = readPad(pad);
      if (!s) continue;
      this.states.set(s.index, s);
      const mem = this.memory.get(s.index) ?? { held: new Set<PadPress>(), next: new Map<PadPress, number>() };
      for (const p of s.held) {
        if (!mem.held.has(p)) {
          presses.push({ press: p, pad: s.index });
          mem.next.set(p, now + REPEAT_FIRST);
        } else if (REPEATING.has(p) && now >= (mem.next.get(p) ?? Infinity)) {
          presses.push({ press: p, pad: s.index });
          mem.next.set(p, now + REPEAT_NEXT);
        }
      }
      for (const p of mem.next.keys()) if (!s.held.has(p)) mem.next.delete(p);
      mem.held = s.held;
      this.memory.set(s.index, mem);
      const busy = s.held.size > 0 || s.fire || s.nitro || s.move.amount > 0 || s.aim.amount > 0 || s.throttle !== 0 || s.turn !== 0;
      if (busy) {
        this.usedAt = now;
        active = s;
      } else if (this.state?.index === s.index) active = active ?? s;
    }
    this.state = active;
    return presses;
  }

  /** A pad as the browser has it (for vibration), or null. */
  padAt(index: number): PadLike | null {
    if (index < 0) return null;
    try {
      return this.read()[index] ?? null;
    } catch {
      return null;
    }
  }
}

/** The keyboard key a pad press stands for in the menus. */
export function menuKey(p: PadPress): string | null {
  switch (p) {
    case 'up':
      return 'ArrowUp';
    case 'down':
      return 'ArrowDown';
    case 'left':
      return 'ArrowLeft';
    case 'right':
      return 'ArrowRight';
    case 'confirm':
      return 'Enter';
    case 'back':
      return 'Escape';
    case 'pause':
      return 'Enter';
    default:
      return null;
  }
}

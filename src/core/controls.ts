/**
 * Who drives with what. Up to four people can share one keyboard, each on a different corner of it (and a game pad is better
 * still for three or four). Alone, a player can use every key of the first two sets, the mouse and any game pad.
 */

export type KeyScheme = 'wasd' | 'arrows' | 'ijkl' | 'numpad';
/** `keyboard` is for a player alone: every key of the first two sets and the mouse. */
export type Scheme = KeyScheme | 'keyboard' | 'pad1' | 'pad2' | 'pad3' | 'pad4';

export const SCHEMES: Scheme[] = ['keyboard', 'wasd', 'arrows', 'ijkl', 'numpad', 'pad1', 'pad2', 'pad3', 'pad4'];
/** What a player alone can choose, and what each of several players can. */
export const SOLO_SCHEMES: Scheme[] = ['keyboard', 'pad1', 'pad2', 'pad3', 'pad4'];
export const SHARED_SCHEMES: Scheme[] = ['wasd', 'arrows', 'ijkl', 'numpad', 'pad1', 'pad2', 'pad3', 'pad4'];

export const FLAG_GUIDE_KEY = 'KeyF';

export interface KeySet {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  fire: string[];
  prev: string[];
  next: string[];
  /** Turning the turret by hand in Manual mode. */
  turretL: string[];
  turretR: string[];
  /** A jump and a smoke screen (presses), and nitro (held). */
  jump: string[];
  nitro: string[];
  smoke: string[];
}

export const KEYSETS: Record<KeyScheme, KeySet> = {
  wasd: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], fire: ['Space'], prev: ['KeyQ'], next: ['KeyE'], turretL: ['KeyZ'], turretR: ['KeyC'], jump: ['KeyX'], nitro: ['ShiftLeft'], smoke: ['KeyV'] },
  arrows: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], fire: ['Enter', 'ShiftRight'], prev: ['Comma'], next: ['Period'], turretL: ['Semicolon'], turretR: ['Quote'], jump: ['Backslash'], nitro: ['Slash'], smoke: ['BracketRight'] },
  ijkl: { up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'], fire: ['KeyH'], prev: ['KeyU'], next: ['KeyO'], turretL: ['KeyY'], turretR: ['KeyN'], jump: ['KeyG'], nitro: ['KeyB'], smoke: ['KeyT'] },
  numpad: { up: ['Numpad8'], down: ['Numpad5'], left: ['Numpad4'], right: ['Numpad6'], fire: ['Numpad0'], prev: ['Numpad7'], next: ['Numpad9'], turretL: ['Numpad1'], turretR: ['Numpad3'], jump: ['Numpad2'], nitro: ['NumpadDecimal'], smoke: ['NumpadEnter'] },
};

/** A player alone has the keys of the first two sets together (and the right mouse button jumps). */
export const SOLO_KEYS: KeySet = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  fire: ['Space', 'Enter', 'ShiftRight'],
  prev: ['KeyQ', 'Comma'],
  next: ['KeyE', 'Period'],
  turretL: ['KeyZ', 'Semicolon'],
  turretR: ['KeyC', 'Quote'],
  jump: ['KeyX', 'Backslash'],
  nitro: ['ShiftLeft', 'Slash'],
  smoke: ['KeyV', 'BracketRight'],
};

/** What the input reports for a press of the right mouse button, among the key presses. */
export const MOUSE_JUMP = 'MouseRight';

export function isPadScheme(s: Scheme): s is 'pad1' | 'pad2' | 'pad3' | 'pad4' {
  return s.startsWith('pad');
}

/** The browser's number of the pad a pad scheme uses (pad1 is the first one plugged in). */
export function padIndex(s: Scheme): number {
  return isPadScheme(s) ? Number(s.slice(3)) - 1 : -1;
}

export function schemeLabel(s: Scheme): string {
  switch (s) {
    case 'keyboard':
      return 'Keyboard & mouse';
    case 'wasd':
      return 'Keys: WASD, fire SPACE';
    case 'arrows':
      return 'Keys: arrows, fire ENTER';
    case 'ijkl':
      return 'Keys: IJKL, fire H';
    case 'numpad':
      return 'Keys: numpad, fire 0';
    default:
      return `Game pad ${padIndex(s) + 1}`;
  }
}

/** The usual controls of player `i` (0 to 3) in a game with others. */
export const defaultScheme = (i: number): Scheme => (['keyboard', 'arrows', 'pad1', 'pad2'] as const)[i] ?? 'wasd';

/** A choice that makes sense for the number of people playing: alone, the keys of one corner become the whole keyboard. */
export function fitScheme(s: Scheme, solo: boolean): Scheme {
  if (solo) return isPadScheme(s) ? s : 'keyboard';
  return s === 'keyboard' ? 'wasd' : s;
}

/** The keys of a scheme, or null for a pad. */
export function keysOf(s: Scheme): KeySet | null {
  if (s === 'keyboard') return SOLO_KEYS;
  return isPadScheme(s) ? null : KEYSETS[s];
}

/** How a key code is written on the screen. */
export function keyName(code: string): string {
  const named: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'SPACE', Enter: 'ENTER', ShiftRight: 'R-SHIFT', ShiftLeft: 'L-SHIFT',
    Comma: ',', Period: '.', Semicolon: ';', Quote: `'`, Slash: '/', Backslash: '\\', BracketRight: ']', NumpadDecimal: 'NUM .', NumpadEnter: 'NUM ENTER',
  };
  if (named[code]) return named[code]!;
  const m = /^(Key|Digit|Numpad)(.+)$/.exec(code);
  if (m) return m[1] === 'Numpad' ? `NUM ${m[2]}` : m[2]!;
  return code.toUpperCase();
}

const both = (codes: string[]) => codes.map(keyName).join(' / ');

/** What each control does, as rows of (action, keys or buttons), for the setup and the pause menu. */
export function controlsHelp(s: Scheme): [string, string][] {
  if (isPadScheme(s)) {
    return [
      ['Drive', 'Left stick (the tank heads where you push), or the d-pad'],
      ['Fire', 'RT or A'],
      ['Weapons', 'LB / RB (or X / Y)'],
      ['Aim (Manual)', 'Right stick'],
      ['Jump', 'B'],
      ['Nitro (hold)', 'LT'],
      ['Smoke', 'R3 (click the right stick)'],
      ['Pause', 'START'],
    ];
  }
  if (s === 'keyboard') {
    return [
      ['Drive', 'W A S D or the arrows'],
      ['Fire', 'SPACE, ENTER or left click'],
      ['Weapons', 'Q / E, the mouse wheel, or 1 … 0'],
      ['Aim (Manual)', 'Mouse, or Z / C'],
      ['Jump', 'X, right click or \\'],
      ['Nitro (hold)', 'L-SHIFT or /'],
      ['Smoke', 'V or ]'],
      ['Pause', 'ESC or P  ·  M: sound'],
    ];
  }
  const k = KEYSETS[s];
  return [
    ['Drive', `${keyName(k.up[0]!)} ${keyName(k.left[0]!)} ${keyName(k.down[0]!)} ${keyName(k.right[0]!)}`],
    ['Fire', both(k.fire)],
    ['Weapons', `${keyName(k.prev[0]!)} / ${keyName(k.next[0]!)}`],
    ['Aim (Manual)', `${keyName(k.turretL[0]!)} / ${keyName(k.turretR[0]!)}`],
    ['Jump', both(k.jump)],
    ['Nitro (hold)', both(k.nitro)],
    ['Smoke', both(k.smoke)],
    ['Pause', 'ESC'],
  ];
}

/** The same, on one short line, for the reminder at the start of a battle. */
export function controlsHint(s: Scheme): string {
  return controlsHelp(s)
    .filter(([a]) => a !== 'Pause')
    .map(([a, k]) => `${a.toUpperCase()}: ${k.replace(' (the tank heads where you push)', '')}`)
    .join('   ·   ');
}

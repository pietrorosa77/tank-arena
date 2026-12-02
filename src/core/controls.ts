/**
 * Who drives with what. Up to four people can share one keyboard, each on a different corner of it (and a game pad is better
 * still for three or four). Alone, a player can use every key of the first two sets, the mouse and any game pad.
 */

export type KeyScheme = 'wasd' | 'arrows' | 'ijkl' | 'numpad';
export type Scheme = KeyScheme | 'pad1' | 'pad2' | 'pad3' | 'pad4';

export const SCHEMES: Scheme[] = ['wasd', 'arrows', 'ijkl', 'numpad', 'pad1', 'pad2', 'pad3', 'pad4'];

export interface KeySet {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  fire: string[];
  prev: string[];
  next: string[];
  /** Turning the turret by hand (it otherwise aims by itself, with the aim assist on). */
  turretL: string[];
  turretR: string[];
}

export const KEYSETS: Record<KeyScheme, KeySet> = {
  wasd: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], fire: ['Space'], prev: ['KeyQ'], next: ['KeyE'], turretL: ['KeyZ'], turretR: ['KeyC'] },
  arrows: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], fire: ['Enter', 'ShiftRight'], prev: ['Comma'], next: ['Period'], turretL: ['Semicolon'], turretR: ['Quote'] },
  ijkl: { up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'], fire: ['KeyH'], prev: ['KeyU'], next: ['KeyO'], turretL: ['KeyY'], turretR: ['KeyN'] },
  numpad: { up: ['Numpad8'], down: ['Numpad5'], left: ['Numpad4'], right: ['Numpad6'], fire: ['Numpad0'], prev: ['Numpad7'], next: ['Numpad9'], turretL: ['Numpad1'], turretR: ['Numpad3'] },
};

/** A player alone has the keys of the first two sets together. */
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
};

export function isPadScheme(s: Scheme): s is 'pad1' | 'pad2' | 'pad3' | 'pad4' {
  return s.startsWith('pad');
}

/** The browser's number of the pad a pad scheme uses (pad1 is the first one plugged in). */
export function padIndex(s: Scheme): number {
  return isPadScheme(s) ? Number(s.slice(3)) - 1 : -1;
}

export function schemeLabel(s: Scheme): string {
  switch (s) {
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
export const defaultScheme = (i: number): Scheme => (['wasd', 'arrows', 'pad1', 'pad2'] as const)[i] ?? 'wasd';

/** The keys of a scheme, or null for a pad. */
export function keysOf(s: Scheme): KeySet | null {
  return isPadScheme(s) ? null : KEYSETS[s];
}

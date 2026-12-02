import { DIFFICULTY_NAMES, TANK_ORDER, TEAM_COLORS, type Difficulty, type TankModelId } from '../game/data';

export interface SetupPrefs {
  count: number;
  arena: string;
  model: TankModelId;
  color: number;
  difficulty: Difficulty;
  lives: number;
  name: string;
}

export interface Settings {
  sound: boolean;
  music: boolean;
  /** Screen shake on explosions. */
  shake: boolean;
  /** Battles in the dark, by headlights and lamps. */
  night: boolean;
  /** Game pad vibration. */
  rumble: boolean;
  setup: SetupPrefs;
}

const KEY = 'tank-arena:settings';

export const defaultSettings = (): Settings => ({
  sound: true,
  music: true,
  shake: true,
  night: false,
  rumble: true,
  setup: { count: 4, arena: 'random', model: 'bulldog', color: 0, difficulty: 1, lives: 1, name: 'Player' },
});

/** Reads the settings, mending anything missing or out of range. */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings {
  const d = defaultSettings();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    const su = (s.setup ?? {}) as Partial<SetupPrefs>;
    return {
      sound: typeof s.sound === 'boolean' ? s.sound : d.sound,
      music: typeof s.music === 'boolean' ? s.music : d.music,
      shake: typeof s.shake === 'boolean' ? s.shake : d.shake,
      night: typeof s.night === 'boolean' ? s.night : d.night,
      rumble: typeof s.rumble === 'boolean' ? s.rumble : d.rumble,
      setup: {
        count: inRange(su.count, 2, 8) ? su.count! : d.setup.count,
        arena: typeof su.arena === 'string' ? su.arena : d.setup.arena,
        model: TANK_ORDER.includes(su.model as TankModelId) ? (su.model as TankModelId) : d.setup.model,
        color: inRange(su.color, 0, TEAM_COLORS.length - 1) ? su.color! : d.setup.color,
        difficulty: inRange(su.difficulty, 0, DIFFICULTY_NAMES.length - 1) ? (su.difficulty as Difficulty) : d.setup.difficulty,
        lives: inRange(su.lives, 1, 5) ? su.lives! : d.setup.lives,
        name: typeof su.name === 'string' && su.name.trim() ? su.name.slice(0, 12) : d.setup.name,
      },
    };
  } catch {
    return d;
  }
}

export function saveSettings(storage: Pick<Storage, 'setItem'> | null, s: Settings): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode or a full disk: the settings just won't stick.
  }
}

function inRange(v: unknown, lo: number, hi: number): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

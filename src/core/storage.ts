import { DIFFICULTY_NAMES, TANK_ORDER, TEAM_COLORS, type Difficulty, type TankModelId } from '../game/data';
import { defaultScheme, SCHEMES, type Scheme } from './controls';

export const MAX_PLAYERS = 4;

/** How a player's turret is aimed: by itself, locking on to the nearest enemy in sight, or only by hand. */
export type AimMode = 'auto' | 'manual';

/** What one person plays with. */
export interface PlayerPrefs {
  name: string;
  model: TankModelId;
  color: number;
  controls: Scheme;
  aim: AimMode;
}

export interface SetupPrefs {
  /** How many people play (1 to 4). */
  humans: number;
  /** How many tanks in all, the people's included. */
  count: number;
  arena: string;
  difficulty: Difficulty;
  /** How many times a tank must be destroyed to be beaten (2 to 5). */
  lives: number;
  /** Electric fences and flag shields around the bases. */
  defences: boolean;
  /** Always four, so that a second player keeps their choices while the game is played alone. */
  players: PlayerPrefs[];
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

const MODELS_BY_PLAYER: TankModelId[] = ['bulldog', 'viper', 'scorpion', 'rhino'];

export const defaultPlayer = (i: number): PlayerPrefs => ({ name: i === 0 ? 'Player' : `Player ${i + 1}`, model: MODELS_BY_PLAYER[i] ?? 'bulldog', color: i, controls: defaultScheme(i), aim: 'auto' });

export const defaultSettings = (): Settings => ({
  sound: true,
  music: true,
  shake: true,
  night: false,
  rumble: true,
  setup: { humans: 1, count: 4, arena: 'random', difficulty: 1, lives: 3, defences: true, players: [0, 1, 2, 3].map(defaultPlayer) },
});

/** Reads the settings, mending anything missing or out of range. Settings saved before there were several players are kept. */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings {
  const d = defaultSettings();
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Settings>;
    const su = (s.setup ?? {}) as Partial<SetupPrefs> & { name?: unknown; model?: unknown; color?: unknown };
    const saved = Array.isArray(su.players) ? (su.players as Partial<PlayerPrefs>[]) : [{ name: su.name, model: su.model, color: su.color } as Partial<PlayerPrefs>];
    // Before each player chose, one switch said whether the turrets aimed by themselves.
    const oldAim: AimMode = (s as { aimAssist?: unknown }).aimAssist === false ? 'manual' : 'auto';
    const players = [0, 1, 2, 3].map((i) => {
      const p = saved[i] ?? {};
      const dp = defaultPlayer(i);
      return {
        name: typeof p.name === 'string' && p.name.trim() ? p.name.slice(0, 12) : dp.name,
        model: TANK_ORDER.includes(p.model as TankModelId) ? (p.model as TankModelId) : dp.model,
        color: inRange(p.color, 0, TEAM_COLORS.length - 1) ? p.color! : dp.color,
        controls: SCHEMES.includes(p.controls as Scheme) ? (p.controls as Scheme) : dp.controls,
        aim: p.aim === 'auto' || p.aim === 'manual' ? p.aim : oldAim,
      };
    });
    const bool = (v: unknown, dv: boolean) => (typeof v === 'boolean' ? v : dv);
    return {
      sound: bool(s.sound, d.sound),
      music: bool(s.music, d.music),
      shake: bool(s.shake, d.shake),
      night: bool(s.night, d.night),
      rumble: bool(s.rumble, d.rumble),
      setup: {
        humans: inRange(su.humans, 1, MAX_PLAYERS) ? su.humans! : d.setup.humans,
        count: inRange(su.count, 2, 8) ? su.count! : d.setup.count,
        arena: typeof su.arena === 'string' ? su.arena : d.setup.arena,
        difficulty: inRange(su.difficulty, 0, DIFFICULTY_NAMES.length - 1) ? (su.difficulty as Difficulty) : d.setup.difficulty,
        lives: inRange(su.lives, 2, 5) ? su.lives! : d.setup.lives,
        defences: typeof su.defences === 'boolean' ? su.defences : d.setup.defences,
        players,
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

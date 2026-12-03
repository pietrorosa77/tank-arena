import type { Sfx } from '../core/audio';
import type { Scheme } from '../core/controls';
import type { AimMode } from '../core/storage';

/** What one player drives with, and how their turret is aimed. */
export interface PlayerInput {
  controls: Scheme;
  aim: AimMode;
}
import type { Settings } from '../core/storage';
import type { MatchSetup } from '../game/match';

export interface Screen {
  el: HTMLElement;
  /** Escape or Backspace on this screen. */
  back?(): void;
  dispose?(): void;
}

/** Everything a screen may ask of the application. */
export interface AppApi {
  sfx(kind: Sfx): void;
  settings(): Settings;
  setSettings(patch: Partial<Settings>): void;
  openTitle(): void;
  /** The battle setup, with that many people chosen to play (1 to 4) when given. */
  openSetup(humans?: number): void;
  openHelp(): void;
  openFlagGuide(): void;
  openSettings(): void;
  openCredits(): void;
  /** Closes the top overlay and goes back to the screen under it. */
  closeOverlay(): void;
  /** Starts a battle; `inputs` says what each player drives with and how they aim (the last ones used when not given). */
  startMatch(setup: MatchSetup, inputs?: PlayerInput[]): void;
  /** What each player of the battle drives with, as rows of (action, keys or buttons). */
  controlsOfPlayers(): { name: string; color: string; rows: [string, string][] }[];
  /** How each player of the battle aims, in player order. */
  aimModes(): AimMode[];
  /** Switches how a player of the battle aims (and remembers it for the next setup). */
  setAimMode(player: number, aim: AimMode): void;
  /** The setup of the last match played, if any. */
  lastSetup(): MatchSetup | null;
  resume(): void;
  restart(): void;
  quitToMenu(): void;
  /** True when the game is being played with fingers. */
  touchDevice(): boolean;
}

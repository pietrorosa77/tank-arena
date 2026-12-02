import type { Sfx } from '../core/audio';
import type { Scheme } from '../core/controls';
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
  openSettings(): void;
  /** Closes the overlay on top (help, settings) and goes back to the screen under it. */
  closeOverlay(): void;
  /** Starts a battle; `controls` says what each player drives with (the last ones used when not given). */
  startMatch(setup: MatchSetup, controls?: Scheme[]): void;
  /** The setup of the last match played, if any. */
  lastSetup(): MatchSetup | null;
  resume(): void;
  restart(): void;
  quitToMenu(): void;
  /** True when the game is being played with fingers. */
  touchDevice(): boolean;
}

/**
 * Vibration for game pads, through the browser's Gamepad API (Chrome and Edge have it; elsewhere nothing happens). How hard
 * something hit the player (a shell, a blast nearby, a ram) is a number, and the same number makes the pad rumble.
 */

/** What a browser game pad offers for vibration, as far as this needs: tests make one up. */
export interface RumblePad {
  readonly vibrationActuator?: {
    playEffect(type: 'dual-rumble', params: { startDelay: number; duration: number; weakMagnitude: number; strongMagnitude: number }): Promise<unknown> | unknown;
  } | null;
}

export interface Pulse {
  /** The heavy motor, from 0 to 1. */
  strong: number;
  /** The light motor, from 0 to 1. */
  weak: number;
  /** How long it lasts, in milliseconds. */
  ms: number;
}

/** An impact smaller than this is not felt in the hands (a minigun bullet, a flame licking the hull). */
const MIN_IMPACT = 1;
/** The impact of a big blast or of being destroyed: the hardest the pad is asked to rumble. */
const MAX_IMPACT = 12;

/** How an impact of this size feels: a knock is short and light, a big blast long and heavy. Null when it is too small to feel. */
export function pulseFor(impact: number): Pulse | null {
  if (!(impact >= MIN_IMPACT)) return null;
  const t = Math.min(1, impact / MAX_IMPACT);
  return { strong: 0.25 + 0.75 * t, weak: 0.15 + 0.5 * t, ms: Math.round(70 + 330 * t) };
}

/** Makes a pad rumble. Without a pad, or with one that cannot vibrate, nothing happens and nothing breaks. */
export class Haptics {
  private until = 0;
  private strength = 0;

  constructor(
    private pad: () => RumblePad | null,
    private enabled: () => boolean,
    private now: () => number,
  ) {}

  impact(amount: number): void {
    const pulse = pulseFor(amount);
    if (pulse) this.pulse(pulse);
  }

  pulse(pulse: Pulse): void {
    if (!this.enabled()) return;
    const actuator = this.pad()?.vibrationActuator;
    if (!actuator) return;
    const now = this.now();
    const strength = pulse.strong + pulse.weak;
    // A new effect replaces the one that is playing, so a light knock must not cut a heavy blow short.
    if (now < this.until && strength <= this.strength) return;
    this.until = now + pulse.ms;
    this.strength = strength;
    try {
      const result = actuator.playEffect('dual-rumble', { startDelay: 0, duration: pulse.ms, weakMagnitude: pulse.weak, strongMagnitude: pulse.strong });
      void Promise.resolve(result).catch(() => undefined);
    } catch {
      // A pad that cannot rumble, or has just been unplugged, is no reason to stop the game.
    }
  }
}

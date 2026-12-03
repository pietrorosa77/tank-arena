/**
 * Twin-stick touch controls: the left half of the screen drives (the tank heads where the thumb points), the right half aims
 * the turret and fires while the thumb is pushed out. A tap on the weapon button cycles weapons, a tap on JUMP jumps, a tap on SMOKE
 * puts up a smoke screen, and NITRO burns nitro while it is held.
 */
export interface Stick {
  id: number;
  /** Where the thumb went down, and where it is now (CSS px). */
  ox: number;
  oy: number;
  x: number;
  y: number;
}

export const STICK_RADIUS = 60;

export interface TouchButton {
  x: number;
  y: number;
  r: number;
}

export class TouchControls {
  move: Stick | null = null;
  aim: Stick | null = null;
  /** Set once a finger has touched the screen: the HUD then shows the touch controls. */
  active = false;
  private weaponTaps = 0;
  private pauseTaps = 0;
  private jumpTaps = 0;
  private smokeTaps = 0;
  /** The finger holding the nitro button, or -1. */
  private nitroId = -1;
  enabled = false;

  constructor(private el: HTMLElement) {
    const opts = { passive: false } as const;
    el.addEventListener('touchstart', (e) => this.start(e), opts);
    el.addEventListener('touchmove', (e) => this.moveTouch(e), opts);
    el.addEventListener('touchend', (e) => this.end(e), opts);
    el.addEventListener('touchcancel', (e) => this.end(e), opts);
  }

  /** The weapon button, in CSS px (bottom right, above the aiming stick's area). */
  weaponButton(w: number, h: number): TouchButton {
    return { x: w - 46, y: h * 0.52, r: 30 };
  }

  /** The jump button, above the weapon button, and the nitro button, to the left of it (clear of the minimap below). */
  jumpButton(w: number, h: number): TouchButton {
    return { x: w - 46, y: h * 0.52 - 70, r: 28 };
  }

  nitroButton(w: number, h: number): TouchButton {
    return { x: w - 116, y: h * 0.52, r: 28 };
  }

  /** The smoke button, above the nitro button and beside the jump button. */
  smokeButton(w: number, h: number): TouchButton {
    return { x: w - 116, y: h * 0.52 - 70, r: 28 };
  }

  pauseButton(w: number): TouchButton {
    return { x: w / 2, y: 30, r: 22 };
  }

  /** Whether the nitro button is being held. */
  get nitroHeld(): boolean {
    return this.nitroId >= 0;
  }

  private start(e: TouchEvent): void {
    if (!this.enabled) return;
    e.preventDefault();
    this.active = true;
    const rect = this.el.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      const x = t.clientX - rect.left;
      const y = t.clientY - rect.top;
      const on = (b: TouchButton) => Math.hypot(x - b.x, y - b.y) < b.r + 10;
      if (on(this.weaponButton(rect.width, rect.height))) {
        this.weaponTaps++;
        continue;
      }
      if (on(this.jumpButton(rect.width, rect.height))) {
        this.jumpTaps++;
        continue;
      }
      if (on(this.smokeButton(rect.width, rect.height))) {
        this.smokeTaps++;
        continue;
      }
      if (on(this.nitroButton(rect.width, rect.height))) {
        this.nitroId = t.identifier;
        continue;
      }
      if (on(this.pauseButton(rect.width))) {
        this.pauseTaps++;
        continue;
      }
      const stick: Stick = { id: t.identifier, ox: x, oy: y, x, y };
      if (x < rect.width / 2) {
        if (!this.move) this.move = stick;
      } else if (!this.aim) this.aim = stick;
    }
  }

  private moveTouch(e: TouchEvent): void {
    if (!this.enabled) return;
    e.preventDefault();
    const rect = this.el.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      const s = this.move?.id === t.identifier ? this.move : this.aim?.id === t.identifier ? this.aim : null;
      if (!s) continue;
      s.x = t.clientX - rect.left;
      s.y = t.clientY - rect.top;
      // The base follows a thumb that strays too far.
      const dx = s.x - s.ox;
      const dy = s.y - s.oy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_RADIUS * 1.4) {
        s.ox = s.x - (dx / d) * STICK_RADIUS * 1.4;
        s.oy = s.y - (dy / d) * STICK_RADIUS * 1.4;
      }
    }
  }

  private end(e: TouchEvent): void {
    for (const t of Array.from(e.changedTouches)) {
      if (this.move?.id === t.identifier) this.move = null;
      if (this.aim?.id === t.identifier) this.aim = null;
      if (this.nitroId === t.identifier) this.nitroId = -1;
    }
  }

  /** Direction (rad) and strength (0 to 1) of a stick, or null when it is not held. */
  static read(s: Stick | null): { angle: number; amount: number } | null {
    if (!s) return null;
    const dx = s.x - s.ox;
    const dy = s.y - s.oy;
    const d = Math.hypot(dx, dy);
    if (d < 8) return { angle: 0, amount: 0 };
    return { angle: Math.atan2(dy, dx), amount: Math.min(1, d / STICK_RADIUS) };
  }

  takeWeaponTaps(): number {
    const n = this.weaponTaps;
    this.weaponTaps = 0;
    return n;
  }

  takePauseTaps(): number {
    const n = this.pauseTaps;
    this.pauseTaps = 0;
    return n;
  }

  takeJumpTaps(): number {
    const n = this.jumpTaps;
    this.jumpTaps = 0;
    return n;
  }

  takeSmokeTaps(): number {
    const n = this.smokeTaps;
    this.smokeTaps = 0;
    return n;
  }

  reset(): void {
    this.move = null;
    this.aim = null;
    this.weaponTaps = 0;
    this.pauseTaps = 0;
    this.jumpTaps = 0;
    this.smokeTaps = 0;
    this.nitroId = -1;
  }
}

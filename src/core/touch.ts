/**
 * Twin-stick touch controls: the left half of the screen drives (the tank heads where the thumb points), the right half aims
 * the turret and fires while the thumb is pushed out. A tap on the weapon button cycles weapons.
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

export class TouchControls {
  move: Stick | null = null;
  aim: Stick | null = null;
  /** Set once a finger has touched the screen: the HUD then shows the touch controls. */
  active = false;
  private weaponTaps = 0;
  private pauseTaps = 0;
  enabled = false;

  constructor(private el: HTMLElement) {
    const opts = { passive: false } as const;
    el.addEventListener('touchstart', (e) => this.start(e), opts);
    el.addEventListener('touchmove', (e) => this.moveTouch(e), opts);
    el.addEventListener('touchend', (e) => this.end(e), opts);
    el.addEventListener('touchcancel', (e) => this.end(e), opts);
  }

  /** The weapon button, in CSS px (bottom right, above the aiming stick's area). */
  weaponButton(w: number, h: number): { x: number; y: number; r: number } {
    return { x: w - 46, y: h * 0.52, r: 30 };
  }

  pauseButton(w: number): { x: number; y: number; r: number } {
    return { x: w / 2, y: 30, r: 22 };
  }

  private start(e: TouchEvent): void {
    if (!this.enabled) return;
    e.preventDefault();
    this.active = true;
    const rect = this.el.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      const x = t.clientX - rect.left;
      const y = t.clientY - rect.top;
      const wb = this.weaponButton(rect.width, rect.height);
      if (Math.hypot(x - wb.x, y - wb.y) < wb.r + 10) {
        this.weaponTaps++;
        continue;
      }
      const pb = this.pauseButton(rect.width);
      if (Math.hypot(x - pb.x, y - pb.y) < pb.r + 10) {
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

  reset(): void {
    this.move = null;
    this.aim = null;
    this.weaponTaps = 0;
    this.pauseTaps = 0;
  }
}

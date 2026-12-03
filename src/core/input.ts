/** Keyboard, mouse and wheel, as the game reads them each frame. */
import { MOUSE_JUMP } from './controls';

export class Input {
  private down = new Set<string>();
  private presses: string[] = [];
  /** Mouse position in CSS pixels, relative to the canvas. */
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  /** Last mouse aim input (performance.now()), for switching between manual aiming devices. */
  mouseMovedAt = -1e9;
  private wheel = 0;
  /** Called for every key press, before the game sees it (menus use it). Return true to swallow the key. */
  onKey: ((e: KeyboardEvent) => boolean) | null = null;

  constructor(canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (PREVENT.has(e.code)) e.preventDefault();
      if (this.onKey?.(e)) return;
      if (!e.repeat) this.presses.push(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = false;
    });
    canvas.addEventListener('mousemove', (e) => {
      this.mouseX = e.offsetX;
      this.mouseY = e.offsetY;
      this.mouseMovedAt = performance.now();
    });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouseDown = true;
      // The right button is a jump: reported with the key presses.
      else if (e.button === 2) this.presses.push(MOUSE_JUMP);
      this.mouseMovedAt = performance.now();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.wheel += Math.sign(e.deltaY);
      },
      { passive: false },
    );
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.down.has(c));
  }

  /** The keys pressed since the last call. */
  takePresses(): string[] {
    return this.presses.splice(0, this.presses.length);
  }

  takeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  /** Forget everything held, e.g. when a menu opens over the game. */
  reset(): void {
    this.down.clear();
    this.presses.length = 0;
    this.mouseDown = false;
    this.wheel = 0;
  }
}

const PREVENT = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);

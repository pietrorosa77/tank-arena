import { AudioEngine, type Sfx } from '../core/audio';
import { menuKey, PadInput, type PadLike, type PadPress } from '../core/gamepad';
import { Haptics, type RumblePad } from '../core/haptics';
import { Input } from '../core/input';
import { loadSettings, saveSettings, type Settings } from '../core/storage';
import { TouchControls } from '../core/touch';
import { WEAPON_ORDER } from '../game/data';
import { Match, STEP, type MatchSetup } from '../game/match';
import { steerTo } from '../game/tank';
import { MatchView, type AimInfo } from '../render/view';
import { clear } from './dom';
import { helpScreen } from './help';
import { focusFirst, navigate } from './nav';
import { pauseScreen } from './pause';
import { resultsScreen } from './results';
import { settingsScreen } from './settings';
import { setupScreen } from './setup';
import { titleScreen } from './title';
import type { AppApi, Screen } from './types';

type Mode = 'menu' | 'play' | 'paused' | 'results';

const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];

/** The application: the loop, the screens, the match being played (or the one running behind the menus). */
export class App implements AppApi {
  private ctx: CanvasRenderingContext2D;
  private input: Input;
  private touch: TouchControls;
  private audio = new AudioEngine();
  private cfg: Settings;
  /** Sound and music forced off for this visit (`?mute` in the address), whatever the settings say. */
  private muted: boolean;
  private mode: Mode = 'menu';
  private match: Match | null = null;
  private view: MatchView | null = null;
  private screen: Screen | null = null;
  private overlays: Screen[] = [];
  private last = 0;
  private acc = 0;
  private overT = 0;
  private attractT = 0;
  private setup: MatchSetup | null = null;
  private dpr = 1;
  private keyTurretAt = -1e9;
  /** When the right stick of a pad last aimed the turret (ms). */
  private padAimAt = -1e9;
  private padAimDist = 320;
  private isTouch: boolean;
  private pad: PadInput;
  private haptics: Haptics;
  /** Night forced on for this visit (`?night` in the address), whatever the settings say. */
  private nightParam: boolean;

  constructor(
    private canvas: HTMLCanvasElement,
    private ui: HTMLElement,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.cfg = loadSettings(safeStorage());
    const params = new URLSearchParams(location.search);
    this.muted = params.has('mute');
    this.nightParam = params.has('night');
    this.applyAudio();
    this.input = new Input(canvas);
    this.touch = new TouchControls(canvas);
    const browserPads = (): readonly (PadLike | null)[] => (typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []);
    this.pad = new PadInput(browserPads);
    this.haptics = new Haptics(
      () => this.pad.activePad() as RumblePad | null,
      () => this.cfg.rumble,
      () => performance.now(),
    );
    window.addEventListener('gamepadconnected', () => {
      this.isTouch = false;
      this.view?.say('Game pad connected', '#c8cede');
    });
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    this.input.onKey = (e) => this.onKey(e);
    const unlock = () => {
      this.audio.unlock();
      this.audio.playMusic(this.mode === 'play' ? 'battle' : 'menu');
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    window.addEventListener('touchstart', () => {
      this.isTouch = true;
      unlock();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  start(): void {
    this.startAttract();
    this.openTitle();
    requestAnimationFrame((t) => this.frame(t));
  }

  // -------------------------------------------------------------------------------------------------------------------
  // AppApi

  sfx(kind: Sfx): void {
    this.audio.play(kind);
  }

  settings(): Settings {
    return this.cfg;
  }

  setSettings(patch: Partial<Settings>): void {
    this.cfg = { ...this.cfg, ...patch };
    saveSettings(safeStorage(), this.cfg);
    this.applyAudio();
  }

  touchDevice(): boolean {
    return this.isTouch;
  }

  lastSetup(): MatchSetup | null {
    return this.setup;
  }

  openTitle(): void {
    if (this.mode !== 'menu') this.startAttract();
    this.mode = 'menu';
    this.audio.playMusic('menu');
    this.show(titleScreen(this));
  }

  openSetup(): void {
    if (this.mode !== 'menu') this.startAttract();
    this.mode = 'menu';
    this.audio.playMusic('menu');
    this.show(setupScreen(this));
  }

  openHelp(): void {
    this.pushOverlay(helpScreen(this));
  }

  openSettings(): void {
    this.pushOverlay(settingsScreen(this));
  }

  closeOverlay(): void {
    const top = this.overlays.pop();
    if (top) {
      top.dispose?.();
      top.el.remove();
    }
    const now = this.overlays[this.overlays.length - 1] ?? this.screen;
    if (now) {
      now.el.hidden = false;
      focusFirst(now.el);
    }
    this.audio.play('back');
  }

  startMatch(setup: MatchSetup): void {
    this.setup = setup;
    this.match = new Match(setup);
    this.view = new MatchView(this.match, this.audio);
    this.prepareView(this.view, true);
    this.view.say('Destroy the enemy tanks or steal their flags!', '#ffd23f');
    this.mode = 'play';
    this.overT = 0;
    this.acc = 0;
    this.input.reset();
    this.touch.reset();
    this.audio.playMusic('battle');
    this.audio.play('select');
    this.show(null);
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.mode = 'play';
    this.input.reset();
    this.show(null);
  }

  restart(): void {
    if (this.setup) this.startMatch({ ...this.setup });
  }

  quitToMenu(): void {
    this.openTitle();
  }

  // -------------------------------------------------------------------------------------------------------------------

  private applyAudio(): void {
    this.audio.setSound(this.cfg.sound && !this.muted);
    this.audio.setMusic(this.cfg.music && !this.muted);
    if (this.view) this.prepareView(this.view, this.mode !== 'menu');
  }

  /** Night, shake and rumble as the settings say. */
  private prepareView(v: MatchView, played: boolean): void {
    v.shakeOn = played && this.cfg.shake;
    v.night = this.cfg.night || this.nightParam;
    v.onImpact = played ? (amount) => this.haptics.impact(amount) : null;
  }

  private show(screen: Screen | null): void {
    for (const o of this.overlays) {
      o.dispose?.();
      o.el.remove();
    }
    this.overlays = [];
    this.screen?.dispose?.();
    clear(this.ui);
    this.screen = screen;
    this.ui.classList.toggle('active', !!screen);
    if (screen) {
      this.ui.append(screen.el);
      focusFirst(screen.el);
    }
  }

  private pushOverlay(s: Screen): void {
    const under = this.overlays[this.overlays.length - 1] ?? this.screen;
    if (under) under.el.hidden = true;
    this.overlays.push(s);
    this.ui.append(s.el);
    this.ui.classList.add('active');
    focusFirst(s.el);
    this.audio.play('select');
  }

  private topScreen(): Screen | null {
    return this.overlays[this.overlays.length - 1] ?? this.screen;
  }

  private onKey(e: KeyboardEvent): boolean {
    if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) {
      const on = !(this.cfg.sound || this.cfg.music);
      this.setSettings({ sound: on, music: on });
      this.view?.say(on ? 'Sound on' : 'Sound off', '#c8cede');
      return true;
    }
    const top = this.topScreen();
    if (top) return this.menuKey(top, e.code, false);
    if (this.mode === 'play' && (e.code === 'Escape' || e.code === 'KeyP')) {
      this.pause();
      return true;
    }
    return false;
  }

  /** A key (or a pad button standing for one) on a menu screen. Returns true when it was used. */
  private menuKey(top: Screen, code: string, fromPad: boolean): boolean {
    if (code === 'Escape' || code === 'Backspace') {
      top.back?.();
      return true;
    }
    // While a button has the focus the browser presses it on Enter by itself; Space is held back from the page, and a pad
    // button is not a key at all, so press it here.
    const focused = document.activeElement;
    if ((code === 'Enter' || code === 'Space') && focused instanceof HTMLButtonElement && top.el.contains(focused)) {
      if (code === 'Space' || fromPad) focused.click();
      return true;
    }
    const r = navigate(top.el, code);
    if (r === 'moved' || r === 'changed') this.audio.play('move');
    return r !== null;
  }

  /** The presses of the game pad: the menus, or pause and weapons in battle. */
  private padPresses(presses: PadPress[]): void {
    for (const p of presses) {
      this.audio.unlock();
      const top = this.topScreen();
      if (top) {
        if (p === 'pause' && this.mode === 'paused' && top === this.screen) {
          this.resume();
          continue;
        }
        const code = menuKey(p);
        if (code) this.menuKey(top, code, true);
        continue;
      }
      if (this.mode !== 'play') continue;
      const t = this.match?.tanks[this.match.human];
      if (p === 'pause') this.pause();
      else if (t && p === 'prevWeapon') t.control.weaponDelta -= 1;
      else if (t && p === 'nextWeapon') t.control.weaponDelta += 1;
    }
  }

  private pause(): void {
    if (this.mode !== 'play' || this.match?.over) return;
    this.mode = 'paused';
    this.input.reset();
    this.touch.reset();
    this.show(pauseScreen(this));
    this.audio.play('back');
  }

  private startAttract(): void {
    this.match = new Match({ seed: (Math.random() * 2 ** 31) >>> 0, arena: 'random', count: 6, player: null, difficulty: 1, lives: 1 });
    this.view = new MatchView(this.match, this.audio);
    this.prepareView(this.view, false);
    this.attractT = 0;
  }

  private resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;

    const m = this.match;
    const v = this.view;
    this.padPresses(this.pad.poll(now));
    const playing = this.mode === 'play' && !this.topScreen();
    this.touch.enabled = playing;
    if (m && v) {
      const running = this.mode === 'menu' || this.mode === 'results' || playing;
      let look: { x: number; y: number } | null = null;
      if (playing) look = this.feedControls(m, v, w, h);
      else this.input.takePresses();
      if (running) {
        this.acc += dt;
        let steps = 0;
        while (this.acc >= STEP && steps < 8) {
          m.step(STEP);
          this.acc -= STEP;
          steps++;
        }
        if (steps === 8) this.acc = 0;
        v.update(dt, look);
      }
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const aim: AimInfo = { mouse: playing && this.mouseAiming() ? { x: this.input.mouseX, y: this.input.mouseY } : null, touch: playing ? this.touch : null };
      v.render(this.ctx, w, h, aim, this.mode === 'play' || this.mode === 'paused');

      if (this.mode === 'play' && m.over) {
        this.overT += dt;
        if (this.overT > 2.2) this.showResults(m);
      }
      if (this.mode === 'menu' && m.over) {
        this.attractT += dt;
        if (this.attractT > 3) this.startAttract();
      }
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  private showResults(m: Match): void {
    this.mode = 'results';
    const won = m.winner === m.human;
    this.audio.play(won ? 'win' : 'lose');
    this.audio.playMusic('menu');
    this.show(resultsScreen(this, m));
  }

  private mouseAiming(): boolean {
    return !this.isTouch && this.input.mouseMovedAt > this.keyTurretAt && this.input.mouseMovedAt > this.padAimAt;
  }

  /** Reads the keys, mouse, touch and game pad into the human tank's controls. Returns the camera's look-ahead. */
  private feedControls(m: Match, v: MatchView, w: number, h: number): { x: number; y: number } | null {
    const t = m.tanks[m.human];
    const presses = this.input.takePresses();
    const wheel = this.input.takeWheel();
    if (this.touch.takePauseTaps()) {
      this.pause();
      return null;
    }
    if (!t) return null;
    const c = t.control;
    const k = this.input;
    const pad = this.pad.state;
    c.throttle = clampUnit((k.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (k.isDown('KeyS', 'ArrowDown') ? 1 : 0) + (pad?.throttle ?? 0));
    c.turn = clampUnit((k.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (k.isDown('KeyA', 'ArrowLeft') ? 1 : 0) + (pad?.turn ?? 0));
    c.fire = k.mouseDown || k.isDown('Space', 'KeyK') || !!pad?.fire;

    for (const p of presses) {
      if (p === 'KeyQ') c.weaponDelta -= 1;
      else if (p === 'KeyE') c.weaponDelta += 1;
      else {
        const i = DIGITS.indexOf(p);
        if (i >= 0) c.selectWeapon = WEAPON_ORDER[i]!;
      }
    }
    if (wheel) c.weaponDelta += wheel;
    const taps = this.touch.takeWeaponTaps();
    if (taps) c.weaponDelta += taps;

    const turretKeys = (k.isDown('KeyL', 'Period') ? 1 : 0) - (k.isDown('KeyJ', 'Comma') ? 1 : 0);
    if (turretKeys !== 0) this.keyTurretAt = performance.now();

    let look: { x: number; y: number } | null = null;
    const moveStick = TouchControls.read(this.touch.move);
    if (moveStick && moveStick.amount > 0.15) steerTo(t, moveStick.angle, moveStick.amount, true);
    else if (pad && pad.move.amount > 0) steerTo(t, pad.move.angle, pad.move.amount, true);
    const aimStick = TouchControls.read(this.touch.aim);
    if (pad && pad.aim.amount > 0) {
      this.padAimAt = performance.now();
      this.padAimDist = 120 + pad.aim.amount * 350;
    }
    if (aimStick && aimStick.amount > 0.15) {
      c.aim = aimStick.angle;
      c.aimDist = 120 + aimStick.amount * 330;
      c.fire = aimStick.amount > 0.6;
      look = { x: Math.cos(aimStick.angle) * 200, y: Math.sin(aimStick.angle) * 200 };
    } else if (pad && pad.aim.amount > 0) {
      c.aim = pad.aim.angle;
      c.aimDist = this.padAimDist;
      look = { x: Math.cos(pad.aim.angle) * 120 * (1 + pad.aim.amount), y: Math.sin(pad.aim.angle) * 120 * (1 + pad.aim.amount) };
    } else if (this.mouseAiming()) {
      const p = v.screenToWorld(k.mouseX, k.mouseY);
      c.aim = Math.atan2(p.y - t.y, p.x - t.x);
      c.aimDist = Math.hypot(p.x - t.x, p.y - t.y);
      look = { x: k.mouseX - w / 2, y: k.mouseY - h / 2 };
    } else {
      // The keys turn the turret; with the pad's right stick let go, it stays where it was pointed.
      c.aim = null;
      c.turretTurn = turretKeys;
      c.aimDist = this.padAimAt > this.keyTurretAt ? this.padAimDist : 320;
    }
    return look;
  }
}

const clampUnit = (v: number): number => Math.max(-1, Math.min(1, v));

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

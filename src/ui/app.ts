import { AudioEngine, type Sfx } from '../core/audio';
import { controlsHelp, controlsHint, fitScheme, FLAG_GUIDE_KEY, isPadScheme, keysOf, MOUSE_JUMP, padIndex, SOLO_KEYS, type KeySet } from '../core/controls';
import { menuKey, PadInput, type PadEvent, type PadLike, type PadState } from '../core/gamepad';
import { Haptics, type RumblePad } from '../core/haptics';
import { Input } from '../core/input';
import { loadSettings, saveSettings, type AimMode, type Settings } from '../core/storage';
import { TouchControls } from '../core/touch';
import { WEAPON_ORDER } from '../game/data';
import { Match, STEP, type MatchSetup } from '../game/match';
import { assistAim } from '../game/aim';
import { steerTo, type Tank } from '../game/tank';
import { MatchView, VIEW_ZOOM, type AimInfo } from '../render/view';
import { creditsScreen } from './credits';
import { clear } from './dom';
import { flagGuideScreen, helpScreen } from './help';
import { focusFirst, navigate } from './nav';
import { pauseScreen } from './pause';
import { resultsScreen } from './results';
import { settingsScreen } from './settings';
import { setupScreen } from './setup';
import { titleScreen } from './title';
import type { AppApi, PlayerInput, Screen } from './types';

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
  /** How far each player's pad last pushed the right stick, as a mortar range. */
  private padAimDist: number[] = [320, 320, 320, 320];
  /** What each player drives with (alone, a player has everything) and how they aim. */
  private inputs: PlayerInput[] = [{ controls: 'wasd', aim: 'auto' }];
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
      (index) => this.pad.padAt(index) as RumblePad | null,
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

  openSetup(humans?: number): void {
    if (this.mode !== 'menu') this.startAttract();
    this.mode = 'menu';
    this.audio.playMusic('menu');
    this.show(setupScreen(this, humans));
  }

  openHelp(): void {
    this.pushOverlay(helpScreen(this));
  }

  openFlagGuide(): void {
    const m = this.match;
    if (!m || m.over || (this.mode !== 'play' && this.mode !== 'paused') || this.topScreen() !== this.screen) return;
    const resumeOnClose = this.mode === 'play';
    if (resumeOnClose) this.pause();
    this.pushOverlay(flagGuideScreen(m.defences.length > 0, () => {
      this.closeOverlay();
      if (resumeOnClose) this.resume();
    }));
  }

  openSettings(): void {
    this.pushOverlay(settingsScreen(this));
  }

  openCredits(): void {
    this.pushOverlay(creditsScreen(this));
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

  startMatch(setup: MatchSetup, inputs?: PlayerInput[]): void {
    this.setup = setup;
    if (inputs) this.inputs = inputs;
    // A quick rematch from the title screen: the aim each player chose last.
    else this.inputs = setup.players.map((_, i) => this.inputs[i] ?? { controls: this.cfg.setup.players[i]!.controls, aim: this.cfg.setup.players[i]!.aim });
    this.match = new Match(setup);
    this.view = new MatchView(this.match, this.audio);
    this.prepareView(this.view, true);
    this.view.say(this.match.raidKey ? 'A raid key is hidden in one of the crates. Find it, or take it from whoever does.'
      : setup.players.length > 1 && setup.count === setup.players.length ? 'Destroy each other or steal the flags!' : 'Destroy the enemy tanks or steal their flags!', '#ffd23f');
    // Only a mouse moved during the battle aims: the clicks that started it do not count.
    this.input.mouseMovedAt = -1e9;
    this.mode = 'play';
    this.overT = 0;
    this.acc = 0;
    this.input.reset();
    this.touch.reset();
    this.audio.playMusic('battle');
    this.audio.play('select');
    this.show(null);
  }

  controlsOfPlayers(): { name: string; color: string; rows: [string, string][] }[] {
    const m = this.match;
    if (!m) return [];
    const solo = m.humans.length === 1;
    return m.humans.map((id, i) => {
      const t = m.tanks[id]!;
      return { name: t.name, color: t.color, rows: controlsHelp(fitScheme(this.inputs[i]?.controls ?? 'keyboard', solo)) };
    });
  }

  aimModes(): AimMode[] {
    return (this.match?.humans ?? []).map((_, i) => this.inputs[i]?.aim ?? 'auto');
  }

  setAimMode(player: number, aim: AimMode): void {
    const input = this.inputs[player];
    if (input) input.aim = aim;
    const players = this.cfg.setup.players.map((p, i) => (i === player ? { ...p, aim } : p));
    this.setSettings({ setup: { ...this.cfg.setup, players } });
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.mode = 'play';
    this.input.reset();
    this.input.mouseMovedAt = -1e9;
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
    v.zoomFactor = VIEW_ZOOM[this.cfg.view];
    v.onImpact = played ? (tank, amount) => this.haptics.impact(this.padOf(tank), amount) : null;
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
    if (e.code === FLAG_GUIDE_KEY && !e.altKey && !e.ctrlKey && !e.metaKey && (this.mode === 'play' || this.mode === 'paused')) {
      if (!e.repeat) this.openFlagGuide();
      return true;
    }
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
    // Enter activates a focused button or link natively. Space is held back from the page, and pad input has no native click.
    const focused = document.activeElement;
    if ((code === 'Enter' || code === 'NumpadEnter' || code === 'Space') &&
        (focused instanceof HTMLButtonElement || focused instanceof HTMLAnchorElement) && top.el.contains(focused)) {
      if (code === 'Space' || fromPad) focused.click();
      return true;
    }
    const r = navigate(top.el, code);
    if (r === 'moved' || r === 'changed') this.audio.play('move');
    return r !== null;
  }

  /** The presses of the game pads: the menus, or pause and weapons in battle (for the player the pad belongs to). */
  private padPresses(events: PadEvent[]): void {
    for (const { press, pad } of events) {
      this.audio.unlock();
      const top = this.topScreen();
      if (top) {
        if (press === 'pause' && this.mode === 'paused' && top === this.screen) {
          this.resume();
          continue;
        }
        const code = menuKey(press);
        if (code) this.menuKey(top, code, true);
        continue;
      }
      if (this.mode !== 'play' || !this.match) continue;
      if (press === 'pause') {
        this.pause();
        continue;
      }
      const t = this.playerOfPad(pad);
      if (t && press === 'prevWeapon') t.control.weaponDelta -= 1;
      else if (t && press === 'nextWeapon') t.control.weaponDelta += 1;
      else if (t && press === 'jump') t.control.jump = true;
      else if (t && press === 'smoke') t.control.smoke = true;
    }
  }

  /** The tank a pad drives: alone, any pad drives it; with others, the pad a player chose. */
  private playerOfPad(pad: number): Tank | null {
    const m = this.match!;
    if (m.humans.length === 1) return m.tanks[m.humans[0]!]!;
    const i = this.inputs.findIndex((p, k) => k < m.humans.length && padIndex(p.controls) === pad);
    return i >= 0 ? m.tanks[m.humans[i]!]! : null;
  }

  /** The pad (browser number) of the player driving `tank`, or -1. */
  private padOf(tank: number): number {
    const m = this.match;
    if (!m) return -1;
    const i = m.humans.indexOf(tank);
    if (i < 0) return -1;
    if (m.humans.length === 1) return this.pad.state?.index ?? -1;
    return padIndex(this.inputs[i]?.controls ?? 'wasd');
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
    this.match = new Match({ seed: (Math.random() * 2 ** 31) >>> 0, arena: 'random', count: 6, players: [], difficulty: 1, lives: 2 });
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
      let fed: Fed = { looks: [], aims: [] };
      if (playing) fed = this.feedControls(m, v, now);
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
        v.update(dt, fed.looks);
      }
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      v.render(this.ctx, w, h, fed.aims, this.mode === 'play' || this.mode === 'paused');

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
    const won = m.humans.includes(m.winner);
    this.audio.play(won ? 'win' : 'lose');
    this.audio.playMusic('menu');
    this.show(resultsScreen(this, m));
  }

  private mouseAiming(): boolean {
    return !this.isTouch && this.input.mouseMovedAt > this.keyTurretAt && this.input.mouseMovedAt > this.padAimAt;
  }

  /**
   * Reads the keys, mouse, touch and game pads into the players' tanks. Alone, a player has every key of the first two sets,
   * the mouse, the touch sticks and any pad; with others, each has their own keys or pad. Only Manual uses aiming inputs.
   */
  private feedControls(m: Match, v: MatchView, now: number): Fed {
    const presses = this.input.takePresses();
    const wheel = this.input.takeWheel();
    const fed: Fed = { looks: [], aims: [] };
    if (this.touch.takePauseTaps()) {
      this.pause();
      return fed;
    }
    const solo = m.humans.length === 1;
    m.humans.forEach((id, i) => {
      const t = m.tanks[id]!;
      const cam = v.cams[i]!;
      const scheme = this.inputs[i]?.controls ?? 'wasd';
      const auto = (this.inputs[i]?.aim ?? 'auto') === 'auto';
      const keys: KeySet | null = solo ? SOLO_KEYS : keysOf(scheme);
      // Alone, a player has the whole keyboard and the mouse whatever they chose, and the pad they chose (or any, if it is not there).
      const pad: PadState | null = solo
        ? isPadScheme(scheme)
          ? (this.pad.states.get(padIndex(scheme)) ?? this.pad.state)
          : this.pad.state
        : isPadScheme(scheme)
          ? (this.pad.states.get(padIndex(scheme)) ?? null)
          : null;
      const c = t.control;
      const k = this.input;
      const held = (codes: string[] | undefined) => !!codes && k.isDown(...codes);
      c.throttle = clampUnit((held(keys?.up) ? 1 : 0) - (held(keys?.down) ? 1 : 0) + (pad?.throttle ?? 0));
      c.turn = clampUnit((held(keys?.right) ? 1 : 0) - (held(keys?.left) ? 1 : 0) + (pad?.turn ?? 0));
      c.fire = held(keys?.fire) || !!pad?.fire || (solo && k.mouseDown);
      c.nitro = held(keys?.nitro) || !!pad?.nitro || (solo && this.touch.nitroHeld);
      for (const p of presses) {
        if (keys?.prev.includes(p)) c.weaponDelta -= 1;
        else if (keys?.next.includes(p)) c.weaponDelta += 1;
        else if (keys?.jump.includes(p) || (solo && p === MOUSE_JUMP)) c.jump = true;
        else if (keys?.smoke.includes(p)) c.smoke = true;
        else if (solo) {
          const w = DIGITS.indexOf(p);
          if (w >= 0) c.selectWeapon = WEAPON_ORDER[w]!;
        }
      }
      if (solo && wheel) c.weaponDelta += wheel;
      if (solo) {
        c.weaponDelta += this.touch.takeWeaponTaps();
        if (this.touch.takeJumpTaps() > 0) c.jump = true;
        if (this.touch.takeSmokeTaps() > 0) c.smoke = true;
      }

      // Driving.
      const moveStick = solo ? TouchControls.read(this.touch.move) : null;
      if (moveStick && moveStick.amount > 0.15) steerTo(t, moveStick.angle, moveStick.amount, true);
      else if (pad && pad.move.amount > 0) steerTo(t, pad.move.angle, pad.move.amount, true);

      // Aiming.
      let look: { x: number; y: number } | null = null;
      let mouse = false;
      cam.lock = -1;
      cam.lockTurret = -1;
      const aimStick = solo ? TouchControls.read(this.touch.aim) : null;
      if (aimStick && aimStick.amount > 0.6) c.fire = true;
      if (auto) {
        const a = assistAim(m, t);
        c.aim = a.angle;
        c.aimDist = a.dist;
        c.turretTurn = 0;
        cam.lock = a.target;
        cam.lockTurret = a.turret;
      } else {
        const turretKeys = (held(keys?.turretR) ? 1 : 0) - (held(keys?.turretL) ? 1 : 0);
        if (solo && turretKeys !== 0) this.keyTurretAt = now;
        if (aimStick && aimStick.amount > 0.15) {
          c.aim = aimStick.angle;
          c.aimDist = 120 + aimStick.amount * 330;
          c.fire = aimStick.amount > 0.6;
          look = { x: Math.cos(aimStick.angle) * 200, y: Math.sin(aimStick.angle) * 200 };
        } else if (pad && pad.aim.amount > 0) {
          if (solo) this.padAimAt = now;
          this.padAimDist[i] = 120 + pad.aim.amount * 350;
          c.aim = pad.aim.angle;
          c.aimDist = this.padAimDist[i]!;
          look = { x: Math.cos(pad.aim.angle) * 120 * (1 + pad.aim.amount), y: Math.sin(pad.aim.angle) * 120 * (1 + pad.aim.amount) };
        } else if (solo && this.mouseAiming()) {
          mouse = true;
          const p = cam.screenToWorld(k.mouseX, k.mouseY);
          c.aim = Math.atan2(p.y - t.y, p.x - t.x);
          c.aimDist = Math.hypot(p.x - t.x, p.y - t.y);
          look = { x: k.mouseX - cam.rect.x - cam.rect.w / 2, y: k.mouseY - cam.rect.y - cam.rect.h / 2 };
        } else {
          c.aim = null;
          c.turretTurn = turretKeys;
          c.aimDist = this.padAimDist[i]!;
        }
      }
      fed.looks.push(look);
      fed.aims.push({ mouse: mouse ? { x: k.mouseX, y: k.mouseY } : null, touch: solo ? this.touch : null, auto, hint: this.touch.active ? undefined : controlsHint(fitScheme(scheme, solo)) });
    });
    return fed;
  }
}

/** What the controls give the view: each player's camera look-ahead and aiming devices. */
interface Fed {
  looks: ({ x: number; y: number } | null)[];
  aims: AimInfo[];
}

const clampUnit = (v: number): number => Math.max(-1, Math.min(1, v));

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

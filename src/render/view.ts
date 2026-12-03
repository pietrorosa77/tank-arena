import type { AudioEngine, Sfx } from '../core/audio';
import { clamp, damp } from '../core/math';
import type { ViewRange } from '../core/storage';
import type { TouchControls } from '../core/touch';
import { LIQUID, TILE } from '../game/arena';
import { PICKUP_INFO, WEAPONS, type WeaponId } from '../game/data';
import { FUEL, FUEL_COLOR } from '../game/extras';
import { PLASMA_COLOR, PLASMA_SPLASH, TURRET_R } from '../game/hazards';
import type { Match, MatchEvent, Pickup } from '../game/match';
import { inSmoke, SMOKE } from '../game/smoke';
import type { Tank } from '../game/tank';
import { ArenaCanvas } from './arenaArt';
import { healthColor, heatColor, rgba, shade } from './color';
import { Effects } from './effects';
import { drawPlayerHud, drawSharedHud } from './hud';
import { splitLayout, viewScale, type Rect } from './layout';
import { NightLayer } from './night';
import { drawDefenceLabels, drawDefencesAir, drawDefencesGround, KEY_COLOR } from './defenceArt';
import { drawExtrasAir, drawExtrasGround, drawExtrasLabels } from './extrasArt';
import { drawHazardLabels, drawHazardsAir, drawHazardsGround } from './hazardArt';
import { drawSmoke, drawSmokeLabels } from './smokeArt';
import { drawFlag, drawTank } from './tankArt';

/** How much the camera zooms for each view range: below 1 shows more of the arena. */
export const VIEW_ZOOM: Record<ViewRange, number> = { close: 1, normal: 0.85, wide: 0.72 };

export interface Message {
  text: string;
  color: string;
  t: number;
}

/** What the HUD of one view needs to know about its player that the match does not. */
export interface AimInfo {
  /** Screen position of the mouse (relative to the whole canvas) when it is being used to aim, else null. */
  mouse: { x: number; y: number } | null;
  touch: TouchControls | null;
  /** Whether the player's turret aims by itself (shown on their panel). */
  auto?: boolean;
  /** A reminder of the player's controls, shown at the start of a battle. */
  hint?: string;
}

type WorldRect = { x0: number; y0: number; x1: number; y1: number };

/** One player's camera: where it looks, its part of the screen, and its own messages. */
export class Cam {
  x = 0;
  y = 0;
  zoom = 1;
  /** The tank followed: the player's own, or someone else's while the player is out (or any, in the attract mode). */
  focus: number;
  focusT = 0;
  /** Where this view is on the canvas, as drawn last. */
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  shakeX = 0;
  shakeY = 0;
  readonly messages: Message[] = [];
  /** The enemy the aim assist has locked on to, or -1 (set by the app every frame). */
  lock = -1;
  /** The enemy turret it has locked on to instead (the id of a turret), or -1. */
  lockTurret = -1;

  constructor(
    /** The player's tank, or -1 for the attract mode. */
    readonly player: number,
  ) {
    this.focus = Math.max(0, player);
  }

  say(text: string, color = '#fff'): void {
    if (this.messages[0]?.text === text) return;
    this.messages.unshift({ text, color, t: 3.5 });
    if (this.messages.length > 4) this.messages.pop();
  }

  /** A point of the whole canvas into the world, as this view sees it. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.rect.x - this.rect.w / 2) / this.zoom + this.x, y: (sy - this.rect.y - this.rect.h / 2) / this.zoom + this.y };
  }

  /** A point of the world into this view (relative to its own corner). */
  worldToView(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.x) * this.zoom + this.rect.w / 2 + this.shakeX, y: (y - this.y) * this.zoom + this.rect.h / 2 + this.shakeY };
  }
}

/** Draws a match, one view per player (split screen), and turns what happens in it into effects, sounds and messages. */
export class MatchView {
  readonly ground: ArenaCanvas;
  readonly fx = new Effects();
  readonly cams: Cam[];
  time = 0;
  private trackDist = new Map<number, number>();
  private smokeT = 0;
  /** The tanks whose nitro was burning on the last frame, so that its roar is heard once as it starts. */
  private nitroWas = new Set<number>();
  shakeOn = true;
  /** How much the camera zooms (below 1 shows more of the arena): the player's View range. */
  zoomFactor = 1;
  /** Battle in the dark: only how it looks changes, so it can be switched in the middle of one. */
  night = false;
  private nightLayer: NightLayer | null = null;
  /** Called with a player's tank and how hard something hit it (for the game pad's rumble). */
  onImpact: ((tank: number, amount: number) => void) | null = null;

  constructor(
    readonly match: Match,
    private audio: AudioEngine | null,
  ) {
    this.ground = new ArenaCanvas(match.arena);
    this.cams = match.humans.length ? match.humans.map((id) => new Cam(id)) : [new Cam(-1)];
    for (const c of this.cams) {
      const t = match.tanks[c.focus]!;
      c.x = t.x;
      c.y = t.y;
    }
  }

  /** The first player's tank, or null in the attract mode. */
  get human(): Tank | null {
    const id = this.match.humans[0];
    return id === undefined ? null : this.match.tanks[id]!;
  }

  /** Says something to every player (or the attract view). */
  say(text: string, color = '#fff'): void {
    for (const c of this.cams) c.say(text, color);
  }

  /** Called once per frame after the simulation steps: reads the events, moves the cameras, ages the effects. */
  update(dt: number, looks: ({ x: number; y: number } | null)[] = []): void {
    this.time += dt;
    for (const e of this.match.drainEvents()) this.onEvent(e);
    this.ground.refresh();
    this.fx.update(dt);
    for (const c of this.cams) {
      for (const m of c.messages) m.t -= dt;
      while (c.messages.length && c.messages[c.messages.length - 1]!.t <= 0) c.messages.pop();
    }

    // Track prints, exhaust, the smoke and sparks of damaged tanks.
    this.smokeT -= dt;
    const puff = this.smokeT <= 0;
    if (puff) this.smokeT = 0.08;
    for (const t of this.match.tanks) {
      if (!t.alive) continue;
      const d = (this.trackDist.get(t.id) ?? 0) + t.speed * dt;
      if (d > 9 && t.model.id !== 'phantom') {
        this.ground.tracks(t.x, t.y, t.angle, t.radius * 0.8);
        this.trackDist.set(t.id, 0);
      } else this.trackDist.set(t.id, d);
      if (puff) {
        const f = t.armour / t.maxArmour;
        if (f < 0.45) this.fx.smoke(t.x + (Math.random() - 0.5) * 10, t.y + (Math.random() - 0.5) * 10, 6, f < 0.2 ? '#222' : '#666');
        if (f < 0.25 && Math.random() < 0.3) this.fx.sparks(t.x + (Math.random() - 0.5) * t.radius, t.y + (Math.random() - 0.5) * t.radius, '#ffcf6b', 2, 120);
        if (t.burnT > 0) this.fx.fire(t.x + (Math.random() - 0.5) * t.radius, t.y + (Math.random() - 0.5) * t.radius, 0, -30);
        // Being mended: green sparks rise from the tank.
        if (t.repairing) this.fx.fire(t.x + (Math.random() - 0.5) * t.radius * 1.4, t.y + (Math.random() - 0.5) * t.radius * 1.4, (Math.random() - 0.5) * 30, -55, '#7dffb0');
        if (t.frozenT > 0) this.fx.trail(t.x + (Math.random() - 0.5) * 20, t.y + (Math.random() - 0.5) * 20, '#bfefff');
        // Hot guns steam from the muzzle, and spit sparks once they are overheated.
        if (t.heat > 0.7) {
          const mx = t.x + Math.cos(t.turret) * (t.radius + 10);
          const my = t.y + Math.sin(t.turret) * (t.radius + 10);
          this.fx.smoke(mx, my, t.overheated ? 7 : 5, '#d6dde4');
          if (t.overheated && Math.random() < 0.5) this.fx.sparks(mx, my, '#ff9a4d', 1, 90);
        }
      }
      // Nitro: a jet of flame from the back, every frame.
      if (t.nitroOn) {
        const ex = t.x - Math.cos(t.angle) * (t.radius + 2);
        const ey = t.y - Math.sin(t.angle) * (t.radius + 2);
        for (let k = 0; k < 2; k++) {
          this.fx.fire(ex + (Math.random() - 0.5) * 6, ey + (Math.random() - 0.5) * 6, -Math.cos(t.angle) * 170, -Math.sin(t.angle) * 170, k ? '#8fdcff' : undefined);
        }
        if (!this.nitroWas.has(t.id)) {
          this.nitroWas.add(t.id);
          this.sound('nitro', t.x, t.y);
        }
      } else this.nitroWas.delete(t.id);
    }
    for (const p of this.match.projectiles) {
      if (p.weapon === 'rockets' && Math.random() < 0.6) this.fx.trail(p.x, p.y, '#bbb');
      if (p.weapon === 'frost' && Math.random() < 0.4) this.fx.trail(p.x, p.y, '#cff4ff');
      if (p.weapon === 'flamer') this.fx.fire(p.x, p.y, p.vx * 0.1, p.vy * 0.1);
      if (p.plasma && Math.random() < 0.5) this.fx.trail(p.x, p.y - Math.sin(Math.PI * (p.t / p.dur)) * 90, PLASMA_COLOR);
    }

    const s = this.shakeOn ? this.fx.shake : 0;
    this.cams.forEach((c, i) => {
      c.focusT -= dt;
      const own = c.player >= 0 ? this.match.tanks[c.player]! : null;
      if (own && !own.out) c.focus = own.id;
      else {
        // The attract mode, or a player who is out: watch a tank still fighting, and switch now and then.
        const cur = this.match.tanks[c.focus];
        if (!cur?.alive || c.focusT <= 0) {
          const alive = this.match.tanks.filter((t) => t.alive);
          if (alive.length) c.focus = alive[Math.floor(Math.random() * alive.length)]!.id;
          c.focusT = 12;
        }
      }
      const f = this.match.tanks[c.focus]!;
      let tx = f.alive ? f.x : this.match.baseOf(f.id).x;
      let ty = f.alive ? f.y : this.match.baseOf(f.id).y;
      const look = looks[i];
      if (look && f.alive && f.id === c.player) {
        tx += look.x * 0.22;
        ty += look.y * 0.22;
      }
      c.x = damp(c.x, tx, 6, dt);
      c.y = damp(c.y, ty, 6, dt);
      c.shakeX = (Math.random() - 0.5) * s;
      c.shakeY = (Math.random() - 0.5) * s;
    });
  }

  private sound(kind: Sfx, x: number, y: number): void {
    if (!this.audio) return;
    let d = Infinity;
    for (const c of this.cams) d = Math.min(d, Math.hypot(x - c.x, y - c.y));
    const vol = clamp(1 - d / 1200, 0, 1);
    this.audio.play(kind, this.match.humans.length ? vol : vol * 0.4);
  }

  /** How a tank is called on the screen of player `me`. */
  private name(id: number, me: number): string {
    if (id < 0) return 'the arena';
    return id === me ? 'You' : this.match.tanks[id]!.name;
  }

  private impact(tank: number, amount: number): void {
    if (this.match.tanks[tank]?.human) this.onImpact?.(tank, amount);
  }

  private onEvent(e: MatchEvent): void {
    const m = this.match;
    const humans = m.humans;
    // What everybody sees and hears once.
    switch (e.type) {
      case 'shot': {
        const w = WEAPONS[e.weapon];
        if (e.weapon !== 'flamer' && e.weapon !== 'mines' && e.weapon !== 'tesla') this.fx.muzzle(e.x, e.y, e.angle, w.color, e.weapon === 'minigun' ? 0.6 : 1);
        if (e.weapon !== 'mines') this.sound(e.weapon, e.x, e.y);
        const heavy = e.weapon === 'cannon' || e.weapon === 'railgun' || e.weapon === 'mortar';
        if (heavy && this.cams.some((c) => c.focus === e.tank)) this.fx.shake = Math.min(14, this.fx.shake + 1.5);
        if (heavy || e.weapon === 'rockets') this.impact(e.tank, 1.2);
        break;
      }
      case 'hit':
        this.fx.sparks(e.x, e.y, WEAPONS[e.weapon].color, e.weapon === 'minigun' ? 2 : 6, 200);
        if (e.target >= 0) {
          this.sound('hit', e.x, e.y);
          this.impact(e.target, e.dmg / 3);
          const t = m.tanks[e.target]!;
          if (e.dmg >= 1 && (t.human || humans.includes(t.lastHitBy))) this.fx.text(e.x, e.y - 10, `-${Math.round(e.dmg)}`, t.human ? '#ff7070' : '#ffe38a');
        }
        break;
      case 'explosion':
        this.fx.explosion(e.x, e.y, e.radius, e.color);
        this.ground.scorch(e.x, e.y, e.radius * 0.8);
        this.sound(e.radius >= 60 ? 'bigExplosion' : 'explosion', e.x, e.y);
        for (const id of humans) {
          const t = m.tanks[id]!;
          if (!t.alive) continue;
          const d = Math.hypot(t.x - e.x, t.y - e.y);
          this.impact(id, (e.radius / 6) * Math.max(0, 1 - d / (e.radius * 3)));
        }
        break;
      case 'beam':
        this.fx.beam(e.weapon, e.points);
        break;
      case 'bounce':
        this.fx.sparks(e.x, e.y, '#7dffb2', 5, 160);
        this.sound('bounce', e.x, e.y);
        break;
      case 'crate':
        this.fx.debris(e.x, e.y, '#8a5a32', 10);
        this.sound('crate', e.x, e.y);
        break;
      case 'mine':
        this.sound('mines', e.x, e.y);
        break;
      case 'destroyed': {
        const t = m.tanks[e.tank]!;
        this.fx.debris(e.x, e.y, shade(t.color, -0.3), 16);
        this.fx.debris(e.x, e.y, '#333', 10);
        this.impact(e.tank, 12);
        break;
      }
      case 'zap': {
        const d = m.defences[e.team];
        const from = e.kind === 'fence' && d ? { x: d.base.x + ((e.x - d.base.x) / Math.max(1, Math.hypot(e.x - d.base.x, e.y - d.base.y))) * d.ringR, y: d.base.y + ((e.y - d.base.y) / Math.max(1, Math.hypot(e.x - d.base.x, e.y - d.base.y))) * d.ringR } : m.flags[e.team]!;
        this.fx.beam('tesla', [{ x: from.x, y: from.y }, { x: e.x, y: e.y }]);
        this.sound('zap', e.x, e.y);
        break;
      }
      case 'key':
        if (e.action === 'revealed' || e.action === 'dropped') {
          this.fx.sparks(e.x, e.y, KEY_COLOR, 12, 160);
          this.sound('pickup', e.x, e.y);
        } else if (e.action === 'picked' || e.action === 'inserted') this.audio?.play('select');
        break;
      case 'chicken':
        this.fx.sparks(e.x, e.y, KEY_COLOR, 8, 120);
        this.sound('cluck', e.x, e.y);
        break;
      case 'bumper':
        this.fx.sparks(e.x, e.y, '#9fe8ff', 8, 220);
        this.sound('bumper', e.x, e.y);
        break;
      case 'reflect':
        this.fx.sparks(e.x, e.y, '#e0a8ff', 10, 240);
        this.sound('ricochet', e.x, e.y);
        break;
      case 'turret':
        if (e.action === 'shot') {
          const color = e.team >= 0 ? m.tanks[e.team]!.color : e.kind === 'plasma' ? PLASMA_COLOR : '#ffb27a';
          this.fx.muzzle(e.x + Math.cos(e.angle) * 26, e.y + Math.sin(e.angle) * 26, e.angle, color, 1);
          this.sound(e.kind === 'plasma' && e.team < 0 ? 'mortar' : 'cannon', e.x, e.y);
        }
        break;
      case 'hazard':
        if (e.kind === 'laser') {
          this.fx.sparks(e.x, e.y, '#ff6a7a', 5, 220);
          this.sound('zap', e.x, e.y);
          this.impact(e.tank, 2.5);
        } else {
          this.fx.sparks(e.x, e.y, PLASMA_COLOR, 6, 200);
          this.impact(e.tank, 5);
        }
        break;
      case 'jump':
        for (let k = 0; k < 3; k++) this.fx.smoke(e.x + (Math.random() - 0.5) * 14, e.y + (Math.random() - 0.5) * 14, 9, '#b8ae98');
        this.fx.ring(e.x, e.y, 34, '#e8dfc8');
        this.sound('jump', e.x, e.y);
        break;
      case 'land':
        for (let k = 0; k < 5; k++) this.fx.smoke(e.x + (Math.random() - 0.5) * 20, e.y + (Math.random() - 0.5) * 20, 10, '#b8ae98');
        this.fx.ring(e.x, e.y, 52, '#e8dfc8');
        this.fx.debris(e.x, e.y, '#8d8570', 6);
        this.sound('land', e.x, e.y);
        if (this.cams.some((c) => c.focus === e.tank)) this.fx.shake = Math.min(14, this.fx.shake + 2.5);
        this.impact(e.tank, 2);
        break;
      case 'overheat': {
        const t = m.tanks[e.tank]!;
        const mx = t.x + Math.cos(t.turret) * (t.radius + 10);
        const my = t.y + Math.sin(t.turret) * (t.radius + 10);
        for (let k = 0; k < 8; k++) this.fx.smoke(mx + (Math.random() - 0.5) * 10, my + (Math.random() - 0.5) * 10, 8, '#e4e9ee');
        this.fx.sparks(mx, my, '#ff9a4d', 8, 160);
        this.sound('overheat', t.x, t.y);
        this.impact(e.tank, 1.5);
        break;
      }
      case 'cooled': {
        const t = m.tanks[e.tank]!;
        if (t.human) this.audio?.play('cooled');
        break;
      }
      case 'teleport': {
        const pad = m.pads.find((p) => Math.hypot(p.x - e.x, p.y - e.y) < 40);
        const color = e.kind === 'link' ? (pad?.color ?? '#9fe8ff') : m.tanks[e.tank]!.color;
        for (const [x, y] of [[e.x, e.y], [e.tx, e.ty]] as const) {
          this.fx.ring(x, y, 60, color);
          this.fx.ring(x, y, 34, '#ffffff');
          this.fx.sparks(x, y, color, 14, 260);
          this.sound('teleport', x, y);
        }
        break;
      }
      case 'fuel':
        if (e.action === 'boom') {
          this.fx.debris(e.x, e.y, '#7c2f0d', 12);
          for (let k = 0; k < 10; k++) this.fx.fire(e.x + (Math.random() - 0.5) * 30, e.y + (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 200, (Math.random() - 0.5) * 200);
          this.fx.ring(e.x, e.y, FUEL.blast, FUEL_COLOR);
        } else this.fx.sparks(e.x, e.y, FUEL_COLOR, 6, 120);
        break;
      case 'smoke':
        // The canister goes off: a burst of puffs flung outwards, under the cloud that builds up.
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          this.fx.smoke(e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14, 12, '#d4d9e3');
        }
        this.fx.ring(e.x, e.y, SMOKE.r * 0.9, '#dfe6f2');
        this.sound('smoke', e.x, e.y);
        break;
      case 'repair':
        if (e.action === 'start') {
          this.fx.sparks(e.x, e.y, '#7dffb0', 8, 110);
          this.sound('repair', e.x, e.y);
        } else {
          this.fx.ring(e.x, e.y, 46, '#7dffb0');
          this.fx.text(e.x, e.y - 20, 'REPAIRED', '#7dffb0');
          this.sound('repaired', e.x, e.y);
        }
        break;
      case 'fence':
        if (humans.length) this.audio?.play(e.up ? 'back' : 'select');
        break;
      case 'flag':
        if (e.action === 'stolen' && humans.includes(e.tank)) this.audio?.play('flagStolen');
        else if (e.action === 'stolen' && humans.includes(e.team)) this.audio?.play('flagLost');
        else if (e.action === 'returned' && humans.includes(e.team)) this.audio?.play('flagReturned');
        else if (e.action === 'captured' && humans.includes(e.tank)) this.audio?.play('flagCaptured');
        break;
      case 'pickup': {
        const t = m.tanks[e.tank]!;
        if (t.human) {
          const label = e.kind === 'weapon' ? `+ ${WEAPONS[e.weapon!].name}` : `+ ${PICKUP_INFO[e.kind].name}`;
          this.fx.text(e.x, e.y - 12, label, PICKUP_INFO[e.kind].color);
          this.audio?.play('pickup');
        } else this.sound('pickup', e.x, e.y);
        break;
      }
    }
    // What each player is told, from their own side.
    for (const c of this.cams) this.tell(c, e);
  }

  private tell(c: Cam, e: MatchEvent): void {
    const m = this.match;
    const me = c.player;
    switch (e.type) {
      case 'destroyed': {
        const t = m.tanks[e.tank]!;
        if (e.tank === me) c.say(e.by >= 0 && e.by !== me ? `Destroyed by ${this.name(e.by, me)}!` : 'Your tank was destroyed!', '#ff6b6b');
        else if (e.by === me) c.say(`You destroyed ${t.name}!`, '#ffd23f');
        break;
      }
      case 'respawn':
        if (e.tank === me) c.say('Back in action!', '#5dff9a');
        break;
      case 'eliminated': {
        const t = m.tanks[e.tank]!;
        if (e.tank === me) c.say(e.reason === 'flag' ? 'Your flag was captured: you are out!' : 'You are out of the battle!', '#ff6b6b');
        else c.say(`${t.name} is out (${e.reason === 'flag' ? 'lost the flag' : 'destroyed'})`, t.color);
        break;
      }
      case 'fence': {
        const owner = m.tanks[e.team]!;
        if (e.up) c.say(e.team === me ? 'Your electric fence is back up' : `${owner.name}'s fence is back up`, e.team === me ? '#5dff9a' : '#c8cede');
        else c.say(e.team === me ? 'Your base is breached!' : `${owner.name}'s base is breached. Grab the flag!`, e.team === me ? '#ff6b6b' : owner.color);
        break;
      }
      case 'shield': {
        const owner = m.tanks[e.team]!;
        if (e.up) c.say(e.team === me ? 'Your flag shield is back up' : `${owner.name}'s flag shield is back up`, e.team === me ? '#5dff9a' : '#c8cede');
        else c.say(e.team === me ? 'Your flag shield is DOWN!' : `${owner.name}'s flag shield is down`, e.team === me ? '#ff6b6b' : owner.color);
        break;
      }
      case 'zap': {
        const owner = m.tanks[e.team]!;
        const what = e.kind === 'fence' ? 'electric fence' : 'flag shield';
        if (e.tank === me) c.say(`Zapped by ${e.team === me ? 'your own' : `${owner.name}'s`} ${what}!`, '#ff6b6b');
        else if (e.team === me) c.say(`${m.tanks[e.tank]!.name} fried on your ${what}`, '#5dff9a');
        break;
      }
      case 'key':
        switch (e.action) {
          case 'revealed':
            c.say('The raid key was found! Check the minimap.', KEY_COLOR);
            break;
          case 'dropped':
            if (e.by === me) c.say('Key holder destroyed! Drive over the key to take it.', KEY_COLOR);
            else if (e.rearmed) c.say(e.team === me ? 'Raider destroyed: your generators are armoured again!' : `${m.tanks[e.team]!.name}'s generators are armoured again`, e.team === me ? '#5dff9a' : KEY_COLOR);
            else c.say('The raid key was dropped!', KEY_COLOR);
            break;
          case 'picked':
            c.say(e.tank === me ? 'Key collected! Drive over an enemy lock.' : `${this.name(e.tank, me)} has the raid key.`, KEY_COLOR);
            break;
          case 'inserted': {
            const raider = m.tanks[e.tank]!.name;
            if (e.team === me) c.say(`Your generators are exposed! Destroy ${raider} to take the key.`, '#ff6b6b');
            else if (e.tank === me) c.say('Key inserted! Shoot both generators, and stay alive.', KEY_COLOR);
            else c.say(`${raider} plugged the key into ${m.tanks[e.team]!.name}'s lock. Destroy them to take it!`, KEY_COLOR);
            break;
          }
          case 'reset':
            c.say(e.hidden ? 'The key is hidden in a crate again.' : 'The key is back on the ground.', KEY_COLOR);
            break;
        }
        break;
      case 'chicken':
        if (e.tank === me) c.say('Chicken rescued! Turbo bonus.', KEY_COLOR);
        break;
      case 'turret':
        if (e.action === 'down') {
          if (e.by === me) c.say(e.team >= 0 ? `You wrecked ${m.tanks[e.team]!.name}'s tower for good` : 'You wrecked a turret of the arena for good', '#ffd23f');
          else if (e.team === me) c.say('One of your towers was wrecked', '#ff6b6b');
        }
        break;
      case 'hazard':
        if (e.tank === me) c.say(e.kind === 'laser' ? 'Burned by a laser: get out of the beam!' : 'Plasma! Get out of the blast!', e.kind === 'laser' ? '#ff6b7b' : '#d9a0ff');
        break;
      case 'jumpFailed':
        if (e.tank === me) c.say('No room to land there!', '#ffb36b');
        break;
      case 'overheat':
        if (e.tank === me) c.say('OVERHEATED! The guns are jammed until they cool', '#ff6b4a');
        break;
      case 'cooled':
        if (e.tank === me) c.say('Guns ready', '#5dff9a');
        break;
      case 'teleport':
        if (e.tank === me && e.kind === 'home') c.say('Recalled to your base!', '#f2f5ff');
        break;
      case 'recall':
        if (e.tank === me) c.say(e.refused === 'flag' ? 'A recall pad cannot take a flag home: this one stays put' : `Recall pad recharging: ${Math.ceil(e.left)}s`, '#ffb36b');
        break;
      case 'repair':
        if (e.tank === me && e.action === 'done') c.say('Fully repaired!', '#5dff9a');
        break;
      case 'generator':
        if (e.by === me) c.say(e.left ? `Generator destroyed: ${e.left} left` : 'Both generators down!', '#6fe6ff');
        else if (e.team === me) c.say(`Your shield generator was destroyed`, '#ff6b6b');
        break;
      case 'flag': {
        const owner = m.tanks[e.team]!;
        const who = this.name(e.tank, me);
        const ownerName = e.team === me ? 'your' : `${owner.name}'s`;
        switch (e.action) {
          case 'stolen':
            if (e.tank === me) c.say(`You have ${owner.name}'s flag! Bring it home!`, '#ffd23f');
            else if (e.team === me) c.say(`${who} stole your flag!`, '#ff6b6b');
            else c.say(`${who} stole ${ownerName} flag`, '#c8cede');
            break;
          case 'dropped':
            c.say(`${ownerName[0]!.toUpperCase()}${ownerName.slice(1)} flag was dropped`, e.team === me ? '#ffb36b' : '#c8cede');
            break;
          case 'returned':
            c.say(e.team === me ? 'Your flag is back home' : `${owner.name}'s flag is back home`, e.team === me ? '#5dff9a' : '#c8cede');
            break;
          case 'captured':
            if (e.tank === me) c.say(`Flag captured! ${owner.name} is out!`, '#ffd23f');
            else if (e.team === me) c.say(`${who} captured your flag!`, '#ff6b6b');
            else c.say(`${who} captured ${ownerName} flag`, '#c8cede');
            break;
        }
        break;
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------------

  /** Draws every view (one per player, split screen) and the HUD. `aims` has what each view's player aims with. */
  render(ctx: CanvasRenderingContext2D, W: number, H: number, aims: AimInfo[], hud = true): void {
    const layout = splitLayout(this.cams.length, W, H);
    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, W, H);
    this.cams.forEach((c, i) => {
      const r = layout.views[i]!;
      c.rect = r;
      const aim = aims[i] ?? { mouse: null, touch: null };
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.beginPath();
      ctx.rect(0, 0, r.w, r.h);
      ctx.clip();
      this.renderCam(ctx, c, r.w, r.h, aim);
      if (hud) drawPlayerHud(ctx, this, c, r.w, r.h, aim, this.cams.length);
      ctx.restore();
    });
    if (layout.spare) {
      ctx.fillStyle = '#0a0d16';
      ctx.fillRect(layout.spare.x, layout.spare.y, layout.spare.w, layout.spare.h);
    }
    if (hud) drawSharedHud(ctx, this, W, H, layout, this.cams.length === 1 && !!aims[0]?.touch?.active);
  }

  private renderCam(ctx: CanvasRenderingContext2D, c: Cam, w: number, h: number, aim: AimInfo): void {
    const a = this.match.arena;
    c.zoom = clamp(viewScale(w, h, this.cams.length) * 0.95 * this.zoomFactor, 0.3, 1.5);
    // Keep the camera inside the arena (or centre a small arena).
    const halfW = w / 2 / c.zoom;
    const halfH = h / 2 / c.zoom;
    c.x = a.w <= halfW * 2 ? a.w / 2 : clamp(c.x, halfW, a.w - halfW);
    c.y = a.h <= halfH * 2 ? a.h / 2 : clamp(c.y, halfH, a.h - halfH);
    const view = { x0: c.x - halfW - 40, y0: c.y - halfH - 40, x1: c.x + halfW + 40, y1: c.y + halfH + 40 };
    const toWorld = () => {
      ctx.save();
      ctx.translate(w / 2 + c.shakeX, h / 2 + c.shakeY);
      ctx.scale(c.zoom, c.zoom);
      ctx.translate(-c.x, -c.y);
    };
    toWorld();
    this.drawWorld(ctx, view, c);
    ctx.restore();
    if (this.night) {
      this.nightLayer ??= new NightLayer(this.match.arena);
      this.nightLayer.draw(ctx, this, c, w, h);
    }
    toWorld();
    this.drawOverlay(ctx, view, c, aim);
    ctx.restore();
  }

  private drawWorld(ctx: CanvasRenderingContext2D, v: WorldRect, cam: Cam): void {
    const m = this.match;
    const a = m.arena;
    const sx = clamp(Math.floor(v.x0), 0, a.w);
    const sy = clamp(Math.floor(v.y0), 0, a.h);
    const sw = clamp(Math.ceil(v.x1), 0, a.w) - sx;
    const sh = clamp(Math.ceil(v.y1), 0, a.h) - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(this.ground.canvas, sx, sy, sw, sh, sx, sy, sw, sh);

    this.drawLiquidShimmer(ctx, v);
    this.drawBases(ctx);
    drawDefencesGround(ctx, m, v, this.time);
    drawHazardsGround(ctx, m, v, this.time);
    drawExtrasGround(ctx, m, v, this.time);
    this.drawMines(ctx, cam.player);
    for (const p of m.pickups) if (inView(p, v)) this.drawPickup(ctx, p);
    this.fx.drawUnder(ctx);

    for (const t of m.tanks) {
      if (!t.alive || !inView(t, v)) continue;
      if (t.shieldT > 0) {
        ctx.strokeStyle = `rgba(55,212,255,${0.4 + 0.3 * Math.sin(this.time * 8)})`;
        ctx.fillStyle = 'rgba(55,212,255,0.12)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius + 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      if (t.reflectT > 0) {
        // The reflector: a spinning ring of mirrors.
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(this.time * 3);
        ctx.strokeStyle = `rgba(224,168,255,${0.55 + 0.3 * Math.sin(this.time * 10)})`;
        ctx.lineWidth = 3;
        for (let k = 0; k < 6; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath();
          ctx.arc(0, 0, t.radius + 12, -0.35, 0.35);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (t.boostT > 0) {
        ctx.fillStyle = 'rgba(255,122,26,0.25)';
        ctx.beginPath();
        ctx.arc(t.x - Math.cos(t.angle) * t.radius, t.y - Math.sin(t.angle) * t.radius, t.radius * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      if (t.nitroOn) {
        // Nitro: a long jet from the back, blue at the nozzle and orange at the tip.
        const len = 36 + Math.random() * 12;
        ctx.save();
        ctx.translate(t.x, t.y);
        ctx.rotate(t.angle);
        const jet = ctx.createLinearGradient(-t.radius, 0, -t.radius - len, 0);
        jet.addColorStop(0, 'rgba(170,230,255,0.95)');
        jet.addColorStop(0.4, 'rgba(255,170,60,0.8)');
        jet.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = jet;
        ctx.beginPath();
        ctx.moveTo(-t.radius + 3, -t.radius * 0.45);
        ctx.lineTo(-t.radius - len, 0);
        ctx.lineTo(-t.radius + 3, t.radius * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      this.drawTankSprite(ctx, t);
    }

    // Flags on the ground, then those being carried.
    for (const f of m.flags) {
      if (f.state === 'gone') continue;
      const color = m.tanks[f.team]!.color;
      if (f.state === 'carried') {
        const c = m.tanks[f.carrier]!;
        drawFlag(ctx, c.x - Math.cos(c.angle) * c.radius * 0.6, c.y - Math.sin(c.angle) * c.radius * 0.6, color, this.time, 0.75);
      } else {
        if (f.state === 'dropped') {
          ctx.strokeStyle = rgba(color, 0.6);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(f.x, f.y, 22, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * f.dropT) / 20);
          ctx.stroke();
        }
        drawFlag(ctx, f.x, f.y + 8, color, this.time);
      }
    }

    drawExtrasAir(ctx, m, v, this.time);
    drawDefencesAir(ctx, m, v, this.time);
    drawHazardsAir(ctx, m, v, this.time);
    for (const p of m.projectiles) this.drawProjectile(ctx, p);
    drawSmoke(ctx, m, v, this.time);
    // The viewer's own tank can still be seen through its smoke (faintly), so that nobody loses themselves in it.
    const me = cam.player >= 0 ? m.tanks[cam.player] : undefined;
    if (me?.alive && inSmoke(m.smokes, me)) {
      ctx.globalAlpha = 0.55;
      this.drawTankSprite(ctx, me);
      ctx.globalAlpha = 1;
    }
    this.fx.drawOver(ctx);
  }

  private drawTankSprite(ctx: CanvasRenderingContext2D, t: Tank): void {
    drawTank(ctx, { model: t.model.id, radius: t.radius, color: t.frozenT > 0 ? mixIce(t.color) : t.color, angle: t.angle, turret: t.turret, treadL: t.treadL, treadR: t.treadR, recoil: t.recoil, weapon: t.weapon, flash: clamp(1 - t.hitT * 8, 0, 1), damage: 1 - t.armour / t.maxArmour, seed: t.id * 17 + 3, lift: t.lift, heat: t.heat }, t.x, t.y, this.time);
  }

  /** What stays readable at night, over the dark: energy bars, names and the player's aim. */
  private drawOverlay(ctx: CanvasRenderingContext2D, v: WorldRect, cam: Cam, aim: AimInfo): void {
    const m = this.match;
    // Energy bars and names over the tanks, and what each base needs.
    drawDefenceLabels(ctx, m, v, cam.player, this.time);
    drawHazardLabels(ctx, m, v, cam.player, this.time);
    drawExtrasLabels(ctx, m, v, cam.player, this.time);
    drawSmokeLabels(ctx, m, v, cam.player, this.time);
    // A tank deep in smoke keeps its bars to itself (unless it is yours, or close enough to see through it).
    const viewer = cam.player >= 0 ? m.tanks[cam.player] : undefined;
    const veiled = (t: Tank) => t !== viewer && inSmoke(m.smokes, t) && !(viewer?.alive && Math.hypot(t.x - viewer.x, t.y - viewer.y) <= SMOKE.seen);
    for (const t of m.tanks) if (t.alive && inView(t, v) && !veiled(t)) this.drawTankLabel(ctx, t);

    const me = cam.player >= 0 ? m.tanks[cam.player]! : null;
    // The aim assist's lock: brackets turning around the target (an enemy tank, or a turret).
    const locked = cam.lock >= 0 ? m.tanks[cam.lock] : undefined;
    const lockedTurret = cam.lockTurret >= 0 ? m.turrets.find((u) => u.id === cam.lockTurret) : undefined;
    const bracket = (x: number, y: number, r: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(this.time * 1.5);
      ctx.strokeStyle = rgba(me!.color, 0.9);
      ctx.lineWidth = 2.5 / Math.max(0.6, cam.zoom);
      for (let k = 0; k < 4; k++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.arc(0, 0, r, -0.35, 0.35);
        ctx.stroke();
      }
      ctx.restore();
    };
    if (me?.alive && locked?.alive) bracket(locked.x, locked.y, locked.radius + 12);
    else if (me?.alive && lockedTurret?.alive) bracket(lockedTurret.x, lockedTurret.y, TURRET_R + 14);
    // The player's aim: the landing spot of the mortar.
    if (me?.alive && me.weapon === 'mortar') {
      const dist = clamp(me.control.aimDist, 90, WEAPONS.mortar.range);
      const lx = me.x + Math.cos(me.turret) * dist;
      const ly = me.y + Math.sin(me.turret) * dist;
      ctx.strokeStyle = 'rgba(200,162,255,0.8)';
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(lx, ly, WEAPONS.mortar.splash, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (aim.mouse && me?.alive) {
      const p = cam.screenToWorld(aim.mouse.x, aim.mouse.y);
      const z = cam.zoom;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2 / z;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10 / z, 0, Math.PI * 2);
      ctx.moveTo(p.x - 16 / z, p.y);
      ctx.lineTo(p.x - 5 / z, p.y);
      ctx.moveTo(p.x + 5 / z, p.y);
      ctx.lineTo(p.x + 16 / z, p.y);
      ctx.moveTo(p.x, p.y - 16 / z);
      ctx.lineTo(p.x, p.y - 5 / z);
      ctx.moveTo(p.x, p.y + 5 / z);
      ctx.lineTo(p.x, p.y + 16 / z);
      ctx.stroke();
    }
  }

  private drawLiquidShimmer(ctx: CanvasRenderingContext2D, v: WorldRect): void {
    const a = this.match.arena;
    const lava = a.theme === 'lava';
    ctx.strokeStyle = lava ? 'rgba(255,220,120,0.35)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const i of this.ground.liquids) {
      if (a.grid[i] !== LIQUID) continue;
      const c = i % a.cols;
      const r = (i - c) / a.cols;
      const x = c * TILE;
      const y = r * TILE;
      if (x > v.x1 || y > v.y1 || x + TILE < v.x0 || y + TILE < v.y0) continue;
      const ph = this.time * 1.6 + c * 0.9 + r * 1.7;
      const yy = y + TILE * (0.3 + 0.4 * ((Math.sin(ph) + 1) / 2));
      ctx.moveTo(x + 8, yy);
      ctx.quadraticCurveTo(x + TILE / 2, yy - 4, x + TILE - 8, yy);
    }
    ctx.stroke();
    if (lava) {
      ctx.fillStyle = `rgba(255,120,30,${0.08 + 0.05 * Math.sin(this.time * 2)})`;
      for (const i of this.ground.liquids) {
        if (a.grid[i] !== LIQUID) continue;
        const c = i % a.cols;
        const r = (i - c) / a.cols;
        if (c * TILE > v.x1 || r * TILE > v.y1 || (c + 1) * TILE < v.x0 || (r + 1) * TILE < v.y0) continue;
        ctx.fillRect(c * TILE, r * TILE, TILE, TILE);
      }
    }
  }

  private drawBases(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    for (const t of m.tanks) {
      const b = m.baseOf(t.id);
      ctx.save();
      ctx.translate(b.x, b.y);
      if (t.out) {
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(-18, -18);
        ctx.lineTo(18, 18);
        ctx.moveTo(18, -18);
        ctx.lineTo(-18, 18);
        ctx.stroke();
      } else {
        ctx.strokeStyle = rgba(t.color, 0.8);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 40, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = rgba(t.color, 0.18);
        ctx.fill();
        // A pad for the flag.
        ctx.fillStyle = rgba(t.color, 0.5);
        ctx.beginPath();
        ctx.arc(0, 8, 9, 0, Math.PI * 2);
        ctx.fill();
        const f = m.flags[t.id]!;
        if (f.state !== 'home') {
          // An empty pole socket blinks while the flag is away.
          ctx.strokeStyle = `rgba(255,80,80,${0.5 + 0.5 * Math.sin(this.time * 8)})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, 46, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawMines(ctx: CanvasRenderingContext2D, me: number): void {
    for (const mine of this.match.mines) {
      const owner = this.match.tanks[mine.owner]!;
      // Your own mines are clear to see; the enemy's are hard to spot once armed.
      const hidden = mine.owner !== me && me >= 0 && mine.armT <= 0;
      ctx.globalAlpha = hidden ? 0.35 : 1;
      ctx.fillStyle = '#2b2d33';
      ctx.beginPath();
      ctx.arc(mine.x, mine.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = owner.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      const blink = mine.armT > 0 ? 1 : Math.sin(this.time * 6 + mine.x) > 0.6 ? 1 : 0.25;
      ctx.fillStyle = `rgba(255,60,60,${blink})`;
      ctx.beginPath();
      ctx.arc(mine.x, mine.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawPickup(ctx: CanvasRenderingContext2D, p: Pickup): void {
    const bob = Math.sin(this.time * 3 + p.id) * 2;
    const grow = Math.min(1, p.age * 4);
    const info = PICKUP_INFO[p.kind];
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.scale(grow, grow);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(2, 13 - bob, 12, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const color = p.kind === 'weapon' ? WEAPONS[p.weapon!].color : info.color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#20232b';
    ctx.beginPath();
    ctx.roundRect(-12, -12, 24, 24, 5);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    drawPickupIcon(ctx, p.kind, p.weapon, color);
    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: Match['projectiles'][number]): void {
    const w = WEAPONS[p.weapon];
    const color = p.tint ?? w.color;
    const ang = Math.atan2(p.vy, p.vx);
    switch (p.weapon) {
      case 'flamer':
        return;
      case 'mortar': {
        const k = p.t / p.dur;
        const lift = Math.sin(Math.PI * k) * 90;
        const splash = p.plasma ? PLASMA_SPLASH : w.splash;
        // The landing spot, then the shadow, then the shell up in the air.
        ctx.strokeStyle = p.plasma ? rgba(PLASMA_COLOR, 0.45 + 0.45 * k) : `rgba(255,80,80,${0.4 + 0.4 * k})`;
        ctx.lineWidth = p.plasma ? 3 : 2;
        ctx.beginPath();
        ctx.arc(p.tx, p.ty, splash * (1 - k * 0.4), 0, Math.PI * 2);
        ctx.stroke();
        if (p.plasma) {
          ctx.fillStyle = rgba(PLASMA_COLOR, 0.08 + 0.12 * k);
          ctx.beginPath();
          ctx.arc(p.tx, p.ty, splash * (1 - k * 0.4), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
        if (p.plasma) {
          const g = ctx.createRadialGradient(p.x, p.y - lift, 1, p.x, p.y - lift, 15);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.35, rgba(PLASMA_COLOR, 0.95));
          g.addColorStop(1, rgba(PLASMA_COLOR, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y - lift, 15, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.y - lift, 6 + lift / 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3b2b55';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        return;
      }
      case 'rockets':
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.fillStyle = '#ddd';
        ctx.fillRect(-7, -2.5, 12, 5);
        ctx.fillStyle = '#e74c3c';
        ctx.beginPath();
        ctx.moveTo(5, -2.5);
        ctx.lineTo(9, 0);
        ctx.lineTo(5, 2.5);
        ctx.fill();
        ctx.fillStyle = '#ffcf3f';
        ctx.beginPath();
        ctx.arc(-8, 0, 2.5 + Math.random() * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      case 'frost':
        ctx.fillStyle = 'rgba(168,232,255,0.35)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e8fbff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        return;
      default: {
        const len = p.weapon === 'minigun' ? 7 : 10;
        const width = p.weapon === 'minigun' ? 2 : 4;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(ang) * len, p.y - Math.sin(ang) * len);
        ctx.stroke();
        ctx.lineCap = 'butt';
      }
    }
  }

  private drawTankLabel(ctx: CanvasRenderingContext2D, t: Tank): void {
    const bw = 44;
    const bh = 6;
    const x = t.x - bw / 2;
    // A tank in the air takes its bars up with it.
    const y = t.y - t.radius - 20 - t.lift * 22;
    const f = clamp(t.armour / t.maxArmour, 0, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 1.5, y - 1.5, bw + 3, bh + 3);
    ctx.fillStyle = '#3a1010';
    ctx.fillRect(x, y, bw, bh);
    ctx.fillStyle = healthColor(f);
    ctx.fillRect(x, y, bw * f, bh);
    if (t.shield > 0) {
      ctx.fillStyle = 'rgba(55,212,255,0.9)';
      ctx.fillRect(x, y - 3.5, (bw * t.shield) / 80, 2.5);
    }
    // Tick marks every 25 armour.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let k = 25; k < t.maxArmour; k += 25) ctx.fillRect(x + (bw * k) / t.maxArmour, y, 1, bh);
    // The heat of the guns, under the armour: it blinks while they are jammed.
    if (this.match.abilities && t.heat > 0.04) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x - 1.5, y + bh + 1, bw + 3, 5);
      ctx.fillStyle = t.overheated && Math.sin(this.time * 14) > 0 ? '#ffffff' : heatColor(t.heat);
      ctx.fillRect(x, y + bh + 2.5, bw * t.heat, 2.5);
    }
    ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    const label = t.human ? (t.name || 'You') : t.name;
    ctx.strokeText(label, t.x, y - 5);
    ctx.fillStyle = t.color;
    ctx.fillText(label, t.x, y - 5);
    if (t.carrying >= 0) {
      ctx.fillStyle = this.match.tanks[t.carrying]!.color;
      ctx.beginPath();
      ctx.moveTo(x + bw + 5, y - 10);
      ctx.lineTo(x + bw + 15, y - 6);
      ctx.lineTo(x + bw + 5, y - 2);
      ctx.fill();
      ctx.fillStyle = '#eee';
      ctx.fillRect(x + bw + 4, y - 11, 1.5, 15);
    }
  }
}

function inView(p: { x: number; y: number }, v: { x0: number; y0: number; x1: number; y1: number }): boolean {
  return p.x > v.x0 && p.x < v.x1 && p.y > v.y0 && p.y < v.y1;
}

function mixIce(hex: string): string {
  return shade(hex, 0.45);
}

/** The symbol on a pickup crate (also used by the HUD and the help screen). */
export function drawPickupIcon(ctx: CanvasRenderingContext2D, kind: Pickup['kind'], weapon: WeaponId | null, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  switch (kind) {
    case 'repair':
      ctx.fillRect(-7, -2.5, 14, 5);
      ctx.fillRect(-2.5, -7, 5, 14);
      break;
    case 'shield':
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(7, -5);
      ctx.lineTo(6, 3);
      ctx.lineTo(0, 8);
      ctx.lineTo(-6, 3);
      ctx.lineTo(-7, -5);
      ctx.closePath();
      ctx.fill();
      break;
    case 'boost':
      ctx.beginPath();
      ctx.moveTo(2, -8);
      ctx.lineTo(-5, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-2, 8);
      ctx.lineTo(5, -1);
      ctx.lineTo(0, -1);
      ctx.closePath();
      ctx.fill();
      break;
    case 'ammo':
      for (const dx of [-5, 0, 5]) {
        ctx.fillRect(dx - 1.5, -3, 3, 9);
        ctx.beginPath();
        ctx.arc(dx, -3, 1.5, Math.PI, 0);
        ctx.fill();
      }
      break;
    case 'weapon':
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(WEAPONS[weapon!].short, 0, 0.5);
      ctx.textBaseline = 'alphabetic';
      break;
  }
}

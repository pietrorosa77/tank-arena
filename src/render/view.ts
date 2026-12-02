import type { AudioEngine, Sfx } from '../core/audio';
import { clamp, damp } from '../core/math';
import { LIQUID, TILE } from '../game/arena';
import { PICKUP_INFO, WEAPONS, type WeaponId } from '../game/data';
import type { Match, MatchEvent, Pickup } from '../game/match';
import type { Tank } from '../game/tank';
import { ArenaCanvas } from './arenaArt';
import { healthColor, rgba, shade } from './color';
import { Effects } from './effects';
import { drawHud } from './hud';
import { NightLayer } from './night';
import { drawFlag, drawTank } from './tankArt';

export interface Message {
  text: string;
  color: string;
  t: number;
}

/** What the HUD needs to know about the person playing that the match does not. */
export interface AimInfo {
  /** Screen position of the mouse when it is being used to aim, else null. */
  mouse: { x: number; y: number } | null;
  touch: import('../core/touch').TouchControls | null;
}

/** Draws a match and turns what happens in it into effects, sounds and messages. */
export class MatchView {
  readonly ground: ArenaCanvas;
  readonly fx = new Effects();
  readonly messages: Message[] = [];
  camX: number;
  camY: number;
  zoom = 1;
  time = 0;
  /** The tank the camera follows (the human's, or any in the attract mode). */
  focus: number;
  private focusT = 0;
  private trackDist = new Map<number, number>();
  private smokeT = 0;
  /** Screen size of the last frame, for the mouse. */
  private vw = 1;
  private vh = 1;
  /** How far the picture is shaken off centre in this frame (px). */
  shakeX = 0;
  shakeY = 0;
  shakeOn = true;
  /** Battle in the dark: only how it looks changes, so it can be switched in the middle of one. */
  night = false;
  private nightLayer: NightLayer | null = null;
  /** Called with how hard something hit the player (for the game pad's rumble). */
  onImpact: ((amount: number) => void) | null = null;

  constructor(
    readonly match: Match,
    private audio: AudioEngine | null,
  ) {
    this.ground = new ArenaCanvas(match.arena);
    this.focus = match.human >= 0 ? match.human : 0;
    const t = match.tanks[this.focus]!;
    this.camX = t.x;
    this.camY = t.y;
  }

  get human(): Tank | null {
    return this.match.human >= 0 ? this.match.tanks[this.match.human]! : null;
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.vw / 2) / this.zoom + this.camX, y: (sy - this.vh / 2) / this.zoom + this.camY };
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.camX) * this.zoom + this.vw / 2, y: (y - this.camY) * this.zoom + this.vh / 2 };
  }

  say(text: string, color = '#fff'): void {
    this.messages.unshift({ text, color, t: 3.5 });
    if (this.messages.length > 4) this.messages.pop();
  }

  /** Called once per frame after the simulation steps: reads the events, moves the camera, ages the effects. */
  update(dt: number, lookAhead: { x: number; y: number } | null): void {
    this.time += dt;
    for (const e of this.match.drainEvents()) this.onEvent(e);
    this.ground.refresh();
    this.fx.update(dt);
    for (const m of this.messages) m.t -= dt;
    while (this.messages.length && this.messages[this.messages.length - 1]!.t <= 0) this.messages.pop();

    // Track prints, exhaust and the smoke of damaged tanks.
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
        if (t.burnT > 0) this.fx.fire(t.x + (Math.random() - 0.5) * t.radius, t.y + (Math.random() - 0.5) * t.radius, 0, -30);
        if (t.frozenT > 0) this.fx.trail(t.x + (Math.random() - 0.5) * 20, t.y + (Math.random() - 0.5) * 20, '#bfefff');
      }
    }
    for (const p of this.match.projectiles) {
      if (p.weapon === 'rockets' && Math.random() < 0.6) this.fx.trail(p.x, p.y, '#bbb');
      if (p.weapon === 'frost' && Math.random() < 0.4) this.fx.trail(p.x, p.y, '#cff4ff');
      if (p.weapon === 'flamer') this.fx.fire(p.x, p.y, p.vx * 0.1, p.vy * 0.1);
    }

    // The camera.
    this.focusT -= dt;
    if (this.match.human < 0) {
      // Attract mode: follow a tank, switch now and then.
      const cur = this.match.tanks[this.focus];
      if (!cur?.alive || this.focusT <= 0) {
        const alive = this.match.tanks.filter((t) => t.alive);
        if (alive.length) this.focus = alive[Math.floor(Math.random() * alive.length)]!.id;
        this.focusT = 12;
      }
    }
    const f = this.match.tanks[this.focus]!;
    let tx = f.alive ? f.x : this.match.baseOf(f.id).x;
    let ty = f.alive ? f.y : this.match.baseOf(f.id).y;
    if (lookAhead && f.alive) {
      tx += lookAhead.x * 0.22;
      ty += lookAhead.y * 0.22;
    }
    this.camX = damp(this.camX, tx, 6, dt);
    this.camY = damp(this.camY, ty, 6, dt);
    const s = this.shakeOn ? this.fx.shake : 0;
    this.shakeX = (Math.random() - 0.5) * s;
    this.shakeY = (Math.random() - 0.5) * s;
  }

  private sound(kind: Sfx, x: number, y: number): void {
    if (!this.audio) return;
    const d = Math.hypot(x - this.camX, y - this.camY);
    const vol = clamp(1 - d / 1200, 0, 1);
    this.audio.play(kind, this.match.human < 0 ? vol * 0.4 : vol);
  }

  private name(id: number): string {
    if (id < 0) return 'the arena';
    const t = this.match.tanks[id]!;
    return t.human ? 'You' : t.name;
  }

  private onEvent(e: MatchEvent): void {
    const m = this.match;
    const me = m.human;
    switch (e.type) {
      case 'shot': {
        const w = WEAPONS[e.weapon];
        if (e.weapon !== 'flamer' && e.weapon !== 'mines' && e.weapon !== 'tesla') this.fx.muzzle(e.x, e.y, e.angle, w.color, e.weapon === 'minigun' ? 0.6 : 1);
        if (e.weapon !== 'mines') this.sound(e.weapon, e.x, e.y);
        if (e.tank === this.focus && (e.weapon === 'cannon' || e.weapon === 'railgun' || e.weapon === 'mortar')) this.fx.shake = Math.min(14, this.fx.shake + 1.5);
        if (e.tank === me && (e.weapon === 'cannon' || e.weapon === 'railgun' || e.weapon === 'mortar' || e.weapon === 'rockets')) this.onImpact?.(1.2);
        break;
      }
      case 'hit':
        this.fx.sparks(e.x, e.y, WEAPONS[e.weapon].color, e.weapon === 'minigun' ? 2 : 6, 200);
        if (e.target >= 0) this.sound('hit', e.x, e.y);
        if (e.target === me) this.onImpact?.(e.dmg / 3);
        if (e.target >= 0 && e.dmg >= 1 && (e.target === me || m.tanks[e.target]!.lastHitBy === me)) this.fx.text(e.x, e.y - 10, `-${Math.round(e.dmg)}`, e.target === me ? '#ff7070' : '#ffe38a');
        break;
      case 'explosion':
        this.fx.explosion(e.x, e.y, e.radius, e.color);
        this.ground.scorch(e.x, e.y, e.radius * 0.8);
        this.sound(e.radius >= 60 ? 'bigExplosion' : 'explosion', e.x, e.y);
        if (me >= 0 && m.tanks[me]!.alive) {
          const d = Math.hypot(m.tanks[me]!.x - e.x, m.tanks[me]!.y - e.y);
          this.onImpact?.((e.radius / 6) * Math.max(0, 1 - d / (e.radius * 3)));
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
        if (e.tank === me) {
          this.say(e.by >= 0 && e.by !== me ? `Destroyed by ${this.name(e.by)}!` : 'Your tank was destroyed!', '#ff6b6b');
          this.onImpact?.(12);
        }
        else if (e.by === me) this.say(`You destroyed ${t.name}!`, '#ffd23f');
        break;
      }
      case 'respawn':
        if (e.tank === me) this.say('Back in action!', '#5dff9a');
        break;
      case 'eliminated': {
        const t = m.tanks[e.tank]!;
        if (e.tank === me) break;
        const why = e.reason === 'flag' ? 'lost the flag' : 'destroyed';
        this.say(`${t.name} is out (${why})`, t.color);
        break;
      }
      case 'flag': {
        const owner = m.tanks[e.team]!;
        const who = this.name(e.tank);
        const ownerName = e.team === me ? 'your' : `${owner.name}'s`;
        switch (e.action) {
          case 'stolen':
            if (e.tank === me) {
              this.say(`You have ${owner.name}'s flag! Bring it home!`, '#ffd23f');
              this.audio?.play('flagStolen');
            } else if (e.team === me) {
              this.say(`${who} stole your flag!`, '#ff6b6b');
              this.audio?.play('flagLost');
            } else this.say(`${who} stole ${ownerName} flag`, '#c8cede');
            break;
          case 'dropped':
            this.say(`${ownerName[0]!.toUpperCase()}${ownerName.slice(1)} flag was dropped`, e.team === me ? '#ffb36b' : '#c8cede');
            break;
          case 'returned':
            if (e.team === me) {
              this.say('Your flag is back home', '#5dff9a');
              this.audio?.play('flagReturned');
            } else this.say(`${owner.name}'s flag is back home`, '#c8cede');
            break;
          case 'captured':
            if (e.tank === me) {
              this.say(`Flag captured! ${owner.name} is out!`, '#ffd23f');
              this.audio?.play('flagCaptured');
            } else if (e.team === me) this.say(`${who} captured your flag!`, '#ff6b6b');
            else this.say(`${who} captured ${ownerName} flag`, '#c8cede');
            break;
        }
        break;
      }
      case 'pickup':
        if (e.tank === me) {
          const label = e.kind === 'weapon' ? `+ ${WEAPONS[e.weapon!].name}` : `+ ${PICKUP_INFO[e.kind].name}`;
          this.fx.text(e.x, e.y - 12, label, PICKUP_INFO[e.kind].color);
          this.audio?.play('pickup');
        } else this.sound('pickup', e.x, e.y);
        break;
      case 'over':
        break;
    }
  }

  // -------------------------------------------------------------------------------------------------------------------

  render(ctx: CanvasRenderingContext2D, w: number, h: number, aim: AimInfo, hud = true): void {
    this.vw = w;
    this.vh = h;
    const a = this.match.arena;
    this.zoom = clamp(Math.min(w, h) / 760, 0.45, 1.5);
    // Keep the camera inside the arena (or centre a small arena).
    const halfW = w / 2 / this.zoom;
    const halfH = h / 2 / this.zoom;
    this.camX = a.w <= halfW * 2 ? a.w / 2 : clamp(this.camX, halfW, a.w - halfW);
    this.camY = a.h <= halfH * 2 ? a.h / 2 : clamp(this.camY, halfH, a.h - halfH);

    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, w, h);
    const view = { x0: this.camX - halfW - 40, y0: this.camY - halfH - 40, x1: this.camX + halfW + 40, y1: this.camY + halfH + 40 };
    const toWorld = () => {
      ctx.save();
      ctx.translate(w / 2 + this.shakeX, h / 2 + this.shakeY);
      ctx.scale(this.zoom, this.zoom);
      ctx.translate(-this.camX, -this.camY);
    };
    toWorld();
    this.drawWorld(ctx, view);
    ctx.restore();
    if (this.night) {
      this.nightLayer ??= new NightLayer(this.match.arena);
      this.nightLayer.draw(ctx, this, w, h);
    }
    toWorld();
    this.drawOverlay(ctx, view, aim);
    ctx.restore();

    if (hud) drawHud(ctx, this, w, h, aim);
  }

  private drawWorld(ctx: CanvasRenderingContext2D, v: { x0: number; y0: number; x1: number; y1: number }): void {
    const m = this.match;
    const a = m.arena;
    const sx = clamp(Math.floor(v.x0), 0, a.w);
    const sy = clamp(Math.floor(v.y0), 0, a.h);
    const sw = clamp(Math.ceil(v.x1), 0, a.w) - sx;
    const sh = clamp(Math.ceil(v.y1), 0, a.h) - sy;
    if (sw > 0 && sh > 0) ctx.drawImage(this.ground.canvas, sx, sy, sw, sh, sx, sy, sw, sh);

    this.drawLiquidShimmer(ctx, v);
    this.drawBases(ctx);
    this.drawMines(ctx);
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
      if (t.boostT > 0) {
        ctx.fillStyle = 'rgba(255,122,26,0.25)';
        ctx.beginPath();
        ctx.arc(t.x - Math.cos(t.angle) * t.radius, t.y - Math.sin(t.angle) * t.radius, t.radius * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      drawTank(ctx, { model: t.model.id, radius: t.radius, color: t.frozenT > 0 ? mixIce(t.color) : t.color, angle: t.angle, turret: t.turret, treadL: t.treadL, treadR: t.treadR, recoil: t.recoil, weapon: t.weapon, flash: clamp(1 - t.hitT * 8, 0, 1) }, t.x, t.y, this.time);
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

    for (const p of m.projectiles) this.drawProjectile(ctx, p);
    this.fx.drawOver(ctx);
  }

  /** What stays readable at night, over the dark: energy bars, names and the player's aim. */
  private drawOverlay(ctx: CanvasRenderingContext2D, v: { x0: number; y0: number; x1: number; y1: number }, aim: AimInfo): void {
    const m = this.match;
    // Energy bars and names over the tanks.
    for (const t of m.tanks) if (t.alive && inView(t, v)) this.drawTankLabel(ctx, t);

    // The player's aim: the landing spot of the mortar.
    const me = this.human;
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
      const p = this.screenToWorld(aim.mouse.x, aim.mouse.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2 / this.zoom;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10 / this.zoom, 0, Math.PI * 2);
      ctx.moveTo(p.x - 16 / this.zoom, p.y);
      ctx.lineTo(p.x - 5 / this.zoom, p.y);
      ctx.moveTo(p.x + 5 / this.zoom, p.y);
      ctx.lineTo(p.x + 16 / this.zoom, p.y);
      ctx.moveTo(p.x, p.y - 16 / this.zoom);
      ctx.lineTo(p.x, p.y - 5 / this.zoom);
      ctx.moveTo(p.x, p.y + 5 / this.zoom);
      ctx.lineTo(p.x, p.y + 16 / this.zoom);
      ctx.stroke();
    }
  }

  private drawLiquidShimmer(ctx: CanvasRenderingContext2D, v: { x0: number; y0: number; x1: number; y1: number }): void {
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

  private drawMines(ctx: CanvasRenderingContext2D): void {
    const me = this.match.human;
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
    const ang = Math.atan2(p.vy, p.vx);
    switch (p.weapon) {
      case 'flamer':
        return;
      case 'mortar': {
        const k = p.t / p.dur;
        const lift = Math.sin(Math.PI * k) * 90;
        // The landing spot, then the shadow, then the shell up in the air.
        ctx.strokeStyle = `rgba(255,80,80,${0.4 + 0.4 * k})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.tx, p.ty, w.splash * (1 - k * 0.4), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = w.color;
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
        ctx.strokeStyle = w.color;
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
    const y = t.y - t.radius - 20;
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

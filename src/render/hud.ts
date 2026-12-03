import { FLAG_GUIDE_KEY, keyName } from '../core/controls';
import { clamp } from '../core/math';
import { STICK_RADIUS, TouchControls } from '../core/touch';
import { FLAG_LOCK_TIME, WEAPON_ORDER, WEAPONS } from '../game/data';
import { FUEL_COLOR } from '../game/extras';
import type { Match } from '../game/match';
import { smokeRadius, smokeThin } from '../game/smoke';
import { JUMP_COOLDOWN, SMOKE_COOLDOWN, type Tank } from '../game/tank';
import { drawArenaMap } from './arenaArt';
import { healthColor, heatColor, rgba } from './color';
import { drawKeyIcon, KEY_COLOR } from './defenceArt';
import { LASER_COLOR, SENTRY_COLOR } from './hazardArt';
import { laserArm, PLASMA_COLOR } from '../game/hazards';
import type { SplitLayout } from './layout';
import type { AimInfo, Cam, MatchView } from './view';

const FONT = '"Segoe UI", system-ui, sans-serif';
const FLAG_GUIDE_HINT = `${keyName(FLAG_GUIDE_KEY)}: FLAG GUIDE`;

interface MiniCache {
  canvas: HTMLCanvasElement;
  t: number;
}
const minis = new WeakMap<MatchView, MiniCache>();

/** The HUD of one player's view (drawn from the view's own corner): their armour, weapons, arrows, messages and banners. */
export function drawPlayerHud(ctx: CanvasRenderingContext2D, view: MatchView, cam: Cam, w: number, h: number, aim: AimInfo, views: number): void {
  const m = view.match;
  const me = cam.player >= 0 ? m.tanks[cam.player]! : null;
  // Everything shrinks on a small screen (or a small share of it), down to a phone held sideways.
  const ui = clamp(Math.min(w / 1150, h / 720), 0.55, 1);
  const touch = !!aim.touch?.active;

  if (me) {
    drawPlayerPanel(ctx, me, 8, 8, ui, aim.auto, m.keyHolder() === me.id, m.abilities);
    drawWeaponBar(ctx, me, w, h, ui, touch, m.abilities, view.time);
    drawArrows(ctx, view, cam, w, h);
  }
  drawMessages(ctx, cam, w, ui, 8 + panelHeight(m.abilities) * ui + 22 * ui);
  if (me && aim.hint && m.time < CONTROLS_HINT_TIME) {
    // The minimap sits in the bottom right corner when there is a single view (balance it on the left), and where the views meet when
    // there are several: keep clear of it.
    const room = views === 1 ? w - 2 * (clamp(w * 0.19, 80, 190) + 12) : w - 2 * (clamp(w * 0.26, 80, 190) / 2 + 12);
    drawHint(ctx, aim.hint, w, h, ui, clamp(CONTROLS_HINT_TIME - m.time, 0, 1), room);
  }

  if (me && !me.alive && !me.out && !m.over) {
    banner(ctx, w, h, `Respawning in ${Math.ceil(me.respawnT)}…`, `${me.lives} ${me.lives === 1 ? 'life' : 'lives'} left`, ui);
  } else if (me?.out && !m.over && views > 1) {
    banner(ctx, w, h, 'OUT', `Watching ${m.tanks[cam.focus]!.name}`, ui);
  }
  if (touch) drawTouch(ctx, aim.touch!, w, h, aim.auto === true, m.abilities);
}

/** What all players share, over the whole screen: the clock, the roster and the minimap (in the free cell when there is one). */
export function drawSharedHud(ctx: CanvasRenderingContext2D, view: MatchView, W: number, H: number, layout: SplitLayout, touch: boolean): void {
  const m = view.match;
  const views = layout.views.length;
  const ui = clamp(Math.min((views > 1 ? W / 2 : W) / 1150, (views > 2 ? H / 2 : H) / 720), 0.55, 1);

  // Split-screen lines.
  if (views > 1) {
    ctx.fillStyle = '#000';
    for (const r of layout.views) {
      ctx.fillRect(r.x + r.w, r.y, layout.gap, r.h);
      ctx.fillRect(r.x, r.y + r.h, r.w + layout.gap, layout.gap);
    }
  }

  // Clock.
  const secs = Math.floor(m.time);
  const top = touch ? 34 : 0;
  ctx.font = `bold ${14 * ui}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, W / 2, 20 * ui + top);
  if (m.time < FLAG_LOCK_TIME) {
    ctx.font = `bold ${13 * ui}px ${FONT}`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(`FLAGS UNLOCK IN ${Math.ceil(FLAG_LOCK_TIME - m.time)}`, W / 2, 38 * ui + top);
  }
  if (layout.spare) {
    // Three players: the free cell holds a big minimap and the roster.
    const s = layout.spare;
    drawRoster(ctx, view, s.x + s.w, s.y, ui, false);
    const mw = Math.min(s.w - 24, ((s.h - 24) * m.arena.w) / m.arena.h);
    drawMinimap(ctx, view, s.x + (s.w - mw) / 2, s.y + s.h - (mw * m.arena.h) / m.arena.w - 12, mw);
    return;
  }
  drawRoster(ctx, view, W, 0, ui, W < 760 || views > 1);
  const mw = clamp((views > 1 ? W * 0.13 : W * 0.19), 80, 190);
  const mh = (mw * m.arena.h) / m.arena.w;
  if (views === 1) {
    // On a narrow screen the weapon bar needs the whole bottom: the map goes above it.
    drawMinimap(ctx, view, W - mw - 8, H - mh - (W < 760 ? 64 : 8), mw, touch);
  } else {
    // Where the views meet.
    const stacked = layout.views[0]!.x === layout.views[1]!.x;
    drawMinimap(ctx, view, stacked ? W - mw - 8 : (W - mw) / 2, stacked ? (H - mh) / 2 : views > 2 ? (H - mh) / 2 : H - mh - 8, mw);
  }
}

/** For how long a battle starts with a reminder of each player's controls. */
const CONTROLS_HINT_TIME = 10;

/** Over the weapon bar: the player's controls, on as many lines as the view needs. */
function drawHint(ctx: CanvasRenderingContext2D, text: string, w: number, h: number, ui: number, alpha: number, room: number): void {
  ctx.globalAlpha = alpha;
  const size = Math.max(10, 13 * ui);
  ctx.font = `bold ${size}px ${FONT}`;
  // Pack the parts ("DRIVE: …", "FIRE: …") into lines that fit.
  const parts = text.split('   ·   ');
  const lines: string[] = [];
  for (const p of parts) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ctx.measureText(`${last}   ·   ${p}`).width <= room) lines[lines.length - 1] = `${last}   ·   ${p}`;
    else lines.push(p);
  }
  const lh = size + 4;
  const bw = Math.min(w - 12, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24);
  const bottom = h - 54 * ui - 52;
  const top = bottom - lines.length * lh;
  ctx.fillStyle = 'rgba(10,13,22,0.8)';
  ctx.beginPath();
  ctx.roundRect(w / 2 - bw / 2, top - 6, bw, lines.length * lh + 10, 8);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23f';
  lines.forEach((l, i) => ctx.fillText(l, w / 2, top + (i + 1) * lh - 4));
  ctx.globalAlpha = 1;
}
function banner(ctx: CanvasRenderingContext2D, w: number, h: number, title: string, sub: string, ui: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, h / 2 - 50 * ui, w, 100 * ui);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${34 * ui}px ${FONT}`;
  ctx.fillText(title, w / 2, h / 2);
  ctx.font = `16px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(sub, w / 2, h / 2 + 28 * ui);
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = 'rgba(10,13,22,0.72)';
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
}

/** What the key is doing, for the caption of the minimap. */
function raidLines(m: Match): string[] {
  const key = m.raidKey;
  switch (key?.state) {
    case 'hidden':
      return ['KEY HIDDEN IN A CRATE'];
    case 'loose':
      return ['KEY ON THE GROUND'];
    case 'carried':
      return [`${m.tanks[key.tank]!.name.toUpperCase()} HAS THE KEY`];
    case 'inserted': {
      const d = m.defences[key.team]!;
      const holder = `${m.tanks[key.by]!.name.toUpperCase()} HAS THE KEY`;
      if (!d.fenceUp) return [holder, `BREACH OPEN / ${Math.ceil(d.fenceT)}s`];
      const gens = d.gens.filter((g) => g.alive).length;
      return [holder, `${gens} GEN LEFT / ${Math.max(0, Math.ceil(key.expiresAt - m.time))}s`];
    }
    default:
      return [];
  }
}

/** The height of a player's panel (before it is scaled): taller when it carries the gauges of the abilities. */
const panelHeight = (abilities: boolean): number => (abilities ? 88 : 74);

function drawPlayerPanel(ctx: CanvasRenderingContext2D, t: Tank, x: number, y: number, ui: number, auto: boolean | undefined, hasKey: boolean, abilities: boolean): void {
  const pw = 250 * ui;
  const ph = panelHeight(abilities) * ui;
  panel(ctx, x, y, pw, ph);
  ctx.textAlign = 'left';
  ctx.font = `bold ${15 * ui}px ${FONT}`;
  ctx.fillStyle = t.color;
  ctx.fillText(t.name, x + 12 * ui, y + 21 * ui);
  ctx.font = `${12 * ui}px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText(t.model.name, x + 12 * ui + ctx.measureText(t.name).width * 1.25 + 6, y + 21 * ui);

  // Lives as small tank pips.
  for (let k = 0; k < t.lives; k++) {
    ctx.fillStyle = t.color;
    ctx.fillRect(x + pw - 16 * ui - k * 12 * ui, y + 11 * ui, 8 * ui, 10 * ui);
  }

  const bx = x + 12 * ui;
  const by = y + 31 * ui;
  const bw = pw - 24 * ui;
  const bh = 14 * ui;
  const f = clamp(t.armour / t.maxArmour, 0, 1);
  ctx.fillStyle = '#2a0c0c';
  ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = healthColor(f);
  ctx.fillRect(bx, by, bw * f, bh);
  if (t.shield > 0) {
    ctx.fillStyle = 'rgba(55,212,255,0.85)';
    ctx.fillRect(bx, by - 4 * ui, (bw * t.shield) / 80, 3 * ui);
  }
  ctx.font = `bold ${11 * ui}px ${FONT}`;
  ctx.fillStyle = '#081008';
  ctx.fillText(`ARMOUR ${Math.ceil(Math.max(0, t.armour))} / ${t.maxArmour}`, bx + 6, by + bh - 3 * ui);

  // The gauges of the abilities: how hot the guns are, the nitro fuel, and whether the jump and the smoke screen are ready.
  let rowEnd = by + bh;
  if (abilities) {
    const gy = by + bh + 5 * ui;
    const gh = 10 * ui;
    drawGauge(ctx, bx, gy, 84 * ui, gh, t.heat, t.overheated ? '#ff4030' : heatColor(t.heat), t.overheated ? 'OVERHEATED' : 'HEAT', ui, t.overheated && Math.floor(performance.now() / 160) % 2 === 0);
    drawGauge(ctx, bx + 88 * ui, gy, 54 * ui, gh, t.nitro, t.nitroLocked ? '#4d7388' : '#58c8ff', 'NITRO', ui, false);
    const ready = t.jumpCd <= 0;
    drawGauge(ctx, bx + 146 * ui, gy, 36 * ui, gh, ready ? 1 : 1 - t.jumpCd / JUMP_COOLDOWN, ready ? '#5dff9a' : '#5b6a78', 'JUMP', ui, false);
    const puffed = t.smokeCd <= 0;
    drawGauge(ctx, bx + 186 * ui, gy, 40 * ui, gh, puffed ? 1 : 1 - t.smokeCd / SMOKE_COOLDOWN, puffed ? '#c3ccdc' : '#5b6a78', 'SMOKE', ui, false);
    rowEnd = gy + gh;
  }

  // Status effects.
  const status: [string, string][] = [];
  if (hasKey) status.push(['RAID KEY', KEY_COLOR]);
  if (t.carrying >= 0) status.push(['FLAG', '#ffd23f']);
  if (t.repairing) status.push(['REPAIRING', '#5dff9a']);
  if (t.shieldT > 0) status.push([`SHIELD ${Math.ceil(t.shieldT)}`, '#37d4ff']);
  if (t.boostT > 0) status.push([`TURBO ${Math.ceil(t.boostT)}`, '#ff7a1a']);
  if (t.reflectT > 0) status.push([`REFLECT ${Math.ceil(t.reflectT)}`, '#e0a8ff']);
  if (t.frozenT > 0) status.push(['FROZEN', '#a8e8ff']);
  if (t.burnT > 0) status.push(['BURNING', '#ff5a1f']);
  if (t.onMud && t.model.id !== 'phantom') status.push(['MUD', '#b38d4b']);
  if (auto !== undefined) status.push([auto ? 'AUTO AIM' : 'MANUAL AIM', '#9fb3d8']);
  let sx = bx;
  ctx.font = `bold ${10 * ui}px ${FONT}`;
  for (const [label, color] of status) {
    const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = rgba(color, 0.2);
    ctx.fillRect(sx, rowEnd + 6 * ui, tw, 15 * ui);
    ctx.fillStyle = color;
    ctx.fillText(label, sx + 5, rowEnd + 17 * ui);
    sx += tw + 4;
  }
}

/** A small bar with its name on it: `f` (0 to 1) of it is filled. */
function drawGauge(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, f: number, color: string, label: string, ui: number, flash: boolean): void {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = flash ? '#ffffff' : color;
  ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.font = `bold ${Math.max(7, 8 * ui)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(label, x + w / 2, y + h - 2 * ui);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, x + w / 2, y + h - 2 * ui);
  ctx.textAlign = 'left';
}

function drawWeaponBar(ctx: CanvasRenderingContext2D, t: Tank, w: number, h: number, ui: number, touch: boolean, abilities: boolean, time: number): void {
  // The bar takes at most the middle 56% of the width, leaving the corners to the minimap and the touch buttons. In a small view
  // (a split screen) only the weapons the tank carries are shown.
  const full = (w * 0.56) / WEAPON_ORDER.length - 4 >= 26;
  const list = full ? WEAPON_ORDER : WEAPON_ORDER.filter((id) => t.ammo[id] > 0);
  const slot = full ? clamp((w * 0.56) / WEAPON_ORDER.length - 4, 26, 54) : clamp((w * 0.7) / list.length - 4, 24, 44);
  const gap = 4;
  const total = list.length * (slot + gap) - gap;
  const x0 = w / 2 - total / 2;
  const y0 = h - slot - (touch ? 14 : 10);
  list.forEach((id) => {
    const i = WEAPON_ORDER.indexOf(id);
    const k = list.indexOf(id);
    const def = WEAPONS[id];
    const ammo = t.ammo[id];
    const owned = ammo > 0;
    const x = x0 + k * (slot + gap);
    const sel = t.weapon === id;
    ctx.fillStyle = sel ? 'rgba(255,255,255,0.18)' : 'rgba(10,13,22,0.72)';
    ctx.strokeStyle = sel ? def.color : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = sel ? 2.5 : 1;
    ctx.beginPath();
    ctx.roundRect(x, y0, slot, slot, 6);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = owned ? 1 : 0.28;
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.max(8, slot * 0.23)}px ${FONT}`;
    ctx.fillStyle = def.color;
    ctx.fillText(def.short, x + slot / 2, y0 + slot * 0.45);
    ctx.font = `${Math.max(8, slot * 0.21)}px ${FONT}`;
    ctx.fillStyle = '#fff';
    ctx.fillText(ammo === Infinity ? '∞' : String(Math.max(0, Math.floor(ammo))), x + slot / 2, y0 + slot * 0.82);
    if (!touch && slot >= 34) {
      ctx.textAlign = 'left';
      ctx.font = `${9 * ui}px ${FONT}`;
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillText(String((i + 1) % 10), x + 4, y0 + 11 * ui);
    }
    ctx.globalAlpha = 1;
  });
  // The name of the weapon in the turret, or a warning when the guns are jammed.
  ctx.textAlign = 'center';
  ctx.font = `bold ${13 * ui}px ${FONT}`;
  if (abilities && t.overheated) {
    ctx.fillStyle = Math.sin(time * 14) > 0 ? '#ff4030' : '#ffd0c8';
    ctx.fillText('OVERHEATED', w / 2, y0 - 8);
  } else {
    ctx.fillStyle = WEAPONS[t.weapon].color;
    ctx.fillText(WEAPONS[t.weapon].name.toUpperCase(), w / 2, y0 - 8);
  }
}

/** The tanks, their armour, lives and flags, in a panel whose top right corner is at (right, top). */
function drawRoster(ctx: CanvasRenderingContext2D, view: MatchView, right: number, top: number, ui: number, compact: boolean): void {
  const m = view.match;
  // Compact: no names, just the colour, the armour and the flag.
  const rw = (compact ? 120 : 210) * ui;
  const barX = compact ? 24 : 104;
  const rh = 22 * ui;
  const x = right - rw - 8;
  const y = top + 8;
  panel(ctx, x, y, rw, rh * m.tanks.length + 10);
  m.tanks.forEach((t, i) => {
    const ry = y + 5 + i * rh;
    ctx.globalAlpha = t.out ? 0.4 : 1;
    ctx.fillStyle = t.color;
    ctx.fillRect(x + 8, ry + 5 * ui, 10 * ui, 12 * ui);
    ctx.textAlign = 'left';
    ctx.font = `${t.human ? 'bold ' : ''}${12 * ui}px ${FONT}`;
    ctx.fillStyle = '#fff';
    if (!compact) ctx.fillText(t.name.slice(0, 10), x + 24 * ui, ry + 15 * ui);
    if (t.out) {
      ctx.fillStyle = '#ff6b6b';
      ctx.font = `bold ${11 * ui}px ${FONT}`;
      ctx.fillText('OUT', x + (barX + 8) * ui, ry + 15 * ui);
    } else {
      const f = clamp(t.armour / t.maxArmour, 0, 1);
      ctx.fillStyle = '#2a0c0c';
      ctx.fillRect(x + barX * ui, ry + 8 * ui, 54 * ui, 6 * ui);
      ctx.fillStyle = t.alive ? healthColor(f) : '#555';
      ctx.fillRect(x + barX * ui, ry + 8 * ui, 54 * ui * (t.alive ? f : 0), 6 * ui);
      if (t.lives > 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = `${10 * ui}px ${FONT}`;
        ctx.fillText(`×${t.lives}`, x + (barX + 56) * ui, ry + 15 * ui);
      }
    }
    // Fence (a bolt) and shield (a dome): bright when up.
    const d = m.defences[t.id];
    if (d && !t.out) {
      const bx = x + rw - 46 * ui;
      ctx.fillStyle = d.fenceUp ? '#ffd23f' : 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.moveTo(bx + 4 * ui, ry + 4 * ui);
      ctx.lineTo(bx, ry + 11 * ui);
      ctx.lineTo(bx + 3 * ui, ry + 11 * ui);
      ctx.lineTo(bx + 1 * ui, ry + 18 * ui);
      ctx.lineTo(bx + 7 * ui, ry + 9 * ui);
      ctx.lineTo(bx + 4 * ui, ry + 9 * ui);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = m.shieldUp(t.id) ? '#6fe6ff' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx + 16 * ui, ry + 15 * ui, 6 * ui, Math.PI, 0);
      ctx.stroke();
    }
    // Flag status.
    const f = m.flags[t.id]!;
    const fx = x + rw - 22 * ui;
    if (f.state !== 'gone') {
      ctx.fillStyle = f.state === 'home' ? t.color : '#ff4d4d';
      ctx.fillRect(fx, ry + 4 * ui, 1.5, 14 * ui);
      ctx.beginPath();
      ctx.moveTo(fx + 1.5, ry + 4 * ui);
      ctx.lineTo(fx + 12 * ui, ry + 8 * ui);
      ctx.lineTo(fx + 1.5, ry + 12 * ui);
      ctx.fill();
      if (f.state !== 'home') {
        ctx.font = `bold ${11 * ui}px ${FONT}`;
        ctx.fillStyle = f.state === 'carried' ? '#ff4d4d' : '#ffb36b';
        ctx.fillText(f.state === 'carried' ? '!' : '?', fx - 10 * ui, ry + 15 * ui);
      }
    }
    ctx.globalAlpha = 1;
  });
}

/** The minimap, `mw` wide with its top left corner at (x, y). */
function drawMinimap(ctx: CanvasRenderingContext2D, view: MatchView, x: number, y: number, mw: number, touch = false): void {
  const m = view.match;
  const a = m.arena;
  const mh = (mw * a.h) / a.w;
  let cache = minis.get(view);
  if (!cache || view.time - cache.t > 1.5) {
    const c = cache?.canvas ?? document.createElement('canvas');
    c.width = a.cols * 4;
    c.height = a.rows * 4;
    drawArenaMap(c.getContext('2d')!, a, 0, 0, c.width, c.height);
    cache = { canvas: c, t: view.time };
    minis.set(view, cache);
  }
  ctx.globalAlpha = 0.9;
  ctx.drawImage(cache.canvas, x, y, mw, mh);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, mw, mh);
  const sx = mw / a.w;
  const sy = mh / a.h;
  // Fences, locks, generators and bonus chickens.
  for (const d of m.defences) {
    if (m.tanks[d.team]!.out) continue;
    const color = m.tanks[d.team]!.color;
    ctx.strokeStyle = d.fenceUp ? rgba(color, 0.9) : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = d.fenceUp ? 1.5 : 1;
    ctx.beginPath();
    ctx.ellipse(x + d.base.x * sx, y + d.base.y * sy, d.ringR * sx, d.ringR * sy, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + d.lock.x * sx - 2, y + d.lock.y * sy - 2, 4, 4);
    for (const g of d.gens) {
      if (!g.alive) continue;
      ctx.fillStyle = m.generatorsExposed(d.team) ? KEY_COLOR : '#6fe6ff';
      ctx.fillRect(x + g.x * sx - 1.5, y + g.y * sy - 1.5, 3, 3);
    }
  }
  ctx.fillStyle = '#fff';
  for (const ch of m.chickens) if (ch.alive) ctx.fillRect(x + ch.x * sx - 1, y + ch.y * sy - 1, 2, 2);
  // Lasers (with their beams turning), cannons and plasma launchers, and the towers of the bases in the colour of their owners.
  ctx.lineWidth = 1;
  for (const l of m.lasers) {
    ctx.strokeStyle = rgba(LASER_COLOR, 0.65);
    for (let k = 0; k < l.arms; k++) {
      const arm = laserArm(l, k);
      ctx.beginPath();
      ctx.moveTo(x + l.x * sx, y + l.y * sy);
      ctx.lineTo(x + (l.x + Math.cos(arm) * l.reach[k]!) * sx, y + (l.y + Math.sin(arm) * l.reach[k]!) * sy);
      ctx.stroke();
    }
    ctx.fillStyle = LASER_COLOR;
    ctx.fillRect(x + l.x * sx - 2, y + l.y * sy - 2, 4, 4);
  }
  for (const u of m.turrets) {
    if (!u.alive) continue;
    ctx.fillStyle = u.team >= 0 ? m.tanks[u.team]!.color : u.kind === 'plasma' ? PLASMA_COLOR : SENTRY_COLOR;
    const size = u.team >= 0 ? 3 : 4.5;
    ctx.fillRect(x + u.x * sx - size / 2, y + u.y * sy - size / 2, size, size);
  }
  // Teleporters (a ring in the colour of the pair), recall pads (a white square) and fuel tanks (orange dots).
  ctx.lineWidth = 1.5;
  for (const p of m.pads) {
    ctx.strokeStyle = p.color;
    if (p.kind === 'link') {
      ctx.beginPath();
      ctx.arc(x + p.x * sx, y + p.y * sy, 3.2, 0, Math.PI * 2);
      ctx.stroke();
    } else ctx.strokeRect(x + p.x * sx - 2.5, y + p.y * sy - 2.5, 5, 5);
  }
  ctx.fillStyle = FUEL_COLOR;
  for (const f of m.fuelTanks) if (f.alive) ctx.fillRect(x + f.x * sx - 1.2, y + f.y * sy - 1.2, 2.4, 2.4);
  // Hangars (a green cross in the colour of the base), and the clouds of smoke.
  for (const h of m.hangars) {
    if (m.tanks[h.team]!.out) continue;
    ctx.fillStyle = '#5dff9a';
    ctx.fillRect(x + h.x * sx - 2.5, y + h.y * sy - 0.7, 5, 1.4);
    ctx.fillRect(x + h.x * sx - 0.7, y + h.y * sy - 2.5, 1.4, 5);
  }
  for (const c of m.smokes) {
    ctx.fillStyle = `rgba(220,226,238,${0.35 * smokeThin(c)})`;
    ctx.beginPath();
    ctx.arc(x + c.x * sx, y + c.y * sy, Math.max(2, smokeRadius(c) * sx), 0, Math.PI * 2);
    ctx.fill();
  }
  const key = m.raidKey;
  ctx.fillStyle = 'rgba(160,220,255,0.6)';
  for (const b of m.bumpers) ctx.fillRect(x + b.x * sx - 1, y + b.y * sy - 1, 2, 2);
  for (const p of m.pickups) {
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(x + p.x * sx - 1.5, y + p.y * sy - 1.5, 3, 3);
  }
  for (const f of m.flags) {
    if (f.state === 'gone') continue;
    ctx.fillStyle = m.tanks[f.team]!.color;
    ctx.strokeStyle = '#fff';
    const fx = x + f.x * sx;
    const fy = y + f.y * sy;
    ctx.beginPath();
    ctx.moveTo(fx, fy - 7);
    ctx.lineTo(fx + 7, fy - 4.5);
    ctx.lineTo(fx, fy - 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(fx - 0.5, fy - 7, 1.2, 8);
  }
  for (const t of m.tanks) {
    if (!t.alive) continue;
    const tx = x + t.x * sx;
    const ty = y + t.y * sy;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(tx, ty, t.human ? 4.5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (t.human) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  // The key itself, once it is out of its crate: on whoever has it (and linked to the lock it is plugged into), or on the ground.
  const holder = m.tanks[m.keyHolder()];
  if (key?.state === 'inserted' && holder?.alive) {
    const lock = m.defences[key.team]!.lock;
    ctx.strokeStyle = rgba(KEY_COLOR, 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + lock.x * sx, y + lock.y * sy);
    ctx.lineTo(x + holder.x * sx, y + holder.y * sy);
    ctx.stroke();
  }
  if (key && key.state !== 'hidden') {
    const spot = holder?.alive ? holder : key.state === 'loose' ? key : key.state === 'inserted' ? m.defences[key.team]!.lock : null;
    if (spot) drawKeyIcon(ctx, x + spot.x * sx, y + spot.y * sy - 3, 7);
  }
  if (key && !m.over) {
    const lines = [...raidLines(m), touch ? 'PAUSE: FLAG GUIDE' : FLAG_GUIDE_HINT];
    const ph = lines.length * 14 + 9;
    panel(ctx, x, y - ph - 3, mw, ph);
    ctx.textAlign = 'center';
    lines.forEach((text, i) => {
      const hint = i === lines.length - 1;
      ctx.font = `bold ${hint ? 10 : 11}px ${FONT}`;
      ctx.fillStyle = hint ? '#f2f5ff' : KEY_COLOR;
      ctx.fillText(text, x + mw / 2, y - ph - 3 + 15 + i * 14, mw - 10);
    });
  }
  // The part of the arena each view shows.
  for (const c of view.cams) {
    const tl = c.screenToWorld(c.rect.x, c.rect.y);
    const br = c.screenToWorld(c.rect.x + c.rect.w, c.rect.y + c.rect.h);
    ctx.strokeStyle = c.player >= 0 && view.cams.length > 1 ? rgba(m.tanks[c.player]!.color, 0.8) : 'rgba(255,255,255,0.5)';
    ctx.strokeRect(x + clamp(tl.x, 0, a.w) * sx, y + clamp(tl.y, 0, a.h) * sy, (clamp(br.x, 0, a.w) - clamp(tl.x, 0, a.w)) * sx, (clamp(br.y, 0, a.h) - clamp(tl.y, 0, a.h)) * sy);
  }
}

function drawMessages(ctx: CanvasRenderingContext2D, cam: Cam, w: number, ui: number, top: number): void {
  ctx.textAlign = 'center';
  cam.messages.forEach((msg, i) => {
    const y = top + i * 24 * ui;
    ctx.globalAlpha = clamp(msg.t, 0, 1);
    // A long message shrinks to fit a small view.
    const size = (i === 0 ? 18 : 15) * ui;
    ctx.font = `bold ${size}px ${FONT}`;
    const fit = ctx.measureText(msg.text).width;
    if (fit > w - 16) ctx.font = `bold ${Math.max(9, (size * (w - 16)) / fit)}px ${FONT}`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeText(msg.text, w / 2, y);
    ctx.fillStyle = msg.color;
    ctx.fillText(msg.text, w / 2, y);
  });
  ctx.globalAlpha = 1;
}

/** Arrows on the edge of the screen: home while carrying a flag, and towards whoever has your flag. */
function drawArrows(ctx: CanvasRenderingContext2D, view: MatchView, cam: Cam, w: number, h: number): void {
  const m = view.match;
  const me = m.tanks[cam.player]!;
  if (!me.alive) return;
  const targets: { x: number; y: number; color: string; label: string }[] = [];
  if (me.carrying >= 0) {
    const b = m.baseOf(me.id);
    targets.push({ x: b.x, y: b.y, color: '#ffd23f', label: 'HOME' });
  }
  const mine = m.flags[me.id]!;
  if (mine.state === 'carried' || mine.state === 'dropped') targets.push({ x: mine.x, y: mine.y, color: '#ff4d4d', label: 'YOUR FLAG' });
  for (const t of targets) {
    const s = cam.worldToView(t.x, t.y);
    if (s.x > 30 && s.x < w - 30 && s.y > 30 && s.y < h - 30) continue;
    const ang = Math.atan2(s.y - h / 2, s.x - w / 2);
    const k = Math.min((w / 2 - 50) / Math.abs(Math.cos(ang) || 1e-6), (h / 2 - 50) / Math.abs(Math.sin(ang) || 1e-6));
    const ax = w / 2 + Math.cos(ang) * k;
    const ay = h / 2 + Math.sin(ang) * k;
    const pulse = 0.7 + 0.3 * Math.sin(view.time * 8);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(ang);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-8, -12);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-8, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.font = `bold 11px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = t.color;
    ctx.fillText(t.label, ax - Math.cos(ang) * 28, ay - Math.sin(ang) * 28 + 4);
  }
}

function drawTouch(ctx: CanvasRenderingContext2D, touch: TouchControls, w: number, h: number, auto: boolean, abilities: boolean): void {
  const draw = (s: TouchControls['move'], color: string, hint: string, hx: number) => {
    if (s) {
      ctx.strokeStyle = rgba(color, 0.5);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.ox, s.oy, STICK_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      const r = TouchControls.read(s)!;
      ctx.fillStyle = rgba(color, 0.6);
      ctx.beginPath();
      ctx.arc(s.ox + Math.cos(r.angle) * r.amount * STICK_RADIUS, s.oy + Math.sin(r.angle) * r.amount * STICK_RADIUS, 24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.font = `12px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText(hint, hx, h - 110);
    }
  };
  draw(touch.move, '#ffffff', 'drag here to drive', w * 0.2);
  draw(touch.aim, '#ff7a1a', auto ? 'drag here to fire' : 'drag here to aim and fire', w * 0.8);
  const wb = touch.weaponButton(w, h);
  ctx.fillStyle = 'rgba(10,13,22,0.7)';
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(wb.x, wb.y, wb.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('WEAPON', wb.x, wb.y + 4);
  if (abilities) {
    // A tap on JUMP or SMOKE, and NITRO while a finger holds it.
    const button = (b: { x: number; y: number; r: number }, label: string, lit: boolean) => {
      ctx.fillStyle = lit ? 'rgba(88,200,255,0.55)' : 'rgba(10,13,22,0.7)';
      ctx.strokeStyle = lit ? '#58c8ff' : 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = `bold 11px ${FONT}`;
      ctx.fillText(label, b.x, b.y + 4);
    };
    button(touch.jumpButton(w, h), 'JUMP', false);
    button(touch.nitroButton(w, h), 'NITRO', touch.nitroHeld);
    button(touch.smokeButton(w, h), 'SMOKE', false);
  }
  const pb = touch.pauseButton(w);
  ctx.fillStyle = 'rgba(10,13,22,0.7)';
  ctx.beginPath();
  ctx.arc(pb.x, pb.y, pb.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.fillRect(pb.x - 7, pb.y - 8, 5, 16);
  ctx.fillRect(pb.x + 2, pb.y - 8, 5, 16);
}

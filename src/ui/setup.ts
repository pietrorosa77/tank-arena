import { controlsHelp, fitScheme, isPadScheme, keyName, keysOf, padIndex, SHARED_SCHEMES, SOLO_SCHEMES, schemeLabel, type Scheme } from '../core/controls';
import { MAX_PLAYERS, type AimMode, type SetupPrefs } from '../core/storage';
import { generateArena, resolveArena } from '../game/arena';
import { ARENA_PRESETS, DIFFICULTY_NAMES, TANK_ORDER, TANKS, TEAM_COLORS, TEAM_NAMES, WEAPONS } from '../game/data';
import { drawArenaMap } from '../render/arenaArt';
import { drawTank } from '../render/tankArt';
import { button, clear, h, optionRow } from './dom';
import type { AppApi, Screen } from './types';

const LIVES = [2, 3, 4, 5];

/** The battle setup: who plays (1 to 4 people, split screen), with which tank, colour and controls, and the battle itself. */
export function setupScreen(app: AppApi, humans?: number): Screen {
  const saved = app.settings().setup;
  const prefs: SetupPrefs = { ...saved, players: saved.players.map((p) => ({ ...p })) };
  if (humans) prefs.humans = Math.min(MAX_PLAYERS, Math.max(1, humans));
  prefs.count = Math.max(prefs.count, prefs.humans, 2);
  let seed = (Math.random() * 2 ** 31) >>> 0;
  /** The player whose tank the preview shows. */
  let shown = 0;
  const save = () => app.setSettings({ setup: { ...prefs, players: prefs.players.map((p) => ({ ...p })) } });
  const arenaIds = ['random', ...ARENA_PRESETS.map((p) => p.id)];
  const cycle = <T>(list: readonly T[], cur: T, dir: number): T => list[(list.indexOf(cur) + dir + list.length) % list.length]!;
  const active = () => prefs.players.slice(0, prefs.humans);

  // The tank preview: a canvas with the chosen model turning slowly.
  const tankCanvas = h('canvas', { class: 'tank-preview', width: '220', height: '160' });
  const previewTitle = h('div', { class: 'preview-title' });
  const stats = h('div', { class: 'stats' });
  const mapCanvas = h('canvas', { class: 'map-preview', width: '280', height: '200' });
  const mapName = h('div', { class: 'map-name' });

  const renderStats = () => {
    const p = prefs.players[shown]!;
    const m = TANKS[p.model];
    previewTitle.textContent = prefs.humans > 1 ? `${p.name}: ${m.name}` : m.name;
    previewTitle.style.color = TEAM_COLORS[p.color]!;
    stats.replaceChildren(
      h('div', { class: 'desc' }, m.desc),
      bar('Armour', m.armour / 260),
      bar('Speed', m.speed / 215),
      bar('Turning', m.turn / 3.5),
      bar('Turret', m.turret / 6.4),
      bar('Ramming', m.ram / 30),
      h('div', { class: 'sig' }, 'Extra weapon: ', h('b', { style: `color:${WEAPONS[m.signature].color}` }, WEAPONS[m.signature].name)),
    );
  };

  const renderMap = () => {
    const look = resolveArena(prefs.arena, seed);
    const a = generateArena({ layout: look.layout, theme: look.theme, seed, count: prefs.count });
    const ctx = mapCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
    const scale = Math.min(mapCanvas.width / a.w, mapCanvas.height / a.h);
    const w = a.w * scale;
    const hh = a.h * scale;
    const x = (mapCanvas.width - w) / 2;
    const y = (mapCanvas.height - hh) / 2;
    drawArenaMap(ctx, a, x, y, w, hh);
    for (const b of a.bases) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x + b.x * scale, y + b.y * scale, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    mapName.textContent = prefs.arena === 'random' ? `Random: ${look.name}` : look.name;
  };

  let raf = 0;
  const spin = (now: number) => {
    const ctx = tankCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, tankCanvas.width, tankCanvas.height);
    const p = prefs.players[shown]!;
    const m = TANKS[p.model];
    const a = now / 1600;
    ctx.save();
    ctx.translate(tankCanvas.width / 2, tankCanvas.height / 2);
    ctx.scale(2.4, 2.4);
    drawTank(ctx, { model: m.id, radius: m.radius, color: TEAM_COLORS[p.color]!, angle: a, turret: a + Math.sin(now / 900) * 0.8, treadL: now / 40, treadR: now / 40, recoil: 0, weapon: m.signature, flash: 0 }, 0, 0, now / 1000);
    ctx.restore();
    raf = requestAnimationFrame(spin);
  };
  raf = requestAnimationFrame(spin);

  const show = (i: number) => {
    shown = i;
    renderStats();
  };

  /** The rows of one player: name, tank, colour and (with others playing) controls. */
  const playerBlock = (i: number): HTMLElement => {
    const p = prefs.players[i]!;
    const others = () => active().filter((_, k) => k !== i);
    const nameInput = h('input', { class: 'name-input', maxlength: '12', value: p.name, 'data-nav': true, 'aria-label': `Name of player ${i + 1}` });
    nameInput.addEventListener('input', () => {
      p.name = nameInput.value.trim().slice(0, 12) || `Player ${i + 1}`;
      save();
      if (shown === i) renderStats();
    });
    nameInput.addEventListener('focus', () => show(i));
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        nameInput.blur();
        const next = (e.key === 'ArrowUp' ? nameInput.parentElement?.previousElementSibling : nameInput.parentElement?.nextElementSibling) as HTMLElement | null;
        next?.focus();
        e.preventDefault();
      }
    });
    const model = optionRow(
      'Tank',
      (d) => {
        p.model = cycle(TANK_ORDER, p.model, d);
        show(i);
        save();
        app.sfx('move');
      },
      (cell) => cell.append(TANKS[p.model].name),
    );
    const color = optionRow(
      'Colour',
      (d) => {
        // Two players never share a colour.
        do p.color = (p.color + d + TEAM_COLORS.length) % TEAM_COLORS.length;
        while (others().some((o) => o.color === p.color));
        show(i);
        save();
        app.sfx('move');
      },
      (cell) => cell.append(h('span', { class: 'swatch', style: `background:${TEAM_COLORS[p.color]}` }), TEAM_NAMES[p.color]!),
    );
    // What each control does, under the choice.
    const help = h('table', { class: 'controls-help' });
    const renderHelp = () => {
      help.replaceChildren(...controlsHelp(p.controls).map(([what, keys]) => h('tr', null, h('td', null, what), h('td', null, h('kbd', null, keys)))));
    };
    const controls = optionRow(
      'Controls',
      (d) => {
        // Nor the same keys or pad.
        const list = prefs.humans === 1 ? SOLO_SCHEMES : SHARED_SCHEMES;
        do p.controls = cycle(list, p.controls, d);
        while (others().some((o) => o.controls === p.controls));
        renderHelp();
        aim.refresh();
        save();
        app.sfx('move');
      },
      (cell) => cell.append(controlsLabel(p.controls)),
    );
    renderHelp();
    const aim = optionRow(
      'Turret aim',
      () => {
        p.aim = p.aim === 'auto' ? 'manual' : 'auto';
        save();
        app.sfx('move');
      },
      (cell) => cell.append(aimLabel(p.aim, p.controls)),
    );
    for (const r of [model.row, color.row, controls.row, aim.row]) r.addEventListener('focus', () => show(i));
    const solo = prefs.humans === 1;
    return h(
      'div',
      { class: 'player-block' },
      solo ? null : h('h3', { style: `color:${TEAM_COLORS[p.color]}` }, `PLAYER ${i + 1}`),
      h('div', { class: 'opt-row' }, h('div', { class: 'opt-label' }, 'Name'), nameInput),
      model.row,
      color.row,
      controls.row,
      help,
      aim.row,
    );
  };

  const playersBox = h('div', { class: 'players' });
  const renderPlayers = () => {
    // Players who join take a colour and controls nobody else has.
    const used = new Set<number>();
    const usedControls = new Set<Scheme>();
    for (const p of active()) {
      p.controls = fitScheme(p.controls, prefs.humans === 1);
      while (used.has(p.color)) p.color = (p.color + 1) % TEAM_COLORS.length;
      used.add(p.color);
      while (usedControls.has(p.controls)) p.controls = cycle(prefs.humans === 1 ? SOLO_SCHEMES : SHARED_SCHEMES, p.controls, 1);
      usedControls.add(p.controls);
    }
    clear(playersBox);
    for (let i = 0; i < prefs.humans; i++) playersBox.append(playerBlock(i));
    if (shown >= prefs.humans) shown = 0;
    renderStats();
  };

  const humansRow = optionRow(
    'Players',
    (d) => {
      prefs.humans = Math.min(MAX_PLAYERS, Math.max(1, prefs.humans + d));
      prefs.count = Math.max(prefs.count, prefs.humans, 2);
      renderPlayers();
      count.refresh();
      renderMap();
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.humans === 1 ? '1 (you alone)' : `${prefs.humans} (split screen)`),
  );
  const count = optionRow(
    'Tanks in the arena',
    (d) => {
      prefs.count = Math.min(8, Math.max(prefs.humans, 2, prefs.count + d));
      renderMap();
      save();
      app.sfx('move');
    },
    (cell) => {
      const cpu = prefs.count - prefs.humans;
      if (prefs.humans === 1) cell.append(`${prefs.count}  (you + ${cpu} enemies)`);
      else cell.append(`${prefs.count}  (${cpu === 0 ? 'no computer tanks' : `+ ${cpu} computer`})`);
    },
  );
  const arena = optionRow(
    'Arena',
    (d) => {
      prefs.arena = cycle(arenaIds, prefs.arena, d);
      seed = (Math.random() * 2 ** 31) >>> 0;
      renderMap();
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.arena === 'random' ? 'Random' : ARENA_PRESETS.find((p) => p.id === prefs.arena)!.name),
  );
  const diff = optionRow(
    'Computer skill',
    (d) => {
      prefs.difficulty = ((prefs.difficulty + d + 3) % 3) as 0 | 1 | 2;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(DIFFICULTY_NAMES[prefs.difficulty]!),
  );
  const lives = optionRow(
    'Lives',
    (d) => {
      prefs.lives = cycle(LIVES, prefs.lives, d);
      save();
      app.sfx('move');
    },
    (cell) => cell.append(`${prefs.lives} (beat a tank ${prefs.lives} times)`),
  );
  const defences = optionRow(
    'Base defences',
    () => {
      prefs.defences = !prefs.defences;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.defences ? 'ON (key, fences, shields, towers)' : 'OFF (open flags)'),
  );
  const hazards = optionRow(
    'Arena hazards',
    () => {
      prefs.hazards = !prefs.hazards;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.hazards ? 'ON (lasers, plasma, cannons)' : 'OFF (a clear field)'),
  );
  const extras = optionRow(
    'Arena extras',
    () => {
      prefs.extras = !prefs.extras;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.extras ? 'ON (hangars, teleporters, fuel tanks)' : 'OFF (nothing else about)'),
  );
  const abilities = optionRow(
    'Tank abilities',
    () => {
      prefs.abilities = !prefs.abilities;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(prefs.abilities ? 'ON (jump, nitro, smoke, overheating)' : 'OFF (plain tanks)'),
  );
  const night = optionRow(
    'Time of day',
    () => {
      app.setSettings({ night: !app.settings().night });
      app.sfx('move');
    },
    (cell) => cell.append(app.settings().night ? 'Night' : 'Day'),
  );

  const start = () => {
    save();
    app.startMatch(
      {
        seed,
        arena: prefs.arena,
        count: prefs.count,
        players: active().map((p) => ({ name: p.name, model: p.model, color: p.color })),
        difficulty: prefs.difficulty,
        lives: prefs.lives,
        defences: prefs.defences,
        hazards: prefs.hazards,
        extras: prefs.extras,
        abilities: prefs.abilities,
      },
      active().map((p) => ({ controls: p.controls, aim: p.aim })),
    );
  };

  renderPlayers();
  renderMap();

  const el = h(
    'div',
    { class: 'screen setup' },
    h('h1', null, 'BATTLE SETUP'),
    h(
      'div',
      { class: 'setup-grid' },
      h('div', { class: 'card' }, h('h2', null, 'Players'), humansRow.row, playersBox, previewTitle, tankCanvas, stats),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'The battle'),
        count.row,
        arena.row,
        h('div', { class: 'map-wrap' }, mapCanvas, mapName, button('NEW LAYOUT', () => {
          seed = (Math.random() * 2 ** 31) >>> 0;
          renderMap();
          app.sfx('move');
        }, 'small')),
        diff.row,
        lives.row,
        defences.row,
        hazards.row,
        extras.row,
        abilities.row,
        night.row,
      ),
    ),
    h('div', { class: 'menu row' }, button('BACK', () => app.openTitle()), button('START BATTLE', start, 'primary')),
  );
  return {
    el,
    back: () => app.openTitle(),
    dispose: () => cancelAnimationFrame(raf),
  };
}

/** The turret aim choice, with what turns the turret by hand. */
function aimLabel(aim: AimMode, scheme: Scheme): string {
  if (aim === 'auto') return 'Auto (enemy tanks and turrets)';
  if (scheme === 'keyboard') return 'Manual (mouse or Z / C)';
  const k = keysOf(scheme);
  if (!k) return 'Manual (right stick)';
  return `Manual (${keyName(k.turretL[0]!)} / ${keyName(k.turretR[0]!)})`;
}

/** A control scheme, saying whether its pad is plugged in. */
function controlsLabel(s: Scheme): string {
  if (!isPadScheme(s)) return schemeLabel(s);
  const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
  return `${schemeLabel(s)} ${pads[padIndex(s)] ? '(ready)' : '(plug it in)'}`;
}

function bar(label: string, f: number): HTMLElement {
  return h('div', { class: 'stat' }, h('span', null, label), h('div', { class: 'stat-bar' }, h('i', { style: `width:${Math.round(Math.min(1, f) * 100)}%` })));
}


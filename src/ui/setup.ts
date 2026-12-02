import type { SetupPrefs } from '../core/storage';
import { generateArena, resolveArena } from '../game/arena';
import { ARENA_PRESETS, DIFFICULTY_NAMES, TANK_ORDER, TANKS, TEAM_COLORS, TEAM_NAMES, WEAPONS } from '../game/data';
import { drawArenaMap } from '../render/arenaArt';
import { drawTank } from '../render/tankArt';
import { button, h, optionRow } from './dom';
import type { AppApi, Screen } from './types';

const LIVES = [1, 2, 3, 5];

export function setupScreen(app: AppApi): Screen {
  const prefs: SetupPrefs = { ...app.settings().setup };
  let seed = (Math.random() * 2 ** 31) >>> 0;
  const save = () => app.setSettings({ setup: { ...prefs } });
  const arenaIds = ['random', ...ARENA_PRESETS.map((p) => p.id)];

  // The tank preview: a canvas with the chosen model turning slowly.
  const tankCanvas = h('canvas', { class: 'tank-preview', width: '220', height: '160' });
  const stats = h('div', { class: 'stats' });
  const mapCanvas = h('canvas', { class: 'map-preview', width: '280', height: '200' });
  const mapName = h('div', { class: 'map-name' });

  const renderStats = () => {
    const m = TANKS[prefs.model];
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
    const m = TANKS[prefs.model];
    const a = now / 1600;
    ctx.save();
    ctx.translate(tankCanvas.width / 2, tankCanvas.height / 2);
    ctx.scale(2.4, 2.4);
    drawTank(ctx, { model: m.id, radius: m.radius, color: TEAM_COLORS[prefs.color]!, angle: a, turret: a + Math.sin(now / 900) * 0.8, treadL: now / 40, treadR: now / 40, recoil: 0, weapon: m.signature, flash: 0 }, 0, 0, now / 1000);
    ctx.restore();
    raf = requestAnimationFrame(spin);
  };
  raf = requestAnimationFrame(spin);

  const nameInput = h('input', { class: 'name-input', maxlength: '12', value: prefs.name, 'data-nav': true, 'aria-label': 'Your name' });
  nameInput.addEventListener('input', () => {
    prefs.name = nameInput.value.trim().slice(0, 12) || 'Player';
    save();
  });
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      nameInput.blur();
      const next = (e.key === 'ArrowUp' ? nameInput.parentElement?.previousElementSibling : nameInput.parentElement?.nextElementSibling) as HTMLElement | null;
      next?.focus();
      e.preventDefault();
    }
  });

  const cycle = <T>(list: readonly T[], cur: T, dir: number): T => list[(list.indexOf(cur) + dir + list.length) % list.length]!;

  const model = optionRow(
    'Tank',
    (d) => {
      prefs.model = cycle(TANK_ORDER, prefs.model, d);
      renderStats();
      save();
      app.sfx('move');
    },
    (cell) => cell.append(TANKS[prefs.model].name),
  );
  const color = optionRow(
    'Colour',
    (d) => {
      prefs.color = (prefs.color + d + TEAM_COLORS.length) % TEAM_COLORS.length;
      save();
      app.sfx('move');
    },
    (cell) => cell.append(h('span', { class: 'swatch', style: `background:${TEAM_COLORS[prefs.color]}` }), TEAM_NAMES[prefs.color]!),
  );
  const count = optionRow(
    'Tanks in the arena',
    (d) => {
      prefs.count = Math.min(8, Math.max(2, prefs.count + d));
      renderMap();
      save();
      app.sfx('move');
    },
    (cell) => cell.append(`${prefs.count}  (you + ${prefs.count - 1} enemies)`),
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
    'Enemy skill',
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
    (cell) => cell.append(prefs.lives === 1 ? '1 (destroyed = out)' : `${prefs.lives}`),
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
    app.startMatch({
      seed,
      arena: prefs.arena,
      count: prefs.count,
      player: { name: prefs.name, model: prefs.model, color: prefs.color },
      difficulty: prefs.difficulty,
      lives: prefs.lives,
    });
  };

  renderStats();
  renderMap();

  const el = h(
    'div',
    { class: 'screen setup' },
    h('h1', null, 'BATTLE SETUP'),
    h(
      'div',
      { class: 'setup-grid' },
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Your tank'),
        h('div', { class: 'opt-row' }, h('div', { class: 'opt-label' }, 'Name'), nameInput),
        model.row,
        color.row,
        tankCanvas,
        stats,
      ),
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

function bar(label: string, f: number): HTMLElement {
  return h('div', { class: 'stat' }, h('span', null, label), h('div', { class: 'stat-bar' }, h('i', { style: `width:${Math.round(Math.min(1, f) * 100)}%` })));
}

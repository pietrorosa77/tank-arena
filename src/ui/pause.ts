import { VIEW_RANGES, type ViewRange } from '../core/storage';
import { button, h } from './dom';
import type { AppApi, Screen } from './types';

const VIEW_NAMES: Record<ViewRange, string> = { close: 'CLOSE', normal: 'NORMAL', wide: 'WIDE' };

export function pauseScreen(app: AppApi): Screen {
  const nightLabel = () => `NIGHT MODE: ${app.settings().night ? 'ON' : 'OFF'}`;
  const night = button(nightLabel(), () => {
    app.setSettings({ night: !app.settings().night });
    night.textContent = nightLabel();
    app.sfx('move');
  });
  // How much of the arena is in view, switched here in the middle of a battle.
  const viewLabel = () => `VIEW RANGE: ${VIEW_NAMES[app.settings().view]}`;
  const view = button(viewLabel(), () => {
    app.setSettings({ view: VIEW_RANGES[(VIEW_RANGES.indexOf(app.settings().view) + 1) % VIEW_RANGES.length]! });
    view.textContent = viewLabel();
    app.sfx('move');
  });
  // How each player's turret is aimed, switched here in the middle of a battle.
  const aims = app.aimModes().map((mode, i, all) => {
    let current = mode;
    const label = () => `TURRET AIM${all.length > 1 ? ` P${i + 1}` : ''}: ${current === 'auto' ? 'AUTO' : 'MANUAL'}`;
    const b = button(label(), () => {
      current = current === 'auto' ? 'manual' : 'auto';
      app.setAimMode(i, current);
      b.textContent = label();
      app.sfx('move');
    });
    return b;
  });
  const el = h(
    'div',
    { class: 'screen pause' },
    h('h1', null, 'PAUSED'),
    h(
      'div',
      { class: 'menu' },
      button('RESUME', () => app.resume(), 'primary'),
      button('FLAG SHIELD GUIDE', () => app.openFlagGuide()),
      button('RESTART BATTLE', () => app.restart()),
      night,
      view,
      ...aims,
      button('HOW TO PLAY', () => app.openHelp()),
      button('SETTINGS', () => app.openSettings()),
      button('QUIT TO MENU', () => app.quitToMenu()),
    ),
    h(
      'div',
      { class: 'pause-controls' },
      ...app.controlsOfPlayers().map((p) =>
        h(
          'div',
          { class: 'card' },
          h('h2', { style: `color:${p.color}` }, `Controls: ${p.name}`),
          h('table', { class: 'controls-help' }, ...p.rows.map(([what, keys]) => h('tr', null, h('td', null, what), h('td', null, h('kbd', null, keys))))),
        ),
      ),
    ),
  );
  return { el, back: () => app.resume() };
}

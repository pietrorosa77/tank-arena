import { button, h } from './dom';
import type { AppApi, Screen } from './types';

export function pauseScreen(app: AppApi): Screen {
  const nightLabel = () => `NIGHT MODE: ${app.settings().night ? 'ON' : 'OFF'}`;
  const night = button(nightLabel(), () => {
    app.setSettings({ night: !app.settings().night });
    night.textContent = nightLabel();
    app.sfx('move');
  });
  const el = h(
    'div',
    { class: 'screen pause' },
    h('h1', null, 'PAUSED'),
    h(
      'div',
      { class: 'menu' },
      button('RESUME', () => app.resume(), 'primary'),
      button('RESTART BATTLE', () => app.restart()),
      night,
      button('HOW TO PLAY', () => app.openHelp()),
      button('SETTINGS', () => app.openSettings()),
      button('QUIT TO MENU', () => app.quitToMenu()),
    ),
  );
  return { el, back: () => app.resume() };
}

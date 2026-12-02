import { button, h } from './dom';
import type { AppApi, Screen } from './types';

export function pauseScreen(app: AppApi): Screen {
  const el = h(
    'div',
    { class: 'screen pause' },
    h('h1', null, 'PAUSED'),
    h(
      'div',
      { class: 'menu' },
      button('RESUME', () => app.resume(), 'primary'),
      button('RESTART BATTLE', () => app.restart()),
      button('HOW TO PLAY', () => app.openHelp()),
      button('SETTINGS', () => app.openSettings()),
      button('QUIT TO MENU', () => app.quitToMenu()),
    ),
  );
  return { el, back: () => app.resume() };
}

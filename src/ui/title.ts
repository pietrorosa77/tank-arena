import { button, h } from './dom';
import type { AppApi, Screen } from './types';

export function titleScreen(app: AppApi): Screen {
  const last = app.lastSetup();
  const el = h(
    'div',
    { class: 'screen title' },
    h('div', { class: 'logo' }, h('span', { class: 'logo-a' }, 'TANK'), h('span', { class: 'logo-b' }, 'ARENA')),
    h('div', { class: 'tagline' }, 'Last tank standing. Destroy them all, or steal their flag.'),
    h(
      'div',
      { class: 'menu' },
      button('PLAY', () => app.openSetup(1), 'primary'),
      button('MULTIPLAYER', () => app.openSetup(Math.max(2, app.settings().setup.humans))),
      last ? button('QUICK REMATCH', () => app.startMatch({ ...last, seed: (Math.random() * 2 ** 31) >>> 0 })) : null,
      button('HOW TO PLAY', () => app.openHelp()),
      button('SETTINGS', () => app.openSettings()),
      button('CREDITS', () => app.openCredits(), 'small'),
      button('BACK TO GAME COLLECTION', () => window.location.assign('./arcade/index.html'), 'small'),
    ),
    h('div', { class: 'footer' }, app.touchDevice() ? 'Left thumb drives. Right thumb fires, and aims in Manual mode.' : 'WASD drive · click or Space fires · choose Auto or Manual aim in setup · game pads work too'),
  );
  return { el };
}

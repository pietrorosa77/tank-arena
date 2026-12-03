import { button, h } from './dom';
import type { AppApi, Screen } from './types';

export function creditsScreen(app: AppApi): Screen {
  const back = () => app.closeOverlay();
  return {
    el: h(
      'section',
      { class: 'screen credits', 'aria-labelledby': 'credits-title' },
      h('h1', { id: 'credits-title' }, 'CREDITS'),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Created by'),
        h('p', { class: 'credits-name' }, 'Pietro Rosa'),
        h('p', null, 'With coding assistance from GitHub Copilot.'),
        h('h2', null, 'Art and sound'),
        h('p', null, 'From the tracks in the sand to the flags over each base, the game draws its artwork with Canvas 2D. Web Audio plays the music and synthesises every shot.'),
        h('p', { class: 'dim' }, 'Built with TypeScript and Vite.'),
      ),
      h(
        'div',
        { class: 'menu row' },
        button('BACK', back, 'primary'),
        h('a', { class: 'btn', 'data-nav': true, href: 'https://github.com/pietrorosa77/tank-arena' }, 'SOURCE CODE'),
      ),
      h('p', { class: 'footer' }, 'Thanks for playing Tank Arena!'),
    ),
    back,
  };
}

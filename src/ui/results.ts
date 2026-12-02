import type { Match } from '../game/match';
import { button, h } from './dom';
import type { AppApi, Screen } from './types';

const ordinal = (n: number): string => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export function resultsScreen(app: AppApi, match: Match): Screen {
  const humans = match.humans.map((id) => match.tanks[id]!);
  const winner = match.winner >= 0 ? match.tanks[match.winner]! : null;
  const rows = [...match.tanks].sort((a, b) => a.place - b.place);
  const secs = Math.floor(match.time);
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  let title: string;
  let good: boolean;
  let line: string;
  if (humans.length === 1) {
    const me = humans[0]!;
    good = winner === me;
    title = good ? 'VICTORY!' : 'DEFEATED';
    line = good ? `Last tank standing after ${time}.` : winner ? `${winner.name} won the battle. You finished ${ordinal(me.place)}.` : 'Nobody survived.';
  } else {
    // Several people: the winner by name, and where the others finished.
    good = !!winner?.human;
    title = winner ? `${winner.name.toUpperCase()} WINS!` : 'NOBODY WINS';
    const others = humans.filter((t) => t !== winner).map((t) => `${t.name} ${ordinal(t.place)}`);
    line = `${winner?.human ? `Last tank standing after ${time}.` : winner ? 'The computer won this one.' : ''} ${others.join(', ')}`.trim();
  }
  const el = h(
    'div',
    { class: 'screen results' },
    h('h1', { class: good ? 'win' : 'lose', style: winner && humans.length > 1 ? `color:${winner.color}` : null }, title),
    h('div', { class: 'tagline' }, line),
    h(
      'div',
      { class: 'card' },
      h(
        'table',
        { class: 'standings' },
        h('tr', null, h('th', null, '#'), h('th', null, 'Tank'), h('th', null, 'Kills'), h('th', null, 'Flags'), h('th', null, 'Damage'), h('th', null, 'Bonuses')),
        ...rows.map((t) =>
          h(
            'tr',
            { class: t.human ? 'me' : '' },
            h('td', null, String(t.place)),
            h('td', null, h('span', { class: 'swatch', style: `background:${t.color}` }), `${t.name} `, h('span', { class: 'dim' }, t.model.name)),
            h('td', null, String(t.stats.kills)),
            h('td', null, String(t.stats.flags)),
            h('td', null, String(Math.round(t.stats.damage))),
            h('td', null, String(t.stats.pickups)),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'menu row' },
      button('REMATCH', () => app.startMatch({ ...match.setup, seed: (Math.random() * 2 ** 31) >>> 0 }), 'primary'),
      button('SAME ARENA', () => app.startMatch({ ...match.setup })),
      button('CHANGE SETUP', () => app.openSetup()),
      button('MAIN MENU', () => app.openTitle()),
    ),
  );
  return { el, back: () => app.openTitle() };
}

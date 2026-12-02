import { FLAG_LOCK_TIME, PICKUP_INFO, TANK_ORDER, TANKS, WEAPON_ORDER, WEAPONS, type PickupKind } from '../game/data';
import { button, h } from './dom';
import type { AppApi, Screen } from './types';

export function helpScreen(app: AppApi): Screen {
  const touch = app.touchDevice();
  const keys: [string, string][] = touch
    ? [
        ['Left thumb', 'Drive: the tank heads where you push'],
        ['Right thumb', 'Aim the turret; push far to fire'],
        ['WEAPON button', 'Switch to the next weapon'],
        ['II button', 'Pause'],
      ]
    : [
        ['W / S or ↑ / ↓', 'Forwards / backwards'],
        ['A / D or ← / →', 'Turn the hull'],
        ['Mouse', 'Aim the turret (the mortar lands where you point)'],
        ['Left click, Space or K', 'Fire'],
        ['J / L', 'Turn the turret without a mouse'],
        ['Q / E, mouse wheel', 'Previous / next weapon'],
        ['1 … 0', 'Pick a weapon'],
        ['Esc or P', 'Pause'],
        ['M', 'Sound on / off'],
      ];
  const pad: [string, string][] = [
    ['Left stick', 'Drive: the tank heads where you push'],
    ['D-pad', 'Forwards / backwards, turn the hull'],
    ['Right stick', 'Aim the turret (push further to lob the mortar further)'],
    ['RT, LT or A', 'Fire'],
    ['LB / RB (or X / Y)', 'Previous / next weapon'],
    ['START', 'Pause (and resume)'],
    ['Menus', 'D-pad or left stick to move, A to choose, B to go back'],
  ];
  const el = h(
    'div',
    { class: 'screen help' },
    h('h1', null, 'HOW TO PLAY'),
    h(
      'div',
      { class: 'help-body' },
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Be the last tank standing'),
        h('p', null, 'Every tank has a base with its flag. A tank is out of the battle when it is destroyed (and has no lives left), or when an enemy steals its flag and brings it back to their own base.'),
        h(
          'ul',
          null,
          h('li', null, 'Drive over an enemy flag to grab it, then drive it onto your own base.'),
          h('li', null, `Flags are locked for the first ${FLAG_LOCK_TIME} seconds. A flag cannot be taken while its owner is guarding it, inside the base circle.`),
          h('li', null, 'A carrier that is destroyed drops the flag. Its owner can drive over it to send it home; otherwise it goes home by itself after 20 seconds.'),
          h('li', null, 'Carrying a flag slows you a little. Arrows on the screen point home, and to whoever has your flag.'),
          h('li', null, 'Crates can be blown apart and sometimes hide a bonus. Mud slows you down; water, lava and chasms are impassable, but shots fly over them.'),
        ),
        h('h2', null, 'Controls'),
        h('table', { class: 'keys' }, ...keys.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Game pad'),
        h('table', { class: 'keys' }, ...pad.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Night mode'),
        h('p', null, 'Fight in the dark, by headlights, lamps and the glow of your base (SETTINGS, the battle setup or the pause menu). Explosions, shots, bonuses and lava light up the night.'),
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', null, 'Weapons'),
        h('p', { class: 'dim' }, 'Every tank has the cannon plus the special weapon of its model. Weapon crates in the arena add more.'),
        h(
          'table',
          { class: 'weapons' },
          ...WEAPON_ORDER.map((id) => {
            const w = WEAPONS[id];
            return h('tr', null, h('td', null, h('b', { style: `color:${w.color}` }, w.name)), h('td', null, w.desc), h('td', { class: 'dim' }, w.maxAmmo === Infinity ? '∞' : `max ${w.maxAmmo}`));
          }),
        ),
        h('h2', null, 'Bonuses'),
        h(
          'table',
          { class: 'weapons' },
          ...(Object.keys(PICKUP_INFO) as PickupKind[]).map((k) => h('tr', null, h('td', null, h('b', { style: `color:${PICKUP_INFO[k].color}` }, PICKUP_INFO[k].name)), h('td', null, PICKUP_INFO[k].desc))),
        ),
        h('h2', null, 'Tanks'),
        h(
          'table',
          { class: 'weapons' },
          ...TANK_ORDER.map((id) => h('tr', null, h('td', null, h('b', null, TANKS[id].name)), h('td', null, TANKS[id].desc))),
        ),
      ),
    ),
    h('div', { class: 'menu row' }, button('BACK', () => app.closeOverlay(), 'primary')),
  );
  return { el, back: () => app.closeOverlay() };
}

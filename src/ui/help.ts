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
        ['Space, Enter or left click', 'Fire'],
        ['Mouse', 'Aim the turret (the mortar lands where you point)'],
        ['Z / C', 'Turn the turret by hand'],
        ['Q / E, mouse wheel', 'Previous / next weapon'],
        ['1 … 0', 'Pick a weapon'],
        ['Esc or P', 'Pause'],
        ['M', 'Sound on / off'],
      ];
  // Several people on one keyboard: each has a corner of it.
  const sets: [string, string, string, string, string][] = [
    ['WASD', 'W A S D', 'SPACE', 'Q / E', 'Z / C'],
    ['Arrows', '↑ ← ↓ →', 'ENTER or R-SHIFT', ', / .', "; / '"],
    ['IJKL', 'I J K L', 'H', 'U / O', 'Y / N'],
    ['Numpad', '8 4 5 6', '0', '7 / 9', '1 / 3'],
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
        h('p', null, 'Every tank has a base with its flag. You beat a tank by destroying it as many times as it has lives (the Lives option, 2 to 5), or at once by stealing its flag and bringing it back to your own base.'),
        h(
          'ul',
          null,
          h('li', null, 'Drive over an enemy flag to grab it, then drive it onto your own base.'),
          h('li', null, `Flags are locked for the first ${FLAG_LOCK_TIME} seconds. A flag cannot be taken while its owner is guarding it, inside the base circle.`),
          h('li', null, 'A carrier that is destroyed drops the flag. Its owner can drive over it to send it home; otherwise it goes home by itself after 20 seconds.'),
          h('li', null, 'Carrying a flag slows you a little. Arrows on the screen point home, and to whoever has your flag.'),
          h('li', null, 'Crates can be blown apart and sometimes hide a bonus. Mud slows you down; water, lava and chasms are impassable, but shots fly over them.'),
          h('li', null, 'Bumpers (the round blue posts) throw tanks back and deflect shots.'),
        ),
        h('h2', null, 'Base defences'),
        h('p', { class: 'dim' }, 'On unless switched off in the battle setup. To steal a flag you need the fence and the shield of its base both down.'),
        h(
          'ul',
          null,
          h('li', null, 'ELECTRIC FENCE: a ring around every base. An enemy touching it from outside blows up at once (a tank already inside can always drive out, and the owner passes freely). Shots fly over it.'),
          h('li', null, 'To open a fence, do its task out in the arena: pop its three balloons (in the colour of the base), or run over its chicken. The fence stays down 45 seconds, then comes back up with a new task. The label over each base says what it needs.'),
          h('li', null, 'FLAG SHIELD: a dome over the flag; an enemy bumping into it blows up. It goes down for 30 seconds every time its owner is destroyed, and for 45 seconds when you destroy both of the base\'s generators (the glowing pylons beaming power to it).'),
          h('li', null, 'The roster shows each base\'s fence (the bolt) and shield (the dome): bright when up.'),
        ),
        h('h2', null, 'Controls'),
        h('p', { class: 'dim' }, 'Choose keyboard or game pad in the battle setup (the Controls row of each player), which also lists what every key does. During a battle the pause menu shows them again.'),
        h('table', { class: 'keys' }, ...keys.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Split screen: 2 to 4 players'),
        h('p', null, 'Choose MULTIPLAYER and how many people play: the screen is shared, each picks a tank, a colour and their controls, with computer tanks or none at all. Each set of keys has its own corner of the keyboard; game pads are best for three or four.'),
        h('table', { class: 'keys' }, h('tr', null, h('th', null, 'Keys'), h('th', null, 'Drive'), h('th', null, 'Fire'), h('th', null, 'Weapons'), h('th', null, 'Turret')), ...sets.map((r) => h('tr', null, ...r.map((c, i) => h('td', null, i === 0 ? h('b', null, c) : h('kbd', null, c)))))),
        h('h2', null, 'Game pad'),
        h('table', { class: 'keys' }, ...pad.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Turret aim: auto or manual'),
        h('p', null, "Every player chooses (in the battle setup, or in the pause menu during a battle). AUTO: the turret locks on to the nearest enemy you can see (brackets show which), so on a keyboard you only drive and fire; the mouse, a pad's right stick or the turret keys still take over for a moment whenever you use them. MANUAL: the turret only moves when you aim it, with the mouse, the turret keys or the right stick."),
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

import { FLAG_GUIDE_KEY, KEYSETS, keyName, type KeyScheme } from '../core/controls';
import { FLAG_LOCK_TIME, PICKUP_INFO, TANK_ORDER, TANKS, WEAPON_ORDER, WEAPONS, type PickupKind } from '../game/data';
import { CHICKEN_BOOST_TIME, FENCE_DOWN_TIME, KEY_LOCK_TIME, KILL_SHIELD_TIME } from '../game/defences';
import { FUEL, HANGAR, RECALL_COOLDOWN, RECALL_TIME } from '../game/extras';
import { ALERT_RANGE, LASER, TURRETS } from '../game/hazards';
import { SMOKE } from '../game/smoke';
import { HEAT_COOL, HEAT_RESUME, HEAT_VENT, JUMP_COOLDOWN, JUMP_RANGE, NITRO_SPEED, SMOKE_COOLDOWN } from '../game/tank';
import { TILE } from '../game/arena';
import { button, h } from './dom';
import type { AppApi, Screen } from './types';

/** What a base's cannon towers do, for the guide and the help. */
function towerText(): string {
  const t = TURRETS.tower;
  return `Three cannon towers guard every base. Each fires at enemies within ${t.range} px (${Math.round(t.range * ALERT_RANGE)} px, and faster, while the base is on alert: its fence is down or its generators are exposed), goes for the flag thief and the raider that has the key first, and can be wrecked (for good: a wrecked tower is never rebuilt). Your cannon reaches ${WEAPONS.cannon.range} px: a dashed ring shows how far a tower can hit, so shoot the towers from outside it before you go in. Walls hide you from them.`;
}

/** How long a full set of guns takes to cool from overheated to ready, and from nothing to jammed with the cannon fired flat out. */
const ventSeconds = (): number => Math.round((1 - HEAT_RESUME) / HEAT_VENT);
const cannonJamSeconds = (): number => Math.round(1 / (WEAPONS.cannon.heat / WEAPONS.cannon.cooldown - HEAT_COOL));

function defenceSteps(): HTMLElement {
  return h(
    'ol',
    null,
    h('li', null, h('strong', null, 'Find the one raid key. '), 'It is hidden in one of the arena’s crates and nothing marks which one: break crates open to search, then drive over the key. If a rival has it, destroy their tank and take the key they drop.'),
    h('li', null, h('strong', null, 'Plug it into an enemy lock. '), 'Drive over the lock outside an enemy fence. This exposes both of that base’s generators, but the fence stays live. The key stays with you: a gold line links you to the lock, and if you are destroyed the key drops where you die and the generators are armoured again.'),
    h('li', null, h('strong', null, 'Shoot both generators. '), `You have ${KEY_LOCK_TIME} seconds. Shoot from outside the fence to open it and drop the magnetic shield for ${FENCE_DOWN_TIME} seconds.`),
    h('li', null, h('strong', null, 'Bring the flag home. '), 'Drive in while the breach is open, grab the flag and take it to your base. If you still have the key when the breach ends it goes back into hiding; if you are destroyed first, it drops.'),
  );
}

export function flagGuideScreen(defences: boolean, close: () => void): Screen {
  return {
    el: h(
      'div',
      { class: 'screen help flag-guide' },
      h('h1', null, 'FLAG SHIELD GUIDE'),
      h(
        'div',
        { class: 'card' },
        defences
          ? defenceSteps()
          : h('p', null, 'Base defences are off in this battle. Drive over the enemy flag, then bring it back to your base.'),
        defences ? h('p', null, h('strong', null, 'Cannon towers. '), towerText()) : null,
        h('p', { class: 'dim' }, `Flags cannot be taken in the first ${FLAG_LOCK_TIME} seconds or while their owner is guarding the base circle.`),
        defences ? h('p', { class: 'dim' }, `Active defences are lethal. Defending: destroy the tank that holds the key, and it drops it. Destroying a base's owner only drops its shield for ${KILL_SHIELD_TIME} seconds and never opens the fence. With Auto aim the turret fires straight ahead when no enemy is in sight, so you can drive at a crate and shoot it; switch Turret aim to Manual in the pause menu to hit generators precisely.`) : null,
      ),
      button('CLOSE GUIDE', close, 'primary'),
    ),
    back: close,
  };
}

export function helpScreen(app: AppApi): Screen {
  const touch = app.touchDevice();
  const keys: [string, string][] = touch
    ? [
        ['Left thumb', 'Drive: the tank heads where you push'],
        ['Right thumb', 'Aim in Manual mode; push far to fire in either mode'],
        ['WEAPON button', 'Switch to the next weapon'],
        ['JUMP button', 'Jump'],
        ['SMOKE button', 'Put up a smoke screen'],
        ['NITRO button', 'Nitro, while you hold it'],
        ['II button', 'Pause'],
      ]
    : [
        ['W / S or ↑ / ↓', 'Forwards / backwards'],
        ['A / D or ← / →', 'Turn the hull'],
        ['Space, Enter or left click', 'Fire'],
        ['Mouse', 'Aim in Manual mode (the mortar lands where you point)'],
        ['Z / C', 'Turn the turret in Manual mode'],
        ['Q / E, mouse wheel', 'Previous / next weapon'],
        ['1 … 0', 'Pick a weapon'],
        ['X, right click or \\', 'Jump'],
        ['L-SHIFT or /', 'Nitro, while you hold it'],
        ['V or ]', 'Put up a smoke screen'],
        ['Esc or P', 'Pause'],
        [keyName(FLAG_GUIDE_KEY), 'Open the flag shield guide during a battle'],
        ['M', 'Sound on / off'],
      ];
  // Several people on one keyboard: each has a corner of it.
  const row = (id: KeyScheme, name: string, drive: string, fire: string, weapons: string, turret: string): string[] => [name, drive, fire, weapons, turret, keyName(KEYSETS[id].jump[0]!), keyName(KEYSETS[id].nitro[0]!), keyName(KEYSETS[id].smoke[0]!)];
  const sets: string[][] = [
    row('wasd', 'WASD', 'W A S D', 'SPACE', 'Q / E', 'Z / C'),
    row('arrows', 'Arrows', '↑ ← ↓ →', 'ENTER or R-SHIFT', ', / .', "; / '"),
    row('ijkl', 'IJKL', 'I J K L', 'H', 'U / O', 'Y / N'),
    row('numpad', 'Numpad', '8 4 5 6', '0', '7 / 9', '1 / 3'),
  ];
  const pad: [string, string][] = [
    ['Left stick', 'Drive: the tank heads where you push'],
    ['D-pad', 'Forwards / backwards, turn the hull'],
    ['Right stick', 'Aim in Manual mode (push further to lob the mortar further)'],
    ['RT or A', 'Fire'],
    ['LT', 'Nitro, while you hold it'],
    ['B', 'Jump'],
    ['R3 (click the right stick)', 'Put up a smoke screen'],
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
          h('li', null, `Drive up to a chicken to rescue it for ${CHICKEN_BOOST_TIME} seconds of Turbo. Chickens are optional bonuses, not part of flag raids.`),
        ),
        h('h2', null, 'Base defences'),
        h('p', { class: 'dim' }, `On unless switched off in the battle setup. During a battle, press ${keyName(FLAG_GUIDE_KEY)} or choose FLAG SHIELD GUIDE from the pause menu to review these steps.`),
        defenceSteps(),
        h('p', null, 'You can pass through your own fence, and a tank already inside can leave. A bright bolt or dome in the roster means that defence is up.'),
        h('h2', null, 'Cannon towers'),
        h('p', null, towerText()),
        h('h2', null, 'Arena hazards'),
        h('p', { class: 'dim' }, 'On unless switched off in the battle setup. They shoot at everybody, the computer tanks included, and walls stop all of them: cover is your friend, and the arenas are big enough to hide in and to get away.'),
        h(
          'ul',
          null,
          h('li', null, h('strong', { style: 'color:#ff4d5e' }, 'Laser pylons. '), `A beam (sometimes two) turns round and round, burns everything it sweeps for ${LASER.dps} armour a second and is stopped by walls. Cross it between sweeps, or keep a wall between you and it. It never stops, so do not fight inside its circle.`),
          h('li', null, h('strong', { style: 'color:#c46bff' }, 'Plasma launchers. '), `Lob a slow orb at the nearest tank they see (up to ${TURRETS.plasma.range} px). A ring on the ground shows where it will land: drive out of it. The blast burns, and the launcher cannot hit what is at its feet.`),
          h('li', null, h('strong', { style: 'color:#ff9a4d' }, 'Cannons. '), `Fire at the nearest tank in sight (up to ${TURRETS.cannon.range} px), whoever it belongs to, and they turn slowly: keep moving. Your cannon outranges them, and they can be wrecked, for good: a wrecked cannon or launcher is never rebuilt.`),
          h('li', null, 'A Shield bonus soaks up a laser, a blast or a shell like any other damage.'),
        ),
        h('h2', null, 'Seeing more of the arena'),
        h('p', null, 'VIEW RANGE (in SETTINGS, or the pause menu during a battle) zooms the camera out so that you can see danger coming: Close, Normal or Wide. The minimap also shows the lasers (with their beams), the turrets and the towers.'),
        h('h2', null, 'Tank abilities'),
        h('p', { class: 'dim' }, 'On unless switched off in the battle setup (TANK ABILITIES). They are for fighting smarter, not just faster: pace your shots, run when you must, and leap out of trouble.'),
        h(
          'ul',
          null,
          h('li', null, h('strong', { style: 'color:#ff9a2b' }, 'Overheating. '), `Every shot heats the guns. The HEAT bar on your panel (and the thin bar under every tank's armour, so that you can see your enemies') fills as you fire and empties when you stop. When it is full the guns jam, and cannot fire until they have vented (about ${ventSeconds()} seconds): fire the cannon flat out and it jams in about ${cannonJamSeconds()} seconds. Fire in bursts, and take cover to cool off. A jammed enemy is an easy target.`),
          h('li', null, h('strong', { style: 'color:#58c8ff' }, 'Nitro. '), `Hold NITRO to drive ${NITRO_SPEED} times as fast while the NITRO bar lasts (it only burns while you drive, and refills when you let go). Run for it, take a flag home, or ram: a fast hit hurts more.`),
          h('li', null, h('strong', { style: 'color:#5dff9a' }, 'Jump. '), `Tap JUMP to leap about ${(JUMP_RANGE / TILE).toFixed(1)} tiles forward (backwards when you are reversing). In the air nothing can touch you: shells fly under you and beams and blasts miss, but you cannot fire. You clear walls, crates, water, mud and mines, but not an electric fence or a flag shield, and you need a free place to come down. You can jump again after ${JUMP_COOLDOWN} seconds (the JUMP bar fills).`),
          h('li', null, h('strong', { style: 'color:#c3ccdc' }, 'Smoke screen. '), `Tap SMOKE to put up a cloud where you stand, about ${((SMOKE.r * 2) / TILE).toFixed(1)} tiles wide, that lasts ${SMOKE.life} seconds. Nobody can pick out a tank across the smoke, or in it, from afar: the computer tanks, the auto-aim, homing rockets, tesla coils and the cannons and plasma launchers of the arena all lose it (the towers of a base are not fooled). Shells that fly through the smoke still hit, and a tank within ${SMOKE.seen} px sees you anyway. Pop it between you and a chaser and slip away, or sit in it and pick your shots. The SMOKE bar fills again after ${SMOKE_COOLDOWN} seconds.`),
        ),
        h('h2', null, 'Hangars, teleporters and recall pads'),
        h('p', { class: 'dim' }, 'On unless switched off in the battle setup (ARENA EXTRAS). Pads lie on open ground far from the bases and are named on the screen when you are near.'),
        h(
          'ul',
          null,
          h('li', null, h('strong', { style: 'color:#5dff9a' }, 'Hangars '), `stand behind the flag of every base, inside its fence: an open bay marked with hazard stripes and a green cross. Drive in, stop and lie still: while you are slower than a crawl and have not been hit for ${HANGAR.calm} seconds, the tank is mended by a fourteenth of its armour every second (about ${Math.round(1 / HANGAR.rate)} seconds from nothing), and a fire goes out the moment you are inside. The repair arm swings over you, REPAIRING lights up on your panel, and the label under the bay says HOLD STILL until it starts. Only the owner is mended in a hangar. The computer tanks drive to theirs when they are hurt and nobody is near, and leave as soon as an enemy comes close.`),
          h('li', null, h('strong', { style: 'color:#ff5fd2' }, 'Teleporters '), 'come in pairs of one colour: drive onto one and you come out of its twin at once, still facing the same way (then drive off it before you can use a pad again). A tank can bring a flag or the key through. The computer tanks drive to one on purpose when its twin saves them a long drive, and never step on one by accident.'),
          h('li', null, h('strong', { style: 'color:#f2f5ff' }, 'Recall pads '), `(the house) take you home: stay on one for ${RECALL_TIME} seconds, while a ring fills, and you are sent to your own base (into your hangar, to be mended) with a short shield. A tank can use a recall pad once in ${RECALL_COOLDOWN} seconds, and a tank with a flag cannot use one at all. The computer tanks use them to get away when they are badly hurt.`),
        ),
        h('h2', null, 'Fuel tanks'),
        h('p', null, `The orange drums with a flame on them. A few shots (or any blast) light one, and a moment later it explodes: up to ${FUEL.damage} damage at the centre, less farther out (a dashed ring shows the blast's ${FUEL.blast} px reach), and tanks in it catch fire. It hurts everybody in the blast, you too: shoot from a distance, ideally when an enemy is next to it. Drums standing together go off in a chain, and a wrecked one is replaced after ${FUEL.respawn} seconds. Computer tanks do shoot a drum that has an enemy beside it.`),
        h('h2', null, 'Controls'),
        h('p', { class: 'dim' }, 'Choose keyboard or game pad in the battle setup (the Controls row of each player), which also lists what every key does. During a battle the pause menu shows them again.'),
        h('table', { class: 'keys' }, ...keys.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Split screen: 2 to 4 players'),
        h('p', null, 'Choose MULTIPLAYER and how many people play: the screen is shared, each picks a tank, a colour and their controls, with computer tanks or none at all. Each set of keys has its own corner of the keyboard; game pads are best for three or four.'),
        h('table', { class: 'keys' }, h('tr', null, h('th', null, 'Keys'), h('th', null, 'Drive'), h('th', null, 'Fire'), h('th', null, 'Weapons'), h('th', null, 'Turret'), h('th', null, 'Jump'), h('th', null, 'Nitro'), h('th', null, 'Smoke')), ...sets.map((r) => h('tr', null, ...r.map((c, i) => h('td', null, i === 0 ? h('b', null, c) : h('kbd', null, c)))))),
        h('h2', null, 'Game pad'),
        h('table', { class: 'keys' }, ...pad.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))),
        h('h2', null, 'Turret aim: auto or manual'),
        h('p', null, 'Every player chooses in battle setup or in the pause menu. AUTO: the turret locks on to the enemy tank in sight, or to an enemy turret (the towers of other bases, the cannons and plasma launchers of the arena) when there is no tank to shoot at or the turret is much nearer (brackets show the target), ignoring manual aim input. MANUAL: use the mouse, the turret keys or the right stick to aim at crates and generators.'),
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

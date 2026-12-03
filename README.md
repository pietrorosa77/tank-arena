# Tank Arena

A top-down **last-tank-standing** battle that runs in the browser. Pick a tank, choose how many tanks fight in the arena, and
battle the computer: **destroy every enemy, or steal their flags** and bring them home.

No assets, no external services and no runtime dependencies: every tank, arena, effect and sound is drawn and synthesised in code.
It is built the same way as its sibling [Turbo Mayhem](https://github.com/pietrorosa77/turbo-mayhem).

**Play online: <https://pietrorosa77.github.io/tank-arena/>**

Choose **BACK TO GAME COLLECTION** on the title screen to open [Pietro's Arcade](https://pietrorosa77.github.io/tank-arena/arcade/).
Choose **CREDITS** to see who made Tank Arena and open its source code.

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [How to play](#how-to-play)
- [Base defences](#base-defences)
- [Arena hazards](#arena-hazards)
- [Tank abilities](#tank-abilities)
- [Arena extras](#arena-extras)
- [Controls](#controls)
- [Tanks](#tanks)
- [Weapons](#weapons)
- [Bonuses](#bonuses)
- [Arenas](#arenas)
- [How the program is built](#how-the-program-is-built) (diagrams)
- [Development](#development)

## Features

- **2 to 8 tanks** in the arena: you against 1 to 7 computer tanks, each with its own base and flag.
- **Split screen for 2 to 4 people** (**MULTIPLAYER** on the title screen): human against human, with computer tanks or none at all. Each player picks a tank, a colour and their controls: one of four corners of the keyboard or a game pad. Two players split the screen in halves, three or four share a 2x2 grid (with three, the free cell holds a big minimap and the standings).
- **Turret aim, auto or manual**, chosen by each player (in the battle setup, or the pause menu during a battle). **Auto** locks on to the enemy tank in sight, or, with no tank to shoot at, to an **enemy turret** (a base's tower, a cannon or a plasma launcher of the arena); brackets show the target. It ignores manual aiming input. **Manual** lets you aim at anything, including key crates and generators.
- **Damage you can see**: scorch marks, dents and scratches, a torn-off plate, cracks glowing with embers, blackened paint and finally flames and sparks, as the armour goes.
- **Two ways to win a duel**: destroy a tank as many times as it has lives (2 to 5, you choose), or steal its flag and drive it onto your own base. The last tank standing wins.
- **Base defences** (switchable): find the arena's **one shared key**, deliver it to an enemy lock and destroy both generators to breach the electric fence and magnetic flag shield, while **three cannon towers** on every fence shoot at you. See [Base defences](#base-defences).
- **Arena hazards** (switchable): **laser pylons** with beams that sweep round and round, **plasma launchers** that lob glowing orbs, and **cannons**, all firing at everybody. Walls stop them, so cover matters. See [Arena hazards](#arena-hazards).
- **Tank abilities** (switchable): your guns **overheat** (a bar fills as you fire, and they jam when it is full, so fire in bursts), **nitro** for a burst of speed, a **jump** that carries you over walls and makes you untouchable for half a second, and a **smoke screen** that hides you from the computer tanks, the auto-aim, homing rockets and the arena's turrets. See [Tank abilities](#tank-abilities).
- **Arena extras** (switchable): a **hangar** behind your flag where lying still repairs your tank, pairs of **teleporters**, **recall pads** that send you home (into the hangar), and **fuel tanks** that explode when shot and hurt everybody near them (you too). See [Arena extras](#arena-extras).
- **Big, open arenas** with room to hide and to get away (about two and a half times the old area), and a **View range** setting (Close, Normal, Wide: the default) that zooms the camera out so that you see trouble coming.
- **Bumpers** around the arena throw tanks back and deflect shots, and the **reflector** bonus sends every shot that hits you back at whoever fired it.
- **Six tank models**, each with its own shape, handling, armour and special weapon: a nimble scout, a balanced battle tank, a twin-barrel heavy, a rocket carrier, a dozer-bladed rammer and a hover tank.
- **Ten weapons** with a turret that turns on its own, independent of the hull: cannon, minigun, homing rockets, flamethrower, ricochet shells, a mortar lobbed over walls, a chain-lightning tesla coil, mines, a piercing railgun and a freezing frost cannon.
- **Bonuses in the arena**: weapon crates, repair kits, ammo boxes, shields and turbo. Crates can be blown apart and sometimes hide one. Catch a chicken for 7 seconds of turbo; chickens are not part of flag raids.
- **Six arena layouts on six themes** (desert, snow, jungle, city, lava, moon), procedurally generated from a seed: a fortress, a maze, islands joined by bridges, ruins, pillars and a canyon. Every match on a "random" arena is different, and **SAME ARENA** plays one again.
- **An energy bar over every tank**, with its name, its shield and the flag it carries.
- **Computer drivers** at three skill levels that hunt, steal flags, chase thieves, defend their base, pick up repairs and weapons, choose the right weapon for the distance, lead moving targets and lob mortars over walls.
- **Lives**: 2 to 5, the number of times a tank must be destroyed to be beaten.
- **Game pads**: any Xbox, PlayStation or Switch pad, twin-stick style (left stick drives, right stick aims, trigger fires), in the menus too, and it **rumbles** when you are hit or a blast goes off nearby.
- **Night mode**: battle in the dark, by headlights, lamps on the walls and the floodlights of the bases; explosions, shots, bonuses and lava light up the night (in **SETTINGS**, the battle setup and the pause menu; add `?night` to the address to try it).
- **Plays on a phone**: twin-stick touch controls (left thumb drives, right thumb fires, and aims in Manual mode).
- **A battle behind the menus**: computer tanks fight on the title screen.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
```

To get a standalone build:

```bash
npm run build        # outputs dist/
```

`dist/index.html` also works when opened straight from disk (double-click it); no web server is needed. `npm run preview` serves the build locally.

Requires Node 18 or newer to build. Any modern browser can play. Add `?mute` to the address to switch every sound and the music off for that visit, and `?night` to play at night.

## How to play

Every tank starts at its **base**, a circle with the tank's **flag** in it. A tank is **out** when:

- it is **destroyed** as many times as it has lives (2 to 5, set in the battle setup), or
- an enemy **steals its flag** and drives it onto the enemy's own base (whatever lives it has left).

The last tank still in the battle wins.

- Drive over an enemy flag to grab it, then drive it onto your base. Carrying a flag slows you down a little.
- **Flags are locked for the first 12 seconds**, and a flag **cannot be taken while its owner guards it** inside its base circle.
- A carrier that is destroyed drops the flag. Its owner drives over it to send it home; otherwise it goes home by itself after 20 seconds.
- Arrows at the edge of the screen point home while you carry a flag, and to whoever has your flag.
- Every tank (re)starts with a short shield.
- Mud slows tanks down (not the hover tank), snow and ice make them slide, water, lava and chasms stop tanks but not shots.
- A battle that nobody wins ends after 10 minutes; the tank with the most lives and armour wins it.

## Base defences

On unless **BASE DEFENCES** is switched off in the battle setup. To take a flag from its base, both the electric fence and the magnetic shield must be down.

1. **Find the one raid key.** It is hidden inside one of the arena's crates (a dozen or many more, depending on the arena) and **nothing marks which one**: break crates open to search, then drive over the key. If a rival has found it, destroy their tank and take the key they drop. Computer tanks search too, but only now and then, so a minute or more usually passes before anyone finds it.
2. **Plug it into an enemy lock.** Drive over the lock outside their fence. This exposes both of that base's generators for **30 seconds**; the fence is still live. **The key stays with the tank that plugged it in**, linked to the lock by a gold line.
3. **Destroy both generators.** Shoot from outside the fence. Once both are down, the fence and shield drop for **45 seconds**. Anyone can use the breach.
4. **Take the flag home.** Drive in while the breach is open, grab the unguarded flag, and bring it back to your base. If the tank that has the key is still alive when the unlock or breach time runs out, or the target is eliminated, the key goes back into hiding in an intact crate (or onto the ground if none is left).

**Destroy the tank that has the key and it drops the key** where it dies, whether it is still carrying it or has already plugged it into a lock: the lock lets go (a raid still in its 30 seconds is cancelled and the generators are armoured again; a breach already open runs out its time) and you can drive over the key to take it. Defending computer tanks go after whoever has the key plugged into their lock.

Touching an active enemy fence from outside or an active flag shield destroys your tank. Owners can pass through their own fence, and tanks already inside can leave. Destroying a defender drops only the shield for **30 seconds**; it never opens the fence.

### Cannon towers

**Three cannon towers** stand on the fence of every base: two covering either side of the way in (so whoever is at the lock is in their sights) and one behind. A tower turns to face the enemy it can see, within **360 px**, with a clear line (walls hide you), and fires a slow shell you can dodge. It goes for the **flag thief** and for the **raider that has the key** before anyone else, and never fires at its own base's tank. While its base is **on alert** (the fence is down, or the generators are exposed) its towers see **30% farther** and fire **much faster**. A tower can be wrecked, **for good**: it is never rebuilt, and a base that is out has none left.

The cannon reaches **620 px**, much farther than a tower sees, so the way to raid a defended base is to **shoot the towers from outside their range first** (a dashed ring shows how far each tower can hit) and only then go for the lock. Computer tanks with the key do exactly that.

Press **F** during a battle (or open **Flag Shield Guide** in the pause menu) for the steps. A key found out of its crate, or on a tank, shows on the minimap, and the caption above it says who has the key, how many generators are left and the timers. The roster shows each base's fence (a bolt) and shield (a dome), bright when up. With **Auto** aim the turret fires straight ahead when no enemy is in sight, so you can drive at a crate and shoot it; use **Manual** to hit generators and towers precisely.

## Arena hazards

On unless **ARENA HAZARDS** is switched off in the battle setup. Out in the open, away from the bases and the locks, a handful of machines (more of them in a bigger arena) fire at **everybody**, the computer tanks included. Walls stop all of them: hide behind cover, break the line of sight, or just keep your distance.

| Hazard | What it does | How to deal with it |
| --- | --- | --- |
| **Laser pylon** | One beam (sometimes two, back to back) turns round and round, up to 340 px long, burning **55 armour a second** whatever it sweeps. A wall or a crate stops it. | Cross it between sweeps, or leave its circle. A sweep takes a fraction of a second; standing in it is deadly. |
| **Plasma launcher** | Lobs a slow orb at the nearest tank it can see (120 to 540 px). A **ring on the ground shows where it will land**; the blast does 34 damage and sets the tank on fire. | Drive out of the ring. It cannot hit what is at its feet. |
| **Cannon** | Fires a shell (12 damage) every 1.6 seconds at the nearest tank in sight, up to 400 px, whatever its colour. It turns slowly. | Keep moving, or shoot it from outside its range. |

The cannons and launchers can be wrecked, **for good**: a wrecked one is never rebuilt. A **Shield** bonus soaks up lasers, blasts and shells like any other damage. A kill by a laser or a blast is credited to the last tank that hit the victim in the previous 6 seconds. Computer tanks dodge beams and orbs, and shoot the turrets that are hitting them from a spot where they cannot hit back.

The minimap marks the lasers (with their beams, turning), the cannons, the launchers and the towers.

## Tank abilities

On unless **TANK ABILITIES** is switched off in the battle setup. They are for fighting smarter, not just faster: pace your shots, run when you must, and leap out of trouble. The computer tanks use them too.

| Ability | How it works |
| --- | --- |
| **Overheating** | Every shot heats the guns (each weapon its own amount: a cannon shell 26%, a minigun bullet 3%, a mortar shell 40%; mines nothing). The **HEAT** bar on your panel fills as you fire and empties by 20% a second when you do not; a thin bar under every tank's armour shows the enemies' heat too. At 100% the guns **jam** (the weapon bar says OVERHEATED, the barrels glow and steam) and cannot fire until they have vented to 40%, about **2.4 seconds**. Fired flat out, the cannon jams after about **7 shells (4.4 seconds)**: fire in bursts, and take cover to cool off. A jammed enemy is an easy target. |
| **Nitro** | Hold **NITRO** to drive **1.7 times as fast** while the **NITRO** bar lasts: it burns 40% of the tank a second, only while you are driving, and refills 16% a second once you have let go for 0.6 seconds. A tank that ran dry has to refill to 30% before it burns again. A fast tank also rams harder. |
| **Jump** | Tap **JUMP** to leap about **3.5 tiles** forward (backwards when you are reversing), over walls, crates, water, mud and mines. In the air **nothing touches you**: shells fly under you, lasers, blasts and turrets miss, and you cannot fire. You need a free place to come down (a message tells you when there is none), you can never land inside an enemy electric fence or flag shield, and the next jump is **6 seconds** away (the **JUMP** bar fills). |
| **Smoke screen** | Tap **SMOKE** to put up a cloud where you stand (about **3.4 tiles** wide, billowing out in half a second and lasting **9 seconds**). **Nobody can pick out a tank across the smoke, or in it, from afar**: the computer tanks, the auto-aim, homing rockets, tesla coils and the arena's cannons and plasma launchers all lose it (a base's towers are not fooled, so smoke does not make a raid easy). Shells, flames and the railgun still fly through the smoke and hit, and a tank within **120 px** sees you anyway. Pop it between you and a chaser and slip away, or sit in it and pick your shots. A dashed ring shows how far the cover reaches; the next screen is **16 seconds** away (the **SMOKE** bar fills). |

The computer tanks hold their fire as their guns get hot (and fire anyway to finish a tank that is nearly dead), use nitro to run home with a flag, to chase a flag thief, to get away, or to cross the arena, and jump out of a laser beam or a plasma blast that is on them. Veterans also jump over shells that are about to hit them once they are hurt; rookies never jump. Regulars and veterans put up smoke when they are hurt and under fire, or running a flag home with the enemy close behind.

## Arena extras

On unless **ARENA EXTRAS** is switched off in the battle setup. The pads and fuel tanks lie on open ground, far from the bases and the locks (and never cut a route); each is named on the screen when you are near, and the minimap marks them. The hangars are in the bases.

| Extra | What it does |
| --- | --- |
| **Hangars** (an open bay with hazard stripes and a green cross) | Every base has one **behind its flag, inside its fence** (away from the lock). **Drive in, stop and lie still**: while you are slower than a crawl and have not been hit for **1.2 seconds**, your tank is **mended by a fourteenth of its armour every second** (about **14 seconds** from nothing), and a fire goes out the moment you are inside. A repair arm swings over you, **REPAIRING** lights up on your panel, and the label under the bay shows the progress (or says HOLD STILL). **Only the owner is mended in a hangar**; it is nothing solid, so anybody can drive through it, and being hit (by a shell, a blast or a ram) stops the repair for a moment. Computer tanks drive to theirs when they are below **45%** of their armour and nobody is within 240 px of them or 300 px of their flag, and stay until they are above **90%** or an enemy comes close. |
| **Teleporters** (a ring with a swirl, in the colour of the pair) | Come in **pairs**, far apart (one pair in a small arena, up to four in the biggest). Drive onto one and you come out of its twin at once, still facing the same way, then drive off before any pad can take you again. A tank can bring a flag or the key through. The computer tanks drive to one on purpose when its twin saves them a long drive, and never step on one by accident. |
| **Recall pads** (white, with a house) | Stay on one for **1.2 seconds** (a ring fills up) and you are sent **home**, into your own **hangar** (in front of your flag if the base has none), with a short shield. Each tank can use a recall pad once in **20 seconds**, and a tank with a flag cannot use one at all, so they are an escape, not a way to take a flag home. Computer tanks that are badly hurt and have nobody on their tail use them. |
| **Fuel tanks** (orange drums with a flame) | Solid, with a little armour: two cannon shells light one, and a fifth of a second later it **explodes**: up to **70 damage** at the centre and less out to **96 px** (a dashed ring shows how far), and tanks in the blast **catch fire**. It hurts **everybody in it, the one who shot it too**, and a kill goes to whoever set it off. Drums next to each other go off in a chain; a wrecked one is replaced after **50 seconds**. A computer tank shoots a drum when an enemy stands beside it and it is well away from the blast itself. |

## Controls

Each player picks their controls in the battle setup (**Controls**: keyboard or game pad), and the setup lists what every key or button does; the pause menu shows them again, and a reminder shows at the start of every battle.

| Action | Keyboard and mouse | Game pad | Touch |
| --- | --- | --- | --- |
| Drive | **W / S** or **↑ / ↓** forwards / backwards | **Left stick**: the tank heads where you push (or the **d-pad** like the keys) | Left thumb: the tank heads where you push |
| Turn the hull | **A / D** or **← / →** | | |
| Aim the turret (Manual) | **Mouse** or **Z / C** | **Right stick** (further out lobs the mortar further) | Right thumb |
| Fire | **Space**, **Enter** or **left click** | **RT** or **A** | Push the right thumb far out |
| Previous / next weapon | **Q / E**, **, / .** or the **mouse wheel** | **LB / RB** (or **X / Y**) | **WEAPON** button |
| Pick a weapon | **1 … 0** | | |
| Jump (tap) | **X**, **right click** or **\\** | **B** | **JUMP** button |
| Nitro (hold) | **Left Shift** or **/** | **LT** | **NITRO** button |
| Smoke screen (tap) | **V** or **]** | **R3** (click the right stick) | **SMOKE** button |
| Pause | **Esc** or **P** | **START** (again to resume) | **II** button |
| Flag shield guide | **F** | **Flag Shield Guide** in pause menu | **Flag Shield Guide** in pause menu |
| Sound on / off | **M** | | |

Alone, you can use both the WASD and the arrow keys. With several people on one keyboard, each has a corner of it:

| Keys | Drive | Fire | Weapons | Turret by hand | Jump | Nitro | Smoke |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **WASD** | W A S D | Space | Q / E | Z / C | X | Left Shift | V |
| **Arrows** | ↑ ← ↓ → | Enter or right Shift | , / . | ; / ' | \\ | / | ] |
| **IJKL** | I J K L | H | U / O | Y / N | G | B | T |
| **Numpad** | 8 4 5 6 | 0 | 7 / 9 | 1 / 3 | 2 | . | Enter |

A player can take game pad 1 to 4 instead; the setup says whether it is plugged in. **Esc** (or **START** on any pad) pauses for everybody.

The menus work with the arrow keys, **Enter** and **Esc**, with a game pad (**d-pad** or **left stick**, **A** to choose, **B** to go back) and with the mouse. The game plays with whichever pad was used last. Rumble can be switched off in **SETTINGS** (it works in Chrome and Edge).

## Tanks

| Tank | Character | Special weapon |
| --- | --- | --- |
| **Viper** | Light scout: fast and nimble, thin armour | Minigun |
| **Bulldog** | Balanced battle tank | Ricochet |
| **Mammoth** | Twin-barrel heavy: slow, very tough | Mortar |
| **Scorpion** | Rocket carrier with a fast turret | Homing rockets |
| **Rhino** | Dozer blade that hurts when it rams | Flamethrower |
| **Phantom** | Hover tank, never slowed by mud | Tesla coil |

The computer tanks take a random model each.

## Weapons

| Weapon | What it does |
| --- | --- |
| **Cannon** | Reliable shells. Never runs out. |
| **Minigun** | A storm of small bullets. |
| **Homing rockets** | Lock on to the nearest enemy in front of the turret; explode. |
| **Flamethrower** | Short range; sets tanks on fire. |
| **Ricochet** | Shells that bounce off walls three times (and can hit you on the way back). |
| **Mortar** | Lobbed over walls to where you aim (the dashed circle shows where it lands); big blast. |
| **Tesla coil** | Lightning that jumps from tank to tank. |
| **Mines** | Dropped behind the tank, armed after a moment; hard for the enemy to see. |
| **Railgun** | Instant beam that pierces every tank in line. |
| **Frost cannon** | Freezing orbs that slow the target down. |

Blasts hurt their owner too, at half strength (a fuel tank's blast hurts you in full), and set off mines and fuel tanks nearby. Every shot heats the guns: see [Tank abilities](#tank-abilities).

## Bonuses

| Bonus | Effect |
| --- | --- |
| **Weapon crate** (marked with the weapon) | That weapon with ammunition, or more ammunition for it |
| **Repair kit** | +60 armour, puts out fire |
| **Ammo box** | Refills half of every weapon you carry (or gives a new one) |
| **Shield** | Absorbs 80 damage for 10 seconds |
| **Turbo** | Faster hull and turret for 7 seconds |
| **Reflector** | For 8 seconds every shot that hits you flies back at whoever fired it (the tesla and railgun backfire on the shooter) |

## Arenas

| Arena | Layout | Theme |
| --- | --- | --- |
| Desert Fortress | A walled fort with four gates in the middle, bunkers around it | Sand, rock |
| Frozen Maze | Corridors between walls on a grid; slippery | Snow, ice |
| Jungle Islands | Islands in a river, joined by bridges | Grass, hedges |
| Urban Rubble | Ruined buildings and piles of crates | Streets, concrete |
| Lava Pillars | Rows of pillars and lava pools | Basalt, lava |
| Moon Canyon | A winding chasm with bridges, rocky outcrops | Moon dust, craters |

**Random** picks any layout on any theme. The arena grows with the number of tanks (44 x 32 tiles for two, 54 x 38 for three or four, 66 x 46 for five or six, 76 x 54 for seven or eight) and is deliberately open: wide lanes, plenty of cover, and always more than one way round. The generator always makes sure that every base can be reached from every other (it carves a way through walls or lays a bridge when it must).

## How the program is built

The game is a TypeScript program built with Vite. It has **no runtime dependencies**: the browser's own Canvas 2D, Web Audio, Gamepad and storage APIs do all the work. As in Turbo Mayhem, the code is split into four folders, and the dependencies between them only go one way:

- **`src/game`** is the simulation. It knows nothing about the browser (it only borrows the pure helpers `math.ts` and `rng.ts` from `core`), so whole battles run in the unit tests.
- **`src/core`** wraps the browser: keys, mouse, game pads, touch, sound, saving.
- **`src/render`** draws a `Match` on a canvas. It reads the simulation and never changes it.
- **`src/ui`** holds the menus and the `App` controller that ties everything together.

### The layers

```mermaid
flowchart TB
    UI["<b>src/ui</b><br/>the App controller and the screens:<br/>title, setup, help, settings, credits, pause, results"]
    REN["<b>src/render</b><br/>MatchView, arena canvas, tank art,<br/>effects, night layer, HUD"]
    CORE["<b>src/core</b><br/>keyboard and mouse, game pads and rumble,<br/>touch sticks, audio, settings"]
    GAME["<b>src/game</b><br/>Match, tanks, weapons, flags, pickups,<br/>AI, arena generator, game data"]
    WEB["<b>The browser</b><br/>keyboard, mouse, Gamepad API, touch, Canvas 2D, DOM,<br/>Web Audio, localStorage"]

    UI --> REN
    UI --> CORE
    UI --> GAME
    REN --> GAME
    REN --> CORE
    CORE --> GAME
    CORE --> WEB
    REN --> WEB
    UI --> WEB
```

### The files

| File | What it holds |
| --- | --- |
| `game/data.ts` | Tank models, weapons, bonuses, themes, arena presets |
| `game/arena.ts` | The arena generator (six layouts), collisions, line of sight, A* path finding |
| `game/tank.ts` | A tank: movement, turret, armour, weapons carried, the heat of the guns, nitro fuel, jumps and smoke screens; `steerTo` for drivers |
| `game/match.ts` | A battle: one fixed step of the simulation, weapons, flags, bonuses, pads, hangars, fuel tanks, smoke, jumps, the rules |
| `game/ai.ts` | The computer driver of a tank |
| `core/input.ts`, `core/touch.ts` | Keyboard and mouse; twin-stick touch controls |
| `core/gamepad.ts`, `core/haptics.ts` | Game pads (standard layout): sticks, buttons, menu presses with key repeat, every pad at once; rumble per pad |
| `core/controls.ts` | Who drives with what: the four key sets, the keys of a player alone, pads 1 to 4 |
| `game/defences.ts` | Base defences: raid key, caches and locks, fences, generators, bumpers and bonus chickens |
| `game/hazards.ts` | Turrets (the cannon towers of the bases, and the cannons and plasma launchers of the arena) and lasers: types, numbers, beam geometry and where they are placed |
| `game/placement.ts` | Helpers to put objects in an arena without cutting any route (solid things may only stand where the free ground around them is one unbroken arc) |
| `game/extras.ts` | Hangars, teleporter pads, recall pads and fuel tanks: types, numbers, and where they are placed |
| `game/smoke.ts` | Smoke screens: the clouds, how wide and how thick they are, and what they hide |
| `render/defenceArt.ts` | How the raid objectives, defences, bumpers and chickens look |
| `render/hazardArt.ts` | How the turrets, towers, laser pylons and beams look, with the range rings |
| `render/extrasArt.ts` | How the hangars, pads and fuel tanks look, with their names and the blast ring |
| `render/smokeArt.ts` | How the smoke clouds look |
| `game/aim.ts` | The automatic turret aim (the lock-on of **Turret aim: Auto**) |
| `core/audio.ts` | Synthesised sound effects and the music sequencer |
| `core/storage.ts` | Settings and the last setup, in localStorage |
| `render/arenaArt.ts` | The arena painted once into an off-screen canvas, plus scorch marks and track prints |
| `render/tankArt.ts` | The six tank models, their battle damage, and the flags |
| `render/view.ts` | `MatchView`: a camera (`Cam`) per player, events into effects, sounds and each player's messages, the world |
| `render/layout.ts` | Where the players' views go on the screen (the same split as Turbo Mayhem) |
| `render/hud.ts` | Armour, weapons, the roster, the minimap, messages, arrows, touch sticks |
| `render/effects.ts` | Particles, explosions, beams, screen shake |
| `render/night.ts` | Night mode: the dark, cut open by headlights, lamps, bases and every glow |
| `ui/app.ts` | The loop, the screens, the match being played |

### The screens

```mermaid
stateDiagram-v2
    [*] --> Title
    Title --> Setup: PLAY or MULTIPLAYER
    Title --> Battle: QUICK REMATCH
    Title --> Credits: CREDITS
    Credits --> Title: BACK
    Setup --> Battle: START BATTLE
    Setup --> Title: BACK
    Battle --> Paused: Esc or P
    Paused --> Battle: RESUME or RESTART BATTLE
    Paused --> Title: QUIT TO MENU
    Battle --> Results: one tank left, or every player is out
    Results --> Battle: REMATCH (new arena) or SAME ARENA
    Results --> Setup: CHANGE SETUP
    Results --> Title: MAIN MENU
    note right of Title: HOW TO PLAY and SETTINGS open on top of the title screen and of the pause menu
```

The menus sit on top of an *attract mode*: a battle among six computer tanks that runs on the canvas behind them.

### What happens in a frame

`App.frame` runs once per display refresh. The simulation advances in fixed steps of 1/120 s (at most 8 per frame), so it behaves the same on a 60 Hz and a 144 Hz screen.

```mermaid
sequenceDiagram
    participant B as Browser (requestAnimationFrame)
    participant A as App.frame
    participant M as Match (simulation)
    participant V as MatchView
    participant C as Canvas

    B->>A: frame(now)
    A->>A: PadInput.poll: pad presses (menus, pause, weapons)
    A->>A: feedControls: each player's keys (or pad), mouse and touch into their TankControl; the lock-on for players on Auto aim
    loop fixed steps of 1/120 s
        A->>M: step()
    end
    A->>V: update(dt)
    V->>M: drainEvents(): shots, hits, blasts, keys, flags, bonuses, kills
    V->>V: effects, sounds, messages, track prints, camera
    A->>V: render(ctx, w, h)
    V->>C: one view per player (split screen): arena canvas, bases, mines, bonuses, tanks, flags, shots, effects, energy bars
    V->>C: at night, the dark with the lights cut out of it (render/night.ts), under the energy bars
    V->>C: HUD
    A->>A: results screen 2 s after the battle is over
```

One simulation step (`Match.step`) does this, in order:

```mermaid
flowchart TB
    A["TankAI.update for every computer tank, then weapon switching, the guns cooling, a jump or a smoke screen if one was asked for"] --> B["Tank.integrate: hull, grip (ice), mud, turbo, nitro, frost, turret (or the flight of a jump); then pushed out of walls"]
    B --> C["burning, tank against tank (ramming damage)"]
    C --> D["fire: shells, bullets, rockets, flames, mortar, tesla chain, railgun, mines (and the heat of every shot)"]
    D --> E["projectiles: walls, crates, ricochets, hits, blasts"]
    E --> F["mines, bonuses, defences, raid key and chickens"]
    F --> F2["lasers burn, turrets aim and fire, pads send tanks places, hangars mend, fuel tanks burn down and blow up, smoke thins away"]
    F2 --> G["flags: steal, carry, drop, return, capture (the owner is out)"]
    G --> H["respawns, then the end: one tank left, the player out, or the time limit"]
```

## Development

```bash
npm test             # the unit tests (vitest)
npm run typecheck    # tsc
npm run build        # typecheck and build to dist/
```

The tests cover the arena generator (every layout, 2 to 8 tanks, many seeds: bases clear, apart and reachable), the rules (flag lock and guard, capture, drop and return, lives and respawns, shields, bonuses, ammunition, weapon switching), whole battles among computer tanks on every arena, the game pad (sticks and dead zone, presses and menu repeat, the pad in use), rumble, the lamps of the night, the settings, several players (no computer tanks, distinct colours, when the battle ends), the automatic turret aim (and each player's choice of auto or manual), the key sets, base raids (cache access, key drops, locks, generators, fences and shields), chicken bonuses, bumpers and the reflector, and the towers and hazards (targeting, alert, kill credit, wrecks that stay wrecked, solidity, lasers and walls, plasma, placement on every arena, how the computer tanks dodge and lay siege), the tank abilities (overheating, nitro, jumping over walls and never into a fence, what a tank in the air is spared, smoke screens and what they hide) and the arena extras (hangars that mend the owner lying still, teleporters, recall pads, fuel tanks that blow up in a chain, how the computer tanks use them, placement that never cuts a route).

`.github/workflows/pages.yml` tests, builds and publishes the game to GitHub Pages on every push to `main`, like Turbo Mayhem.

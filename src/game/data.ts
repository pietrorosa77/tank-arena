/** Static game data: tank models, weapons, pickups, arena themes and layouts. */

export type WeaponId =
  | 'cannon'
  | 'minigun'
  | 'rockets'
  | 'flamer'
  | 'ricochet'
  | 'mortar'
  | 'tesla'
  | 'mines'
  | 'railgun'
  | 'frost';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /** Three letters for the HUD. */
  short: string;
  desc: string;
  color: string;
  /** Damage per hit (per second for the flamethrower). */
  damage: number;
  /** Seconds between shots. */
  cooldown: number;
  /** Projectile speed in px/s (0 for instant weapons). */
  speed: number;
  /** How far the weapon reaches, in px. */
  range: number;
  /** Ammunition when full; Infinity for the cannon. */
  maxAmmo: number;
  /** Ammunition a crate of this weapon gives. */
  pickupAmmo: number;
  /** Explosion radius, 0 for none. */
  splash: number;
  /** Random spread of a shot, in radians. */
  spread: number;
  /** How much each shot heats the tank's guns (1 is overheated): fired as fast as it can, every weapon overheats in a few seconds. */
  heat: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  cannon: { id: 'cannon', name: 'Cannon', short: 'CAN', desc: 'Reliable shells. Never runs dry.', color: '#ffd86b', damage: 16, cooldown: 0.65, speed: 560, range: 620, maxAmmo: Infinity, pickupAmmo: 0, splash: 0, spread: 0.02, heat: 0.26 },
  minigun: { id: 'minigun', name: 'Minigun', short: 'MIN', desc: 'A storm of small bullets.', color: '#fff2a8', damage: 2.4, cooldown: 0.075, speed: 820, range: 520, maxAmmo: 240, pickupAmmo: 160, splash: 0, spread: 0.09, heat: 0.034 },
  rockets: { id: 'rockets', name: 'Homing Rockets', short: 'RKT', desc: 'Lock on to the nearest enemy in front of the turret.', color: '#ff8a3d', damage: 22, cooldown: 0.85, speed: 300, range: 760, maxAmmo: 14, pickupAmmo: 8, splash: 46, spread: 0.05, heat: 0.3 },
  flamer: { id: 'flamer', name: 'Flamethrower', short: 'FLM', desc: 'Short range, sets tanks on fire.', color: '#ff5a1f', damage: 34, cooldown: 0.05, speed: 300, range: 165, maxAmmo: 200, pickupAmmo: 120, splash: 0, spread: 0.22, heat: 0.022 },
  ricochet: { id: 'ricochet', name: 'Ricochet', short: 'RIC', desc: 'Shells that bounce off walls three times.', color: '#7dffb2', damage: 14, cooldown: 0.4, speed: 520, range: 1400, maxAmmo: 36, pickupAmmo: 24, splash: 0, spread: 0.01, heat: 0.18 },
  mortar: { id: 'mortar', name: 'Mortar', short: 'MOR', desc: 'Lobbed over walls to where you aim. Big blast.', color: '#c8a2ff', damage: 38, cooldown: 1.3, speed: 0, range: 470, maxAmmo: 10, pickupAmmo: 6, splash: 72, spread: 0, heat: 0.4 },
  tesla: { id: 'tesla', name: 'Tesla Coil', short: 'TSL', desc: 'Lightning that jumps from tank to tank.', color: '#6fe6ff', damage: 12, cooldown: 0.42, speed: 0, range: 210, maxAmmo: 30, pickupAmmo: 20, splash: 0, spread: 0, heat: 0.2 },
  mines: { id: 'mines', name: 'Mines', short: 'MNE', desc: 'Dropped behind the tank, armed after a moment.', color: '#ff4d6d', damage: 42, cooldown: 0.6, speed: 0, range: 0, maxAmmo: 6, pickupAmmo: 4, splash: 52, spread: 0, heat: 0 },
  railgun: { id: 'railgun', name: 'Railgun', short: 'RAL', desc: 'Instant beam that pierces every tank in line.', color: '#ff6bf2', damage: 44, cooldown: 1.7, speed: 0, range: 900, maxAmmo: 6, pickupAmmo: 4, splash: 0, spread: 0, heat: 0.45 },
  frost: { id: 'frost', name: 'Frost Cannon', short: 'FRZ', desc: 'Freezing orbs that slow the target down.', color: '#a8e8ff', damage: 9, cooldown: 0.5, speed: 460, range: 600, maxAmmo: 18, pickupAmmo: 12, splash: 26, spread: 0.02, heat: 0.2 },
};

export const WEAPON_ORDER: WeaponId[] = ['cannon', 'minigun', 'rockets', 'flamer', 'ricochet', 'mortar', 'tesla', 'mines', 'railgun', 'frost'];

export type TankModelId = 'viper' | 'bulldog' | 'mammoth' | 'scorpion' | 'rhino' | 'phantom';

export interface TankModel {
  id: TankModelId;
  name: string;
  desc: string;
  /** Top speed, px/s. */
  speed: number;
  /** Hull turn rate, rad/s. */
  turn: number;
  /** Turret turn rate, rad/s. */
  turret: number;
  /** Hit points of armour. */
  armour: number;
  /** Collision radius, px. */
  radius: number;
  /** Damage dealt by ramming at full speed. */
  ram: number;
  /** The weapon the model carries from the start besides the cannon. */
  signature: WeaponId;
}

export const TANKS: Record<TankModelId, TankModel> = {
  viper: { id: 'viper', name: 'Viper', desc: 'Light scout. Fast and nimble, thin armour.', speed: 215, turn: 3.5, turret: 5.2, armour: 120, radius: 14, ram: 6, signature: 'minigun' },
  bulldog: { id: 'bulldog', name: 'Bulldog', desc: 'Balanced battle tank. Bouncing shells.', speed: 172, turn: 2.7, turret: 4, armour: 170, radius: 16, ram: 10, signature: 'ricochet' },
  mammoth: { id: 'mammoth', name: 'Mammoth', desc: 'Twin-barrel heavy. Slow, very tough, mortar.', speed: 128, turn: 1.9, turret: 2.8, armour: 260, radius: 19, ram: 16, signature: 'mortar' },
  scorpion: { id: 'scorpion', name: 'Scorpion', desc: 'Rocket carrier with a fast turret.', speed: 185, turn: 2.9, turret: 6.4, armour: 140, radius: 15, ram: 8, signature: 'rockets' },
  rhino: { id: 'rhino', name: 'Rhino', desc: 'Dozer blade for ramming, and a flamethrower.', speed: 155, turn: 2.3, turret: 3.4, armour: 215, radius: 17, ram: 30, signature: 'flamer' },
  phantom: { id: 'phantom', name: 'Phantom', desc: 'Hover tank with a tesla coil. Mud never slows it.', speed: 195, turn: 3.1, turret: 4.6, armour: 135, radius: 15, ram: 8, signature: 'tesla' },
};

export const TANK_ORDER: TankModelId[] = ['viper', 'bulldog', 'mammoth', 'scorpion', 'rhino', 'phantom'];

export const TEAM_COLORS = ['#3d8bff', '#ff4b4b', '#4bd66b', '#ffcc33', '#b46bff', '#ff8a2b', '#2be0d4', '#ff6bd0'];
export const TEAM_NAMES = ['Blue', 'Red', 'Green', 'Yellow', 'Purple', 'Orange', 'Teal', 'Pink'];

export const AI_NAMES = ['Krupp', 'Sherman', 'Patton', 'Rommel', 'Tiger', 'Abrams', 'Grizzly', 'Panther', 'Leclerc', 'Ironside', 'Havoc', 'Brick', 'Tusk', 'Crusher'];

export type PickupKind = 'weapon' | 'repair' | 'shield' | 'boost' | 'ammo' | 'reflector';

export const PICKUP_INFO: Record<PickupKind, { name: string; color: string; desc: string }> = {
  weapon: { name: 'Weapon crate', color: '#ffd23f', desc: 'A weapon with ammunition (or more ammunition for it).' },
  repair: { name: 'Repair kit', color: '#5dff9a', desc: 'Restores 60 armour.' },
  shield: { name: 'Shield', color: '#37d4ff', desc: 'Absorbs 80 damage for 10 seconds.' },
  boost: { name: 'Turbo', color: '#ff7a1a', desc: 'Faster hull and turret for 7 seconds.' },
  ammo: { name: 'Ammo box', color: '#d0d6e8', desc: 'Refills half of every weapon you carry.' },
  reflector: { name: 'Reflector', color: '#e0a8ff', desc: 'For 8 seconds every shot that hits you flies back at whoever fired it.' },
};

export type ThemeId = 'desert' | 'snow' | 'jungle' | 'city' | 'lava' | 'moon';

export interface Theme {
  id: ThemeId;
  name: string;
  ground: [string, string];
  speck: string;
  wall: [string, string, string];
  liquid: [string, string];
  liquidName: string;
  mud: string;
  /** Hull grip: 1 is normal; lower values let tanks slide. */
  grip: number;
}

export const THEMES: Record<ThemeId, Theme> = {
  desert: { id: 'desert', name: 'Desert', ground: ['#d8b878', '#c9a663'], speck: '#b38d4b', wall: ['#a5794a', '#7a5532', '#c99a66'], liquid: ['#2f8fb8', '#53b6dc'], liquidName: 'oasis', mud: '#9c7a45', grip: 1 },
  snow: { id: 'snow', name: 'Snow', ground: ['#e6eef7', '#d3dfec'], speck: '#b7c7da', wall: ['#7f93ad', '#5b6c84', '#a9bbd1'], liquid: ['#7cc4ef', '#b5e3ff'], liquidName: 'frozen lake', mud: '#b9cadb', grip: 0.55 },
  jungle: { id: 'jungle', name: 'Jungle', ground: ['#5f9a46', '#548a3d'], speck: '#467733', wall: ['#3e5f2c', '#2c4520', '#5f8445'], liquid: ['#2a7a8c', '#3d9aab'], liquidName: 'river', mud: '#6e5a34', grip: 1 },
  city: { id: 'city', name: 'City', ground: ['#6b7078', '#62666e'], speck: '#585c63', wall: ['#8a8f99', '#5d616a', '#b1b6bf'], liquid: ['#1f4f73', '#2f6d99'], liquidName: 'canal', mud: '#4d5057', grip: 0.95 },
  lava: { id: 'lava', name: 'Lava', ground: ['#4a3a36', '#3f312e'], speck: '#5a4440', wall: ['#2b2120', '#1c1514', '#4a3735'], liquid: ['#ff5a1a', '#ffb12b'], liquidName: 'lava', mud: '#5d2f22', grip: 1 },
  moon: { id: 'moon', name: 'Moon', ground: ['#9a9aa6', '#8c8c98'], speck: '#7b7b87', wall: ['#5d5d6b', '#44444f', '#82828f'], liquid: ['#2b1f4a', '#4a3a7a'], liquidName: 'crater', mud: '#77778a', grip: 0.75 },
};

export const THEME_ORDER: ThemeId[] = ['desert', 'snow', 'jungle', 'city', 'lava', 'moon'];

export type LayoutId = 'fortress' | 'maze' | 'islands' | 'rubble' | 'pillars' | 'canyon';

export const LAYOUT_ORDER: LayoutId[] = ['fortress', 'maze', 'islands', 'rubble', 'pillars', 'canyon'];

/** The named arenas offered in the setup: a layout on a theme. The seed still varies the details every match. */
export interface ArenaPreset {
  id: string;
  name: string;
  layout: LayoutId;
  theme: ThemeId;
}

export const ARENA_PRESETS: ArenaPreset[] = [
  { id: 'desert-fortress', name: 'Desert Fortress', layout: 'fortress', theme: 'desert' },
  { id: 'frozen-maze', name: 'Frozen Maze', layout: 'maze', theme: 'snow' },
  { id: 'jungle-islands', name: 'Jungle Islands', layout: 'islands', theme: 'jungle' },
  { id: 'urban-rubble', name: 'Urban Rubble', layout: 'rubble', theme: 'city' },
  { id: 'lava-pillars', name: 'Lava Pillars', layout: 'pillars', theme: 'lava' },
  { id: 'moon-canyon', name: 'Moon Canyon', layout: 'canyon', theme: 'moon' },
];

/** Flags cannot be taken in the first seconds, so that nobody wins by a rush before the battle has begun. */
export const FLAG_LOCK_TIME = 12;

export type Difficulty = 0 | 1 | 2;
export const DIFFICULTY_NAMES = ['Recruit', 'Veteran', 'Elite'];

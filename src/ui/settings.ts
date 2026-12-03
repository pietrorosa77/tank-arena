import { VIEW_RANGES, type ViewRange } from '../core/storage';
import { button, h, optionRow } from './dom';
import type { AppApi, Screen } from './types';

const VIEW_NAMES: Record<ViewRange, string> = { close: 'Close', normal: 'Normal', wide: 'Wide (see more of the arena)' };

export function settingsScreen(app: AppApi): Screen {
  const onOff = (v: boolean) => (v ? 'ON' : 'OFF');
  const sound = optionRow('Sound effects', () => app.setSettings({ sound: !app.settings().sound }), (c) => c.append(onOff(app.settings().sound)));
  const music = optionRow('Music', () => app.setSettings({ music: !app.settings().music }), (c) => c.append(onOff(app.settings().music)));
  const shake = optionRow('Screen shake', () => app.setSettings({ shake: !app.settings().shake }), (c) => c.append(onOff(app.settings().shake)));
  const night = optionRow('Night mode', () => app.setSettings({ night: !app.settings().night }), (c) => c.append(onOff(app.settings().night)));
  const view = optionRow(
    'View range',
    (dir) => app.setSettings({ view: VIEW_RANGES[(VIEW_RANGES.indexOf(app.settings().view) + dir + VIEW_RANGES.length) % VIEW_RANGES.length]! }),
    (c) => c.append(VIEW_NAMES[app.settings().view]),
  );
  const rumble = optionRow('Game pad rumble', () => app.setSettings({ rumble: !app.settings().rumble }), (c) => c.append(onOff(app.settings().rumble)));
  const el = h(
    'div',
    { class: 'screen settings' },
    h('h1', null, 'SETTINGS'),
    h('div', { class: 'card narrow' }, sound.row, music.row, shake.row, night.row, view.row, rumble.row),
    h('div', { class: 'menu row' }, button('BACK', () => app.closeOverlay(), 'primary')),
  );
  return { el, back: () => app.closeOverlay() };
}

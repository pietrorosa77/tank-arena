type Attr = string | number | boolean | null | undefined | EventListenerOrEventListenerObject;
export type Child = string | number | Node | null | undefined | false;

/** Tiny hyperscript helper: h('div', { class: 'a', onclick: fn }, child, ...). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, Attr> | null = null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on') && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        el.addEventListener(key.slice(2), value as EventListener);
      } else if (key === 'class') {
        el.className = String(value);
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  append(el, children);
  return el;
}

export function append(el: HTMLElement, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'object' ? child : String(child));
  }
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** A menu button, reachable with the arrow keys. */
export function button(label: string, onclick: () => void, cls = ''): HTMLButtonElement {
  return h('button', { class: `btn ${cls}`, 'data-nav': true, onclick: () => onclick() }, label);
}

/**
 * A row with a value that the left and right arrows (or the ◀ ▶ buttons) change. `render` fills the value cell
 * whenever the value changes.
 */
export function optionRow(label: string, step: (dir: -1 | 1) => void, render: (cell: HTMLElement) => void): { row: HTMLElement; refresh: () => void } {
  const cell = h('div', { class: 'opt-value' });
  const refresh = () => {
    clear(cell);
    render(cell);
  };
  const go = (dir: -1 | 1) => {
    step(dir);
    refresh();
  };
  const row = h(
    'div',
    { class: 'opt-row', tabindex: '0', 'data-nav': true, 'data-opt': true },
    h('div', { class: 'opt-label' }, label),
    h('button', { class: 'arrow', tabindex: '-1', onclick: () => go(-1), 'aria-label': 'previous' }, '◀'),
    cell,
    h('button', { class: 'arrow', tabindex: '-1', onclick: () => go(1), 'aria-label': 'next' }, '▶'),
  );
  row.addEventListener('opt-step', (e) => go((e as CustomEvent<-1 | 1>).detail));
  refresh();
  return { row, refresh };
}

/**
 * Keyboard navigation for the menus: up and down move between the items marked `data-nav`, left and right change an
 * option row, Enter (or Space) presses the focused item. Returns true when the key was used.
 */
export function navigate(root: HTMLElement, code: string): 'moved' | 'changed' | 'pressed' | null {
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-nav]')).filter((el) => el.offsetParent !== null && !el.hasAttribute('disabled'));
  if (!items.length) return null;
  const active = document.activeElement as HTMLElement | null;
  let i = active ? items.indexOf(active) : -1;
  const focus = (k: number) => {
    const el = items[(k + items.length) % items.length]!;
    el.focus();
    el.scrollIntoView({ block: 'nearest' });
  };
  switch (code) {
    case 'ArrowDown':
    case 'KeyS':
      focus(i + 1);
      return 'moved';
    case 'ArrowUp':
    case 'KeyW':
      focus(i < 0 ? items.length - 1 : i - 1);
      return 'moved';
    case 'ArrowLeft':
    case 'KeyA':
    case 'ArrowRight':
    case 'KeyD': {
      const dir = code === 'ArrowLeft' || code === 'KeyA' ? -1 : 1;
      if (i >= 0 && items[i]!.hasAttribute('data-opt')) {
        items[i]!.dispatchEvent(new CustomEvent('opt-step', { detail: dir }));
        return 'changed';
      }
      // In a row of buttons, left and right move too.
      focus(i < 0 ? 0 : i + dir);
      return 'moved';
    }
    case 'Enter':
    case 'NumpadEnter':
    case 'Space':
      if (i < 0) {
        focus(0);
        return 'moved';
      }
      if (items[i]!.hasAttribute('data-opt')) {
        items[i]!.dispatchEvent(new CustomEvent('opt-step', { detail: 1 }));
        return 'changed';
      }
      items[i]!.click();
      return 'pressed';
  }
  return null;
}

/** Puts the keyboard focus on the first item of a screen. */
export function focusFirst(root: HTMLElement): void {
  const first = root.querySelector<HTMLElement>('[data-nav]');
  first?.focus({ preventScroll: true });
}

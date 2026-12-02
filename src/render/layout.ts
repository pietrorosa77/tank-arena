/** Where the players' pictures go on the screen. Pure geometry, so it can be tested. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SplitLayout {
  /** One rectangle per player, in player order. */
  views: Rect[];
  /** A cell nobody plays in (three players on a 2x2 grid), free for the shared minimap and standings. */
  spare: Rect | null;
  /** Width of the dividing lines between the views, in pixels. */
  gap: number;
}

/**
 * One player gets the whole screen, two get halves and three or four share a 2x2 grid. The grid keeps every view the
 * same shape as the window itself. Two players are split the way that gives each of them the bigger picture: side by
 * side on a wide window, one above the other on a tall or nearly square one (where halves side by side would be
 * two narrow strips).
 */
export function splitLayout(count: number, W: number, H: number): SplitLayout {
  if (count <= 1) return { views: [{ x: 0, y: 0, w: W, h: H }], spare: null, gap: 0 };
  const gap = Math.max(2, Math.round(Math.min(W, H) / 270));

  if (count === 2) {
    const w = Math.floor((W - gap) / 2);
    const h = Math.floor((H - gap) / 2);
    if (viewScale(w, H, 2) >= viewScale(W, h, 2)) {
      return {
        views: [
          { x: 0, y: 0, w, h: H },
          { x: w + gap, y: 0, w: W - w - gap, h: H },
        ],
        spare: null,
        gap,
      };
    }
    return {
      views: [
        { x: 0, y: 0, w: W, h },
        { x: 0, y: h + gap, w: W, h: H - h - gap },
      ],
      spare: null,
      gap,
    };
  }

  const w = Math.floor((W - gap) / 2);
  const h = Math.floor((H - gap) / 2);
  const cells: Rect[] = [
    { x: 0, y: 0, w, h },
    { x: w + gap, y: 0, w: W - w - gap, h },
    { x: 0, y: h + gap, w, h: H - h - gap },
    { x: w + gap, y: h + gap, w: W - w - gap, h: H - h - gap },
  ];
  return count === 3 ? { views: cells.slice(0, 3), spare: cells[3]!, gap } : { views: cells, spare: null, gap };
}

/** The reference size of the world seen by one player at normal zoom, in world units. */
export const BASE_VIEW_HEIGHT = 720;
const BASE_VIEW_WIDTH = 900;
/** With three or four views each is small, so the tanks are drawn a little bigger to stay easy to see. */
const CROWD_BOOST = 1.2;

/**
 * Pixels per world unit for a view of `w` x `h` pixels when `count` people share the screen. Alone, the height
 * decides (as it always has). In a split screen a narrow view also zooms out far enough to see sideways.
 */
export function viewScale(w: number, h: number, count: number): number {
  if (count <= 1) return h / BASE_VIEW_HEIGHT;
  return Math.min(h / BASE_VIEW_HEIGHT, w / BASE_VIEW_WIDTH) * (count >= 3 ? CROWD_BOOST : 1);
}

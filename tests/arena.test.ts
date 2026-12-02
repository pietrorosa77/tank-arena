import { describe, expect, it } from 'vitest';
import { blocksTank, findPath, generateArena, TILE, type Arena } from '../src/game/arena';
import { LAYOUT_ORDER, THEME_ORDER } from '../src/game/data';

const tileOf = (a: Arena, x: number, y: number) => a.grid[Math.floor(y / TILE) * a.cols + Math.floor(x / TILE)]!;

describe('arena generator', () => {
  for (const layout of LAYOUT_ORDER) {
    it(`${layout}: every base is clear and reachable from every other, for 2 to 8 tanks`, () => {
      for (let count = 2; count <= 8; count++) {
        for (let seed = 1; seed <= 6; seed++) {
          const a = generateArena({ layout, theme: THEME_ORDER[seed % THEME_ORDER.length]!, seed: seed * 101 + count, count });
          expect(a.bases).toHaveLength(count);
          for (const b of a.bases) {
            expect(blocksTank(tileOf(a, b.x, b.y))).toBe(false);
            expect(a.reach[Math.floor(b.y / TILE) * a.cols + Math.floor(b.x / TILE)]).toBe(1);
          }
          // Bases are spread out.
          for (let i = 0; i < count; i++) {
            for (let j = i + 1; j < count; j++) {
              expect(Math.hypot(a.bases[i]!.x - a.bases[j]!.x, a.bases[i]!.y - a.bases[j]!.y)).toBeGreaterThan(TILE * 5);
            }
          }
          expect(findPath(a, a.bases[0]!, a.bases[count - 1]!)).not.toBeNull();
        }
      }
    });
  }

  it('is the same for the same seed and different for another', () => {
    const a = generateArena({ layout: 'rubble', theme: 'city', seed: 42, count: 4 });
    const b = generateArena({ layout: 'rubble', theme: 'city', seed: 42, count: 4 });
    const c = generateArena({ layout: 'rubble', theme: 'city', seed: 43, count: 4 });
    expect(Array.from(a.grid)).toEqual(Array.from(b.grid));
    expect(Array.from(a.grid)).not.toEqual(Array.from(c.grid));
  });

  it('is walled all around', () => {
    const a = generateArena({ layout: 'islands', theme: 'jungle', seed: 7, count: 6 });
    for (let c = 0; c < a.cols; c++) {
      expect(a.grid[c]).toBe(1);
      expect(a.grid[(a.rows - 1) * a.cols + c]).toBe(1);
    }
  });
});

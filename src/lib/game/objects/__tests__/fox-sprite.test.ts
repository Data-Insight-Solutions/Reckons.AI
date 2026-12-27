import { describe, expect, it } from 'vitest';
import {
  FOX_IDLE_CELL, FOX_LEAP_CELLS, FOX_SHEET_CELLS, FOX_WALK_CELLS,
  foxSpriteCell,
} from '../fox-sprite';

describe('foxSpriteCell frame mapping', () => {
  it('idle always uses the stand cell regardless of phase', () => {
    for (const phase of [0, 0.5, 1, 7.3, -4, 1e6]) {
      expect(foxSpriteCell('idle', phase)).toBe(FOX_IDLE_CELL);
    }
  });

  it('walk cycles the four gait cells in sheet order', () => {
    const cycle = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => foxSpriteCell('walk', i));
    expect(cycle).toEqual([1, 2, 3, 6, 1, 2, 3, 6]);
  });

  it('walk wraps identically for negative phases', () => {
    for (const i of [0, 1, 2, 3]) {
      expect(foxSpriteCell('walk', i)).toBe(foxSpriteCell('walk', i + 4));
      expect(foxSpriteCell('walk', i)).toBe(foxSpriteCell('walk', i - 4));
    }
  });

  it('leap alternates the two stretch cells', () => {
    expect([foxSpriteCell('leap', 0), foxSpriteCell('leap', 1), foxSpriteCell('leap', 2)])
      .toEqual([FOX_LEAP_CELLS[0], FOX_LEAP_CELLS[1], FOX_LEAP_CELLS[0]]);
  });

  it('every mapped cell stays inside the sheet', () => {
    for (const motion of ['idle', 'walk', 'leap'] as const) {
      for (let phase = -8; phase < 16; phase++) {
        const cell = foxSpriteCell(motion, phase);
        expect(cell).toBeGreaterThanOrEqual(0);
        expect(cell).toBeLessThan(FOX_SHEET_CELLS);
      }
    }
  });

  it('walk and leap cells never collide with the idle cell', () => {
    const used = new Set([...FOX_WALK_CELLS, ...FOX_LEAP_CELLS]);
    expect(used.has(FOX_IDLE_CELL)).toBe(false);
    expect(used.size).toBe(FOX_WALK_CELLS.length + FOX_LEAP_CELLS.length);
  });
});
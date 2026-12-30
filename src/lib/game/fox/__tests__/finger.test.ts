import { describe, expect, it } from 'vitest';
import { leadingFinger } from '../finger';

describe('leading the fox with a finger', () => {
  it('follows the first finger until that one is lifted', () => {
    const f = leadingFinger();
    expect(f.down(1, 10, 300, 0)).toBe(false);
    f.move(1, 200, 300, 50);
    expect(f.at()).toMatchObject({ x: 200, y: 300 });
    f.up(2);
    expect(f.at()).not.toBeNull();
    f.up(1);
    expect(f.at()).toBeNull();
  });
  it('jumps for a second finger, and keeps following the first', () => {
    const f = leadingFinger();
    f.down(1, 200, 300, 0);
    expect(f.down(2, 40, 500, 100)).toBe(true);
    expect(f.move(2, 40, 300, 150)).toBe(false);
    expect(f.at()).toMatchObject({ x: 200 });
  });
  it('jumps once for a flick up, not for a slow slide up or a move to the side', () => {
    const f = leadingFinger();
    f.down(1, 100, 300, 0);
    expect(f.move(1, 180, 296, 60)).toBe(false);
    expect([f.move(1, 180, 280, 100), f.move(1, 180, 255, 140), f.move(1, 180, 250, 160)]).toEqual([false, true, false]);
    const slow = leadingFinger();
    slow.down(1, 100, 300, 0);
    expect(Array.from({ length: 20 }, (_, i) => slow.move(1, 100, 300 - i * 5, i * 50 + 50)).some(Boolean)).toBe(false);
  });
  it('jumps once for a touch above the fox, and again only after coming down', () => {
    const f = leadingFinger(), line = 200;
    expect(f.down(1, 300, 150, 0, line)).toBe(true);
    expect(f.move(1, 305, 148, 500, line)).toBe(false);
    expect(f.move(1, 305, 205, 1000, line)).toBe(false); // a finger trembling at the line is not many jumps
    expect(f.move(1, 305, 195, 1500, line)).toBe(false);
    expect(f.move(1, 305, 230, 2000, line)).toBe(false);
    f.move(1, 305, 215, 2500, line);
    expect(f.move(1, 305, 190, 3000, line)).toBe(true); // slid up slowly
    f.up(1);
    expect(f.down(1, 300, 260, 4000, line)).toBe(false);
  });
  it('sees a flick that a slow device tells of in one go, after a rest', () => {
    const f = leadingFinger();
    f.down(1, 100, 300, 0);
    expect(f.move(1, 102, 210, 4000)).toBe(true);
  });
});

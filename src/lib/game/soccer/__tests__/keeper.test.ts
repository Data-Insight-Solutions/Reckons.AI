import { describe, expect, it } from 'vitest';
import { DIVE, FEET, GLOVES, JUMP, PUSH, READY, frameOf, type Frame } from '../keeper';
import { startShootout, type ShootoutState } from '../shootout';
const at = (x: number, y: number, dive: number, to = { x, y }): ShootoutState => ({ ...startShootout(), phase: 'flight', keeper: { x, y, dive, to } });
const gloves = (f: Frame) => { const gx = GLOVES.dive.x * (f.flip ? -1 : 1), gy = GLOVES.dive.y; return { x: f.x + gx * Math.cos(f.lean) - gy * Math.sin(f.lean), y: f.y + gx * Math.sin(f.lean) + gy * Math.cos(f.lean) }; };
describe('the keeper you see', () => {
  it('stands on the grass, and stays standing for a ball that rolls short', () => { expect(frameOf(startShootout(), 1).cell).toBe(READY); const f = frameOf(at(0, 1.1, 0.4), 0.3); expect(f.cell).toBe(READY); expect(f.y + FEET.ready).toBeCloseTo(0, 1); });
  it('pushes off, then has his gloves where the rules have them, on both sides, high and low', () => {
    expect(frameOf(at(0.3, 1.1, 0.05, { x: 3, y: 2 }), 0)).toMatchObject({ cell: PUSH, flip: true });
    for (const x of [-3, -1.2, 1.2, 3]) for (const y of [0.4, 1.2, 2.2]) { const f = frameOf(at(x, y, 0.3), 0), g = gloves(f); expect(f).toMatchObject({ cell: DIVE, flip: x > 0 }); expect(g.x).toBeCloseTo(x, 5); expect(g.y).toBeCloseTo(y, 5); }
  });
  it('comes down on the grass after a dive or a jump, and not through it', () => {
    const f = frameOf(at(2.5, 2, 2), 0); expect(gloves(f).y).toBeCloseTo(0.22, 2); expect(gloves(f).x).toBeGreaterThan(2.5);
    const j = frameOf(at(0.2, 2.4, 0.3), 0); expect(j.cell).toBe(JUMP); expect(j.y + GLOVES.jump).toBeCloseTo(2.4, 5); expect(frameOf(at(0.2, 2.4, 2), 0).y).toBe(-FEET.jump);
  });
});

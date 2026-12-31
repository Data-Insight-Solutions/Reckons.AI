import { afterEach, describe, expect, it } from 'vitest';
import { Field, type Thing } from '../field';
import { loadRapier } from '../world';
import type { Behavior } from '../../rdf/physics-behavior';

const box = { left: 0, top: 0, right: 1000, bottom: 700 };
const thing = (key: string, x: number, y: number, behavior: Behavior = 'fall', more: Partial<Thing> = {}): Thing => ({ key, x, y, w: 100, h: 100, behavior, ...more });
let field: Field | null = null;
const make = async (things: Thing[], b = box) => (field = new Field(await loadRapier(), things, b));
const run = (f: Field, seconds: number) => { let busy = true; for (let i = 0; i < seconds * 60; i++) busy = f.step(1 / 60); return busy; };
afterEach(() => { field?.free(); field = null; });

describe('the previews as solid things (F285.4)', () => {
  it('drops a thing to the floor, where it comes to rest', async () => {
    const f = await make([thing('a', 500, 100)]);
    expect(run(f, 6)).toBe(false);
    expect(f.pose('a')!.y).toBeCloseTo(650, -1);
  });
  it('lands one thing on another instead of inside it', async () => {
    const f = await make([thing('low', 500, 600), thing('high', 505, 200)]);
    run(f, 6);
    expect(f.pose('low')!.y - f.pose('high')!.y).toBeGreaterThan(90);
  });
  it('pulls apart things that start in the same place, and then rests', async () => {
    const f = await make([thing('a', 500, 500), thing('b', 500, 500, 'fall', { w: 190 }), thing('c', 510, 505)]);
    expect(run(f, 8)).toBe(false);
    const p = ['a', 'b', 'c'].map((k) => f.pose(k)!);
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) expect(Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y)).toBeGreaterThan(80);
  });
  it('bounces what bounces, higher than what falls', async () => {
    const f = await make([thing('ball', 200, 100, 'bounce'), thing('brick', 700, 100)]);
    let ball = 0, brick = 0, down = false;
    for (let i = 0; i < 180; i++) { f.step(1 / 60); if (f.pose('ball')!.y > 640) down = true; if (down) { ball = Math.max(ball, 650 - f.pose('ball')!.y); brick = Math.max(brick, 650 - f.pose('brick')!.y); } }
    expect(ball).toBeGreaterThan(200); expect(brick).toBeLessThan(60);
  });
  it('keeps what floats near its place, and what stays put exactly there', async () => {
    const f = await make([thing('cloud', 500, 300, 'float'), thing('shelf', 200, 300, 'still')]);
    run(f, 8);
    const c = f.pose('cloud')!; expect(Math.hypot(c.x - 500, c.y - 300)).toBeLessThan(80);
    expect(f.pose('shelf')).toMatchObject({ x: 200 }); expect(f.pose('shelf')!.y).toBeCloseTo(300, 3);
  });
  it('hangs a thing from its rope, or from the thing it names', async () => {
    const f = await make([thing('hook', 500, 150, 'still'), thing('lamp', 500, 400, 'swing', { hangsFrom: 'hook' }), thing('sign', 200, 300, 'swing')]);
    run(f, 10);
    expect(f.pose('lamp')!.y).toBeLessThan(420); expect(f.pose('sign')!.y).toBeLessThan(320);
    const rope = f.ropes().find((r) => r.key === 'lamp')!;
    expect(rope.from.y).toBeCloseTo(200, 0); expect(f.ropes()).toHaveLength(2);
  });
  it('survives two things that each hang from the other', async () => {
    const f = await make([thing('a', 300, 300, 'swing', { hangsFrom: 'b' }), thing('b', 500, 300, 'swing', { hangsFrom: 'a' })]);
    run(f, 4); expect(f.pose('a')!.y).toBeLessThan(700); expect(Number.isFinite(f.pose('b')!.x)).toBe(true);
  });
  it('is picked up, follows the hand, and flies on when let go', async () => {
    const f = await make([thing('a', 200, 600)]);
    run(f, 2);
    expect(f.grab('a', 200, 640)).toBe(true);
    for (let i = 0; i < 60; i++) { f.drag(200, 640 - i * 6); f.step(1 / 60); }
    expect(f.pose('a')!.y).toBeLessThan(420);
    for (let i = 0; i < 12; i++) { f.drag(200 + i * 25, 280); f.step(1 / 60); }
    f.release(); const x = f.pose('a')!.x; run(f, 0.3);
    expect(f.pose('a')!.x - x).toBeGreaterThan(60);
    expect(f.grab('nothing', 0, 0)).toBe(false);
  });
  it('holds everything inside the window, however hard it is thrown, shaken or squeezed', async () => {
    const f = await make(Array.from({ length: 40 }, (_, i) => thing(`t${i}`, (i * 137) % 1000, (i * 71) % 700, i % 3 ? 'fall' : 'bounce', { w: 80, h: 80 })));
    let n = 0; const random = () => ((n = (n * 16807 + 11) % 2147483647) / 2147483647);
    for (let k = 0; k < 6; k++) { f.shake(random); run(f, 0.5); }
    f.setBox({ left: 0, top: 0, right: 800, bottom: 600 }); run(f, 3);
    for (let i = 0; i < 40; i++) { const p = f.pose(`t${i}`)!; expect(p.x).toBeGreaterThan(-5); expect(p.x).toBeLessThan(805); expect(p.y).toBeGreaterThan(-5); expect(p.y).toBeLessThan(605); }
  });
  it('changes how a thing moves while it runs', async () => {
    const f = await make([thing('a', 500, 200, 'still')]);
    run(f, 1); expect(f.pose('a')!.y).toBeCloseTo(200, 3);
    f.setBehavior('a', 'fall'); run(f, 4); expect(f.pose('a')!.y).toBeGreaterThan(630);
  });
});

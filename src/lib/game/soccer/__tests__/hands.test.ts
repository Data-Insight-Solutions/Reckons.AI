import { describe, expect, it } from 'vitest';
import { TAP, down, idle, lost, move, up, type Touch } from '../hands';
import { startShootout, step } from '../shootout';
const mouse = (x: number, y = 1): Touch => ({ kind: 'mouse', id: 1, at: { x, y } }), finger = (x: number, y = 1, id = 5): Touch => ({ kind: 'finger', id, at: { x, y } });
const begin = () => ({ s: startShootout(), h: idle() });
describe('mouse', () => {
  it('moving aims, holding fills the meter with the aim still, letting go kicks', () => {
    let b = move(begin(), mouse(2)); expect(b.s.target.x).toBe(2); b = down(b, mouse(2.5)); expect(b.s).toMatchObject({ phase: 'charge', target: { x: 2.5 } });
    b = move(b, mouse(-3)); expect(b.s.target.x).toBe(2.5); b = up({ ...b, s: step(b.s, 0.9) }, mouse(-3)); expect(b.s.phase).toBe('flight'); expect(b.s.kicked!.band).toBe('green');
  });
});
describe('finger', () => {
  it('the first touch aims and can be dragged, however long it is held; the second is power', () => {
    let b = down(begin(), finger(1)); b = move(b, finger(3, 0.5)); b = { ...b, s: step(b.s, 2) }; expect(b.s).toMatchObject({ phase: 'aim', target: { x: 3, y: 0.5 } }); b = up(b, finger(3, 0.5)); expect(b.s.phase).toBe('aim'); expect(b.h.placed).toBe(true);
    b = down(b, finger(-2, 2)); expect(b.s).toMatchObject({ phase: 'charge', target: { x: 3, y: 0.5 } }); b = up({ ...b, s: step(b.s, 0.9) }, finger(-2, 2)); expect(b.s).toMatchObject({ phase: 'flight', target: { x: 3 } }); expect(b.h).toEqual(idle());
  });
  it('a quick tap after aiming moves the aim, and does not kick', () => { let b = up(down(begin(), finger(1)), finger(1)); b = down(b, finger(-2)); b = up({ ...b, s: step(b.s, TAP / 2) }, finger(-2)); expect(b.s).toMatchObject({ phase: 'aim', target: { x: -2 } }); expect(b.h.placed).toBe(true); });
  it('a second finger while one is down changes nothing, and a lost touch never kicks', () => { const b = down(begin(), finger(1)); expect(down(b, finger(3, 1, 6))).toEqual(b); expect(up(b, finger(3, 1, 6))).toEqual(b); const p = down(up(b, finger(1)), finger(1)); expect(lost({ ...p, s: step(p.s, 0.9) }).s.phase).toBe('aim'); });
});

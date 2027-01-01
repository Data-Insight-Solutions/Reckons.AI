import { describe, expect, it } from 'vitest';
import { CHUTE, DOWN, FALL, HALF_X, HALF_Z, LEVELS, LOW, SWING_MAX, TOP, cartAt, list, missing, onward, overChute, press, startClaw, step, tip, towards, type Candy, type ClawState, type Want } from '../machine';

const STILL: Want = { x: 0, z: 0 }, dt = 1 / 60;
const wait = (s: ClawState, seconds: number, want = STILL) => { for (let t = 0; t < seconds; t += dt) s = step(s, want, dt); return s; };
const until = (s: ClawState, done: (s: ClawState) => boolean, want: (s: ClawState) => Want = () => STILL, limit = 40) => { for (let t = 0; t < limit && !done(s); t += dt) s = step(s, want(s), dt); return s; };
/** The claw hanging still over a point, as after a careful move. */
const over = (s: ClawState, at: Want): ClawState => ({ ...s, x: at.x, z: at.z, vx: 0, vz: 0, sx: 0, sz: 0, svx: 0, svz: 0 });
const place = (s: ClawState, i: number, later = 0) => cartAt(LEVELS[s.level], i, s.time + later);
const down = (TOP - LOW) / DOWN;
const catchIt = (s: ClawState, i: number) => until(press(over(s, place(s, i, down))), (x) => x.phase === 'carry' || x.phase === 'aim' || x.phase === 'out');
/** Moves as a player does: to a place, wait for the cable to hang still, drop when the cart is about to be there. */
function play(s: ClawState, candy: Candy, spot: number, hurry = 1): ClawState {
  const i = s.on.indexOf(candy), l = LEVELS[s.level], o = cartAt({ ...l, jerky: 0, speed: [0, 0], carts: [{ track: l.carts[i].track, at: spot, candy }] }, 0, 0);
  s = until(s, (x) => Math.hypot(x.x - o.x, x.z - o.z) < 0.03 && Math.hypot(x.sx, x.sz) < 0.05, (x) => towards(x, o));
  s = until(s, (x) => { const at = place(x, i, down); return Math.hypot(at.x - o.x, at.z - o.z) < 0.12; });
  s = until(press(s), (x) => x.phase !== 'down' && x.phase !== 'up');
  if (s.phase !== 'carry') return s;
  s = until(s, (x) => x.phase !== 'carry' || (overChute(tip(x)) && Math.hypot(x.x - CHUTE.x, x.z - CHUTE.z) < 0.25), (x) => { const w = towards(x, CHUTE); return { x: w.x * hurry, z: w.z * hurry }; });
  return wait(press(s), FALL + 0.1);
}

describe('the claw', () => {
  it('goes where it is sent, stops at the walls, and swings on the way', () => {
    let s = startClaw(), most = 0;
    for (let t = 0; t < 3; t += dt) { s = step(s, { x: 1, z: 1 }, dt); most = Math.max(most, Math.hypot(s.sx, s.sz)); }
    expect(s.x).toBe(HALF_X); expect(s.z).toBe(HALF_Z); expect(most).toBeGreaterThan(0.2); expect(Math.abs(s.sx)).toBeLessThanOrEqual(SWING_MAX);
    s = until(s, (x) => Math.hypot(x.x + 1, x.z - 1) < 0.03 && Math.hypot(x.vx, x.vz) < 0.05, (x) => towards(x, { x: -1, z: 1 }), 5);
    expect(s.x).toBeCloseTo(-1, 1); expect(Math.hypot(wait(s, 4).sx, wait(s, 4).sz)).toBeLessThan(0.02);
  });
  it('ends the same way however fast the screen is drawn', () => {
    const go = (each: number) => { let s = startClaw(1); for (let i = 0; i < Math.round(1.5 / each); i++) s = step(s, { x: 0.7, z: -0.4 }, each); return s; };
    expect(go(1 / 30).x).toBeCloseTo(go(1 / 120).x, 1); expect(go(1 / 30).time).toBeCloseTo(go(1 / 120).time, 5);
  });
  it('takes no notice of a clock that is wrong', () => { const s = startClaw(); for (const bad of [0, -1, NaN, Infinity]) expect(step(s, STILL, bad)).toBe(s); });
});

describe('the carts', () => {
  it('keep to their track, do not meet on it, stay clear of the chute, and face the way they go', () => {
    for (const l of LEVELS) for (let t = 0; t < 30; t += 0.25) {
      const all = l.carts.map((_, i) => cartAt(l, i, t));
      for (const [i, a] of all.entries()) {
        expect(Math.abs(a.x)).toBeLessThan(HALF_X); expect(Math.abs(a.z)).toBeLessThan(HALF_Z); expect(Math.hypot(a.x - CHUTE.x, a.z - CHUTE.z)).toBeGreaterThan(CHUTE.half + 0.45);
        for (const b of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.7);
        const next = cartAt(l, i, t + 0.01); expect(Math.sin(a.turn) * (next.x - a.x) + Math.cos(a.turn) * (next.z - a.z)).toBeGreaterThan(0);
      }
    }
  });
  it('get quicker from level to level', () => { const v = LEVELS.map((l) => Math.abs(l.speed[0])); expect([...v].sort((a, b) => a - b)).toEqual(v); });
});

describe('catching and carrying', () => {
  it('has to meet a moving cart: dropping on where it is now misses, on where it will be does not', () => {
    const s = startClaw(4), i = 1;
    expect(catchIt(s, i).held).toBe(i);
    const late = until(press(over(s, place(s, i))), (x) => x.phase === 'up'); expect(late.event).toBe('miss');
  });
  it('gives the claw back after a miss, and costs one try', () => {
    let s = startClaw(); const tries = s.tries;
    s = until(press(over(s, { x: -2.6, z: -2.2 })), (x) => x.phase === 'aim');
    expect(s.event).toBe('miss'); expect(s.tries).toBe(tries - 1); expect(s.message).toMatch(/Try again/);
    expect(wait(s, 0.5, { x: 1, z: 0 }).x).toBeGreaterThan(s.x + 0.5); expect(press(s).phase).toBe('down');
  });
  it('only counts what is let go over the chute; anything else hops back on its cart', () => {
    const s = catchIt(startClaw(), 0); expect(s.phase).toBe('carry');
    const beside = press(over(s, { x: 0, z: 0 })); expect(beside.on[0]).toBeNull(); expect(beside.phase).toBe('aim');
    const back = wait(beside, FALL + 0.1); expect(back.on[0]).toBe('coin'); expect(back.coins).toBe(0);
    const won = wait(press(over(s, CHUTE)), FALL + 0.1); expect(won.phase).toBe('won'); expect(won.coins).toBe(1);
  });
  it('lets a heavy thing slip when it is swung about, and never a light one', () => {
    const shake = (s: ClawState) => { for (let k = 0; k < 8 && s.held !== null; k++) s = wait(s, 0.55, { x: k % 2 ? 1 : -1, z: 0 }); return s; };
    const last = { ...startClaw(4), on: startClaw(4).on.map((c, i) => (i === 0 ? 'coin' as const : c)) }, coin = shake(catchIt(last, 0)); expect(coin.held).toBeNull(); expect(coin.event).toBe('slip'); expect(coin.phase).toBe('aim');
    expect(shake(catchIt(startClaw(4), 0)).held).toBe(0); // a gumdrop
    const first = catchIt(startClaw(), 0), swung = (s: ClawState) => wait(s, 0.55, { x: 1, z: 0 }).slip; expect(swung(first)).toBeLessThan(swung(catchIt(last, 0))); // the first level forgives more
    expect(wait(catchIt(startClaw(), 0), 6).held).toBe(0); // held still, it stays
  });
  it('gives a try back for a candy nobody asked for', () => {
    const s = catchIt(startClaw(), 1), before = s.tries, n = wait(press(over(s, CHUTE)), FALL + 0.1);
    expect(n.event).toBe('spare'); expect(n.tries).toBe(before + 1); expect(n.phase).toBe('aim');
  });
});

describe('levels', () => {
  it('bring the coin out only when the candy is in', () => {
    let s = startClaw(1); expect(s.on).not.toContain('coin'); expect(missing(s)).toEqual(['gumdrop', 'gumdrop']); expect(list(missing(s))).toBe('2 gumdrops');
    s = wait(press(over(catchIt(s, 1), CHUTE)), FALL + 0.1); expect(s.message).toBe('Still to bring: one gumdrop'); expect(s.on).not.toContain('coin');
    s = wait(press(over(catchIt(s, 3), CHUTE)), FALL + 0.1); expect(s.event).toBe('coin'); expect(s.on[0]).toBe('coin');
  });
  it('have on their carts what they ask for', () => { for (const l of LEVELS) for (const c of new Set(l.needs)) expect(l.carts.filter((x) => x.candy === c).length, `${l.name}: ${c}`).toBeGreaterThanOrEqual(l.needs.filter((x) => x === c).length); });
  it('end when the tries are used up, and start again with the coins kept', () => {
    let s = startClaw(1, 1); for (let i = 0; i < 20 && s.phase !== 'out'; i++) s = until(press(over(s, { x: -2.6, z: -2.2 })), (x) => x.phase === 'aim' || x.phase === 'out');
    expect(s.phase).toBe('out'); expect(press(s)).toBe(s); s = onward(s); expect(s).toMatchObject({ level: 1, coins: 1, phase: 'aim', tries: LEVELS[1].tries });
  });
  it('can each be won by careful play, with tries to spare', () => {
    let s = startClaw();
    for (let level = 0; level < LEVELS.length; level++) {
      expect(s.level).toBe(level);
      for (let turn = 0; turn < 20 && s.phase === 'aim'; turn++) s = play(s, s.coinOut ? 'coin' : missing(s)[0], 0.12, 0.6);
      expect(s.phase, `level ${level + 1}: ${s.message}`).toBe('won'); expect(s.tries).toBeGreaterThan(1); s = onward(s);
    }
    expect(s.phase).toBe('final'); expect(s.coins).toBe(5); expect(onward(s)).toMatchObject({ level: 0, coins: 0, phase: 'aim' });
  });
});

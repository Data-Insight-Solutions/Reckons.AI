import { describe, expect, it } from 'vitest';
import { CROSSBAR, FLIGHT, GOAL_HALF_WIDTH, LEVELS, ORANGE, PERFECT, WATCH, YELLOW, aimAt, bandOf, cancel, charge, continueFinal, levelSpec, meter, next, path, release, startShootout, step, type ShootoutState } from '../shootout';

/** Aim, hold until the meter shows this power, and let go; then play until it is decided. */
function take(s: ShootoutState, x: number, y: number, power: number): ShootoutState {
  s = release(step(charge(aimAt(s, x, y)), power * levelSpec(s.level).rise));
  for (let i = 0; i < 600 && s.phase === 'flight'; i++) s = step(s, 1 / 60);
  return s;
}
/** The wind's push over a perfect shot, taken off the aim. */
const against = (level: number, x: number) => { const l = levelSpec(level), T = (FLIGHT * l.startZ) / 11; return x - (l.wind * T * T) / 2; };

describe('the meter', () => {
  const l = LEVELS[0];
  it('goes up while held, and down again when nobody lets go', () => { expect(meter(0, l)).toBe(0); expect(meter(l.rise / 2, l)).toBeCloseTo(0.5); expect(meter(l.rise, l)).toBeCloseTo(1); expect(meter(l.rise * 1.5, l)).toBeCloseTo(0.5); });
  it('is green in the middle, then yellow, orange and red on both sides', () => {
    for (const l of LEVELS) for (const side of [-1, 1]) {
      const at = (d: number) => bandOf(PERFECT + side * d, l);
      expect([at(0), at(l.green + 0.01), at(l.green + YELLOW + 0.01), at(l.green + YELLOW + ORANGE + 0.005)].map((k) => k.band)).toEqual(['green', 'yellow', 'orange', 'red']);
      expect(at(l.green + 0.01).over).toBe(side > 0);
    }
  });
  it('leaves room for red at the top on every level', () => { for (const l of LEVELS) expect(PERFECT + l.green + YELLOW + ORANGE).toBeLessThan(0.97); });
});

describe('a shot', () => {
  it('in the green goes exactly where it was aimed', () => {
    for (const [x, y] of [[3.1, 0.4], [-3.1, 1.9], [2.6, 2]]) { const s = take(startShootout(), x, y, PERFECT); expect(Math.abs(s.ball.x - x)).toBeLessThan(0.1); expect(Math.abs(s.ball.y - y)).toBeLessThan(0.1); expect(s.lastResult).toBe('goal'); }
  });
  it('with orange or red power never scores: under is short, over is over the bar, wherever it is aimed', () => {
    for (let level = 0; level < LEVELS.length; level++) for (const x of [-3.2, 0, 3]) for (const y of [0.2, 1.2, 2.2]) for (let p = 0.02; p <= 1; p += 0.02) {
      const k = bandOf(p, levelSpec(level)); if (k.band === 'green' || k.band === 'yellow') continue;
      expect(take(startShootout(level), against(level, x), y, p).lastResult, `${level} ${x} ${y} ${p}`).toBe(k.over ? 'over' : 'short');
    }
  });
  it('in the yellow is a little high or a little low and slow', () => {
    const over = take(startShootout(), 3.1, 1, PERFECT + 0.1), under = take(startShootout(), 3.1, 1, PERFECT - 0.1);
    expect(over.ball.y).toBeGreaterThan(1.1); expect(over.lastResult).toBe('goal'); expect(under.ball.y).toBeLessThan(0.95); expect(under.t).toBeGreaterThan(over.t);
    expect(take(startShootout(), 3.1, 2.25, PERFECT + 0.12).lastResult).toBe('over');
  });
  it('at the keeper is saved, and beside the goal is wide', () => { expect(take(startShootout(), 0, 1.2, PERFECT).lastResult).toBe('saved'); expect(take(startShootout(), 4.3, 1, PERFECT).lastResult).toBe('wide'); });
  it('on the frame comes back', () => { const s = take(startShootout(), GOAL_HALF_WIDTH, 1, PERFECT); expect(s.lastResult).toBe('post'); expect(s.ball.vz).toBeGreaterThan(0); expect(take(startShootout(), 2.8, CROSSBAR, PERFECT).lastResult).toBe('post'); });
  it('is moved by the wind, which a player can allow for', () => { const l = 4, straight = take(startShootout(l), 3.3, 0.5, PERFECT), allowed = take(startShootout(l), against(l, 3.3), 0.5, PERFECT); expect(straight.ball.x).toBeLessThan(3.05); expect(allowed.ball.x).toBeCloseTo(3.3, 1); });
  it('ends in the same place at 20 or 144 pictures a second', () => {
    const run = (fps: number) => { let s = release(step(charge(aimAt(startShootout(2), 2, 1)), PERFECT)); for (let i = 0; i < fps; i++) s = step(s, 1 / fps); return s; }; // one second
    expect(run(20).lastResult).toBe(run(144).lastResult); expect(run(20).ball.x).toBeCloseTo(run(144).ball.x, 1);
  });
});

describe('the keeper', () => {
  const share = (level: number) => { let n = 0, all = 0; for (let x = -3.4; x <= 3.41; x += 0.4) for (let y = 0.2; y <= 2.2; y += 0.4) { all++; if (take(startShootout(level), against(level, x), y, PERFECT).lastResult === 'goal') n++; } return n / all; };
  it('stops more on each level, and every level can be won with perfect shots into the corners', () => {
    const s = LEVELS.map((_, i) => share(i)); for (let i = 1; i < s.length; i++) expect(s[i], s.join(' ')).toBeLessThan(s[i - 1]);
    expect(s[0]).toBeGreaterThan(0.4); expect(s[4]).toBeGreaterThan(0.05); expect(s[4]).toBeLessThan(0.3);
    for (let l = 0; l < LEVELS.length; l++) for (const x of [-3.35, 3.35]) for (const y of [0.25, 2.1]) expect(take(startShootout(l), against(l, x), y, PERFECT).lastResult, `${l} ${x} ${y}`).toBe('goal');
  });
  it('stands until it reacts, and goes the right way', () => { let s = release(step(charge(aimAt(startShootout(), -3, 1)), PERFECT * LEVELS[0].rise)); s = step(s, 0.25); expect(s.keeper).toMatchObject({ x: 0, dive: -1 }); s = step(s, 0.15); expect(s.keeper.x).toBeLessThan(-0.3); });
});

describe('the round', () => {
  it('takes one goal on level 1, two on level 2, and so on', () => expect(LEVELS.map((l) => l.target)).toEqual([1, 2, 3, 4, 5]));
  it('cannot be aimed or kicked out of turn', () => { const s = release(step(charge(startShootout()), 0.9)); expect(aimAt(s, 3, 1)).toBe(s); expect(charge(s)).toBe(s); expect(release(startShootout()).phase).toBe('aim'); expect(cancel(charge(startShootout())).phase).toBe('aim'); expect(step(s, NaN)).toBe(s); });
  it('goes on by itself after a shot, and ends as soon as the level is won or cannot be', () => {
    const play = (level: number, powers: number[]) => { let s = startShootout(level); for (const p of powers) { expect(s.phase).toBe('aim'); s = take(s, against(level, 3.35), 2.1, p); expect(s.phase).toBe('after'); s = step(s, WATCH + 0.1); } return s; };
    expect(play(0, [0.2, PERFECT])).toMatchObject({ phase: 'final', goals: 1, results: ['short', 'goal'], message: 'Level 1 cleared!' });
    expect(play(1, [PERFECT])).toMatchObject({ phase: 'aim', goals: 1 }); expect(play(1, [PERFECT, PERFECT])).toMatchObject({ phase: 'final', goals: 2 });
    expect(play(1, [0.2, 0.2, 0.2])).toMatchObject({ phase: 'aim' }); expect(play(1, [0.2, 0.2, 0.2, 0.2])).toMatchObject({ phase: 'final', goals: 0, message: '0 of 2 goals. Try again!' });
    expect(next(startShootout()).phase).toBe('aim');
  });
  it('a cleared level leads to the next, a lost one starts again, and the last makes a champion', () => {
    const end = (level: number, goals: number): ShootoutState => ({ ...startShootout(level), phase: 'final', goals, shot: levelSpec(level).shots });
    expect(continueFinal(end(0, 1))).toMatchObject({ level: 1, phase: 'aim', goals: 0 }); expect(continueFinal(end(1, 1))).toMatchObject({ level: 1, phase: 'aim', goals: 0 });
    const won = continueFinal(end(4, 5)); expect(won).toMatchObject({ champion: true, phase: 'final' }); expect(continueFinal(won)).toMatchObject({ level: 0, champion: false, phase: 'aim' });
  });
  it('a goal stays in the net', () => { let s = take(startShootout(), 3.1, 1, PERFECT); s = step(s, 1.5); expect(s.ball.z).toBeLessThan(0); expect(s.ball.z).toBeGreaterThanOrEqual(-2); });
  it('the drawn way ends at the aim', () => { const p = path(aimAt(startShootout(), 2, 1.5)); expect(p[0].z).toBe(11); expect(p.at(-1)!.x).toBeCloseTo(2); expect(p.at(-1)!.y).toBeCloseTo(1.5); });
});

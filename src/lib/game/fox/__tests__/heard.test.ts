import { readFileSync, statSync } from 'node:fs';
import { CREDITS, RECORDED, fileOf } from '../recorded';
import { describe, expect, it } from 'vitest';
import { around, heard } from '../heard';
import { BURIED, ECHO, LONE_TREE, PAGES, SHADOW_TIP, STONES, STONE_ORDER } from '../island';
import { SCENES } from '../world';
import { call, dig, sniff, startGame, stepBird, stepSide, switchView, type FoxGame } from '../game';
import { RATE, SOUNDS, make } from '../voices';

const STILL = { move: 0 as const, jump: false }, NO = { x: 0, z: 0, sit: false };
const at = (clearing: 'den' | 'stream' | 'cave', x: number): FoxGame => { const g = startGame(); return { ...g, side: { ...g.side, phase: 'play', clearing, x } }; };
const bird = (p: { x: number; z: number }, more = {}): FoxGame => { const g = switchView(at('den', 6)); return { ...g, island: { ...g.island, at: { ...p }, ...more } }; };
/** Every sound of some seconds, in order. */
function listen(g: FoxGame, seconds: number, step: (g: FoxGame) => FoxGame) { const all: string[] = []; for (let i = 0; i < seconds * 60; i++) { const n = step(g); all.push(...heard(g, n).map((h) => h.sound)); g = n; } return { g, all }; }
const names = (a: FoxGame, b: FoxGame) => heard(a, b).map((h) => h.sound);

describe('what is heard', () => {
  it('the opening: wings, the scream, the leap and the sea, once each, and no tune over it', () => {
    expect(around(startGame()).tune).toBeNull();
    expect(listen(startGame(), 6, (g) => stepSide(g, 1 / 60, STILL)).all).toEqual(['wings', 'scream', 'jump', 'splash']);
  });
  it('walking, jumping and landing in the side view; nothing while it stands', () => {
    expect(listen(at('den', 8), 1, (g) => stepSide(g, 1 / 60, STILL)).all).toEqual([]);
    const walk = listen(at('den', 7), 1, (g) => stepSide(g, 1 / 60, { move: 1, jump: false })).all;
    expect(new Set(walk)).toEqual(new Set(['step'])); expect(walk.length).toBeGreaterThan(2); expect(walk.length).toBeLessThan(7);
    let first = true;
    expect(listen(at('den', 8), 1.4, (g) => { const n = stepSide(g, 1 / 60, { move: 0, jump: first }); first = false; return n; }).all).toEqual(['jump', 'land']);
  });
  it('water, and the stones of the stream', () => {
    const wet = at('stream', 9.5); expect(listen({ ...wet, side: { ...wet.side, y: 0.6, onGround: false, vy: -1 } }, 0.5, (g) => stepSide(g, 1 / 60, STILL)).all).toContain('splash');
    expect(listen(at('stream', 2.2), 0.3, (g) => stepSide(g, 1 / 60, { move: 1, jump: false })).all).toContain('stone');
  });
  it('the nose, the paws, a page, a find, and a voice with its answer', () => {
    const g = bird({ x: 3, z: 9 });
    expect(names(g, sniff(g))).toEqual(['sniff']);
    const over = bird(BURIED.ribbon); expect(names(over, dig(over))).toEqual(['dig', 'found']);
    const near = bird(PAGES.shadow); expect(names(near, stepBird(near, 1 / 60, NO))).toContain('page');
    const far = bird(ECHO); expect(names(far, call(far))).toEqual(['yip', 'yip']);
  });
  it('each riddle of the island, and a lamp for each', () => {
    const sit = bird(SHADOW_TIP, { sitting: 1.59 }); expect(names(sit, stepBird(sit, 0.05, { ...NO, sit: true }))).toContain('rumble');
    const last = bird(STONES[STONE_ORDER[3]], { stones: 3 }), next = heard(last, stepBird(last, 1 / 60, NO));
    expect(next.map((h) => h.sound)).toEqual(['stone', 'lamp']); expect(next[0].pitch).toBe(1.5);
    const wrong = bird(STONES[STONE_ORDER[3]], { stones: 1 }); expect(names(wrong, stepBird(wrong, 1 / 60, NO))).toContain('cold');
    const tree = bird({ x: LONE_TREE.x, z: LONE_TREE.z + 1.9 }, { round: Math.PI * 2 - 0.135 }); expect(names(tree, stepBird(tree, 1 / 60, { x: -1, z: 0, sit: false })).concat(names(tree, stepBird(tree, 1 / 60, { x: 1, z: 0, sit: false })))).toContain('bloom');
  });
  it('the end: it wakes in silence, screams, and is answered; then the egg and the morning', () => {
    const near = at('cave', 12); expect(around(near)).toEqual({ tune: 'cave', breath: 0.8 });
    let g: FoxGame = { ...near, side: { ...near.side, x: 7, y: 2, onGround: true } };
    let r = listen(g, 5, (x) => stepSide(x, 1 / 60, STILL)); g = r.g;
    expect(r.all).toEqual(['wings', 'scream']); expect(around(g).tune).toBeNull();
    for (const voices of [2, 3, 5]) { const n = call(g); expect(names(g, n)).toEqual(Array(voices).fill('yip')); expect(names(n, call(n))).toEqual([]); g = listen(n, 2, (x) => stepSide(x, 1 / 60, STILL)).g; }
    expect(around(g).tune).toBe('together');
    r = listen(g, 14, (x) => stepSide(x, 1 / 60, STILL));
    expect(r.all).toEqual(['fold', 'morning', 'crack', 'peep', 'peep']); expect(around(r.g).tune).toBe('home');
  });
  it('is silent when the view changes', () => { const g = at('den', 8); expect(heard(g, switchView(g))).toEqual([]); expect(SCENES.den.width).toBeGreaterThan(8); });
});

describe('the sounds themselves', () => {
  it.each(SOUNDS)('%s: can be heard, is never too loud, and starts and ends at nothing', (id) => {
    const x = make(id); let top = 0, sum = 0; for (const v of x) { top = Math.max(top, Math.abs(v)); sum += v * v; }
    expect(top).toBeGreaterThan(0.1); expect(top).toBeLessThanOrEqual(0.75); expect(Math.sqrt(sum / x.length)).toBeGreaterThan(0.008);
    expect(Math.abs(x[0])).toBeLessThan(0.02); expect(Math.abs(x[x.length - 1])).toBeLessThan(0.02);
    expect(x.length / RATE).toBeLessThan(6.5);
  });
  it('is the same every time', () => expect(make('yip')).toEqual(make('yip')));
});

describe('the recordings', () => {
  it('each file is there, and the credits name it with an author and a CC0 license', () => {
    const credits = readFileSync(`static${CREDITS}`, 'utf8');
    for (const name of Object.values(RECORDED).flat()) {
      expect(statSync(`static${fileOf(name)}`).size).toBeGreaterThan(1000);
      expect(credits).toMatch(new RegExp(`${name}\\.mp3 — .*\\n  ".+" by .+, https://freesound\\.org/s/\\d+/\\n  https?://creativecommons\\.org/publicdomain/zero/1\\.0/`));
    }
  });
});

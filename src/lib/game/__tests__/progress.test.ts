import { describe, expect, it } from 'vitest';
import type { Statement } from '$lib/rdf/types';
import { GAME, progressIn } from '../maker/games';
import { NONE, fit, keepHere, readHere, soFar, won } from '../progress';
import { pack, unpack } from '../fox/saved';
import { startGame, type FoxGame } from '../fox/game';

describe('how far a player has come', () => {
  it('goes up a level at a time, and starts over after the last without losing the best', () => {
    let p = won(NONE, 0, 3); expect(p).toEqual({ level: 1, best: 1 }); p = won(p, 1, 3); p = won(p, 2, 3); expect(p).toEqual({ level: 0, best: 3 });
    expect(won(p, 0, 3)).toEqual({ level: 1, best: 3 });
  });
  it('takes nothing it cannot trust, and fits a game that now has fewer levels', () => {
    for (const bad of [null, undefined, {}, { level: 'x', best: -1 }, { level: 1.5, best: NaN }, { level: [2] }]) expect(fit(bad, 5)).toEqual(NONE);
    expect(fit({ level: 4, best: 5 }, 3)).toEqual({ level: 0, best: 3 }); expect(fit({ level: 2, best: 2 }, 3)).toEqual({ level: 2, best: 2 });
  });
  it('is told in a few words', () => { expect(soFar(NONE)).toBe(''); expect(soFar({ level: 2, best: 2 })).toBe('Level 3 is next'); expect(soFar({ level: 0, best: 5 })).toBe('Most levels won: 5'); });
  it('survives a browser with something else under its name', () => { localStorage.setItem('reckons:game-progress:claw', '{oops'); expect(readHere('claw')).toBeNull(); expect(keepHere('claw', { level: 1, best: 1 })).toBe(true); expect(readHere('claw')).toEqual({ level: 1, best: 1 }); keepHere('claw', null); expect(readHere('claw')).toBeNull(); });
});

describe('a made game', () => {
  const row = (p: string, o: string, status: Statement['status'], updatedAt: number) => ({ s: { kind: 'iri', value: GAME }, p: { kind: 'iri', value: `urn:kbase:predicate/${p}` }, o: { kind: 'literal', value: o }, status, updatedAt }) as Statement;
  it('reads the newest accepted statements, with levels counted from 1', () => {
    expect(progressIn([row('game-next-level', '2', 'refined', 1), row('game-next-level', '4', 'confirmed', 3), row('game-next-level', '9', 'pending', 5), row('game-levels-won', '3', 'refined', 1), row('game-levels-won', '8', 'superseded', 9)])).toEqual({ level: 3, best: 3 });
    expect(progressIn([])).toEqual(NONE); expect(progressIn([row('game-next-level', 'soon', 'refined', 1)])).toEqual(NONE);
  });
});

describe('the fox', () => {
  const walking = (): FoxGame => { const g = startGame(); return { ...g, view: 'bird', side: { ...g.side, phase: 'play', clearing: 'den' }, island: { ...g.island, bridge: true, stones: 2, holes: [{ x: 1, z: 2 }] }, visited: ['den'] }; };
  it('comes back exactly as it was', () => { const g = walking(); expect(unpack(JSON.parse(JSON.stringify(pack(g))))).toEqual(JSON.parse(JSON.stringify(g))); });
  it('is not kept before the walk, in the last scene, or after the end', () => { const g = walking(); expect(pack(startGame())).toBeNull(); expect(pack({ ...g, side: { ...g.side, ended: true } })).toBeNull(); });
  it('begins anew when what was kept is damaged or older', () => {
    const p = JSON.parse(JSON.stringify(pack(walking()))), bad = (f: (q: typeof p) => void) => { const q = structuredClone(p); f(q); return unpack(q); };
    expect(bad((q) => { q.form = 0; })).toBeNull(); expect(bad((q) => { delete q.game.island.stones; })).toBeNull(); expect(bad((q) => { q.game.side.clearing = 'toString'; })).toBeNull();
    expect(bad((q) => { q.game.side.x = null; })).toBeNull(); expect(bad((q) => { q.game.island.pages = ['nowhere']; })).toBeNull(); expect(unpack('x')).toBeNull(); expect(unpack(null)).toBeNull();
  });
});

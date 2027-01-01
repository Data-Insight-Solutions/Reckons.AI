import { describe, expect, it } from 'vitest';
import { BURIED, PLACES } from '../island';
import { SCENES, allClues } from '../world';
import { toIsland } from '../walk';
import { call, dig, placeAt, sniff, startGame, stepSide, switchView, travel, type FoxGame } from '../game';

const IDLE = { move: 0 as const, jump: false };
const play = (): FoxGame => { const g = startGame(); return { ...g, side: { ...g.side, phase: 'play', clearing: 'den', x: SCENES.den.entryX } }; };
const at = (g: FoxGame, id: keyof typeof PLACES): FoxGame => ({ ...g, view: 'bird', island: { ...g.island, at: { ...PLACES[id] } } });
const lit = (g: FoxGame): FoxGame => ({ ...g, island: { ...g.island, stonesDone: true, roundDone: true, callDone: true } });

describe('one game, two views', () => {
  it('comes out on the island where the place is, and goes back into the place it stands at', () => {
    const out = switchView(play());
    expect(out.view).toBe('bird');
    expect(out.island.at).toEqual(toIsland('den', SCENES.den.entryX));
    const inside = switchView(at(out, 'hollow'));
    expect([inside.view, inside.side.clearing, inside.visited]).toEqual(['side', 'hollow', ['den', 'hollow']]);
    const again = switchView(inside).island.at;
    expect(Math.hypot(again.x - PLACES.hollow.x, again.z - PLACES.hollow.z)).toBeLessThan(0.4);
  });
  it('is at one spot of one map: walking in the side view moves the fox on the island', () => {
    let g = switchView(at(play(), 'glade')); const from = switchView(g).island.at;
    for (let i = 0; i < 60; i++) g = stepSide(g, 1 / 60, { move: 1, jump: false });
    const to = switchView(g).island.at;
    expect(to.x - from.x).toBeCloseTo(5.5 / 3.6, 0);
    expect(switchView(switchView(g)).side.x).toBeCloseTo(g.side.x, 0);
  });
  it('walks off an end of the side view onto the island', () => {
    let g: FoxGame = { ...play(), side: { ...play().side, x: 32.5 } };
    for (let i = 0; i < 60 && g.view === 'side'; i++) g = stepSide(g, 1 / 60, { move: 1, jump: false });
    expect([g.view, g.side.out, placeAt(g.island.at)]).toEqual(['bird', false, 'den']);
    expect(g.island.at.z).toBeLessThan(9); // by the water, where the stones come up
  });
  it('stays outside where there is nothing to go into, and through the opening scene', () => {
    const g = switchView(play()), away = { ...g, island: { ...g.island, at: { x: -1, z: 13.2 } } };
    expect(placeAt(away.island.at)).toBeNull();
    expect(switchView(away).view).toBe('bird');
    const intro = startGame();
    expect(switchView(intro)).toBe(intro);
  });
  it('opens the mountain with three lamps, from either side', () => {
    expect(switchView(at(play(), 'cave')).view).toBe('bird');
    expect(switchView(lit(at(play(), 'cave'))).side.clearing).toBe('cave');
    const thicket = { ...play(), side: { ...play().side, clearing: 'thicket' as const, x: 0.5, onGround: true } };
    const shut = stepSide(thicket, 1 / 60, IDLE);
    expect([shut.side.clearing, shut.message.includes('three lamps')]).toEqual(['thicket', true]);
    expect(stepSide(lit(thicket), 1 / 60, IDLE).side.clearing).toBe('cave');
  });
  it('ends in the cave: the nest wakes, three calls bring the family, and it is morning', () => {
    let g = switchView(lit(at(play(), 'cave')));
    const go = (seconds: number, move: -1 | 0 | 1 = 0, jump = false) => { for (let i = 0; i < seconds * 60; i++) g = stepSide(g, 1 / 60, { move, jump }); };
    g = call(g); // nobody to call to yet
    expect(g.side.finale).toBeNull();
    go(1.9, -1);
    expect(g.message).toMatch(/breathes in the dark/);
    for (let i = 0; i < 8 && !g.side.finale; i++) go(0.5, g.side.x > 9 ? -1 : 0, true);
    for (let i = 0; i < 8 && !g.side.finale; i++) go(0.4, -1, true);
    expect(g.side.finale).not.toBeNull();
    expect(g.side.found).toContain('nest');
    expect(call(g)).toBe(g); // it can only stare
    expect(switchView(g)).toBe(g);
    const x = g.side.x; go(5, 1, true);
    expect(Math.abs(g.side.x - x)).toBeLessThan(4);
    for (const told of [/brother/, /sister/, /mother/]) { g = call(g); expect(g.message).toMatch(told); expect(call(g)).toBe(g); go(2); }
    expect(g.side.ended).toBe(false);
    go(12);
    expect([g.side.ended, g.message]).toEqual([true, 'Morning comes in through the roof. All of you, together.']);
  });
  it('smells of the place it is in, says which way when something is there, and of flowers once they are open', () => {
    const inside = (clearing: 'den' | 'glade' | 'hollow' | 'cave', x: number): FoxGame => ({ ...play(), side: { ...play().side, clearing, x } });
    const empty = (['den', 'hollow'] as const).map((c) => sniff(inside(c, 3)).message);
    expect(new Set(empty).size).toBe(2);
    expect(sniff(inside('cave', 20)).message).toBe('Damp stone and old smoke. And faintly, leather wings: high up, to the west.');
    expect(sniff(inside('glade', 2)).message).toMatch(/^Warm grass/);
    expect(sniff(lit(inside('glade', 2))).message).toMatch(/^Flowers, three rings deep\. And faintly, something that flies/);
    const done = allClues().map((c) => c.id), all = { ...play(), side: { ...play().side, clearing: 'glade' as const, found: done } };
    expect(sniff(lit(all)).message).toMatch(/^Flowers.*every other smell/);
    expect(sniff(at(lit(play()), 'glade')).message).toMatch(/Flowers/);
    expect(sniff(at(play(), 'glade')).message).not.toMatch(/Flowers/);
  });
  it('goes at once only to places it has been in', () => {
    const g = switchView(play());
    expect(travel(g, 'stream')).toBe(g);
    expect(travel({ ...g, visited: ['den', 'stream'] }, 'stream').island.at).toEqual(PLACES.stream);
  });
});

describe('the nose works in both views', () => {
  const nothingOut = (g: FoxGame): FoxGame => ({ ...g, island: { ...g.island, pages: ['shadow', 'stones', 'round', 'call'], dug: ['call', 'ribbon', 'ball'], noticed: ['scratches', 'tuft', 'print', 'petals', 'shore', 'feather', 'claw', 'bones'] } });
  it('smells from outside what a place still hides, and not once it is found', () => {
    const g0 = nothingOut(at(play(), 'thicket')), g = { ...g0, island: { ...g0.island, at: toIsland('thicket', 26) } };
    expect(sniff(g).message).toBe('Wool. Your sister. From in there.');
    expect(sniff({ ...g, side: { ...g.side, found: ['scarf'] } }).message).not.toContain('Wool');
  });
  it('finds a clue in the side view on its spot', () => {
    const g = { ...play(), side: { ...play().side, clearing: 'glade' as const, x: 22.5, y: 3.4 } };
    expect(sniff(g).side.found).toEqual(['feather']);
  });
  it('digs and calls on the island, and leaves the side view alone', () => {
    const g = play();
    expect(dig(g)).toBe(g);
    expect(call(g)).toBe(g);
    expect(dig({ ...g, view: 'bird', island: { ...g.island, at: BURIED.ribbon } }).island.dug).toEqual(['ribbon']);
  });
});

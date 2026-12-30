import { describe, expect, it } from 'vitest';
import { BURIED, PLACES } from '../island';
import { SCENES, allClues } from '../world';
import { call, dig, placeAt, sniff, startGame, stepSide, switchView, travel, type FoxGame } from '../game';

const IDLE = { move: 0 as const, jump: false };
const play = (): FoxGame => { const g = startGame(); return { ...g, side: { ...g.side, phase: 'play', clearing: 'den', x: SCENES.den.entryX } }; };
const at = (g: FoxGame, id: keyof typeof PLACES): FoxGame => ({ ...g, view: 'bird', island: { ...g.island, at: { ...PLACES[id] } } });
const lit = (g: FoxGame): FoxGame => ({ ...g, island: { ...g.island, stonesDone: true, roundDone: true, callDone: true } });

describe('one game, two views', () => {
  it('comes out on the island where the place is, and goes back into the place it stands at', () => {
    const out = switchView(play());
    expect(out.view).toBe('bird');
    expect(out.island.at).toEqual(PLACES.den);
    const inside = switchView(at(out, 'hollow'));
    expect([inside.view, inside.side.clearing, inside.visited]).toEqual(['side', 'hollow', ['den', 'hollow']]);
    expect(switchView(inside).island.at).toEqual(PLACES.hollow);
  });
  it('stays outside where there is nothing to go into, and through the opening scene', () => {
    const g = switchView(play()), away = { ...g, island: { ...g.island, at: { x: 1, z: 9 } } };
    expect(placeAt(away.island.at)).toBeNull();
    expect(switchView(away).view).toBe('bird');
    const intro = startGame();
    expect(switchView(intro)).toBe(intro);
  });
  it('opens the mountain with three lamps, from either side', () => {
    expect(switchView(at(play(), 'cave')).view).toBe('bird');
    expect(switchView(lit(at(play(), 'cave'))).side.clearing).toBe('cave');
    const thicket = { ...play(), side: { ...play().side, clearing: 'thicket' as const, x: 37.9, onGround: true } };
    const shut = stepSide(thicket, 1 / 60, IDLE);
    expect([shut.side.clearing, shut.message.includes('three lamps')]).toEqual(['thicket', true]);
    expect(stepSide(lit(thicket), 1 / 60, IDLE).side.clearing).toBe('cave');
  });
  it('ends at home only when everything is found', () => {
    const home = (found: string[]) => { const g = at(play(), 'den'); return stepSide(switchView({ ...g, side: { ...g.side, clearing: 'glade', hasLeftHome: true, found } }), 1 / 60, IDLE).side; };
    expect(home([]).ended).toBe(false);
    expect(home(allClues().map((c) => c.id)).ending).toBe('home');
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
    const g = nothingOut(at(play(), 'thicket'));
    expect(sniff(g).message).toBe('Wool. Your sister. From in there.');
    expect(sniff({ ...g, side: { ...g.side, found: ['scarf'] } }).message).not.toContain('Wool');
  });
  it('finds a clue in the side view on its spot', () => {
    const g = { ...play(), side: { ...play().side, clearing: 'glade' as const, x: 17.5, y: 3.4 } };
    expect(sniff(g).side.found).toEqual(['feather']);
  });
  it('digs and calls on the island, and leaves the side view alone', () => {
    const g = play();
    expect(dig(g)).toBe(g);
    expect(call(g)).toBe(g);
    expect(dig({ ...g, view: 'bird', island: { ...g.island, at: BURIED.ribbon } }).island.dug).toEqual(['ribbon']);
  });
});

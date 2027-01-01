import { describe, expect, it } from 'vitest';
import workshop from '../../../../../static/starter-spell-workshop.ttl?raw';
import { SCENES } from '../scenes';
import { readEnvironment, turtleFacts } from '../registry';

/** MATT, 2026-12-30: "lets get a bit better interior architecture and not random stuff on the ground, more logical placements on furniture." */
// From the middle of each thing to its foot, measured from the models at their size in the game.
const FOOT: Record<string, number> = { potion: 0.24, book: 0.3, lantern: 0.26, chest: 0.27, barrel: 0.38, plant: 0.38, rock: 0.17, flowers: 0.26 };
// Tops one can put things on: the desk, the sideboard, the workbench, the potting bench and the broken column (spell-rooms.ts).
const TOPS = { room: { potion: 0.9, book: 0.9, lantern: 1.03 }, workshop: { potion: 1.03, book: 1.03, lantern: 1.03 }, grove: { potion: 0.98, book: 0.98, lantern: 1.15 } } as const;

describe('the rooms are furnished', () => {
  for (const name of ['room', 'workshop', 'grove'] as const) it(`nothing hovers in the ${name}`, () => {
    for (const o of SCENES[name].environment.filter((o) => o.kind !== 'door')) { const top = (TOPS[name] as Record<string, number>)[o.kind] ?? 0; expect(Math.abs(o.position[1] - FOOT[o.kind] * o.scale - top), `${o.id} stands on ${top}`).toBeLessThan(0.05); }
  });
  it('a room saved before follows its furniture, and one that was rearranged stays as it is', () => {
    const at = (place: string) => readEnvironment(turtleFacts(workshop).map((f) => (f.predicate.endsWith('/position') && f.subject.endsWith('workshop-potion') ? { ...f, object: place } : f))).find((o) => o.id === 'workshop-potion')!.position;
    expect(at('-2.65 2.95 -2.7')).toEqual([-2.5, 1.27, -3.8]); expect(at('1 2 -1')).toEqual([1, 2, -1]);
  });
});

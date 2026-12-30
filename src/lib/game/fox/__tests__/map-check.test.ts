import { describe, expect, it } from 'vitest';
import { mapChecks } from '../map-check';
import { PITS, WALKS, WALK_IDS, toIsland, toSide, walkAt } from '../walk';
import { SCENES } from '../world';

describe('one map for both views', () => {
  it.each(mapChecks().map((c) => [c.what, c] as const))('%s', (_what, c) => expect(c.ok, c.reads).toBe(true));
  it('says no when the views part', () => {
    const exits = SCENES.stream.exits, water = SCENES.stream.water;
    try {
      // The map as it was before 2026-12-29: the way east led west, and the creek was not where the water was.
      SCENES.stream.exits = [{ x: 31, to: 'hollow', appear: 1 }]; SCENES.stream.water = [{ x: 2, w: 3 }];
      const wrong = mapChecks().filter((c) => !c.ok).map((c) => c.what);
      expect(wrong).toEqual(['the stream: the water at 2 is on the island', 'the stream: no water of the island is left out', 'the stream: its east way to the hollow does not jump']);
    } finally { SCENES.stream.exits = exits; SCENES.stream.water = water; }
  });
  it('finds its way back from any spot beside a walk, and past its ends', () => {
    for (const id of WALK_IDS) for (const x of [-9, 0, 7.3, SCENES[id].width, SCENES[id].width + 12]) for (const z of [-20, 0, 3]) {
      const p = toSide(id, toIsland(id, x, z)); expect(p.x).toBeCloseTo(x, 5); expect(p.z).toBeCloseTo(z, 5);
    }
  });
  it('knows which walk a spot is on', () => {
    expect(walkAt(WALKS.den[1])?.id).toBe('den');
    expect(walkAt({ x: 12, z: 3 })).toBeNull();
    expect(PITS).toHaveLength(2);
  });
});

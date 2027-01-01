/**
 * One map for both views of the fox game. MATT, 2026-12-29: "We may need to update both the side view, and
 * the bird view, for internal game map consistency."
 *
 * Every place of the side view is a walk along a real line on the island. Both views look north, so right
 * is east in both. A step in the side view is always the same distance on the island (SCALE), and what
 * stands beside the line on the island stands behind it in the side view, because both are read from here.
 * The cave is under the mountain, where the island has nothing to compare it with.
 */
import { SCENES, type ClearingId } from './world';

export interface Spot { x: number; z: number }
export type WalkId = 'den' | 'hollow' | 'stream' | 'glade' | 'thicket';
/** From west to east, in the island's own numbers. */
export const WALKS: Record<WalkId, readonly Spot[]> = {
  den: [{ x: -7.2, z: 11.1 }, { x: -5.4, z: 11 }, { x: -1.5, z: 11.2 }, { x: 1.6, z: 8.2 }],
  hollow: [{ x: -12.4, z: -3.6 }, { x: -10.6, z: -3.4 }, { x: -8, z: -3.7 }, { x: -5, z: -3.3 }],
  stream: [{ x: -5, z: -3.3 }, { x: -2.2, z: -2.9 }, { x: 0.7, z: -2.5 }, { x: 3.6, z: -1.9 }],
  glade: [{ x: 3.6, z: -1.9 }, { x: 6.4, z: -1.2 }, { x: 9.6, z: -3.2 }, { x: 12.3, z: -3.1 }],
  thicket: [{ x: 1.7, z: -7.3 }, { x: 4.2, z: -8.2 }, { x: 7.4, z: -9.4 }, { x: 12.4, z: -9 }],
};
export const WALK_IDS = Object.keys(WALKS) as WalkId[];
export const isWalk = (id: ClearingId): id is WalkId => id in WALKS;
/** Steps of the side view to one of the island. No walk is off by more than a tenth (map-check.ts). */
export const SCALE = 3.6;

const parts = (id: WalkId) => WALKS[id].slice(1).map((b, i) => ({ a: WALKS[id][i], b, long: Math.hypot(b.x - WALKS[id][i].x, b.z - WALKS[id][i].z) }));
export const walkLength = (id: WalkId) => parts(id).reduce((sum, p) => sum + p.long, 0);

/** Where on the island a spot of the side view is: `x` along the walk, `z` towards the viewer. Past an end it goes straight on. */
export function toIsland(id: WalkId, x: number, z = 0): Spot {
  const all = parts(id), per = walkLength(id) / SCENES[id].width, line = WALKS[id], last = line[line.length - 1];
  if (x < 0) return { x: line[0].x + x * per, z: line[0].z + z * per };
  let left = x * per;
  for (const { a, b, long } of all) { if (left <= long) return { x: a.x + ((b.x - a.x) * left) / long, z: a.z + ((b.z - a.z) * left) / long + z * per }; left -= long; }
  return { x: last.x + left, z: last.z + z * per };
}
/** The other way: where in the side view a spot of the island is. Every walk goes east, so there is one answer. */
export function toSide(id: WalkId, p: Spot): { x: number; z: number } {
  const per = walkLength(id) / SCENES[id].width, line = WALKS[id], last = line[line.length - 1];
  if (p.x <= line[0].x) return { x: (p.x - line[0].x) / per, z: (p.z - line[0].z) / per };
  let done = 0;
  for (const { a, b, long } of parts(id)) {
    if (p.x <= b.x) { const k = (p.x - a.x) / (b.x - a.x); return { x: (done + long * k) / per, z: (p.z - a.z - (b.z - a.z) * k) / per }; }
    done += long;
  }
  return { x: (done + p.x - last.x) / per, z: (p.z - last.z) / per };
}
/** The walk that passes a spot, and how far along it is; none when all are further than `reach`. */
export function walkAt(p: Spot, reach = 1): { id: WalkId; x: number } | null {
  let best: { id: WalkId; x: number; far: number } | null = null;
  for (const id of WALK_IDS) for (let x = 0; x <= SCENES[id].width; x += 0.5) {
    const q = toIsland(id, x), far = Math.hypot(q.x - p.x, q.z - p.z);
    if (far <= reach && (!best || far < best.far)) best = { id, x, far };
  }
  return best && { id: best.id, x: best.x };
}

/** Where the ground is missing in the side view, and no water is: a hole in the island too. */
export const PITS: Spot[] = WALK_IDS.flatMap((id) => {
  const s = SCENES[id], ends = s.ground.map((g) => g.x + g.w);
  return s.ground.slice(1).map((g, i) => ({ mid: (ends[i] + g.x) / 2 })).filter(({ mid }) => !s.water.some((w) => mid > w.x && mid < w.x + w.w)).map(({ mid }) => toIsland(id, mid));
});
/** Ledges of the side view are flat rocks beside the walk. */
export const LEDGES: (Spot & { wide: number; high: number; from: WalkId })[] = WALK_IDS.flatMap((id) =>
  SCENES[id].platforms.map((p) => ({ ...toIsland(id, p.x + p.w / 2, -2.3), wide: p.w / SCALE, high: p.top / SCALE, from: id })));
export const PLATES: Spot[] = (SCENES.stream.plates ?? []).map((p) => toIsland('stream', p.x));
export const STONE_GATE: Spot = toIsland('stream', SCENES.stream.gateX!);

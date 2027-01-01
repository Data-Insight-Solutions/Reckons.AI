/**
 * Do the two views of the fox game describe the same map? Every line is a rule with a number, so it needs
 * no model and no opinion. The walks (walk.ts) join the views; what is laid by hand on the island (the
 * creek's arms, the pool, the sea, the door) and what is written by hand in the side view (its water, its
 * exits) are compared here, and map-check.test.ts fails when they part.
 */
import { BRIDGE, CREEK, DOOR, EAST_ARM, LONE_TREE, PLACES, POOL, STONES, SUN, TALL_STONE, canStand, canStep, heightAt, toLine, type Spot } from './island';
import { SCALE, WALKS, WALK_IDS, isWalk, toIsland, toSide, walkLength, type WalkId } from './walk';
import { SCENES } from './world';
import { SIDE_SUN } from './light';

export interface MapCheck { what: string; ok: boolean; reads: string }
const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const say = (n: number) => n.toFixed(2);
const spot = (p: Spot) => `${p.x.toFixed(1)}, ${p.z.toFixed(1)}`;

function eachWalk(id: WalkId): MapCheck[] {
  const s = SCENES[id], out: MapCheck[] = [], add = (what: string, ok: boolean, reads: string) => out.push({ what: `${s.name}: ${what}`, ok, reads });
  const line = WALKS[id], east = line.slice(1).every((p, i) => p.x > line[i].x);
  add('right is east', east, `${spot(line[0])} to ${spot(line[line.length - 1])}`);
  const scale = s.width / walkLength(id);
  add('a step is as long as everywhere else', Math.abs(scale / SCALE - 1) <= 0.1, `${say(scale)} steps for one of the island's; the others about ${SCALE}`);

  // Dry where the side view has ground, and one continuous way on foot, apart from holes.
  const steps = Array.from({ length: Math.round(s.width * 4) - 7 }, (_, i) => i / 4 + 1), solid = (x: number) => s.ground.some((g) => x >= g.x && x <= g.x + g.w);
  const wetFeet = steps.filter((x) => solid(x) && heightAt(toIsland(id, x).x, toIsland(id, x).z) <= 0.1);
  add('its ground is land', wetFeet.length === 0, `${steps.filter(solid).length - wetFeet.length} of ${steps.filter(solid).length} spots`);
  const blocked = steps.slice(1).filter((x, i) => solid(x) && solid(steps[i]) && !canStep(toIsland(id, steps[i]), toIsland(id, x), false));
  add('it can be walked on the island too', blocked.length === 0, blocked.length ? `blocked at ${blocked.map((x) => x.toFixed(1)).join(', ')}` : 'nothing in the way');

  // Water on one map is water on the other, both ways round.
  const streams = [CREEK, EAST_ARM].map((l) => (x: number) => toLine(toIsland(id, x), l) < 0.3), wet = [...streams, (x: number) => far(toIsland(id, x), POOL) < POOL.r * 0.8], isWater = (x: number) => wet.some((w) => w(x));
  for (const w of s.water) add(`the water at ${w.x} is on the island`, isWater(w.x + w.w / 2), isWater(w.x + w.w / 2) ? 'the creek or the pool is there' : 'dry land there');
  const lost = wet.map((w) => steps.filter(w)).filter((xs) => xs.length && !s.water.some((q) => xs.some((x) => x > q.x && x < q.x + q.w)));
  add('no water of the island is left out', lost.length === 0, `${wet.filter((w) => steps.some(w)).length} crossed, ${lost.length} left out`);

  for (const e of s.exits) {
    const from = toIsland(id, e.x), side = e.x <= 0 ? 'west' : e.x >= s.width ? 'east' : 'middle';
    if (e.to === 'out') { const at = [0, 0.3, -0.3, 0.6].some((dz) => canStand({ x: from.x, z: from.z + dz }, false)); add(`its ${side} end comes out on land`, at, spot(from)); continue; }
    const to = isWalk(e.to) ? toIsland(e.to, e.appear) : DOOR, gap = Math.abs(from.x - to.x);
    // Going over the ridge or through the door is a short climb north; sideways it must not jump.
    add(`its ${side} way to ${SCENES[e.to].name} does not jump`, e.hidden || e.to === 'cave' ? gap < 1.6 && to.z <= from.z : far(from, to) < 0.7, `${spot(from)} to ${spot(to)}`);
  }
  const back = Math.max(...steps.map((x) => Math.abs(toSide(id, toIsland(id, x)).x - x)));
  add('changing the view does not move the fox', back < 0.05, `off by ${say(back)} at most`);
  const paw = toSide(id, PLACES[id]);
  add('its paw stone stands on the walk', Math.abs(paw.z) < 2 && paw.x > 0 && paw.x < s.width, `${say(Math.abs(paw.z))} steps beside it`);
  return out;
}

/** Things a person would look for in both views: [name, where, the walk it is seen from]. */
export const SEEN: [string, Spot, WalkId][] = [
  ['the tall stone', TALL_STONE, 'den'], ['the white tree', LONE_TREE, 'glade'], ['the stone with the waves', STONES.wave, 'hollow'], ['the stone with the leaf', STONES.leaf, 'stream'],
];
export function mapChecks(): MapCheck[] {
  const landmarks = SEEN.map(([name, at, id]) => { const p = toSide(id, at); return { what: `${name} stands behind ${SCENES[id].name}`, ok: p.x > 0 && p.x < SCENES[id].width && p.z < -1 && p.z > -14, reads: `${say(-p.z)} steps behind, at ${say(p.x)} of ${SCENES[id].width}` }; });
  const lean = Math.abs(Math.atan2(SUN.z, SUN.x) - Math.atan2(SIDE_SUN[2], SIDE_SUN[0]));
  const shore = WALKS.den[WALKS.den.length - 1], land = SCENES.den.exits.every((e) => e.to === 'out');
  return [
    ...WALK_IDS.flatMap(eachWalk), ...landmarks,
    { what: 'the sun stands in the same direction in both views', ok: lean < 0.05, reads: `${say((lean * 180) / Math.PI)} degrees apart` },
    { what: 'the sea between the den and the rest is crossed on the island only', ok: land && Math.abs(shore.x - BRIDGE.x) < 0.8, reads: `the den ends ${say(Math.abs(shore.x - BRIDGE.x))} beside the stepping stones` },
    { what: 'the cave is entered going west, in both views', ok: DOOR.x < WALKS.thicket[0].x && SCENES.cave.entryX > SCENES.cave.width / 2, reads: `the door is ${say(WALKS.thicket[0].x - DOOR.x)} west of the thicket's end` },
  ];
}

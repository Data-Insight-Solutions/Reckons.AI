/**
 * The fox game is one game in two views (F316). MATT, 2026-12-29: "That isometric is the bird view and the
 * side view needs a bit more improvement but should stay."
 *
 * The island (island.ts) is where its secrets open the mountain; the side view (world.ts) is a walk along a
 * line on it (walk.ts). So the fox is always at one spot of one map, and changing the view never moves it.
 */
import {
  DOOR, LONE_TREE, PLACES, PLACE_REACH, callIsland, canStand, digIsland, doorOpen, lampsLit, sniffIsland, startIsland, stepIsland, traces,
  type IslandInput, type IslandState, type PlaceId, type Spot,
} from './island';
import { isWalk, toIsland, walkAt } from './walk';
import { AIR, FLOWERS, SCENES, allClues, callFox, sniffFox, startFox, stepFox, type ClearingId, type FoxState } from './world';

export interface FoxGame {
  view: 'side' | 'bird';
  side: FoxState;
  island: IslandState;
  /** Places it has been in; only those can be gone to at once. */
  visited: PlaceId[];
  message: string;
}
export const startGame = (): FoxGame => { const side = startFox(); return { view: 'side', side, island: startIsland(), visited: ['den'], message: side.message }; };
const isPlace = (id: ClearingId): id is PlaceId => id !== 'cliff';
const SHUT = 'A slab of stone, and three lamps that are out. Whoever lit them did it on the island.';

/** One step of the side view. The mountain opens from the island only. */
export function stepSide(g: FoxGame, dt: number, input: { move: -1 | 0 | 1; jump: boolean }): FoxGame {
  const side = stepFox(g.side, dt, input);
  if (side.clearing === 'cave' && g.side.clearing !== 'cave' && !doorOpen(g.island)) return { ...g, side: { ...g.side, x: 1.5, message: SHUT }, message: SHUT };
  if (side.out) return switchView({ ...g, side: { ...side, out: false } });
  const at = side.clearing, visited = isPlace(at) && side.phase === 'play' && !g.visited.includes(at) ? [...g.visited, at] : g.visited;
  return { ...g, side, visited, message: side.message !== g.side.message ? side.message : g.message };
}
export function stepBird(g: FoxGame, dt: number, input: IslandInput): FoxGame {
  const island = stepIsland(g.island, dt, input);
  return { ...g, island, message: island.message !== g.island.message ? island.message : g.message };
}
/** The place it stands in, if any: at the mountain's door, or anywhere along a walk. */
export const placeAt = (at: Spot): PlaceId | null => (Math.hypot(DOOR.x - at.x, DOOR.z - at.z) <= PLACE_REACH ? 'cave' : walkAt(at)?.id ?? null);
/** Where the fox of the side view is on the island. Over a hole or beside a rock, the nearest spot to stand on. */
export function spotOf(side: FoxState): Spot {
  if (!isWalk(side.clearing)) return { x: DOOR.x, z: DOOR.z + 0.7 };
  const p = toIsland(side.clearing, side.x), near = [0, 0.3, -0.3, 0.6, -0.6, 0.9].map((dz) => ({ x: p.x, z: p.z + dz }));
  return near.find((q) => canStand(q, false)) ?? PLACES[side.clearing];
}
/** The nearest `x` with ground under it, a step in from any edge. */
function firm(place: ClearingId, x: number): number {
  const spots = SCENES[place].ground.map((g) => Math.min(g.x + g.w - 1, Math.max(g.x + 1, x)));
  return spots.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
}

/** Out where it stands, and in where it stands. */
export function switchView(g: FoxGame): FoxGame {
  if (g.side.ended || g.side.finale || g.side.phase === 'intro') return g;
  if (g.view === 'side') {
    const message = `Outside ${SCENES[g.side.clearing].name}.`;
    return { ...g, view: 'bird', island: { ...g.island, at: spotOf(g.side), sitting: 0, scent: null, message }, message };
  }
  const place = placeAt(g.island.at);
  if (!place) return say(g, 'No way through here. Look for a path, or a paw on a stone.');
  if (place === 'cave' && !doorOpen(g.island)) return say(g, `A slab of stone. ${lampsLit(g.island).filter(Boolean).length} of three lamps lit.`);
  return enter(g, place, place === 'cave' ? SCENES.cave.entryX : firm(place, walkAt(g.island.at)!.x));
}
const say = (g: FoxGame, message: string): FoxGame => ({ ...g, message, island: { ...g.island, message } });
function enter(g: FoxGame, place: PlaceId, x: number): FoxGame {
  const same = g.side.clearing === place;
  const side: FoxState = {
    ...g.side, clearing: place, x, y: 0, vy: 0, onGround: true, airTime: 0, jumpBuffer: 0, plateProgress: same ? g.side.plateProgress : 0, plateHit: null,
  };
  const first = place === 'cave' && !g.visited.includes('cave');
  const message = first ? 'Warm ashes inside, and four lines of small tracks. They were here this morning. So was something larger.' : `${SCENES[place].name}.`;
  return { ...g, view: 'side', side: { ...side, message }, visited: g.visited.includes(place) ? g.visited : [...g.visited, place], message };
}
/** To a place it has been in before, from the list on the pages. */
export function travel(g: FoxGame, id: PlaceId): FoxGame {
  if (g.view !== 'bird' || g.side.ended || !g.visited.includes(id)) return g;
  const message = `Outside ${SCENES[id].name}.`;
  return { ...g, island: { ...g.island, at: { ...PLACES[id] }, sitting: 0, scent: null, message }, message };
}

const INSIDE: Record<string, string> = { feather: 'Something that flies, and is not a bird', footprints: 'All four of them, and wet stone', scarf: 'Wool. Your sister', nest: 'Old blood and leather wings' };
/** What the side view still hides, smelled from outside. */
export const insideSmells = (g: FoxGame) => allClues().filter((c) => isPlace(c.clearing) && !g.side.found.includes(c.id)).map((c) => ({ at: isWalk(c.clearing) ? toIsland(c.clearing, c.x) : DOOR, smell: INSIDE[c.id] }));

const nearest = (at: Spot) => (Object.keys(PLACES) as PlaceId[]).sort((a, b) => Math.hypot(PLACES[a].x - at.x, PLACES[a].z - at.z) - Math.hypot(PLACES[b].x - at.x, PLACES[b].z - at.z))[0];
export function sniff(g: FoxGame): FoxGame {
  if (g.view === 'side') { const side = sniffFox(g.side, g.side.clearing === 'glade' && g.island.roundDone ? FLOWERS : undefined); return { ...g, side, message: side.message }; }
  const island = sniffIsland(g.island, insideSmells(g)), near = placeAt(g.island.at);
  // "Right here" is not true of something that is inside.
  const inside = near && island.message.endsWith('Right here.') && !traces(g.island).some((t) => t.at === island.scent?.to);
  let message = inside ? island.message.replace('Right here.', 'From in there.') : island.message;
  if (island.noticed === g.island.noticed) {
    const flowers = g.island.roundDone && Math.hypot(LONE_TREE.x - g.island.at.x, LONE_TREE.z - g.island.at.z) < 3.4;
    if (!island.scent) message = flowers ? FLOWERS : AIR[nearest(g.island.at)];
    else if (flowers && !message.includes('Right')) message = `Flowers, three rings deep. And faintly: ${message}`;
  }
  return { ...g, island: { ...island, message }, message };
}
const onIsland = (act: (s: IslandState) => IslandState) => (g: FoxGame): FoxGame => { if (g.view !== 'bird') return g; const island = act(g.island); return { ...g, island, message: island.message }; };
export const dig = onIsland(digIsland);
const callOnIsland = onIsland(callIsland);
export const call = (g: FoxGame): FoxGame => { if (g.view === 'bird') return callOnIsland(g); const side = callFox(g.side); return side === g.side ? g : { ...g, side, message: side.message }; };

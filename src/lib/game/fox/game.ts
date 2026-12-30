/**
 * The fox game is one game in two views (F316). MATT, 2026-12-29: "That isometric is the bird view and the
 * side view needs a bit more improvement but should stay."
 *
 * The island (island.ts) is where the places are and where its secrets open the mountain; the side view
 * (world.ts) is what each place is like from inside. Going from one place to the next in the side view
 * also moves the fox on the island, so a way through a clearing can be a way round the water.
 */
import {
  PLACES, PLACE_REACH, callIsland, digIsland, doorOpen, lampsLit, sniffIsland, startIsland, stepIsland,
  type IslandInput, type IslandState, type PlaceId, type Spot,
} from './island';
import { SCENES, allClues, sniffFox, startFox, stepFox, type ClearingId, type FoxState } from './world';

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
  if (side.clearing === 'cave' && g.side.clearing !== 'cave' && !doorOpen(g.island)) return { ...g, side: { ...g.side, x: g.side.x - 0.5, message: SHUT }, message: SHUT };
  const at = side.clearing, visited = isPlace(at) && side.phase === 'play' && !g.visited.includes(at) ? [...g.visited, at] : g.visited;
  return { ...g, side, visited, message: side.message !== g.side.message ? side.message : g.message };
}
export function stepBird(g: FoxGame, dt: number, input: IslandInput): FoxGame {
  const island = stepIsland(g.island, dt, input);
  return { ...g, island, message: island.message !== g.island.message ? island.message : g.message };
}
/** The place it stands at, if any. */
export const placeAt = (at: Spot): PlaceId | null => (Object.keys(PLACES) as PlaceId[]).find((id) => Math.hypot(PLACES[id].x - at.x, PLACES[id].z - at.z) <= PLACE_REACH) ?? null;

/** Side to island: it comes out where that place is. Island to side: into the place it stands at. */
export function switchView(g: FoxGame): FoxGame {
  if (g.side.ended || g.side.phase === 'intro') return g;
  if (g.view === 'side') {
    const at = isPlace(g.side.clearing) ? PLACES[g.side.clearing] : g.island.at;
    // Still beside the same place: it stays where it was left.
    const here = placeAt(g.island.at) === g.side.clearing ? g.island.at : at;
    const message = `Outside ${SCENES[g.side.clearing].name}.`;
    return { ...g, view: 'bird', island: { ...g.island, at: { ...here }, sitting: 0, scent: null, message }, message };
  }
  const place = placeAt(g.island.at);
  if (!place) return say(g, 'Nowhere to go in here. Look for the paw stones.');
  if (place === 'cave' && !doorOpen(g.island)) return say(g, `A slab of stone. ${lampsLit(g.island).filter(Boolean).length} of three lamps lit.`);
  return enter(g, place);
}
const say = (g: FoxGame, message: string): FoxGame => ({ ...g, message, island: { ...g.island, message } });
function enter(g: FoxGame, place: PlaceId): FoxGame {
  const all = allClues().every((c) => g.side.found.includes(c.id));
  // Home ends the story, but only for a fox that has found everything: from here it is easy to pass by.
  const side: FoxState = g.side.clearing === place && place !== 'den' ? g.side : {
    ...g.side, clearing: place, x: SCENES[place].entryX, y: 0, vy: 0, onGround: true, airTime: 0, jumpBuffer: 0, plateProgress: 0, plateHit: null, hasLeftHome: all,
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
export const insideSmells = (g: FoxGame) => allClues().filter((c) => isPlace(c.clearing) && !g.side.found.includes(c.id)).map((c) => ({ at: PLACES[c.clearing as PlaceId], smell: INSIDE[c.id] }));

export function sniff(g: FoxGame): FoxGame {
  if (g.view === 'side') { const side = sniffFox(g.side); return { ...g, side, message: side.message }; }
  const island = sniffIsland(g.island, insideSmells(g)), near = placeAt(g.island.at);
  // "Right here" is not true of something that is inside.
  const inside = near && island.scent?.to === PLACES[near] && island.message.endsWith('Right here.');
  const message = inside ? island.message.replace('Right here.', 'From in there.') : island.message;
  return { ...g, island: { ...island, message }, message };
}
const onIsland = (act: (s: IslandState) => IslandState) => (g: FoxGame): FoxGame => { if (g.view !== 'bird') return g; const island = act(g.island); return { ...g, island, message: island.message }; };
export const dig = onIsland(digIsland);
export const call = onIsland(callIsland);

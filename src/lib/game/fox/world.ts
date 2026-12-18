/**
 * Fox exploration world rules (F316). Pure state reducers: no meshes, no clocks, no browser state.
 *
 * The decided shape is a two-perspective hybrid (MATT, 2026-12-18): a raised top-down view
 * for navigation that WITHHOLDS content clues, and a side-scroller view that carries them.
 * This module owns the world and the rules; the view layer decides what each perspective draws.
 */

export type Dir = 'north' | 'south' | 'east' | 'west';
export type ClearingId = 'den' | 'glade' | 'hollow' | 'stream' | 'thicket';

export interface Exit {
  /** Edge tile the fox must stand on to leave this way. */
  x: number;
  y: number;
  to: ClearingId;
  /** Interior tile the fox arrives on in the target clearing. */
  appear: { x: number; y: number };
}

export interface Clearing {
  id: ClearingId;
  name: string;
  /** 9 rows of 13 chars. T tree (blocked), . grass, B bush (walkable), W water (blocked), ~ sand, H den floor. */
  grid: readonly string[];
  exits: Partial<Record<Dir, Exit>>;
}

export interface Clue {
  id: string;
  clearing: ClearingId;
  x: number;
  y: number;
  label: string;
  /** What the side view shows — the clue is invisible from the raised top-down view. */
  sideNote: string;
}

export interface FoxState {
  clearing: ClearingId;
  x: number;
  y: number;
  found: readonly string[];
  hasLeftHome: boolean;
  ended: boolean;
  ending: 'home' | 'early' | null;
  message: string;
}

const WALKABLE = new Set(['.', 'B', '~', 'H']);
const DELTA: Record<Dir, { dx: number; dy: number }> = {
  north: { dx: 0, dy: -1 }, south: { dx: 0, dy: 1 }, east: { dx: 1, dy: 0 }, west: { dx: -1, dy: 0 },
};
const OPPOSITE: Record<Dir, Dir> = { north: 'south', south: 'north', east: 'west', west: 'east' };

export const CLEARINGS: Record<ClearingId, Clearing> = {
  den: {
    id: 'den', name: 'Home den',
    grid: [
      'TTTTTTTTTTTTT',
      'T...........T',
      'T...........T',
      'T....HHH....T',
      'T....HHH....T',
      'T....HHH....T',
      'T...........T',
      'T...........T',
      'TTTTTTTTTTTTT',
    ],
    exits: { east: { x: 12, y: 4, to: 'glade', appear: { x: 1, y: 4 } } },
  },
  glade: {
    id: 'glade', name: 'Fern glade',
    grid: [
      'TTTTTTTTTTTTT',
      'T...........T',
      'T...........T',
      'T.....T.....T',
      'T....TT.....T',
      'T.....T.....T',
      'T...........T',
      'T...........T',
      'TTTTTTTTTTTTT',
    ],
    exits: {
      west: { x: 0, y: 4, to: 'den', appear: { x: 6, y: 4 } },
      east: { x: 12, y: 4, to: 'hollow', appear: { x: 1, y: 4 } },
    },
  },
  hollow: {
    id: 'hollow', name: 'Mossy hollow',
    grid: [
      'TTTTTTTTTTTTT',
      'T...........T',
      'T...WWW.....T',
      'T...WWW.....T',
      'T...WWW.....T',
      'T...........T',
      'T...........T',
      'T...........T',
      'TTTTTTTTTTTTT',
    ],
    exits: {
      west: { x: 0, y: 4, to: 'glade', appear: { x: 11, y: 4 } },
      east: { x: 12, y:4, to: 'stream', appear: { x: 1, y: 4 } },
    },
  },
  stream: {
    id: 'stream', name: 'Stream bank',
    grid: [
      'TTTTTTTTTTTTT',
      'T...........T',
      'T...........T',
      'T..~~~~~~~..T',
      'T..WWWWWWW..T',
      'T..WWWWWWW..T',
      'T...........T',
      'T...........T',
      'TTTTTTTTTTTTT',
    ],
    exits: {
      west: { x: 0, y: 4, to: 'hollow', appear: { x: 11, y: 4 } },
      north: { x: 6, y: 0, to: 'thicket', appear: { x: 6, y: 7 } },
    },
  },
  thicket: {
    id: 'thicket', name: 'Dense thicket',
    grid: [
      'TTTTTTTTTTTTT',
      'T...........T',
      'T.BBBBBBBBB.T',
      'T.BBBBBBBBB.T',
      'T.BBBBBBBBB.T',
      'T...........T',
      'T...........T',
      'T...........T',
      'TTTTTTTTTTTTT',
    ],
    exits: { south: { x: 6, y: 8, to: 'stream', appear: { x: 6, y: 7 } } },
  },
};

/** The three discoveries of the first playable draft. Each is only findable by sniffing its tile. */
export const CLUES: readonly Clue[] = [
  { id: 'feather', clearing: 'glade', x: 5, y: 2, label: 'feather', sideNote: 'a feather caught in an overhead branch' },
  { id: 'scarf', clearing: 'thicket', x: 6, y: 3, label: 'scarf', sideNote: 'a red scarf caught under the bushes' },
  { id: 'footprints', clearing: 'stream', x: 4, y: 3, label: 'footprints', sideNote: 'footprints pressed into the sand' },
];

export const HOME_TILE = { x: 6, y: 4 };

export function tileAt(clearing: ClearingId, x: number, y: number): string {
  const row = CLEARINGS[clearing].grid[y];
  return row?.[x] ?? 'T';
}

function isExitTile(clearing: ClearingId, x: number, y: number): boolean {
  return Object.values(CLEARINGS[clearing].exits).some(exit => exit.x === x && exit.y === y);
}

export function canWalk(clearing: ClearingId, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > 12 || y > 8) return false;
  return WALKABLE.has(tileAt(clearing, x, y)) || isExitTile(clearing, x, y);
}

export function startFox(): FoxState {
  return {
    clearing: 'den', x: HOME_TILE.x, y: HOME_TILE.y, found: [], hasLeftHome: false,
    ended: false, ending: null, message: 'The den smells of woodsmoke and home. East, the path starts.',
  };
}

function clueAt(clearing: ClearingId, x: number, y: number): Clue | undefined {
  return CLUES.find(clue => clue.clearing === clearing && clue.x === x && clue.y === y);
}

function arrive(state: FoxState, clearing: ClearingId, x: number, y: number): FoxState {
  const entered = CLEARINGS[clearing].name;
  // Return-home ending: reaching the den floor after leaving ends the walk.
  if (clearing === 'den' && state.hasLeftHome && tileAt('den', x, y) === 'H') {
    const all = CLUES.every(clue => state.found.includes(clue.id));
    return {
      ...state, clearing, x, y, ended: true, ending: all ? 'home' : 'early',
      message: all
        ? 'Three discoveries and the path home. The fox curls up by the den fire. (Ending: home.)'
        : `Home with ${state.found.length} of ${CLUES.length} discoveries. The den is warm; the missing clues stay missing. (Ending: early.)`,
    };
  }
  return { ...state, clearing, x, y, hasLeftHome: true, message: `The path leads to ${entered}.` };
}

export function moveFox(state: FoxState, dir: Dir): FoxState {
  if (state.ended) return state;
  const { dx, dy } = DELTA[dir];
  const nx = state.x + dx, ny = state.y + dy;
  if (nx < 0 || ny < 0 || nx > 12 || ny > 8) {
    // Off the grid: only allowed from a declared exit tile, which transitions to the neighbour.
    const exit = CLEARINGS[state.clearing].exits[dir];
    if (exit && exit.x === state.x && exit.y === state.y) return arrive(state, exit.to, exit.appear.x, exit.appear.y);
    return { ...state, message: 'The forest is thick there.' };
  }
  if (!canWalk(state.clearing, nx, ny)) return { ...state, message: 'Blocked.' };
  // The raised top-down view withholds content clues by design (MATT, 2026-12-18): stepping
  // onto a clue tile says nothing here; the side view is what shows the clue.
  return { ...state, x: nx, y: ny, message: `The ${CLEARINGS[state.clearing].name.toLowerCase()} opens under raised eyes.` };
}

export function sniffFox(state: FoxState): FoxState {
  if (state.ended) return state;
  const clue = clueAt(state.clearing, state.x, state.y);
  if (!clue) return { ...state, message: 'Only pine needles and wind.' };
  if (state.found.includes(clue.id)) return { ...state, message: `Already gathered: the ${clue.label}.` };
  const found = [...state.found, clue.id];
  const all = CLUES.every(c => found.includes(c.id));
  return {
    ...state, found,
    message: all
      ? 'Feather, scarf, footprints — all three. The den knows the way home.'
      : `Found: the ${clue.label}. ${state.found.length} of ${CLUES.length} gathered.`,
  };
}

export { OPPOSITE };
/**
 * Fox island (F316, F336.2): the fox seen from a fixed high angle on one small island. MATT, 2026-12-29:
 * "Plays like Tunic with puzzles not combat", then "Esoteric Isometric?".
 *
 * MATT, later that day: this is the game's bird view, the side view stays, and "I think there should be more
 * actions, and sniff gives clues".
 *
 * There is nothing to fight and no tool to collect. Four things can be done from the first second, and
 * nothing in the game says so; the pages lying about show it in drawings and in a script nobody explains.
 * KNOWING IS THE KEY: a page never unlocks anything, so a second visit can go straight to the end
 * (island.test.ts plays it both ways).
 *
 * Pure rules: no meshes, no clock, no browser. x runs right on the screen, z runs toward the viewer.
 */
import { LEDGES, PITS, WALKS, type Spot } from './walk';
export type { Spot };
export type PageId = 'shadow' | 'stones' | 'round' | 'call';
/** What lies under the ground. Only the nose finds it. */
export type BuriedId = 'call' | 'ribbon' | 'ball';
/** Small things a nose notices. Each says a little; none is needed. */
export type SmallId = 'scratches' | 'tuft' | 'print' | 'petals' | 'shore' | 'feather' | 'claw' | 'bones';
export type PlaceId = 'den' | 'glade' | 'hollow' | 'stream' | 'thicket' | 'cave';
export type Mark = 'sun' | 'wave' | 'leaf' | 'peak';

/** Where the light comes from. The picture and the first riddle read the same numbers. */
export const SUN = { x: -0.62, y: 0.95, z: 0.5 };
export const BOUNDS = { x: 20, z: 19 };
export const START: Spot = { x: -1, z: 13.2 };
export const TALL_STONE = { x: -3.4, z: 8.6, height: 3.1 };
/** Where the tall stone's shadow ends: away from the sun, as far as the light is low. */
export const SHADOW_TIP: Spot = {
  x: TALL_STONE.x - (SUN.x / SUN.y) * TALL_STONE.height,
  z: TALL_STONE.z - (SUN.z / SUN.y) * TALL_STONE.height,
};
export const BRIDGE = { x: 1.6, from: 6.2, to: -0.6, width: 1.15 };
export const PAGES: Record<PageId, Spot> = {
  shadow: { x: 3.4, z: 11 },
  stones: { x: -8.4, z: -2.6 },
  /** Behind the ridge, where this view cannot see it. */
  round: { x: 9.4, z: -8.7 },
  /** Under the ground: BURIED.call. */
  call: { x: -9.6, z: -5.2 },
};
export const BURIED: Record<BuriedId, Spot> = { call: PAGES.call, ribbon: { x: 6, z: 9.4 }, ball: { x: 7.4, z: -9.9 } };
/** MATT, 2026-12-29: "Smaller sparkles are smaller clues." */
export const SMALL: Record<SmallId, { at: Spot; told: string }> = {
  scratches: { at: { x: -2.2, z: 9.5 }, told: 'Scratches at the foot of the tall stone, all on the side where its shadow falls.' },
  tuft: { at: { x: 2.7, z: 7.7 }, told: 'A tuft of your own color on a thorn, higher than you stand. Your father went this way.' },
  print: { at: { x: -7.9, z: -4.1 }, told: 'A wet paw print beside the stone with the waves. The deepest one: they began here.' },
  petals: { at: { x: 6.7, z: -3.6 }, told: 'Petals trodden into a ring. Somebody went round, and round, and round.' },
  shore: { at: { x: 11.7, z: -3.4 }, told: 'Four lines of prints stop at the edge of the sea, side by side, facing out.' },
  feather: { at: { x: 2.4, z: -6.3 }, told: 'A feather as long as you are. No bird you know lost it.' },
  claw: { at: { x: -11.6, z: -4.4 }, told: 'Three grooves in the rock. A claw, closing.' },
  bones: { at: { x: 4, z: -9.4 }, told: 'Fish bones, still wet. Somebody small was hungry, not long ago.' },
};
/** The far east shore. Whoever calls from here is answered. */
export const ECHO: Spot = { x: 12.6, z: -3.1 };
export const CALLS = 3;
export const STONES: Record<Mark, Spot> = {
  sun: { x: -3.6, z: -1.9 }, wave: { x: -6.6, z: -4.9 }, leaf: { x: -3, z: -5 }, peak: { x: -6.2, z: -1.7 },
};
/** The order the second page draws them in, from the shore up to the peak. */
export const STONE_ORDER: Mark[] = ['wave', 'leaf', 'sun', 'peak'];
export const LONE_TREE: Spot = { x: 5.4, z: -2.4 };
export const ROUNDS = 3;
export const DOOR: Spot = { x: 0.4, z: -7.5 };
/** A paw stone on each walk (walk.ts) marks the place it goes through. The cave is behind the door. */
export const PLACES: Record<PlaceId, Spot> = {
  den: { x: -5.6, z: 11 }, glade: { x: 4.3, z: -1.7 }, hollow: { x: -11.4, z: -3.5 }, stream: { x: -4.4, z: -3.2 }, thicket: { x: 3.4, z: -7.9 }, cave: DOOR,
};
export const PLACE_REACH = 1.3;
/** The creek, from the mountain to the sea, in two arms. Shallow enough to walk through. */
export const CREEK: Spot[] = [{ x: -3.2, z: -10.6 }, { x: -2.6, z: -8 }, { x: -1.4, z: -6.4 }, { x: -1.9, z: -4.6 }, { x: -2.2, z: -2.9 }, { x: -2.1, z: -1.2 }, { x: -2, z: 1.2 }];
export const EAST_ARM: Spot[] = [{ x: -1.4, z: -6.4 }, { x: -0.3, z: -5 }, { x: 0.5, z: -3.8 }, { x: 0.7, z: -2.5 }, { x: 0.4, z: -1 }, { x: 0.3, z: 1.4 }];
/** Still water in the thicket. */
export const POOL = { x: 5.75, z: -8.78, r: 0.62 };
/** Worn ways between the places. */
export const TRAILS: (readonly Spot[])[] = [
  ...Object.values(WALKS),
  [{ x: 1.6, z: 8.2 }, { x: 1.6, z: 6 }], [{ x: 1.6, z: 0 }, { x: 1.7, z: -2.3 }, { x: 1.6, z: -4 }, { x: 0.8, z: -6.6 }], [{ x: 1.1, z: -5.8 }, { x: 1.7, z: -7.3 }],
];

export const SPEED = 4.3;
export const SIT_SECONDS = 1.6;
const REACH = 0.95;

// ── The land ────────────────────────────────────────────────────────────────
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function lattice(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise from -1 to 1, the same on every computer. */
export function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz);
  const top = lattice(ix, iz) * (1 - fx) + lattice(ix + 1, iz) * fx;
  const low = lattice(ix, iz + 1) * (1 - fx) + lattice(ix + 1, iz + 1) * fx;
  return (top * (1 - fz) + low * fz) * 2 - 1;
}
const isle = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) =>
  1 - smooth(0.72, 1.12, Math.hypot((x - cx) / rx, (z - cz) / rz) + noise(x * 0.33 + 7, z * 0.33) * 0.13);
const hill = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) => {
  const d = Math.hypot((x - cx) / rx, (z - cz) / rz);
  return d >= 1 ? 0 : (1 - d) ** 1.25;
};
/** The beach under the eastern ridge, wide enough to walk to the calling place without care. */
const BEACH: Spot[] = [{ x: 7.4, z: -2.6 }, { x: 9.6, z: -3.2 }, ECHO];
/** How far a spot is from a line of points. */
export function toLine(p: Spot, line: readonly Spot[]): number {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
  }
  return best;
}
/** Height of the land above the sea, which is 0. Deep water is about -2. */
export function heightAt(x: number, z: number): number {
  const land = Math.max(isle(x, z, 0, 10.2, 9.6, 5.4), isle(x, z, 0, -7, 15.4, 9.6));
  const rough = noise(x * 0.42, z * 0.42) * 0.22 + noise(x * 1.1 + 31, z * 1.1) * 0.07;
  const peak = hill(x, z, -1, -13.2, 7.4, 5.6) * 9.6 * (1 + noise(x * 0.8, z * 0.8) * 0.22);
  const west = hill(x, z, -11.2, -8.4, 3.8, 4.2) * 3.4;
  const ridge = hill(x, z, 9.4, -5.6, 5.4, 2.3) * 4.6;
  const wet = x > -4.5 && x < 2 && z > -11 && z < 2.5 ? Math.min(toLine({ x, z }, CREEK), toLine({ x, z }, EAST_ARM)) : Math.hypot(x - POOL.x, z - POOL.z) - 0.3;
  const bed = 0.24 * (1 - smooth(0.2, 0.75, wet));
  const h = -2 + land * (2.75 + rough) + (peak + west + ridge) * smooth(0.3, 0.9, land) - bed;
  const beach = x > 5 && x < 15 && z > -6 && z < 0 ? 1 - smooth(0.7, 1.9, toLine({ x, z }, BEACH)) : 0;
  return h + (0.5 + rough * 0.4 - h) * beach;
}

const near = (a: Spot, b: Spot, r: number) => Math.hypot(a.x - b.x, a.z - b.z) <= r;
const onBridge = (p: Spot) => Math.abs(p.x - BRIDGE.x) <= BRIDGE.width && p.z <= BRIDGE.from && p.z >= BRIDGE.to;
/** What the fox stands on: the land, or a stepping stone once they have come up. */
export const footing = (p: Spot, bridge: boolean) => (bridge && onBridge(p) ? Math.max(0.32, heightAt(p.x, p.z)) : heightAt(p.x, p.z));

/** Solid things: the tall stone, the lone tree, flat rocks, and holes to go round. */
const SOLID: { at: Spot; r: number }[] = [{ at: TALL_STONE, r: 0.6 }, { at: LONE_TREE, r: 0.55 }, ...PITS.map((at) => ({ at, r: 0.34 })), ...LEDGES.map((at) => ({ at, r: 0.28 }))];
export function canStand(p: Spot, bridge: boolean): boolean {
  if (SOLID.some((s) => near(p, s.at, s.r))) return false;
  return footing(p, bridge) > 0.1;
}
/** One small step. Land steeper than about 50 degrees cannot be climbed. */
export function canStep(a: Spot, b: Spot, bridge: boolean): boolean {
  if (!canStand(b, bridge)) return false;
  const run = Math.hypot(b.x - a.x, b.z - a.z);
  return run === 0 || Math.abs(footing(b, bridge) - footing(a, bridge)) <= run * 1.2 + 0.02;
}

// ── The fox ─────────────────────────────────────────────────────────────────
export interface IslandState {
  at: Spot;
  /** Direction it looks, in radians; 0 is to the right. */
  heading: number;
  moving: boolean;
  /** Seconds it has been sitting; 0 when it stands. */
  sitting: number;
  pages: PageId[];
  bridge: boolean;
  /** How many of the four stones have answered, in order. */
  stones: number;
  /** The stone it stands on, so that one step counts once. */
  on: Mark | null;
  stonesDone: boolean;
  /** How far it has gone round the lone tree, in radians. One way counts up, the other down. */
  round: number;
  roundDone: boolean;
  /** Calls made from the far shore, one after another, and how long ago the last was. */
  calls: number;
  sinceCall: number;
  callDone: boolean;
  /** The small things it has put its nose to. */
  noticed: SmallId[];
  /** Buried things it has smelled out: from then on they show. */
  smelled: BuriedId[];
  /** What has been dug up, and every hole made. */
  dug: BuriedId[];
  holes: Spot[];
  /** What it is doing with its nose, paws or voice, and for how many seconds yet. */
  act: { kind: 'sniff' | 'dig' | 'call'; left: number } | null;
  /** Where the last scent leads, and for how many seconds yet. */
  scent: { to: Spot; left: number } | null;
  message: string;
}
export interface IslandInput { x: number; z: number; sit: boolean }

export const startIsland = (): IslandState => ({
  at: { ...START }, heading: -0.45, moving: false, sitting: 0, pages: [], bridge: false, stones: 0, on: null,
  stonesDone: false, round: 0, roundDone: false, calls: 0, sinceCall: 99, callDone: false, noticed: [], smelled: [], dug: [], holes: [], act: null, scent: null, message: 'Sand. Salt wind. Nobody else here.',
});
export const roundsMade = (s: IslandState) => (s.roundDone ? ROUNDS : Math.min(ROUNDS, Math.floor(Math.abs(s.round) / (Math.PI * 2) + 0.02)));
export const doorOpen = (s: IslandState) => s.stonesDone && s.roundDone && s.callDone;

export function stepIsland(s: IslandState, dt: number, input: IslandInput): IslandState {
  const n: IslandState = { ...s, at: { ...s.at } };
  n.sinceCall = s.sinceCall + dt;
  if (s.act) n.act = s.act.left > dt ? { ...s.act, left: s.act.left - dt } : null;
  if (s.scent) n.scent = s.scent.left > dt ? { ...s.scent, left: s.scent.left - dt } : null;
  // Digging and calling take a moment; a sniff can be done on the way.
  const busy = n.act !== null && n.act.kind !== 'sniff';
  const push = busy ? 0 : Math.hypot(input.x, input.z);
  n.moving = false;
  if (push > 0.01) {
    n.sitting = 0;
    const far = Math.min(1, push) * SPEED * dt, dx = (input.x / push) * far, dz = (input.z / push) * far;
    n.heading = Math.atan2(dz, dx);
    // Straight on, or along whatever is in the way.
    const bend = (a: number) => ({ x: s.at.x + dx * Math.cos(a) - dz * Math.sin(a), z: s.at.z + dx * Math.sin(a) + dz * Math.cos(a) });
    for (const to of [bend(0), { x: s.at.x + dx, z: s.at.z }, { x: s.at.x, z: s.at.z + dz }, bend(0.8), bend(-0.8), bend(1.35), bend(-1.35)]) {
      if ((to.x !== s.at.x || to.z !== s.at.z) && canStep(s.at, to, s.bridge)) { n.at = to; n.moving = true; break; }
    }
  } else if (input.sit || s.sitting > 0) n.sitting = s.sitting + dt;

  for (const id of Object.keys(PAGES) as PageId[]) if (id !== 'call' && !n.pages.includes(id) && near(n.at, PAGES[id], REACH)) {
    n.pages = [...n.pages, id];
    n.message = 'A page. The writing means nothing to you. The drawing might.';
  }

  if (!n.bridge && n.sitting >= SIT_SECONDS && near(n.at, SHADOW_TIP, REACH)) {
    n.bridge = true;
    n.message = 'The ground hums. Out in the channel, stones come up through the water.';
  }

  const on = (Object.keys(STONES) as Mark[]).find((m) => near(n.at, STONES[m], 0.8)) ?? null;
  if (on && on !== s.on && !n.stonesDone) {
    if (STONE_ORDER[n.stones] === on) n.stones += 1;
    else n.stones = STONE_ORDER[0] === on ? 1 : 0;
    n.message = n.stones ? 'The stone sinks a little, and stays warm.' : 'The stones go cold.';
    if (n.stones === STONE_ORDER.length) { n.stonesDone = true; n.message = 'All four are warm. Up at the mountain, a lamp catches.'; }
  }
  n.on = on;

  if (!n.roundDone) {
    if (!near(n.at, LONE_TREE, 2.7)) n.round = 0;
    else {
      const a = Math.atan2(s.at.z - LONE_TREE.z, s.at.x - LONE_TREE.x), b = Math.atan2(n.at.z - LONE_TREE.z, n.at.x - LONE_TREE.x);
      const before = roundsMade(s);
      n.round = s.round + Math.atan2(Math.sin(b - a), Math.cos(b - a));
      if (roundsMade(n) > before) n.message = 'A ring of flowers opens under the white tree.';
      if (roundsMade(n) >= ROUNDS) { n.roundDone = true; n.message = 'The white tree lets go of its petals. Up at the mountain, a lamp catches.'; }
    }
  }
  if (doorOpen(n) && !doorOpen(s)) n.message = OPENED;
  return n;
}

const OPENED = 'All three lamps are lit. Stone grinds on stone.';
export const lampsLit = (s: IslandState) => [s.stonesDone, s.roundDone, s.callDone];

// ── Nose, paws and voice ────────────────────────────────────────────────────
const SMELL: Record<string, string> = {
  'page-shadow': 'Old paper and salt', 'page-stones': 'Old paper and warm stone', 'page-round': 'Old paper, in deep shade', 'page-call': 'Paper and damp earth',
  ribbon: 'Your mother. Faint, and under sand', ball: 'Your little brother, and chewed leather',
};
export const TOLD: Record<BuriedId, string> = {
  call: 'A page, folded small. Somebody hid it here on purpose.',
  ribbon: "Your mother's ribbon. She would not have left it unless she had to run.",
  ball: "Your brother's ball. The tooth marks are fresh, so he came this far on his own feet.",
};
/** Everything still to be found, with what it smells of. */
export function traces(s: IslandState): { at: Spot; smell: string; under: boolean }[] {
  const lying = (['shadow', 'stones', 'round'] as const).filter((id) => !s.pages.includes(id)).map((id) => ({ at: PAGES[id], smell: SMELL[`page-${id}`], under: false }));
  const buried = (Object.keys(BURIED) as BuriedId[]).filter((id) => !s.dug.includes(id)).map((id) => ({ at: BURIED[id], smell: SMELL[id === 'call' ? 'page-call' : id], under: true }));
  return [...lying, ...buried];
}
/** Which way, in the words of this view: up the screen is north. */
export function wayTo(from: Spot, to: Spot): string {
  const turn = Math.round(Math.atan2(to.z - from.z, to.x - from.x) / (Math.PI / 4));
  return ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'][(turn + 8) % 8];
}
/** What catches the light, and how much it matters: 1 is a passing detail, 2 a thing of theirs, 3 a page. */
export function sparkles(s: IslandState): { at: Spot; size: 1 | 2 | 3 }[] {
  return [
    ...(['shadow', 'stones', 'round'] as const).filter((id) => !s.pages.includes(id)).map((id) => ({ at: PAGES[id], size: 3 as const })),
    ...s.smelled.filter((id) => !s.dug.includes(id)).map((id) => ({ at: BURIED[id], size: id === 'call' ? 3 as const : 2 as const })),
    ...(Object.keys(SMALL) as SmallId[]).filter((id) => !s.noticed.includes(id)).map((id) => ({ at: SMALL[id].at, size: 1 as const })),
  ];
}
export const SMELL_REACH = 13;
/** Smell the nearest thing not found yet. `more` is what the side view still hides: the places it is in. */
export function sniffIsland(s: IslandState, more: readonly { at: Spot; smell: string }[] = []): IslandState {
  const small = (Object.keys(SMALL) as SmallId[]).find((id) => !s.noticed.includes(id) && near(s.at, SMALL[id].at, 1.1));
  if (small) return { ...s, sitting: 0, act: { kind: 'sniff', left: 0.9 }, scent: null, noticed: [...s.noticed, small], message: SMALL[small].told };
  const all = [...traces(s), ...more.map((m) => ({ ...m, under: false }))].map((t) => ({ ...t, far: Math.hypot(t.at.x - s.at.x, t.at.z - s.at.z) }));
  const t = all.sort((a, b) => a.far - b.far)[0], act = { kind: 'sniff' as const, left: 0.9 };
  if (!t || t.far > SMELL_REACH) return { ...s, sitting: 0, act, scent: null, message: 'Salt, pine, and your own feet. Nothing of them here.' };
  const here = t.far < 1.3, buried = (Object.keys(BURIED) as BuriedId[]).find((id) => BURIED[id] === t.at && t.far < 3 && !s.smelled.includes(id));
  return {
    ...s, sitting: 0, act, scent: { to: t.at, left: 5 }, smelled: buried ? [...s.smelled, buried] : s.smelled,
    message: here ? `${t.smell}. ${t.under ? 'Right under your paws' : 'Right here'}.` : `${t.smell}. ${t.far < 5 ? 'Close, to the' : 'Far off, to the'} ${wayTo(s.at, t.at)}.`,
  };
}
export function digIsland(s: IslandState): IslandState {
  if (s.act && s.act.kind !== 'sniff') return s;
  const act = { kind: 'dig' as const, left: 1.1 }, found = (Object.keys(BURIED) as BuriedId[]).find((id) => !s.dug.includes(id) && near(s.at, BURIED[id], 1.3));
  const nose = { x: s.at.x + Math.cos(s.heading) * 0.6, z: s.at.z + Math.sin(s.heading) * 0.6 };
  const holes = [...s.holes, found ? BURIED[found] : nose].slice(-24);
  if (!found) return { ...s, sitting: 0, act, holes, message: 'Roots and sand. Only a hole.' };
  return { ...s, sitting: 0, act, holes, dug: [...s.dug, found], pages: found === 'call' ? [...s.pages, 'call'] : s.pages, message: TOLD[found] };
}
export function callIsland(s: IslandState): IslandState {
  if (s.act && s.act.kind !== 'sniff') return s;
  const n: IslandState = { ...s, sitting: 0, act: { kind: 'call', left: 0.8 }, sinceCall: 0 };
  if (!near(s.at, ECHO, 1.5)) return { ...n, calls: 0, message: `Your voice goes out over the water. A thin answer, from the ${wayTo(s.at, ECHO)}. Or an echo.` };
  if (s.callDone) return { ...n, message: 'They heard you. They are waiting.' };
  n.calls = s.sinceCall < 5 ? s.calls + 1 : 1;
  n.message = n.calls === 1 ? 'You call. Behind the mountain, something calls back.' : 'Again. Again the answer, nearer.';
  if (n.calls >= CALLS) { n.callDone = true; n.message = doorOpen(n) ? OPENED : 'Four voices answer at once. You know them all. Up at the mountain, a lamp catches.'; }
  return n;
}

// ── The script on the pages ─────────────────────────────────────────────────
/**
 * One sign per letter, so it can be worked out by someone who wants to: a stem, and up to five short
 * strokes, one for each binary digit of the letter's place in the alphabet. Lines in a 10 by 16 box.
 */
const STROKES = [[5, 1, 9, 4], [5, 5, 1, 8], [5, 8, 9, 11], [5, 12, 1, 15], [1, 1, 5, 4]];
export function signFor(letter: string): number[][] {
  const n = letter.toUpperCase().charCodeAt(0) - 64;
  if (n < 1 || n > 26) return [];
  return [[5, 0, 5, 16], ...STROKES.filter((_, bit) => n & (1 << bit))];
}
export const PAGE_TEXT: Record<PageId, string> = {
  shadow: 'rest where the tall stone points',
  stones: 'water then leaf then sun then stone',
  round: 'three times round the white tree',
  call: 'call three times to the morning sea',
};

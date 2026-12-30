/**
 * Fox island (F316, F336.2): the fox seen from a fixed high angle on one small island. MATT, 2026-12-29:
 * "Plays like Tunic with puzzles not combat", then "Esoteric Isometric?".
 *
 * There is nothing to fight and no tool to collect. Three things can be done from the first second, and
 * nothing in the game says so; the pages lying about show it in drawings and in a script nobody explains.
 * KNOWING IS THE KEY: a page never unlocks anything, so a second visit can go straight to the end
 * (island.test.ts plays it both ways).
 *
 * Pure rules: no meshes, no clock, no browser. x runs right on the screen, z runs toward the viewer.
 */
export interface Spot { x: number; z: number }
export type PageId = 'shadow' | 'stones' | 'round';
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
};
export const STONES: Record<Mark, Spot> = {
  sun: { x: -3.6, z: -1.9 }, wave: { x: -6.6, z: -4.9 }, leaf: { x: -3, z: -5 }, peak: { x: -6.2, z: -1.7 },
};
/** The order the second page draws them in, from the shore up to the peak. */
export const STONE_ORDER: Mark[] = ['wave', 'leaf', 'sun', 'peak'];
export const LONE_TREE: Spot = { x: 5.4, z: -2.4 };
export const ROUNDS = 3;
export const DOOR: Spot = { x: 0.4, z: -7.5 };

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
/** Height of the land above the sea, which is 0. Deep water is about -2. */
export function heightAt(x: number, z: number): number {
  const land = Math.max(isle(x, z, 0, 10.2, 9.6, 5.4), isle(x, z, 0, -7, 15.4, 9.6));
  const rough = noise(x * 0.42, z * 0.42) * 0.22 + noise(x * 1.1 + 31, z * 1.1) * 0.07;
  const peak = hill(x, z, -1, -13.2, 7.4, 5.6) * 9.6 * (1 + noise(x * 0.8, z * 0.8) * 0.22);
  const west = hill(x, z, -11.2, -8.4, 3.8, 4.2) * 3.4;
  const ridge = hill(x, z, 9.4, -5.6, 5.4, 2.3) * 4.6;
  return -2 + land * (2.75 + rough) + (peak + west + ridge) * smooth(0.3, 0.9, land);
}

const near = (a: Spot, b: Spot, r: number) => Math.hypot(a.x - b.x, a.z - b.z) <= r;
const onBridge = (p: Spot) => Math.abs(p.x - BRIDGE.x) <= BRIDGE.width && p.z <= BRIDGE.from && p.z >= BRIDGE.to;
/** What the fox stands on: the land, or a stepping stone once they have come up. */
export const footing = (p: Spot, bridge: boolean) => (bridge && onBridge(p) ? Math.max(0.32, heightAt(p.x, p.z)) : heightAt(p.x, p.z));

/** Solid things: the tall stone, the lone tree. */
const SOLID: { at: Spot; r: number }[] = [{ at: TALL_STONE, r: 0.6 }, { at: LONE_TREE, r: 0.55 }];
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
  ended: boolean;
  message: string;
}
export interface IslandInput { x: number; z: number; sit: boolean }

export const startIsland = (): IslandState => ({
  at: { ...START }, heading: -Math.PI / 2, moving: false, sitting: 0, pages: [], bridge: false, stones: 0, on: null,
  stonesDone: false, round: 0, roundDone: false, ended: false, message: 'Sand. Salt wind. Nobody else here.',
});
export const roundsMade = (s: IslandState) => (s.roundDone ? ROUNDS : Math.min(ROUNDS, Math.floor(Math.abs(s.round) / (Math.PI * 2) + 0.02)));
export const doorOpen = (s: IslandState) => s.stonesDone && s.roundDone;

export function stepIsland(s: IslandState, dt: number, input: IslandInput): IslandState {
  if (s.ended) return s;
  const n: IslandState = { ...s, at: { ...s.at } };
  const push = Math.hypot(input.x, input.z);
  n.moving = false;
  if (push > 0.01) {
    n.sitting = 0;
    const far = Math.min(1, push) * SPEED * dt, dx = (input.x / push) * far, dz = (input.z / push) * far;
    n.heading = Math.atan2(dz, dx);
    // Straight on, or along whatever is in the way.
    for (const to of [{ x: s.at.x + dx, z: s.at.z + dz }, { x: s.at.x + dx, z: s.at.z }, { x: s.at.x, z: s.at.z + dz }]) {
      if ((to.x !== s.at.x || to.z !== s.at.z) && canStep(s.at, to, s.bridge)) { n.at = to; n.moving = true; break; }
    }
  } else if (input.sit || s.sitting > 0) n.sitting = s.sitting + dt;

  for (const id of Object.keys(PAGES) as PageId[]) if (!n.pages.includes(id) && near(n.at, PAGES[id], REACH)) {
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
  if (doorOpen(n) && !doorOpen(s)) n.message = 'Both lamps are lit. Stone grinds on stone.';
  if (doorOpen(n) && near(n.at, DOOR, REACH)) {
    n.ended = true;
    n.message = 'Warm ashes, four lines of small tracks, and a scarf you know. They were here this morning.';
  }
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
};

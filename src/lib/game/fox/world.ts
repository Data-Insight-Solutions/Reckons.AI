/**
 * Fox adventure (F316) v2 — pure state reducers. No meshes, no clocks, no browser state.
 *
 * Shape (MATT, 2026-12-18): the side-scroller is the play surface — platforming and
 * puzzle solving, hand-authored per clearing. Bird mode is the top-down navigation
 * map: it shows the path graph between clearings (including paths the side view
 * hides behind a wall) and lets the fox travel to any connected clearing. Content
 * clues stay withheld from the top-down view: they are found only by sniffing in
 * the side view, on the exact spot.
 *
 * Physics is discrete and deterministic: gravity, one-way platforms, coyote time
 * and jump buffering live here so the tests can prove the feel, not just the rules.
 */

export type Mode = 'side' | 'bird';
export type ClearingId = 'den' | 'glade' | 'hollow' | 'stream' | 'thicket';

export interface Platform { x: number; w: number; top: number }
export interface Segment { x: number; w: number }
export interface ExitDef { x: number; to: ClearingId; appear: number; hidden?: boolean; minY?: number }
export interface ClueDef { id: string; label: string; clearing: ClearingId; x: number; y: number }
/** A pressure plate in the side view. Orders run 1..n; the sequence is the puzzle. */
export interface PlateDef { id: string; x: number; order: number }

export interface Scene {
  id: ClearingId;
  name: string;
  tint: { skyTop: string; skyBot: string; fog: string; ground: string; grass: string };
  width: number;
  entryX: number;
  homeX?: number;
  ground: Segment[];
  platforms: Platform[];
  water: Segment[];
  exits: ExitDef[];
  clues: ClueDef[];
  /** Pressure-plate sequence puzzle (side view). Absent = no puzzle. */
  plates?: PlateDef[];
  /** X of the stone gate the completed sequence opens. Absent = no gate. */
  gateX?: number;
  /** Map position in bird mode, 0..1 in both axes. */
  node: { x: number; y: number };
}

export interface FoxState {
  mode: Mode;
  clearing: ClearingId;
  x: number;
  y: number;
  vy: number;
  onGround: boolean;
  facing: 1 | -1;
  airTime: number;
  jumpBuffer: number;
  /** Puzzle: how many plates of the current scene's sequence are answered. */
  plateProgress: number;
  /** Puzzle: the plate the fox stands on right now (null = none), so a press fires once per step-on. */
  plateHit: string | null;
  /** Puzzle: the scene's stone gate is open. Once open, stays open. */
  gateOpen: boolean;
  found: string[];
  hasLeftHome: boolean;
  ended: boolean;
  ending: 'home' | 'early' | null;
  message: string;
  bird: { x: number; y: number };
}

export const GRAVITY = 18;
export const JUMP_V = 9;
export const MOVE_SPEED = 5.5;
export const BIRD_SPEED = 0.45;      // map units / second
export const SNIFF_DX = 1.2;
export const SNIFF_DY = 1.6;
export const EXIT_ZONE = 0.7;
export const FALL_DEATH = -8;
export const PLATE_RADIUS = 0.6;   // how close to a plate's x counts as standing on it

const tint = (skyTop: string, skyBot: string, fog: string, ground: string, grass: string) =>
  ({ skyTop, skyBot, fog, ground, grass });

export const SCENES: Record<ClearingId, Scene> = {
  den: {
    id: 'den', name: 'the den clearing', tint: tint('#2b1d33', '#8a4a3a', '#3a2438', '#241a20', '#4a3a30'),
    width: 34, entryX: 6, homeX: 6,
    ground: [{ x: 0, w: 34 }],
    platforms: [{ x: 14, w: 4, top: 2.0 }, { x: 22, w: 3, top: 3.3 }],
    water: [],
    exits: [{ x: 34, to: 'glade', appear: 1 }],
    clues: [],
    node: { x: 0.16, y: 0.72 },
  },
  glade: {
    id: 'glade', name: 'the bright glade', tint: tint('#123a4a', '#7fb0a0', '#1d4a52', '#1c2a24', '#3f6a4a'),
    width: 36, entryX: 32,
    ground: [{ x: 0, w: 36 }],
    platforms: [{ x: 10, w: 3, top: 2.0 }, { x: 16, w: 3, top: 3.4 }, { x: 23, w: 4, top: 2.2 }],
    water: [],
    exits: [
      { x: 0, to: 'den', appear: 32 },
      { x: 36, to: 'hollow', appear: 1 },
      // Hidden path: only reachable from the high ledge (minY gate), drawn only in bird mode.
      { x: 26, to: 'thicket', appear: 33, hidden: true, minY: 2.0 },
    ],
    clues: [{ id: 'feather', label: 'a loose feather', clearing: 'glade', x: 17.5, y: 4.0 }],
    node: { x: 0.42, y: 0.34 },
  },
  hollow: {
    id: 'hollow', name: 'the hollow', tint: tint('#1a1430', '#5a3a6a', '#241a3a', '#20182a', '#4a3a5a'),
    width: 38, entryX: 1,
    ground: [{ x: 0, w: 12 }, { x: 15, w: 5 }, { x: 23, w: 15 }],
    platforms: [{ x: 12, w: 3, top: 1.6 }, { x: 19.5, w: 3.5, top: 1.8 }],
    water: [],
    exits: [
      { x: 0, to: 'glade', appear: 34 },
      { x: 38, to: 'stream', appear: 1 },
    ],
    clues: [],
    node: { x: 0.68, y: 0.6 },
  },
  stream: {
    id: 'stream', name: 'the stream', tint: tint('#0a1e33', '#2a5a7a', '#0e2a44', '#16222c', '#2a5a5a'),
    width: 38, entryX: 1,
    ground: [{ x: 0, w: 8 }, { x: 12, w: 6 }, { x: 23, w: 15 }],
    platforms: [{ x: 8, w: 4, top: 1.4 }, { x: 18, w: 5, top: 1.8 }],
    water: [{ x: 8, w: 4 }, { x: 18, w: 5 }],
    exits: [
      { x: 0, to: 'hollow', appear: 36 },
      { x: 38, to: 'thicket', appear: 1 },
    ],
    clues: [{ id: 'footprints', label: 'old footprints', clearing: 'stream', x: 30, y: 0.6 }],
    // Puzzle: three stones in the wrong places for their order. The first plate
    // met (x=3) is order 1, so walking in onboards gently; order 2 sits behind
    // the first water crossing (x=14) and order 3 is back on the west bank
    // (x=6.5), so a left-to-right walk alone trips "the stones forget".
    plates: [
      { id: 'stone-1', x: 3, order: 1 },
      { id: 'stone-2', x: 14, order: 2 },
      { id: 'stone-3', x: 6.5, order: 3 },
    ],
    gateX: 23,
    node: { x: 0.86, y: 0.26 },
  },
  thicket: {
    id: 'thicket', name: 'the thicket', tint: tint('#060d12', '#12332a', '#0a1a16', '#101c18', '#1e4a34'),
    width: 34, entryX: 1,
    ground: [{ x: 0, w: 14 }, { x: 17, w: 17 }],
    platforms: [{ x: 14, w: 3, top: 1.6 }],
    water: [{ x: 14, w: 3 }],
    exits: [{ x: 0, to: 'stream', appear: 36 }],
    clues: [{ id: 'scarf', label: 'a torn scarf', clearing: 'thicket', x: 26, y: 0.6 }],
    node: { x: 0.58, y: 0.86 },
  },
};

export const CLEARING_IDS: ClearingId[] = ['den', 'glade', 'hollow', 'stream', 'thicket'];

export function sceneOf(state: FoxState): Scene {
  return SCENES[state.clearing];
}

export function allClues(): ClueDef[] {
  return CLEARING_IDS.flatMap((id) => SCENES[id].clues);
}

export function startFox(): FoxState {
  return {
    mode: 'side',
    clearing: 'den',
    x: SCENES.den.entryX,
    y: 0,
    vy: 0,
    onGround: true,
    facing: 1,
    airTime: 0,
    jumpBuffer: 0,
    plateProgress: 0,
    plateHit: null,
    gateOpen: false,
    found: [],
    hasLeftHome: false,
    ended: false,
    ending: null,
    message: 'The den smells of woodsmoke and home. East, the path starts.',
    bird: { x: SCENES.den.node.x, y: SCENES.den.node.y },
  };
}

function groundedAt(scene: Scene, x: number): boolean {
  return scene.ground.some((g) => x >= g.x - 0.001 && x <= g.x + g.w + 0.001);
}

function overWater(scene: Scene, x: number): boolean {
  return scene.water.some((wseg) => x >= wseg.x && x <= wseg.x + wseg.w);
}

export function connected(a: ClearingId, b: ClearingId): boolean {
  if (a === b) return false;
  const direct = SCENES[a].exits.some((e) => e.to === b);
  const back = SCENES[b].exits.some((e) => e.to === a);
  return direct || back;
}

export interface Input { move: -1 | 0 | 1; jump: boolean; lift?: -1 | 0 | 1 }

/** Advance the fox by dt seconds. In bird mode the same input flies the bird. */
export function stepFox(state: FoxState, dt: number, input: Input): FoxState {
  if (state.ended) return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.mode === 'bird') return stepBird(state, dt, input);

  // --- side view: platforming ---
  let { x, y, vy, onGround, facing, airTime, jumpBuffer, plateProgress, plateHit, gateOpen } = state;
  if (input.move !== 0) {
    x = Math.min(sceneOf(state).width - 0.05, Math.max(0.05, x + input.move * MOVE_SPEED * dt));
    facing = input.move;
  }
  // Stone gate: while closed it blocks the crossing from the west bank to the
  // east — one way only. The hidden glade ledge can drop a fox east of the
  // gate; a two-way block would strand it there forever (the den, and the
  // ending, live west), so the gate never blocks the east→west way back.
  const gateX = sceneOf(state).gateX;
  if (gateX !== undefined && !gateOpen && state.x <= gateX && x > gateX) {
    x = gateX - 0.06;
  }
  if (input.jump) jumpBuffer = 0.12;
  jumpBuffer = Math.max(0, jumpBuffer - dt);
  const canJump = onGround || airTime < 0.12; // coyote time
  if (jumpBuffer > 0 && canJump) {
    vy = JUMP_V;
    onGround = false;
    jumpBuffer = 0;
    airTime = 0.2;
  }

  const prevY = y;
  vy -= GRAVITY * dt;
  y += vy * dt;

  // One-way platforms: land only while falling and crossing the top from above.
  let landed = false;
  if (vy <= 0) {
    for (const p of sceneOf(state).platforms) {
      if (x >= p.x - 0.25 && x <= p.x + p.w + 0.25 && prevY >= p.top - 0.01 && y <= p.top) {
        y = p.top; vy = 0; landed = true;
      }
    }
  }
  // Ground: only where a ground segment exists.
  if (!landed && vy <= 0 && y <= 0 && groundedAt(sceneOf(state), x)) {
    y = 0; vy = 0; landed = true;
  }
  onGround = landed;
  airTime = onGround ? 0 : airTime + dt;

  // Pressure plates: the sequence puzzle. Stepping on the next plate in order
  // advances; a wrong plate resets the run ("the stones forget"). Completing
  // the sequence opens the scene's stone gate, permanently. Progress survives a
  // splash (the water is punishment enough) but resets on clearing change.
  let plateMsg: string | null = null;
  const plates = sceneOf(state).plates;
  if (plates && plates.length > 0 && !gateOpen) {
    const standing = onGround ? plates.find((p) => Math.abs(x - p.x) <= PLATE_RADIUS) : undefined;
    const hitId = standing ? standing.id : null;
    if (hitId !== plateHit) {
      plateHit = hitId;
      if (standing) {
        if (standing.order === plateProgress + 1) {
          plateProgress += 1;
          if (plateProgress >= plates.length) {
            gateOpen = true;
            plateMsg = 'The last stone sinks — the gate grinds open to the east.';
          } else {
            plateMsg = `The plate sinks. ${plateProgress} of ${plates.length} stones answer.`;
          }
        } else {
          plateProgress = 0;
          plateMsg = 'The stones forget. The sequence begins again.';
        }
      }
    }
  }

  // Water and pits send the fox back to the clearing's entry. Water only counts
  // while falling (!landed): standing on a bank segment whose edge touches the
  // water span must not count as a splash.
  if ((!landed && overWater(sceneOf(state), x) && vy <= 0 && y <= 0.15) || y < FALL_DEATH) {
    const scene = sceneOf(state);
    const splash = overWater(scene, x);
    return {
      ...state, x: scene.entryX, y: 0, vy: 0, onGround: true, airTime: 0, jumpBuffer: 0,
      plateProgress, plateHit, gateOpen,
      message: splash ? 'Cold water. The bank returns you.' : 'The dark takes the step; the edge returns you.',
    };
  }

  // Exits: walk off the declared edge while grounded. minY-gated exits need the
  // fox at height (a platform), so a ground-level walk passes beneath them.
  for (const e of sceneOf(state).exits) {
    const heightOk = e.minY === undefined || y >= e.minY - 0.01;
    if (onGround && heightOk && Math.abs(x - e.x) <= EXIT_ZONE) {
      const next = SCENES[e.to];
      const leftHome = state.hasLeftHome || e.to !== state.clearing;
      return {
        ...state,
        clearing: e.to,
        x: e.appear,
        y: 0,
        vy: 0,
        onGround: true,
        airTime: 0,
        jumpBuffer: 0,
        plateProgress: 0, plateHit: null, // the stones forget between clearings
        hasLeftHome: leftHome,
        message: next.name + '.',
      };
    }
  }

  // Return-home ending. homeX lives on the scene, not the state.
  const homeX = sceneOf(state).homeX;
  if (state.clearing === 'den' && state.hasLeftHome && homeX !== undefined
    && Math.abs(x - homeX) <= 1 && onGround) {
    const ending: 'home' | 'early' = allClues().every((c) => state.found.includes(c.id)) ? 'home' : 'early';
    return {
      ...state,
      ended: true,
      ending,
      message: ending === 'home'
        ? 'All three gifts home. The den keeps them, and keeps you.'
        : 'Home, early and empty-handed. The den forgives; the forest remembers.',
    };
  }

  return { ...state, x, y, vy, onGround, facing, airTime, jumpBuffer, plateProgress, plateHit, gateOpen, message: plateMsg ?? state.message };
}

/** Bird mode: the cursor flies the map; jump settles the fox onto a connected clearing. */
function stepBird(state: FoxState, dt: number, input: Input): FoxState {
  const bx = Math.min(1, Math.max(0, state.bird.x + input.move * BIRD_SPEED * dt));
  const by = Math.min(1, Math.max(0, state.bird.y + (input.lift ?? 0) * BIRD_SPEED * dt));
  if (input.jump) {
    const target = CLEARING_IDS.find((id) => {
      const n = SCENES[id].node;
      return Math.abs(n.x - bx) < 0.09 && Math.abs(n.y - by) < 0.12;
    });
    if (target && connected(state.clearing, target)) {
      const next = SCENES[target];
      return {
        ...state,
        mode: 'side',
        clearing: target,
        x: next.entryX,
        y: 0,
        vy: 0,
        onGround: true,
        airTime: 0,
        jumpBuffer: 0,
        plateProgress: 0, plateHit: null, // the stones forget between clearings
        hasLeftHome: true,
        bird: { x: next.node.x, y: next.node.y },
        message: 'The bird settles. The fox is elsewhere.',
      };
    }
    return { ...state, bird: { x: bx, y: by }, message: 'The bird circles. No path from here.' };
  }
  return { ...state, bird: { x: bx, y: by } };
}

/** Toggle side/bird. Frozen once ended. */
export function toggleFox(state: FoxState): FoxState {
  if (state.ended) return state;
  if (state.mode === 'side') {
    const n = SCENES[state.clearing].node;
    return { ...state, mode: 'bird', bird: { x: n.x, y: n.y }, message: 'Up and away: every clearing at a glance.' };
  }
  return { ...state, mode: 'side', message: 'Down among the ferns.' };
}

/** Sniff for a clue. Side view only; content clues never appear in bird mode. */
export function sniffFox(state: FoxState): FoxState {
  if (state.ended || state.mode !== 'side') return state;
  const clue = sceneOf(state).clues.find((c) =>
    !state.found.includes(c.id) && Math.abs(c.x - state.x) <= SNIFF_DX && Math.abs(c.y - state.y) <= SNIFF_DY);
  if (!clue) return { ...state, message: 'Only pine needles and wind.' };
  const found = [...state.found, clue.id];
  return { ...state, found, message: `Found: ${clue.label}. ${allClues().length - found.length} left.` };
}
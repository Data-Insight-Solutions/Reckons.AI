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
 * Story spine (MATT, 2026-12-21): the fox is separated from its family by a scary
 * flying creature that drives it off a cliff. It recovers from the fall fine but has
 * lost its family. Two objectives run through the whole game: the mystery of the
 * flying creature, and the search for the missing family. The shadow was a
 * pterodactyl, and it is hiding in a mountain cave. The opening is a scripted
 * cutscene (phase 'intro'): the shadow crosses, the fox is driven off the cliff and
 * falls into the den clearing. Two clues per objective: feather + nest for the
 * creature, footprints + scarf for the family.
 *
 * Physics is discrete and deterministic: gravity, one-way platforms, coyote time
 * and jump buffering live here so the tests can prove the feel, not just the rules.
 */

export type Mode = 'side' | 'bird';
export type Phase = 'intro' | 'play';
export type ClearingId = 'cliff' | 'den' | 'glade' | 'hollow' | 'stream' | 'thicket' | 'cave';

export interface Platform { x: number; w: number; top: number }
export interface Segment { x: number; w: number }
export interface ExitDef { x: number; to: ClearingId; appear: number; hidden?: boolean; minY?: number; oneWay?: boolean }
export interface ClueDef { id: string; label: string; clearing: ClearingId; x: number; y: number; foundMsg?: string }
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
  /** 'intro' runs the opening cutscene (cliff fall); 'play' is the game. */
  phase: Phase;
  /** Seconds elapsed inside the opening cutscene. */
  introT: number;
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
  // The opening clearing (MATT, 2026-12-21 story spine): the cliff where the
  // family was. The ground ends at x=16 and the void begins — the intro cutscene
  // scripts the fall into the den; the exit is one-way so the bird map never
  // offers a way back up.
  cliff: {
    id: 'cliff', name: 'the cliff', tint: tint('#160d1c', '#7a3a4a', '#2a1420', '#1a1216', '#3a2a30'),
    width: 20, entryX: 4,
    ground: [{ x: 0, w: 16 }],
    platforms: [],
    water: [],
    exits: [{ x: 16, to: 'den', appear: 6, oneWay: true }],
    clues: [],
    node: { x: 0.06, y: 0.9 },
  },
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
    width: 40, entryX: 1,
    ground: [{ x: 0, w: 14 }, { x: 17, w: 23 }],
    platforms: [{ x: 14, w: 3, top: 1.6 }],
    water: [{ x: 14, w: 3 }],
    exits: [
      { x: 0, to: 'stream', appear: 36 },
      // The mountain cave: the pterodactyl's roost (MATT, 2026-12-21 story spine).
      // Far enough east that arriving from the glade (x=33) doesn't trip it.
      { x: 38, to: 'cave', appear: 1 },
    ],
    clues: [{ id: 'scarf', label: 'a torn scarf', clearing: 'thicket', x: 26, y: 0.6 }],
    node: { x: 0.58, y: 0.86 },
  },
  // The mountain cave (MATT, 2026-12-21): the shadow was a pterodactyl, and it
  // hides here. Dark, narrow; the nest sits on a ledge so the reveal is earned.
  cave: {
    id: 'cave', name: 'the mountain cave', tint: tint('#05060e', '#1a1030', '#0a0818', '#120e1c', '#241a3a'),
    width: 26, entryX: 1,
    ground: [{ x: 0, w: 26 }],
    platforms: [{ x: 17, w: 4, top: 2.0 }],
    water: [],
    exits: [{ x: 0, to: 'thicket', appear: 33 }],
    clues: [{
      id: 'nest', label: 'the pterodactyl nest', clearing: 'cave', x: 19, y: 2.2,
      foundMsg: 'Found: the pterodactyl nest. Wings in the dark — the shadow that took your family was never a shadow at all.',
    }],
    node: { x: 0.74, y: 0.94 },
  },
};

export const CLEARING_IDS: ClearingId[] = ['cliff', 'den', 'glade', 'hollow', 'stream', 'thicket', 'cave'];

export function sceneOf(state: FoxState): Scene {
  return SCENES[state.clearing];
}

export function allClues(): ClueDef[] {
  return CLEARING_IDS.flatMap((id) => SCENES[id].clues);
}

/** Opening cutscene timing (seconds). The shadow crosses, the screech, the fall. */
export const INTRO_SHADOW_T = 1.1;
export const INTRO_FALL_T = 2.3;

export function startFox(): FoxState {
  return {
    mode: 'side',
    phase: 'intro',
    introT: 0,
    clearing: 'cliff',
    x: SCENES.cliff.entryX,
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
    message: 'The cliff above the den. Family scent on the wind — your kit, your mother.',
    bird: { x: SCENES.den.node.x, y: SCENES.den.node.y },
  };
}

/**
 * The opening cutscene (MATT, 2026-12-21): a scary flying creature separates the
 * fox from its family and drives it off a cliff. It recovers from the fall fine but
 * has lost its family. Input is locked; the timeline scripts the shadow, the screech,
 * the fall, and the landing in the den clearing.
 */
function stepIntro(state: FoxState, dt: number): FoxState {
  const introT = state.introT + dt;
  if (introT < INTRO_SHADOW_T) {
    return { ...state, introT, message: 'A shadow crosses the sun — wings, huge; a screech that shakes the stones.' };
  }
  if (introT < INTRO_FALL_T) {
    return { ...state, introT, message: 'The creature banks for another pass. The family scent is gone. The ground drops away.' };
  }
  // Driven off: the fall is scripted gravity until the valley floor catches it.
  const vy = state.vy - GRAVITY * dt;
  const y = state.y + vy * dt;
  if (y <= FALL_DEATH) {
    return {
      ...state,
      phase: 'play',
      introT,
      clearing: 'den',
      x: SCENES.den.entryX,
      y: 0,
      vy: 0,
      onGround: true,
      airTime: 0,
      jumpBuffer: 0,
      bird: { x: SCENES.den.node.x, y: SCENES.den.node.y },
      message: 'You land, aching but whole. The ridge is behind you. The family is gone.',
    };
  }
  return { ...state, introT, y, vy, onGround: false, message: 'Falling — the cliff opens under you.' };
}

function groundedAt(scene: Scene, x: number): boolean {
  return scene.ground.some((g) => x >= g.x - 0.001 && x <= g.x + g.w + 0.001);
}

function overWater(scene: Scene, x: number): boolean {
  return scene.water.some((wseg) => x >= wseg.x && x <= wseg.x + wseg.w);
}

export function connected(a: ClearingId, b: ClearingId): boolean {
  if (a === b) return false;
  // oneWay exits (the cliff fall) are not travel routes: the bird map never offers
  // a way back up to a place the story has already taken away.
  const direct = SCENES[a].exits.some((e) => e.to === b && !e.oneWay);
  const back = SCENES[b].exits.some((e) => e.to === a && !e.oneWay);
  return direct || back;
}

export interface Input { move: -1 | 0 | 1; jump: boolean; lift?: -1 | 0 | 1 }

/** Advance the fox by dt seconds. In bird mode the same input flies the bird. */
export function stepFox(state: FoxState, dt: number, input: Input): FoxState {
  if (state.ended) return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.phase === 'intro') {
    // The opening cutscene locks input. A state that jumps the fox off the cliff
    // (a test, a save) skips straight to play.
    if (state.clearing !== 'cliff') return { ...state, phase: 'play' };
    return stepIntro(state, dt);
  }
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
        ? 'Every trace gathered: the den smells of family again — kits, and the mother’s voice. The mountain cave stands empty; the pterodactyl keeps its own counsel.'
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

/** Toggle side/bird. Frozen once ended, and frozen through the opening cutscene. */
export function toggleFox(state: FoxState): FoxState {
  if (state.ended || state.phase === 'intro') return state;
  if (state.mode === 'side') {
    const n = SCENES[state.clearing].node;
    return { ...state, mode: 'bird', bird: { x: n.x, y: n.y }, message: 'The fox sits. Up and away: every clearing at a glance.' };
  }
  return { ...state, mode: 'side', message: 'Down among the ferns.' };
}

/** Sniff for a clue. Side view only; content clues never appear in bird mode. */
export function sniffFox(state: FoxState): FoxState {
  if (state.ended || state.mode !== 'side' || state.phase === 'intro') return state;
  const clue = sceneOf(state).clues.find((c) =>
    !state.found.includes(c.id) && Math.abs(c.x - state.x) <= SNIFF_DX && Math.abs(c.y - state.y) <= SNIFF_DY);
  if (!clue) return { ...state, message: 'Only pine needles and wind.' };
  const found = [...state.found, clue.id];
  const left = allClues().length - found.length;
  return { ...state, found, message: clue.foundMsg ?? `Found: ${clue.label}. ${left} left.` };
}

/**
 * The two story objectives (MATT, 2026-12-21): the mystery of the flying creature,
 * and the search for the missing family. Bird mode shows these as hints — where the
 * remaining traces live, never the exact spot.
 */
export interface Objective { id: 'creature' | 'family'; label: string; hint: string; done: boolean }

export function objectives(state: FoxState): Objective[] {
  const has = (id: string) => state.found.includes(id);
  const creatureDone = has('nest');
  const familyDone = has('footprints') && has('scarf');
  return [
    {
      id: 'creature',
      label: 'The flying creature',
      done: creatureDone,
      hint: creatureDone
        ? 'The pterodactyl roosts in the mountain cave, east of the thicket. The mystery is answered.'
        : has('feather')
          ? 'A feather from above. Something with wings is watching the clearings — look high, look dark.'
          : 'Something with wings took the scent of your family. Look up.',
    },
    {
      id: 'family',
      label: 'The missing family',
      done: familyDone,
      hint: familyDone
        ? 'Their tracks lead home. The search ends where it began — at the den.'
        : [has('footprints') ? null : 'Old tracks in the stream bed.', has('scarf') ? null : 'A torn scarf in the thicket.']
            .filter(Boolean).join(' · '),
    },
  ];
}
/**
 * Fox adventure (F316) v2 — pure state reducers. No meshes, no clocks, no browser state.
 *
 * Shape (MATT, 2026-12-18): the side-scroller is the play surface — platforming and
 * puzzle solving, hand-authored per clearing. The bird view was a drawn map here
 * until 2026-12-29, when the island took its place (island.ts); game.ts joins the two.
 * Clues of the side view are found only by sniffing in it, on the exact spot.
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

import { DOWN, LEAP as DOWN_FOR, NEEDED, callOut, over, stepFinale, told, wake, type Finale } from './finale';

export type Phase = 'intro' | 'play';
export type ClearingId = 'cliff' | 'den' | 'glade' | 'hollow' | 'stream' | 'thicket' | 'cave';

export interface Platform { x: number; w: number; top: number }
export interface Segment { x: number; w: number }
/** 'out' is a walk's end where no other place begins: from there it is the island, seen from above. */
export interface ExitDef { x: number; to: ClearingId | 'out'; appear: number; hidden?: boolean; minY?: number; oneWay?: boolean }
export interface ClueDef { id: string; label: string; clearing: ClearingId; x: number; y: number }
/** A pressure plate in the side view. Orders run 1..n; the sequence is the puzzle. */
export interface PlateDef { id: string; x: number; order: number }

export interface Scene {
  id: ClearingId;
  name: string;
  tint: { skyTop: string; skyBot: string; fog: string; ground: string; grass: string };
  width: number;
  entryX: number;
  ground: Segment[];
  platforms: Platform[];
  water: Segment[];
  exits: ExitDef[];
  clues: ClueDef[];
  /** Pressure-plate sequence puzzle (side view). Absent = no puzzle. */
  plates?: PlateDef[];
  /** X of the stone gate the completed sequence opens. Absent = no gate. */
  gateX?: number;
}

export interface FoxState {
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
  /** It has just walked off an end that leads outside. */
  out?: boolean;
  ended: boolean;
  /** The end of the story, once the nest has woken. */
  finale: Finale | null;
  message: string;
}

export const GRAVITY = 18;
export const JUMP_V = 9;
export const MOVE_SPEED = 5.5;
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
  // scripts the fall into the den; the exit is one-way so there is
  // no way back up.
  cliff: {
    id: 'cliff', name: 'the cliff', tint: tint('#160d1c', '#7a3a4a', '#2a1420', '#1a1216', '#3a2a30'),
    width: 20, entryX: 8,
    ground: [{ x: 0, w: 16 }],
    platforms: [],
    water: [],
    exits: [{ x: 16, to: 'den', appear: 6, oneWay: true }],
    clues: [],
  },
  den: {
    id: 'den', name: 'the den clearing', tint: tint('#2b1d33', '#8a4a3a', '#3a2438', '#241a20', '#4a3a30'),
    width: 34, entryX: 6,
    ground: [{ x: 0, w: 34 }],
    platforms: [{ x: 14, w: 4, top: 2.0 }, { x: 22, w: 3, top: 3.3 }],
    water: [],
    exits: [{ x: 34, to: 'out', appear: 33 }], // the sea; the island is the way across it
    clues: [],
  },
  glade: {
    id: 'glade', name: 'the bright glade', tint: tint('#123a4a', '#7fb0a0', '#1d4a52', '#1c2a24', '#3f6a4a'),
    width: 34, entryX: 2,
    ground: [{ x: 0, w: 34 }],
    platforms: [{ x: 15, w: 3, top: 2.0 }, { x: 21, w: 3, top: 3.4 }, { x: 28, w: 4, top: 2.2 }],
    water: [],
    exits: [
      { x: 0, to: 'stream', appear: 30 },
      { x: 34, to: 'out', appear: 33 }, // the far east shore
      // Hidden path, over the ridge to the north: only reachable from the high ledge (minY gate).
      { x: 31, to: 'thicket', appear: 36, hidden: true, minY: 2.0 },
    ],
    clues: [{ id: 'feather', label: 'a loose feather', clearing: 'glade', x: 22.5, y: 4.0 }],
  },
  hollow: {
    id: 'hollow', name: 'the hollow', tint: tint('#1a1430', '#5a3a6a', '#241a3a', '#20182a', '#4a3a5a'),
    width: 28, entryX: 1,
    ground: [{ x: 0, w: 12 }, { x: 15, w: 5 }, { x: 23, w: 5 }],
    platforms: [{ x: 12, w: 3, top: 1.6 }, { x: 19.5, w: 3.5, top: 1.8 }],
    water: [],
    exits: [
      { x: 0, to: 'out', appear: 1 },
      { x: 28, to: 'stream', appear: 1 },
    ],
    clues: [],
  },
  stream: {
    id: 'stream', name: 'the stream', tint: tint('#0a1e33', '#2a5a7a', '#0e2a44', '#16222c', '#2a5a5a'),
    width: 31, entryX: 1,
    ground: [{ x: 0, w: 8 }, { x: 12, w: 6 }, { x: 23, w: 8 }],
    platforms: [{ x: 8, w: 4, top: 1.4 }, { x: 18, w: 5, top: 1.8 }],
    water: [{ x: 8, w: 4 }, { x: 18, w: 5 }],
    exits: [
      { x: 0, to: 'hollow', appear: 27 },
      { x: 31, to: 'glade', appear: 1 },
    ],
    clues: [{ id: 'footprints', label: 'old footprints', clearing: 'stream', x: 28, y: 0.6 }],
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
  },
  thicket: {
    id: 'thicket', name: 'the thicket', tint: tint('#060d12', '#12332a', '#0a1a16', '#101c18', '#1e4a34'),
    width: 40, entryX: 1,
    ground: [{ x: 0, w: 14 }, { x: 17, w: 23 }],
    platforms: [{ x: 14, w: 3, top: 1.6 }],
    water: [{ x: 14, w: 3 }],
    exits: [
      // The mountain cave: the pterodactyl's roost (MATT, 2026-12-21 story spine). Its door is at the west end.
      { x: 0, to: 'cave', appear: 25 },
      { x: 40, to: 'out', appear: 39 },
    ],
    clues: [{ id: 'scarf', label: 'a torn scarf', clearing: 'thicket', x: 26, y: 0.6 }],
  },
  // The mountain cave (MATT, 2026-12-21): the shadow was a pterodactyl, and it
  // hides here. Dark, narrow; the nest sits on a ledge so the reveal is earned.
  cave: {
    id: 'cave', name: 'the mountain cave', tint: tint('#05060e', '#1a1030', '#0a0818', '#120e1c', '#241a3a'),
    width: 26, entryX: 25, // it comes in from the east, as it does through the door
    ground: [{ x: 0, w: 26 }],
    platforms: [{ x: 5, w: 4, top: 2.0 }],
    water: [],
    exits: [{ x: 26, to: 'thicket', appear: 1 }],
    clues: [{ id: 'nest', label: 'the pterodactyl nest', clearing: 'cave', x: 6, y: 2.2 }],
  },
};

const NEST_X = 6, STAND_X = 8.7, BREATHING_X = 16;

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
/** It runs to the edge and leaps: far enough out that no part of it passes through the rock (Matt, 2026-12-29). */
export const CLIFF_EDGE = 16;
const LEAP = { vx: 3, vy: 4.5 };

export function startFox(): FoxState {
  return {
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
    ended: false,
    finale: null,
    message: 'The cliff above the den. Family scent on the wind — your brother, your mother.',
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
    const ran = (introT - INTRO_SHADOW_T) / (INTRO_FALL_T - INTRO_SHADOW_T), from = SCENES.cliff.entryX;
    return { ...state, introT, x: from + (CLIFF_EDGE - from) * ran, message: 'The creature banks for another pass. The family scent is gone. The ground drops away, down to the sea.' };
  }
  // Driven off: over the edge in a leap, then gravity until the sea catches it.
  const vy = (state.onGround ? LEAP.vy : state.vy) - GRAVITY * dt;
  const x = (state.onGround ? CLIFF_EDGE : state.x) + LEAP.vx * dt;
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
      message: 'The sea takes you, and gives you back by the old den, aching but whole. The family is gone.',
    };
  }
  return { ...state, introT, x, y, vy, onGround: false, message: 'Over the edge, and the ground is gone.' };
}

function groundedAt(scene: Scene, x: number): boolean {
  return scene.ground.some((g) => x >= g.x - 0.001 && x <= g.x + g.w + 0.001);
}

function overWater(scene: Scene, x: number): boolean {
  return scene.water.some((wseg) => x >= wseg.x && x <= wseg.x + wseg.w);
}

export interface Input { move: -1 | 0 | 1; jump: boolean }

/** Advance the fox by dt seconds. */
export function stepFox(state: FoxState, dt: number, input: Input): FoxState {
  if (state.ended) return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.finale) return stepEnd(state, state.finale, dt);
  if (state.phase === 'intro') {
    // The opening cutscene locks input. A state that jumps the fox off the cliff
    // (a test, a save) skips straight to play.
    if (state.clearing !== 'cliff') return { ...state, phase: 'play' };
    return stepIntro(state, dt);
  }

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
      if (e.to === 'out') return { ...state, x: e.appear, y: 0, vy: 0, onGround: true, airTime: 0, jumpBuffer: 0, plateProgress, plateHit, gateOpen, out: true };
      const next = SCENES[e.to];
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
        message: next.name + '.',
      };
    }
  }

  // The nest wakes for a fox that has climbed to it; on the way there, something can be heard.
  if (state.clearing === 'cave') {
    if (onGround && y > 1 && Math.abs(x - NEST_X) <= 2.6) return wakeNest({ ...state, x, y, vy: 0, onGround, facing: -1 });
    if (state.x >= BREATHING_X && x < BREATHING_X) plateMsg = 'Something breathes in the dark ahead. Slow, and very large.';
  }

  return { ...state, x, y, vy, onGround, facing, airTime, jumpBuffer, plateProgress, plateHit, gateOpen, message: plateMsg ?? state.message };
}

/** What a place smells of when there is nothing to find on the spot. */
export const AIR: Record<ClearingId, string> = {
  cliff: 'Wind.',
  den: 'Old fur and cold earth. Nobody has slept here since.',
  glade: 'Warm grass and blossom. Bees, and no foxes.',
  hollow: 'Wet bark and mushrooms. Something with too many legs.',
  stream: 'Cold water and moss. The stream has washed the rest away.',
  thicket: 'Pine needles and wind, and no telling which is which.',
  cave: 'Damp stone and old smoke.',
};
/** The same, once the flowers have opened round the white tree. */
export const FLOWERS = 'Flowers, three rings deep. They have covered every other smell.';
const FAINT: Record<string, string> = { feather: 'something that flies', footprints: 'wet fur, all four of them', scarf: 'wool, and your sister', nest: 'leather wings' };

/** Sniff for a clue, on its spot. From further off, the nose says which way. `air` is what the place smells of just now. */
export function sniffFox(state: FoxState, air = AIR[state.clearing]): FoxState {
  if (state.ended || state.phase === 'intro' || state.finale) return state;
  const left = sceneOf(state).clues.filter((c) => !state.found.includes(c.id));
  const clue = left.find((c) => Math.abs(c.x - state.x) <= SNIFF_DX && Math.abs(c.y - state.y) <= SNIFF_DY);
  if (!clue) {
    const c = left[0];
    if (!c) return { ...state, message: air };
    const side = Math.abs(c.x - state.x) <= SNIFF_DX ? '' : c.x > state.x ? 'to the east' : 'to the west', high = c.y - state.y > SNIFF_DY ? 'high up' : '';
    return { ...state, message: `${air.split('. ')[0].replace(/\.$/, '')}. And faintly, ${FAINT[c.id]}: ${[high, side].filter(Boolean).join(', ') || 'close by'}.` };
  }
  if (clue.id === 'nest') return wakeNest(state);
  const found = [...state.found, clue.id];
  return { ...state, found, message: `Found: ${clue.label}. ${allClues().length - found.length} left.` };
}

const wakeNest = (state: FoxState): FoxState => { const finale = wake(); return { ...state, finale, found: state.found.includes('nest') ? state.found : [...state.found, 'nest'], message: told(finale) }; };
/** The fox gives it room, and watches. */
function stepEnd(state: FoxState, f: Finale, dt: number): FoxState {
  const finale = stepFinale(f, dt), to = STAND_X - state.x, p = finale.calls >= NEEDED ? Math.min(1, Math.max(0, (finale.since - DOWN) / DOWN_FOR)) : 0;
  // Down from the ledge in one leap, to stand among them.
  if (p > 0) return { ...state, finale, x: STAND_X + p * 1.4, y: 2 * (1 - p) + Math.sin(p * Math.PI) * 1.2, vy: p < 1 ? 5 - p * 12 : 0, onGround: p >= 1, facing: p < 1 ? 1 : -1, ended: over(finale), message: told(finale) };
  return { ...state, finale, x: state.x + Math.sign(to) * Math.min(Math.abs(to), dt * 2), facing: -1, ended: over(finale), message: told(finale) };
}
/** Its voice, which only the end of the story asks for from the side. */
export function callFox(state: FoxState): FoxState {
  if (!state.finale || state.ended) return state;
  const finale = callOut(state.finale);
  return finale === state.finale ? state : { ...state, finale, message: told(finale) };
}

/**
 * The two story objectives (MATT, 2026-12-21): the mystery of the flying creature,
 * and the search for the missing family. The pages show these as hints — where the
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
        ? 'A pterodactyl, in the mountain cave, west of the thicket. It has a nest to keep.'
        : has('feather')
          ? 'A feather from above. Something with wings is watching the clearings — look high, look dark.'
          : 'Something with wings took the scent of your family. Look up.',
    },
    {
      id: 'family',
      label: 'The missing family',
      done: familyDone,
      hint: familyDone
        ? 'All four went up to the mountain, on their own feet. Find a way in.'
        : [has('footprints') ? null : 'Old tracks in the stream bed.', has('scarf') ? null : 'A torn scarf in the thicket.']
            .filter(Boolean).join(' · '),
    },
  ];
}
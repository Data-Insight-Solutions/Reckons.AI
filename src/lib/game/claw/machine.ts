/**
 * Claw machine (F326) — pure state reducers. No meshes, no clocks, no browser state.
 *
 * An arcade claw machine: slide the claw, drop it, lift a prize or nothing.
 * Fixed camera is the decided staging (MATT, 2026-12-18: 'fixed for soccer and
 * claw'); this file owns the rules only — the page renders the diorama.
 *
 * First-draft grip rule is deterministic, not random: the claw grabs the nearest
 * prize within GRIP_RADIUS of its x, and nothing else. A grip-strength/slip
 * model would need a seeded RNG to stay testable; that is a tuning decision,
 * not a missing feature of this draft.
 *
 * Open question for Matt (recorded as a kb question): are prizes portable game
 * entities of an editable example space (the Spell Canvas pattern), or is the
 * machine itself the editable entity? This draft uses literal prize strings.
 */

export type Phase = 'aim' | 'descend' | 'lift' | 'result';

export interface Prize {
  id: string;
  label: string;
  x: number;
  color: string;
  /** Rendering hint only; the rules never read it. */
  shape: 'sphere' | 'box' | 'cylinder';
}

export interface ClawState {
  phase: Phase;
  clawX: number;
  clawY: number;
  grabbed: Prize | null;
  collected: string[];
  message: string;
}

export const PRIZES: readonly Prize[] = [
  { id: 'gummy-bear', label: 'gummy bear', x: -3.6, color: '#7dc95e', shape: 'sphere' },
  { id: 'candy-apple', label: 'candy apple', x: -2.1, color: '#d4453f', shape: 'sphere' },
  { id: 'clay-dino', label: 'clay dinosaur', x: -0.5, color: '#5e8fd4', shape: 'box' },
  { id: 'marble', label: 'glass marble', x: 1.0, color: '#9ad4d4', shape: 'sphere' },
  { id: 'bouncy-ball', label: 'bouncy ball', x: 2.5, color: '#e0a53e', shape: 'sphere' },
  { id: 'paper-star', label: 'paper star', x: 3.9, color: '#d4c95e', shape: 'cylinder' },
];

export const CLAW_SPEED = 5.5;      // units/second, sliding
export const DROP_SPEED = 3.5;      // units/second, descending
export const LIFT_SPEED = 2.8;      // units/second, lifting
export const TOP_Y = 6.4;           // claw rest height
export const FLOOR_Y = 0.55;        // claw height when closed on the prize bed
export const GRIP_RADIUS = 0.6;     // how close the claw x must be to a prize.
                                     // Prize spacing is ~1.4-1.6, so the midpoints
                                     // between neighbours are ungrabbable — the
                                     // miss is a real failure mode, not decoration.
export const X_MIN = -4.2;
export const X_MAX = 4.2;

export function startClaw(): ClawState {
  return {
    phase: 'aim',
    clawX: 0,
    clawY: TOP_Y,
    grabbed: null,
    collected: [],
    message: 'Slide the claw over a prize, then drop.',
  };
}

function clampX(x: number): number {
  return Math.min(X_MAX, Math.max(X_MIN, x));
}

/** Slide the claw. Only legal while aiming; frozen in every other phase. */
export function moveClaw(state: ClawState, dt: number, dir: -1 | 0 | 1): ClawState {
  if (state.phase !== 'aim' || dir === 0) return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  const x = clampX(state.clawX + dir * CLAW_SPEED * dt);
  if (x === state.clawX) return state;
  return { ...state, clawX: x };
}

/** Drop the claw. Legal from aim (first drop) and result (replay). */
export function dropClaw(state: ClawState): ClawState {
  if (state.phase !== 'aim' && state.phase !== 'result') return state;
  if (state.collected.length === PRIZES.length) return state;
  return {
    ...state,
    phase: 'descend',
    grabbed: null,
    message: 'The claw goes down.',
  };
}

/** Advance the descent/lift phases by dt seconds. No-op otherwise. */
export function step(state: ClawState, dt: number): ClawState {
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.phase === 'descend') {
    const y = Math.max(FLOOR_Y, state.clawY - DROP_SPEED * dt);
    if (y > FLOOR_Y) return { ...state, clawY: y };
    // Claw reached the prize bed: resolve the grab deterministically.
    const prize = nearestPrize(state.clawX);
    return {
      ...state,
      phase: 'lift',
      clawY: FLOOR_Y,
      grabbed: prize,
      message: prize ? `The claw closes on the ${prize.label}.` : 'The claw closes on nothing.',
    };
  }
  if (state.phase === 'lift') {
    const y = Math.min(TOP_Y, state.clawY + LIFT_SPEED * dt);
    if (y < TOP_Y) return { ...state, clawY: y };
    // Claw is home. Bank the prize or keep it empty.
    if (!state.grabbed) {
      return { ...state, phase: 'result', clawY: TOP_Y, message: 'Nothing but air. The machine keeps its secrets.' };
    }
    const collected = [...state.collected, state.grabbed.id];
    const empty = collected.length === PRIZES.length;
    return {
      ...state,
      phase: 'result',
      clawY: TOP_Y,
      grabbed: null,
      collected,
      message: empty
        ? 'The prize bed is empty. The machine relents — play again.'
        : `You got the ${state.grabbed.label}. ${PRIZES.length - collected.length} left.`,
    };
  }
  return state;
}

function nearestPrize(x: number): Prize | null {
  let best: Prize | null = null;
  let bestDist = Infinity;
  for (const prize of PRIZES) {
    const d = Math.abs(prize.x - x);
    if (d <= GRIP_RADIUS && d < bestDist) {
      best = prize;
      bestDist = d;
    }
  }
  return best;
}
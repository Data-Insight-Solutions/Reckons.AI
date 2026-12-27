/**
 * Claw machine (F326) — pure state reducers. No meshes, no clocks, no browser state.
 *
 * An arcade claw machine: slide the claw, drop it, lift a prize or nothing.
 * Fixed camera is the decided staging (MATT, 2026-12-18: 'fixed for soccer and
 * claw'); this file owns the rules only — the page renders the diorama.
 *
 * Physics (MATT, 2026-12-18: 'claw game needs to be realistic physics and much
 * harder'). All deterministic — no RNG anywhere, so the machine stays testable:
 *
 *  - The trolley is a driven pendulum. Every change of slide speed jerks the
 *    claw head sideways (semi-implicit Euler, damped, hard-stopped at
 *    SWING_MAX). Pressing a slide key kicks the swing; letting go makes it
 *    settle. Drop while the head swings over a heavy prize and it slips.
 *  - The claw grabs the prize nearest its TIP (clawX + CABLE_LEN·sin(swing)),
 *    within GRIP_RADIUS. A swinging claw grabs what the tip reaches, not what
 *    the trolley sits over.
 *  - Heavy prizes slip. Each prize has a weight; a prize heavier than 1
 *    accumulates grip-slip during the lift at a rate of (weight − 1) scaled by
 *    how far off-centre the grab was. Grip dead-centre and even the glass
 *    marble holds; drop it swinging and it rolls back onto the bed.
 *  - Lift speed scales down with weight (the cable strains).
 *
 * Open question for Matt (recorded as a kb question): are prizes portable game
 * entities of an editable example space (the Spell Canvas pattern), or is the
 * machine itself the editable entity? This draft uses literal prize strings.
 */

import type { ToyKind } from '../objects/toys';

export type Phase = 'aim' | 'descend' | 'lift' | 'result';

export interface Prize {
  id: string;
  label: string;
  x: number;
  color: string;
  /**
   * Slip mass. Only prizes heavier than 1 can slip; the heavier, the faster
   * they slip when off-centre, and the slower the lift. Paper star (0.6) is
   * the freebie, glass marble (2.8) the boss.
   */
  weight: number;
  /** Which toy builder renders it; the rules never read it. */
  toy: ToyKind;
}

export interface ClawState {
  phase: Phase;
  clawX: number;
  clawY: number;
  /** Pendulum angle of the claw head, radians, + = tip to the right. */
  swing: number;
  /** Pendulum angular velocity, rad/s. */
  swingV: number;
  /** Trolley slide speed the drive model is tracking (units/s). */
  trolleyV: number;
  /** Off-centre distance of the grab at the moment the claw closed. */
  gripOff: number;
  /** Grip-slip accumulated during the lift, 0..1. Reaches 1 = the prize drops. */
  slip: number;
  grabbed: Prize | null;
  collected: string[];
  message: string;
}

export const PRIZES: readonly Prize[] = [
  { id: 'gummy-bear', label: 'gummy bear', x: -3.6, color: '#7dc95e', weight: 1.0, toy: 'bear' },
  { id: 'candy-apple', label: 'candy apple', x: -2.1, color: '#d4453f', weight: 1.6, toy: 'apple' },
  { id: 'clay-dino', label: 'clay dinosaur', x: -0.5, color: '#5e8fd4', weight: 2.2, toy: 'dino' },
  { id: 'marble', label: 'glass marble', x: 1.0, color: '#9ad4d4', weight: 2.8, toy: 'marble' },
  { id: 'bouncy-ball', label: 'bouncy ball', x: 2.5, color: '#e0a53e', weight: 1.1, toy: 'ball' },
  { id: 'paper-star', label: 'paper star', x: 3.9, color: '#d4c95e', weight: 0.6, toy: 'star' },
];

export const CLAW_SPEED = 5.5;      // units/second, sliding
export const DROP_SPEED = 3.5;      // units/second, descending
export const LIFT_SPEED = 2.8;      // units/second, lifting (light prizes)
export const TOP_Y = 6.4;           // claw rest height
export const FLOOR_Y = 0.55;        // claw height when closed on the prize bed
export const GRIP_RADIUS = 0.6;     // how close the claw tip must be to a prize.
                                     // Prize spacing is ~1.4-1.6, so the midpoints
                                     // between neighbours are ungrabbable — the
                                     // miss is a real failure mode, not decoration.
export const X_MIN = -4.2;
export const X_MAX = 4.2;

/** Pendulum length of the claw head (physics + rendered tip offset). */
export const CABLE_LEN = 1.2;
/** Hard stop of the swing, radians — the cable stoppers. */
export const SWING_MAX = 0.55;
/** Gravity of the swing model, units/s². */
export const GRAVITY = 9.8;
/** Velocity damping of the swing, 1/s. */
export const SWING_DAMP = 1.5;
/** Slip rate per unit of (weight − 1) per unit of off-centre ratio. */
export const SLIP_K = 0.9;
/** Off-centre ratio the grip tolerates before slip starts. */
export const SLIP_TOLERANCE = 0.15;
/** Lift-speed penalty per unit of weight above 1. */
export const LIFT_WEIGHT_K = 0.45;

export function startClaw(): ClawState {
  return {
    phase: 'aim',
    clawX: 0,
    clawY: TOP_Y,
    swing: 0,
    swingV: 0,
    trolleyV: 0,
    gripOff: 0,
    slip: 0,
    grabbed: null,
    collected: [],
    message: 'Slide the claw over a prize, then drop.',
  };
}

function clampX(x: number): number {
  return Math.min(X_MAX, Math.max(X_MIN, x));
}

/**
 * Semi-implicit Euler step of the damped driven pendulum, hard-stopped at
 * ±SWING_MAX. `drive` is the trolley acceleration (units/s²) this instant.
 */
function pendulum(swing: number, swingV: number, drive: number, dt: number): [number, number] {
  const acc =
    -(GRAVITY / CABLE_LEN) * Math.sin(swing)
    - (drive / CABLE_LEN) * Math.cos(swing)
    - SWING_DAMP * swingV;
  let v = swingV + acc * dt;
  let th = swing + v * dt;
  if (th > SWING_MAX) { th = SWING_MAX; if (v > 0) v = 0; }
  else if (th < -SWING_MAX) { th = -SWING_MAX; if (v < 0) v = 0; }
  return [th, v];
}

/**
 * Slide the trolley. Only legal while aiming; frozen in every other phase.
 * dir = 0 is legal too: it lets the swing settle after a release. Any change
 * of slide speed jerks the pendulum (the trolley's inertia).
 */
export function moveClaw(state: ClawState, dt: number, dir: -1 | 0 | 1): ClawState {
  if (state.phase !== 'aim') return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  const targetV = dir * CLAW_SPEED;
  const x = clampX(state.clawX + targetV * dt);
  const actualV = (x - state.clawX) / dt;
  const [swing, swingV] = pendulum(state.swing, state.swingV, (actualV - state.trolleyV) / dt, dt);
  return { ...state, clawX: x, trolleyV: actualV, swing, swingV };
}

/** Drop the claw. Legal from aim (first drop) and result (replay). */
export function dropClaw(state: ClawState): ClawState {
  if (state.phase !== 'aim' && state.phase !== 'result') return state;
  if (state.collected.length === PRIZES.length) return state;
  return {
    ...state,
    phase: 'descend',
    grabbed: null,
    trolleyV: 0,
    gripOff: 0,
    slip: 0,
    message: 'The claw goes down.',
  };
}

/** Advance the descent/lift phases by dt seconds. No-op otherwise. */
export function step(state: ClawState, dt: number): ClawState {
  if (!Number.isFinite(dt) || dt <= 0) return state;
  if (state.phase === 'descend') {
    // The pendulum keeps swinging while the cable pays out.
    const [swing, swingV] = pendulum(state.swing, state.swingV, 0, dt);
    const y = Math.max(FLOOR_Y, state.clawY - DROP_SPEED * dt);
    if (y > FLOOR_Y) return { ...state, clawY: y, swing, swingV };
    // Claw reached the prize bed: the grab resolves at the TIP, not the trolley.
    const tipX = state.clawX + CABLE_LEN * Math.sin(swing);
    const prize = nearestPrize(tipX);
    return {
      ...state,
      phase: 'lift',
      clawY: FLOOR_Y,
      swing,
      swingV,
      grabbed: prize,
      gripOff: prize ? Math.abs(tipX - prize.x) : 0,
      slip: 0,
      message: prize ? `The claw closes on the ${prize.label}.` : 'The claw closes on nothing.',
    };
  }
  if (state.phase === 'lift') {
    const [swing, swingV] = pendulum(state.swing, state.swingV, 0, dt);
    const weight = state.grabbed ? state.grabbed.weight : 1;
    // Grip-slip: only prizes heavier than the grip budget slip, and only when
    // the grab was off-centre beyond the tolerance.
    let slip = state.slip;
    if (state.grabbed && weight > 1) {
      const rate = (weight - 1) * SLIP_K * Math.max(0, state.gripOff / GRIP_RADIUS - SLIP_TOLERANCE);
      slip += rate * dt;
      if (slip >= 1) {
        return {
          ...state,
          phase: 'result',
          clawY: TOP_Y,
          swing,
          swingV,
          grabbed: null,
          slip: 0,
          message: `The ${state.grabbed.label} slips from the claw and rolls back onto the bed.`,
        };
      }
    }
    const speed = LIFT_SPEED / (1 + LIFT_WEIGHT_K * Math.max(0, weight - 1));
    const y = Math.min(TOP_Y, state.clawY + speed * dt);
    if (y < TOP_Y) return { ...state, clawY: y, swing, swingV, slip };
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
      slip: 0,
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
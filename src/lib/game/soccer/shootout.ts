/**
 * Soccer shootout rules (F315). Pure state reducers: no meshes, no clocks, no browser state.
 *
 * Decided shape (MATT, 2026-11-27 / 2026-12-18): fixed camera, 2D-readable diorama staging.
 * Aim, set power and shoot at a goal with a moving keeper; five-shot round with a visible
 * trajectory and score, keyboard and touch controls, and restart.
 */

export type Phase = 'aim' | 'flight' | 'result' | 'final';
export type ShotResult = 'goal' | 'saved' | 'over' | 'wide' | 'short' | 'post';

export interface Ball {
  x: number;   // lateral, 0 = centre
  y: number;   // height above the grass
  z: number;   // distance to the goal line, starts at BALL_START_Z
  vx: number;
  vy: number;
  vz: number;  // negative: toward the goal
}

export interface ShootoutState {
  phase: Phase;
  shot: number;            // shots taken so far (0..SHOTS_PER_ROUND)
  goals: number;
  aim: number;             // azimuth radians, clamped to ±AIM_MAX
  power: number;           // 0..1
  ball: Ball;
  keeperX: number;
  flightTime: number;
  lastResult: ShotResult | null;
  message: string;
}

export const SHOTS_PER_ROUND = 5;
export const GOAL_HALF_WIDTH = 3.66;
export const CROSSBAR = 2.44;
export const BALL_START_Z = 11;
export const AIM_MAX = Math.atan2(GOAL_HALF_WIDTH, BALL_START_Z) * 0.95; // just inside the posts
export const KEEPER_REACH = 0.9;
export const KEEPER_SPEED = 6;
export const KEEPER_REACTION = 0.2;
export const GRAVITY = 9.8;
export const ELEVATION = (14 * Math.PI) / 180;
const MIN_V0 = 10, MAX_V0 = 30;

export function clampAim(aim: number): number {
  return Math.max(-AIM_MAX, Math.min(AIM_MAX, aim));
}

export function startShootout(): ShootoutState {
  return {
    phase: 'aim', shot: 0, goals: 0, aim: 0, power: 0.6,
    ball: { x: 0, y: 0.11, z: BALL_START_Z, vx: 0, vy: 0, vz: 0 },
    keeperX: 0, flightTime: 0, lastResult: null,
    message: 'Five shots. Aim, set power, shoot. The keeper has learned the centre.',
  };
}

export function setAim(state: ShootoutState, aim: number): ShootoutState {
  if (state.phase !== 'aim') return state;
  return { ...state, aim: clampAim(aim) };
}

export function setPower(state: ShootoutState, power: number): ShootoutState {
  if (state.phase !== 'aim') return state;
  return { ...state, power: Math.max(0, Math.min(1, power)) };
}

export function shoot(state: ShootoutState): ShootoutState {
  if (state.phase !== 'aim') return state;
  const v0 = MIN_V0 + state.power * (MAX_V0 - MIN_V0);
  const vh = v0 * Math.cos(ELEVATION);
  return {
    ...state, phase: 'flight', flightTime: 0, lastResult: null,
    ball: {
      x: 0, y: 0.11, z: BALL_START_Z,
      vx: vh * Math.sin(state.aim),
      vy: v0 * Math.sin(ELEVATION),
      vz: -vh * Math.cos(state.aim),
    },
    message: state.power < 0.25 ? 'A gentle one.' : state.power > 0.85 ? 'Through it!' : '',
  };
}

function restBall(ball: Ball): boolean {
  return ball.y <= 0.001 && Math.abs(ball.vy) < 0.5 && Math.hypot(ball.vx, ball.vz) < 0.8;
}

/** Resolve the moment the ball crosses the goal line plane (z <= 0). */
function resolveCrossing(state: ShootoutState, x: number, y: number): ShootoutState {
  let result: ShotResult;
  let message: string;
  if (Math.abs(x) > GOAL_HALF_WIDTH + 0.1) { result = 'wide'; message = 'Wide. The flags know.'; }
  else if (y > CROSSBAR) { result = 'over'; message = 'Over the bar.'; }
  else if (Math.abs(Math.abs(x) - GOAL_HALF_WIDTH) <= 0.15) { result = 'post'; message = 'Off the post!'; }
  else if (Math.abs(x - state.keeperX) <= KEEPER_REACH) { result = 'saved'; message = 'The keeper gets a paw to it.'; }
  else { result = 'goal'; message = 'GOAL. The diorama cheers in low poly.'; }
  return conclude(state, result, message);
}

function conclude(state: ShootoutState, result: ShotResult, message: string): ShootoutState {
  const shot = state.shot + 1;
  const goals = state.goals + (result === 'goal' ? 1 : 0);
  const final = shot >= SHOTS_PER_ROUND;
  return {
    ...state, phase: final ? 'final' : 'result', shot, goals, lastResult: result,
    keeperX: 0, flightTime: 0,
    message: final ? `Full time. ${goals} of ${SHOTS_PER_ROUND} scored. ${message}` : `${message} (${shot}/${SHOTS_PER_ROUND} taken, ${goals} scored.)`,
  };
}

/** Integrate one flight step. Fixed, small dt keeps the trajectory deterministic and testable. */
export function step(state: ShootoutState, dt: number): ShootoutState {
  if (state.phase !== 'flight') return state;
  if (!Number.isFinite(dt) || dt <= 0) return state;
  const ball = { ...state.ball };
  let flightTime = state.flightTime + dt;

  // Keeper: reacts after KEEPER_REACTION seconds, then tracks the ball's crossing point.
  let keeperX = state.keeperX;
  if (flightTime > KEEPER_REACTION) {
    const tToGoal = ball.z > 0.001 ? ball.z / Math.max(0.001, -ball.vz) : 0;
    const predicted = ball.x + ball.vx * tToGoal;
    const target = Math.max(-GOAL_HALF_WIDTH, Math.min(GOAL_HALF_WIDTH, predicted));
    const move = KEEPER_SPEED * dt;
    keeperX += Math.max(-move, Math.min(move, target - keeperX));
  }

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;
  ball.vy -= GRAVITY * dt;

  if (ball.y <= 0) {
    ball.y = 0;
    if (ball.vy < 0) ball.vy = -ball.vy * 0.45;
    ball.vx *= 0.6;
    ball.vz *= 0.6;
  }

  if (ball.z <= 0) {
    // Interpolate the exact crossing point for a fair result.
    const overshoot = -ball.z;
    const t = overshoot > 0 && Math.abs(ball.vz) > 0.001 ? overshoot / Math.abs(ball.vz) : 0;
    return resolveCrossing({ ...state, ball, keeperX, flightTime }, ball.x - ball.vx * t, Math.max(0, ball.y - ball.vy * t));
  }
  if (restBall(ball)) return conclude(state, 'short', 'Short. The ball dies on the grass.');
  return { ...state, ball, keeperX, flightTime };
}

/**
 * Predicted flight path for the CURRENT aim and power, without the keeper: the visible
 * trajectory the draft promises. Pure kinematics — same constants as step().
 */
export function predictTrajectory(state: ShootoutState, dt = 1 / 60, maxSteps = 400): Array<{ x: number; y: number; z: number }> {
  if (state.phase !== 'aim') return [];
  const v0 = MIN_V0 + state.power * (MAX_V0 - MIN_V0);
  const vh = v0 * Math.cos(ELEVATION);
  const ball: Ball = {
    x: 0, y: 0.11, z: BALL_START_Z,
    vx: vh * Math.sin(state.aim), vy: v0 * Math.sin(ELEVATION), vz: -vh * Math.cos(state.aim),
  };
  const points: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < maxSteps; i++) {
    points.push({ x: ball.x, y: Math.max(0, ball.y), z: ball.z });
    ball.x += ball.vx * dt; ball.y += ball.vy * dt; ball.z += ball.vz * dt; ball.vy -= GRAVITY * dt;
    if (ball.y <= 0) { ball.y = 0; ball.vy = -ball.vy * 0.45; ball.vx *= 0.6; ball.vz *= 0.6; }
    if (ball.z <= 0 || restBall(ball)) break;
  }
  return points;
}

/** Advance from a result to the next shot, or to the final whistle. */
export function nextShot(state: ShootoutState): ShootoutState {
  if (state.phase !== 'result') return state;
  return {
    ...state, phase: 'aim', lastResult: null,
    ball: { x: 0, y: 0.11, z: BALL_START_Z, vx: 0, vy: 0, vz: 0 },
    keeperX: 0, flightTime: 0,
    message: state.shot >= SHOTS_PER_ROUND ? 'Full time.' : `Shot ${state.shot + 1} of ${SHOTS_PER_ROUND}.`,
  };
}
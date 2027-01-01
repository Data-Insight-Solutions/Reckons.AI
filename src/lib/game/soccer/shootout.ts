/**
 * Soccer shootout rules (F315). Pure: a state and the time that passed go in, a new state comes out. No drawing, no
 * clock, no browser. MATT, 2026-12-30: "the click and hold is power, its a timing game with green zone for perfect
 * power, then yellow orange and red over and under powered shots will miss short or over the goal too high. The aim
 * should be point with mouse, touch with finger."
 *
 * x: left and right, 0 in the middle of the goal. y: up. z: to the goal line, which is 0; the ball starts at startZ.
 */
export type Phase = 'aim' | 'charge' | 'flight' | 'after' | 'final';
export type ShotResult = 'goal' | 'saved' | 'over' | 'wide' | 'short' | 'post';
export type Band = 'green' | 'yellow' | 'orange' | 'red';
export interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number }
/** Where the gloves are. dive: seconds since the keeper went, or -1 while standing. to: where the gloves are going. */
export interface Keeper { x: number; y: number; dive: number; to: { x: number; y: number } }
export interface Shot { band: Band; over: boolean; power: number }

export interface ShootoutState {
  /** A game somebody made brings its own (F294.9). */
  levels: readonly LevelSpec[];
  phase: Phase;
  level: number;
  /** Shots taken, and how each ended. */
  shot: number; results: ShotResult[]; goals: number;
  target: { x: number; y: number };
  /** Seconds the button or finger has been held, in this shot. */
  held: number;
  kicked: Shot | null;
  ball: Ball; keeper: Keeper;
  /** Seconds since the kick, and since the shot was decided. */
  t: number; after: number;
  /** Time that passed and is not played yet: the game moves in steps of one size, so it ends the same on every screen. */
  owed: number;
  lastResult: ShotResult | null;
  champion: boolean;
  message: string;
}

export interface LevelSpec {
  name: string;
  shots: number; target: number;
  /** Seconds before the keeper goes, how fast the gloves move, and how far from the ball they still stop it. */
  reaction: number; speed: number; reach: number;
  /** Sideways push on the ball, in m/s². It is not in the aim: the player allows for it. */
  wind: number;
  startZ: number;
  /** Seconds the meter takes from empty to full, and half the width of the green, 0..1. */
  rise: number; green: number;
  blurb: string;
}
/**
 * MATT, 2026-12-30: level 1 takes one goal, level 2 two, and so on; and the levels and the keeper's speed stay as they
 * were (4.5 to 9.5 m/s). A faster keeper goes a little later from level 3 on: without that no shot could beat it.
 */
export const LEVELS: readonly LevelSpec[] = [
  { name: 'First Touch', shots: 5, target: 1, reaction: 0.3, speed: 4.5, reach: 0.8, wind: 0, startZ: 11, rise: 1.25, green: 0.06, blurb: 'A gentle keeper, and no wind.' },
  { name: 'Near Post', shots: 5, target: 2, reaction: 0.22, speed: 5.5, reach: 0.85, wind: 0.8, startZ: 11, rise: 1.1, green: 0.052, blurb: 'The keeper is quicker, and the wind pushes right.' },
  { name: 'Wind Up', shots: 5, target: 3, reaction: 0.22, speed: 6.5, reach: 0.7, wind: -1.4, startZ: 12, rise: 1, green: 0.046, blurb: 'Wind to the left, from farther out.' },
  { name: 'The Wall', shots: 6, target: 4, reaction: 0.24, speed: 8, reach: 0.72, wind: 1.8, startZ: 12, rise: 0.9, green: 0.04, blurb: 'A very fast keeper.' },
  { name: 'Golden Goal', shots: 6, target: 5, reaction: 0.28, speed: 9.5, reach: 0.62, wind: -2.2, startZ: 13, rise: 0.8, green: 0.035, blurb: 'Strong wind, the fastest keeper, a thin green line.' },
];
const rung = (level: number, of: readonly LevelSpec[] = LEVELS) => (Number.isFinite(level) ? Math.max(0, Math.min(of.length - 1, Math.trunc(level))) : 0);
export const levelSpec = (level: number, of: readonly LevelSpec[] = LEVELS): LevelSpec => of[rung(level, of)];
/** The level being played, of the levels this game was started with. */
export const specOf = (s: ShootoutState): LevelSpec => levelSpec(s.level, s.levels);

export const GOAL_HALF_WIDTH = 3.66, CROSSBAR = 2.44, NET_DEEP = 2, BALL_R = 0.11, GRAVITY = 9.8;
/** The middle of the green, on a meter from 0 to 1. */
export const PERFECT = 0.72;
/** How wide the yellow and the orange are, on each side. What is left is red. */
export const YELLOW = 0.075, ORANGE = 0.09;
/** Seconds a perfect shot takes to the goal line. */
export const FLIGHT = 0.45;
/** Seconds to watch how it ended, before the next shot. */
export const WATCH = 2.4;
const ROLL = 5;

/** The meter goes up, and down again if nobody lets go. */
export function meter(held: number, spec: LevelSpec): number { const p = (Math.max(0, held) / spec.rise) % 2; return p <= 1 ? p : 2 - p; }
export function bandOf(power: number, spec: LevelSpec): Shot {
  const off = power - PERFECT, d = Math.abs(off) + -1e-9;
  return { power, over: off > 0, band: d <= spec.green ? 'green' : d <= spec.green + YELLOW ? 'yellow' : d <= spec.green + YELLOW + ORANGE ? 'orange' : 'red' };
}
/** Aim may leave the goal a little: a player can miss. */
export const clampTarget = (x: number, y: number) => ({ x: Math.max(-GOAL_HALF_WIDTH - 1, Math.min(GOAL_HALF_WIDTH + 1, x)), y: Math.max(BALL_R, Math.min(CROSSBAR + 0.8, y)) });

const spot = (spec: LevelSpec): Ball => ({ x: 0, y: BALL_R, z: spec.startZ, vx: 0, vy: 0, vz: 0 });
const standing = (): Keeper => ({ x: 0, y: 1.1, dive: -1, to: { x: 0, y: 1.1 } });
export function startShootout(level = 0, levels: readonly LevelSpec[] = LEVELS): ShootoutState {
  const i = rung(level, levels), spec = levels[i];
  return { levels, phase: 'aim', level: i, shot: 0, results: [], goals: 0, target: { x: 0, y: 1.2 }, held: 0, kicked: null, ball: spot(spec), keeper: standing(), t: 0, after: 0, owed: 0, lastResult: null, champion: false, message: `${spec.name}: ${spec.target === 1 ? 'one goal' : `${spec.target} goals`} in ${spec.shots} shots. ${spec.blurb}` };
}
export function aimAt(s: ShootoutState, x: number, y: number): ShootoutState {
  return s.phase === 'aim' && Number.isFinite(x) && Number.isFinite(y) ? { ...s, target: clampTarget(x, y) } : s;
}
export const charge = (s: ShootoutState): ShootoutState => (s.phase === 'aim' ? { ...s, phase: 'charge', held: 0 } : s);
/** Let the ball be: a touch that turned out to be something else. */
export const cancel = (s: ShootoutState): ShootoutState => (s.phase === 'charge' ? { ...s, phase: 'aim', held: 0 } : s);

/** Where on the goal line this shot is meant to pass, and after how many seconds; or how far it rolls. */
export function plan(target: { x: number; y: number }, k: Shot, spec: LevelSpec): { x: number; y: number; time: number } | { rolls: number } {
  const off = Math.max(0, Math.abs(k.power - PERFECT) - spec.green), slow = spec.startZ / 11;
  if (k.band === 'green') return { ...target, time: FLIGHT * slow };
  if (k.band === 'yellow') { const p = off / YELLOW; return k.over ? { x: target.x, y: target.y + 0.15 + 0.4 * p, time: 0.42 * slow } : { x: target.x, y: Math.max(BALL_R, target.y * (0.85 - 0.35 * p)), time: (0.5 + 0.1 * p) * slow }; }
  const p = Math.min(1, (off - YELLOW) / 0.2);
  if (k.over) return { x: target.x, y: CROSSBAR + 0.45 + 4 * p, time: 0.42 * slow };
  return { rolls: spec.startZ * (0.86 - 0.5 * Math.min(1, (off - YELLOW) / 0.5)) };
}
export function release(s: ShootoutState): ShootoutState {
  if (s.phase !== 'charge') return s;
  const spec = specOf(s), k = bandOf(meter(s.held, spec), spec), to = plan(s.target, k, spec), b = spot(spec);
  if ('rolls' in to) { const v = Math.sqrt(2 * ROLL * to.rolls), far = Math.hypot(s.target.x, spec.startZ); b.vx = (v * s.target.x) / far; b.vz = (-v * spec.startZ) / far; }
  else { b.vx = to.x / to.time; b.vy = (to.y - BALL_R) / to.time + (GRAVITY * to.time) / 2; b.vz = -spec.startZ / to.time; }
  const said = { green: 'Perfect!', yellow: k.over ? 'A bit hard.' : 'A bit soft.', orange: k.over ? 'Too hard!' : 'Too soft!', red: k.over ? 'Way too hard!' : 'Way too soft!' }[k.band];
  return { ...s, phase: 'flight', kicked: k, ball: b, t: 0, owed: 0, message: said };
}

const SAY: Record<ShotResult, string> = { goal: 'GOAL!', saved: 'Saved!', over: 'Over the bar.', wide: 'Wide.', short: 'Too short.', post: 'Off the post!' };
function conclude(s: ShootoutState, result: ShotResult): ShootoutState {
  const k = s.kicked, why = k && k.band !== 'green' && result !== 'goal' ? ` ${k.over ? 'Too much power.' : 'Not enough power.'}` : '';
  return { ...s, phase: 'after', after: 0, shot: s.shot + 1, results: [...s.results, result], goals: s.goals + (result === 'goal' ? 1 : 0), lastResult: result, message: `${SAY[result]}${why}` };
}
/** What happens where the ball meets the goal line, and how it goes on from there. */
function crossing(s: ShootoutState): ShootoutState {
  const b = { ...s.ball }, spec = specOf(s), back = b.z / b.vz, x = b.x - b.vx * back, y = Math.max(BALL_R, b.y - b.vy * back);
  b.x = x; b.y = y; b.z = 0;
  const near = Math.hypot(x - s.keeper.x, (y - s.keeper.y) * 0.8);
  if (Math.abs(x) < GOAL_HALF_WIDTH + BALL_R && y < CROSSBAR + BALL_R && near <= spec.reach) {
    return conclude({ ...s, ball: { ...b, vx: b.vx * 0.3 + (x >= s.keeper.x ? 2.5 : -2.5), vy: 1.6, vz: 4 } }, 'saved');
  }
  const side = Math.abs(Math.abs(x) - GOAL_HALF_WIDTH) < BALL_R + 0.05 && y < CROSSBAR + 0.1, bar = Math.abs(y - CROSSBAR) < BALL_R + 0.05 && Math.abs(x) < GOAL_HALF_WIDTH;
  if (side || bar) return conclude({ ...s, ball: { ...b, vx: side ? -b.vx * 0.5 : b.vx, vy: bar ? 2 : b.vy, vz: -b.vz * 0.35 } }, 'post');
  if (Math.abs(x) > GOAL_HALF_WIDTH) return conclude({ ...s, ball: b }, 'wide');
  if (y > CROSSBAR) return conclude({ ...s, ball: b }, 'over');
  return conclude({ ...s, ball: b }, 'goal');
}
function moveKeeper(s: ShootoutState, dt: number): Keeper {
  const k = { ...s.keeper }, spec = specOf(s), b = s.ball; if (s.t < spec.reaction) return k;
  if (k.dive < 0) k.dive = 0; else k.dive += dt;
  if (s.phase === 'flight') { // the gloves go to where the ball will be; one that is rolling short is only watched
    const left = b.vz < -0.1 ? b.z / -b.vz : 9, rolls = b.vy === 0 && b.y <= BALL_R;
    if (!rolls) k.to = { x: Math.max(-GOAL_HALF_WIDTH + 0.2, Math.min(GOAL_HALF_WIDTH - 0.2, b.x + b.vx * left)), y: Math.max(0.3, Math.min(2.5, b.y + b.vy * left - (GRAVITY * left * left) / 2)) };
  }
  const dx = k.to.x - k.x, dy = k.to.y - k.y, far = Math.hypot(dx, dy), go = Math.min(far, spec.speed * dt);
  if (far > 1e-6) { k.x += (dx / far) * go; k.y += (dy / far) * go; }
  return k;
}
const STEP = 1 / 120;
export function step(s: ShootoutState, dt: number): ShootoutState {
  if (!Number.isFinite(dt) || dt <= 0) return s;
  if (s.phase === 'charge') return { ...s, held: s.held + dt };
  if (s.phase !== 'flight' && s.phase !== 'after') return s;
  let owed = s.owed + Math.min(dt, 5);
  while (owed >= STEP && (s.phase === 'flight' || s.phase === 'after')) { s = tick(s, STEP); owed -= STEP; }
  return { ...s, owed: s.phase === 'flight' || s.phase === 'after' ? owed : 0 };
}
function tick(s: ShootoutState, dt: number): ShootoutState {
  const spec = specOf(s), b = { ...s.ball }, flying = s.phase === 'flight';
  if (b.y > BALL_R + 1e-6 || b.vy > 0) {
    if (flying) b.vx += spec.wind * dt;
    b.vy -= GRAVITY * dt; b.y += b.vy * dt;
    if (b.y < BALL_R) { b.y = BALL_R; b.vy = Math.abs(b.vy) < 0.9 ? 0 : -b.vy * 0.5; b.vx *= 0.8; b.vz *= 0.8; }
  } else { // on the grass it rolls, and stops
    b.vy = 0; const v = Math.hypot(b.vx, b.vz), k = v ? Math.max(0, v - ROLL * dt) / v : 0; b.vx *= k; b.vz *= k;
  }
  b.x += b.vx * dt; b.z += b.vz * dt;
  let n: ShootoutState = { ...s, ball: b, t: s.t + dt }; n.keeper = moveKeeper(n, dt);
  if (flying) {
    if (b.z <= 0) return crossing(n);
    return b.y <= BALL_R && Math.hypot(b.vx, b.vz) < 0.05 ? conclude(n, 'short') : n;
  }
  if (n.lastResult === 'goal') { // the net takes it
    if (b.z < -NET_DEEP) { b.z = -NET_DEEP; b.vz = Math.abs(b.vz) * 0.08; b.vx *= 0.3; b.vy *= 0.4; }
    if (Math.abs(b.x) > GOAL_HALF_WIDTH - BALL_R) { b.x = Math.sign(b.x) * (GOAL_HALF_WIDTH - BALL_R); b.vx = 0; }
    if (b.y > CROSSBAR - BALL_R) { b.y = CROSSBAR - BALL_R; b.vy = Math.min(0, b.vy); }
  }
  n = { ...n, after: s.after + dt };
  return n.after >= WATCH ? next(n) : n;
}
/** On to the next shot. The level ends as soon as it is won, or can no longer be. */
export function next(s: ShootoutState): ShootoutState {
  if (s.phase !== 'after') return s;
  const spec = specOf(s);
  if (s.goals >= spec.target) return { ...s, phase: 'final', message: `Level ${s.level + 1} cleared!` };
  if (s.goals + spec.shots - s.shot < spec.target) return { ...s, phase: 'final', message: `${s.goals} of ${spec.target} ${spec.target === 1 ? 'goal' : 'goals'}. Try again!` };
  return { ...s, phase: 'aim', ball: spot(spec), keeper: standing(), t: 0, after: 0, held: 0, kicked: null, lastResult: null, message: `Shot ${s.shot + 1} of ${spec.shots}.` };
}
/** After the last shot: up a level, the same one again, or champion. */
export function continueFinal(s: ShootoutState): ShootoutState {
  if (s.phase !== 'final') return s;
  if (s.champion) return startShootout(0, s.levels);
  if (s.goals < specOf(s).target) return startShootout(s.level, s.levels);
  if (s.level + 1 >= s.levels.length) return { ...s, champion: true, message: 'Champion! Every level cleared.' };
  return startShootout(s.level + 1, s.levels);
}
/** The way a perfect shot goes when there is no wind, to draw while aiming. */
export function path(s: ShootoutState, points = 24): { x: number; y: number; z: number }[] {
  const spec = specOf(s), T = (FLIGHT * spec.startZ) / 11, vy = (s.target.y - BALL_R) / T + (GRAVITY * T) / 2;
  return Array.from({ length: points + 1 }, (_, i) => { const t = (T * i) / points; return { x: (s.target.x * i) / points, y: BALL_R + vy * t - (GRAVITY * t * t) / 2, z: spec.startZ * (1 - i / points) }; });
}

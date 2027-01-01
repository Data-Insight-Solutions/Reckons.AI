/**
 * The rules of the candy claw machine (F326). Nothing here draws, listens or waits: it takes a state, what the player
 * wants and how much time went by, and gives the next state. There is no chance in it, so the same play ends the same way.
 *
 * Inside the glass, little carts drive candy round a track. The claw hangs from a cable and swings when it is hurried.
 * It closes on what is under its TIP at that moment, so a moving cart has to be met, not chased. What it holds must be
 * carried to the chute and let go there. Heavy things slip out when they were caught off the middle, or are swung about.
 * After a miss the claw is the player's again at once. When a level's candy is in, the gold coin comes out, and wins it.
 */
export type Candy = 'gumdrop' | 'mint' | 'bear' | 'donut' | 'lolly' | 'coin';
export type Phase = 'aim' | 'down' | 'up' | 'carry' | 'won' | 'out' | 'final';
/** What just happened, for sounds and words. `n` goes up by one each time. */
export type Event = '' | 'down' | 'caught' | 'miss' | 'slip' | 'let-go' | 'chute' | 'spare' | 'coin' | 'won' | 'out';

export const CANDY: Record<Candy, { name: string; plural: string; /** Over 1 it can slip. */ weight: number; tall: number }> = {
  gumdrop: { name: 'gumdrop', plural: 'gumdrops', weight: 1, tall: 0.5 },
  mint: { name: 'peppermint', plural: 'peppermints', weight: 1.2, tall: 0.62 },
  bear: { name: 'gummy bear', plural: 'gummy bears', weight: 1.4, tall: 0.78 },
  lolly: { name: 'lollipop', plural: 'lollipops', weight: 1.5, tall: 0.95 },
  donut: { name: 'donut', plural: 'donuts', weight: 1.8, tall: 0.68 },
  coin: { name: 'gold coin', plural: 'gold coins', weight: 2, tall: 0.74 },
};

/** Metres, more or less. x to the right, z towards the player, y up; the middle of the bed is 0, 0. */
export const HALF_X = 3.1, HALF_Z = 2.5, TOP = 4.3, LOW = 0.95;
export const CHUTE = { x: -2.35, z: 1.75, half: 0.62 };
/** The two tracks, ovals round the same point. */
export const TRACKS = [{ x: 0.5, z: -0.25, rx: 2.15, rz: 1.6 }, { x: 0.5, z: -0.25, rx: 1.05, rz: 0.62 }] as const;
export const CART_TOP = 0.42;

export const SPEED = 3.4, PULL = 10, DOWN = 5.2, UP = 3.6, CABLE = 1.1, SWING_MAX = 0.5;
const GRAVITY = 9.8, DAMP = 2.1, FAR = 0.18, HURRY = 0.12;

export interface Cart { track: 0 | 1; /** Where it starts, 0..1 of a round. */ at: number; candy: Candy; }
export interface Level { name: string; brief: string; needs: readonly Candy[]; carts: readonly Cart[]; /** Metres a second on each track; under 0 goes the other way. */ speed: readonly [number, number]; /** 0 = steady; up to 1 = brakes and dashes. */ jerky: number; reach: number; /** How easily heavy things slip: 1 is the full weight of it. */ slippery: number; tries: number }

const row = (track: 0 | 1, candy: readonly Candy[], shift = 0): Cart[] => candy.map((c, i) => ({ track, at: (i / candy.length + shift) % 1, candy: c }));
/** The first cart of every level is the one the coin comes out on. */
export const LEVELS: readonly Level[] = [
  { name: 'The sweet shop', brief: 'Every race costs one gold coin. Bring the claw over it, drop, and carry it to the chute.', needs: [], carts: row(0, ['coin', 'gumdrop', 'mint']), speed: [0.55, 0], jerky: 0, reach: 0.62, slippery: 0.35, tries: 6 },
  { name: 'Frosting hills', brief: 'Two gumdrops first. Then the coin comes out.', needs: ['gumdrop', 'gumdrop'], carts: row(0, ['mint', 'gumdrop', 'bear', 'gumdrop', 'lolly']), speed: [0.7, 0], jerky: 0, reach: 0.58, slippery: 0.5, tries: 7 },
  { name: 'Cake canyon', brief: 'The carts brake and dash. Watch one go round before you drop.', needs: ['mint', 'bear'], carts: row(0, ['gumdrop', 'mint', 'donut', 'bear', 'gumdrop']), speed: [-0.85, 0], jerky: 0.75, reach: 0.55, slippery: 0.7, tries: 7 },
  { name: 'Candy cane wood', brief: 'Two tracks now, and they run against each other.', needs: ['lolly', 'donut'], carts: [...row(0, ['mint', 'lolly', 'gumdrop', 'bear', 'gumdrop']), ...row(1, ['donut', 'gumdrop'])], speed: [0.95, -0.6], jerky: 0.4, reach: 0.52, slippery: 0.85, tries: 8 },
  { name: 'The grand race', brief: 'Three for the cart, then the last coin. Carry the heavy ones gently.', needs: ['donut', 'bear', 'lolly'], carts: [...row(0, ['gumdrop', 'donut', 'mint', 'lolly', 'gumdrop']), ...row(1, ['bear', 'mint'], 0.2)], speed: [-1.15, 0.8], jerky: 0.7, reach: 0.5, slippery: 1, tries: 10 },
];

/** Everything about a machine that a person can choose (F294.9). The rules, the tracks and the six kinds, light to heavy, stay as they are. */
export interface ClawKit { levels: readonly Level[]; names: Record<Candy, { name: string; plural: string }>; /** Said at the very end. */ end: string }
export const CANDY_KIT: ClawKit = { levels: LEVELS, names: CANDY, end: 'Five coins. You are in the race!' };

export interface Loose { cart: number; candy: Candy; x: number; y: number; z: number; /** Seconds it has been falling. */ t: number; home: boolean }
export interface ClawState {
  kit: ClawKit;
  level: number; phase: Phase; /** Seconds of play in this level: where the carts are follows from it. */ time: number;
  x: number; z: number; y: number; vx: number; vz: number;
  /** How far the claw hangs out of true, in radians, to the right and towards the player. */
  sx: number; sz: number; svx: number; svz: number;
  /** The cart whose candy the claw holds, how far off the middle it was caught (0..1), and how near it is to slipping (1 = gone). */
  held: number | null; off: number; slip: number;
  /** What each cart has on it now. */
  on: readonly (Candy | null)[];
  /** Falling: into the chute (`home`) or back to its cart. */
  loose: Loose | null;
  got: readonly Candy[]; coinOut: boolean; tries: number; coins: number;
  event: Event; n: number; message: string;
}
export interface Want { x: number; z: number }

export const levelOf = (s: ClawState) => s.kit.levels[s.level];
export const startClaw = (level = 0, coins = 0, kit: ClawKit = CANDY_KIT): ClawState => {
  const l = kit.levels[level];
  return { kit, level, phase: 'aim', time: 0, x: -0.6, z: 0.9, y: TOP, vx: 0, vz: 0, sx: 0, sz: 0, svx: 0, svz: 0, held: null, off: 0, slip: 0, on: l.carts.map((c) => c.candy), loose: null, got: [], coinOut: l.needs.length === 0, tries: l.tries, coins, event: '', n: 0, message: l.brief };
};

const tell = (s: ClawState, event: Event, message: string): ClawState => ({ ...s, event, message, n: s.n + 1 });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where a cart is, and which way it faces. */
export function cartAt(level: Level, i: number, time: number): { x: number; z: number; turn: number } {
  const c = level.carts[i], o = TRACKS[c.track], speed = level.speed[c.track], round = 2 * Math.PI * Math.sqrt((o.rx ** 2 + o.rz ** 2) / 2);
  // Braking and dashing: a wave on top of the steady drive, never enough to go backwards.
  const beat = 1.1, wave = (level.jerky * 0.95 * Math.sin(beat * time)) / beat, a = 2 * Math.PI * (c.at + (speed * (time + wave)) / round), way = Math.sign(speed) || 1;
  return { x: o.x + o.rx * Math.cos(a), z: o.z + o.rz * Math.sin(a), turn: Math.atan2(-o.rx * Math.sin(a) * way, o.rz * Math.cos(a) * way) };
}

/** Where the tip of the claw is over the bed. */
export const tip = (s: ClawState): Want => ({ x: s.x + CABLE * Math.sin(s.sx), z: s.z + CABLE * Math.sin(s.sz) });
export const overChute = (p: Want) => Math.abs(p.x - CHUTE.x) < CHUTE.half && Math.abs(p.z - CHUTE.z) < CHUTE.half;
/** The candy still to bring before the coin comes out. */
export function missing(s: ClawState): Candy[] { const have = [...s.got]; return levelOf(s).needs.filter((c) => { const i = have.indexOf(c); if (i < 0) return true; have.splice(i, 1); return false; }); }

/** The cart a claw dropped now would close on, if the cable hung still. Shown on the easy levels only. */
export function wouldCatch(s: ClawState): number | null {
  const l = levelOf(s), p = tip(s); let near: number | null = null, d = l.reach * 0.8;
  s.on.forEach((c, i) => { if (!c) return; const at = cartAt(l, i, s.time + (s.y - LOW) / DOWN), far = Math.hypot(at.x - p.x, at.z - p.z); if (far < d) { near = i; d = far; } });
  return near;
}

/** The button: drop the claw, or let go of what it holds. */
export function press(s: ClawState): ClawState {
  if (s.phase === 'aim' && !s.loose?.home && s.tries > 0) return tell({ ...s, phase: 'down', tries: s.tries - 1 }, 'down', 'Down it goes');
  if (s.phase === 'carry' && s.held !== null) {
    const p = tip(s), home = overChute(p), candy = s.on[s.held]!;
    return tell({ ...s, phase: 'aim', held: null, slip: 0, loose: { cart: s.held, candy, ...p, y: s.y - 0.5, t: 0, home }, on: s.on.map((c, i) => (i === s.held ? null : c)) }, 'let-go', home ? `In goes the ${s.kit.names[candy].name}` : 'Not over the chute. It hops back on its cart');
  }
  return s;
}
/** On from the end of a level: the next one, or the same again. */
export function onward(s: ClawState): ClawState {
  if (s.phase === 'out') return startClaw(s.level, s.coins, s.kit);
  if (s.phase === 'won') return s.level + 1 < s.kit.levels.length ? startClaw(s.level + 1, s.coins, s.kit) : { ...s, phase: 'final', message: s.kit.end };
  return s.phase === 'final' ? startClaw(0, 0, s.kit) : s;
}

function hang(a: number, v: number, pull: number, dt: number): [number, number] {
  const nv = v + (-(GRAVITY / CABLE) * Math.sin(a) - (pull / CABLE) * Math.cos(a) - DAMP * v) * dt, na = a + nv * dt;
  return Math.abs(na) > SWING_MAX ? [Math.sign(na) * SWING_MAX, 0] : [na, nv];
}

/** Towards a point of the bed, slowing down in time to stop over it. */
export function towards(s: ClawState, at: Want): Want {
  const dx = clamp(at.x, -HALF_X, HALF_X) - s.x, dz = clamp(at.z, -HALF_Z, HALF_Z) - s.z, far = Math.hypot(dx, dz), v = far < 0.015 ? 0 : Math.min(1, Math.sqrt(PULL * 0.7 * far) / SPEED, (far * 6) / SPEED);
  return far ? { x: (dx / far) * v, z: (dz / far) * v } : { x: 0, z: 0 };
}

/** `want`: how fast the player wants to go in x and z, -1..1 of full speed. */
export function step(s: ClawState, want: Want, dt: number): ClawState {
  if (!(dt > 0) || !Number.isFinite(dt)) return s;
  for (let left = Math.min(dt, 0.25); left > 1e-9; left -= 1 / 120) s = tick(s, want, Math.min(left, 1 / 120));
  return s;
}

function tick(s: ClawState, want: Want, dt: number): ClawState {
  let n: ClawState = { ...s, time: s.time + dt }; const l = levelOf(s);
  // The trolley: it gains speed by and by, and stops at the walls.
  const free = s.phase === 'aim' || s.phase === 'carry', long = Math.max(1, Math.hypot(want.x, want.z)), go = (v: number, w: number) => v + clamp((free ? (w / long) * SPEED : 0) - v, -PULL * dt, PULL * dt);
  let vx = go(s.vx, want.x), vz = go(s.vz, want.z); const x = clamp(s.x + vx * dt, -HALF_X, HALF_X), z = clamp(s.z + vz * dt, -HALF_Z, HALF_Z); vx = (x - s.x) / dt; vz = (z - s.z) / dt;
  const [sx, svx] = hang(s.sx, s.svx, clamp((vx - s.vx) / dt, -PULL, PULL), dt), [sz, svz] = hang(s.sz, s.svz, clamp((vz - s.vz) / dt, -PULL, PULL), dt);
  n = { ...n, x, z, vx, vz, sx, sz, svx, svz };

  if (n.loose) {
    const t = n.loose.t + dt; n.loose = { ...n.loose, t };
    if (t >= FALL) {
      const { cart, candy, home } = n.loose; n.loose = null;
      if (!home) n.on = n.on.map((c, i) => (i === cart ? candy : c));
      else n = arrive(n, candy);
      if (n.phase === 'aim' && n.tries <= 0) n = tell({ ...n, phase: 'out' }, 'out', 'No tries left. Once more?');
    }
  }
  if (n.phase === 'down') {
    n.y = Math.max(LOW, s.y - DOWN * dt);
    if (n.y <= LOW) {
      const p = tip(n); let near = -1, d = l.reach;
      n.on.forEach((c, i) => { if (!c) return; const at = cartAt(l, i, n.time), far = Math.hypot(at.x - p.x, at.z - p.z); if (far < d) { near = i; d = far; } });
      n = near < 0 ? tell({ ...n, phase: 'up', held: null }, 'miss', 'Missed') : tell({ ...n, phase: 'up', held: near, off: d / l.reach, slip: 0 }, 'caught', `Got the ${n.kit.names[n.on[near]!].name}`);
    }
  } else if (n.phase === 'up') {
    n.y = Math.min(TOP, s.y + UP * dt);
    if (n.y >= TOP) {
      if (n.held !== null) n = { ...n, phase: 'carry', message: 'Carry it over the chute, and let go' };
      else n = n.tries > 0 ? { ...n, phase: 'aim', message: 'Try again: drop a little before the cart gets there' } : tell({ ...n, phase: 'out' }, 'out', 'No tries left. Once more?');
    }
  }
  if (n.held !== null) {
    const candy = n.on[n.held]!, heavy = (CANDY[candy].weight - 1) * l.slippery, swing = Math.hypot(n.sx, n.sz);
    n.slip = Math.max(0, n.slip + heavy * (Math.max(0, n.off - 0.45) * 0.55 + Math.max(0, swing - HURRY) * 2.4) * dt - (swing < 0.06 ? 0.12 * dt : 0));
    if (n.slip >= 1) {
      const p = tip(n), home = n.phase === 'carry' && overChute(p);
      n = tell({ ...n, phase: n.phase === 'carry' ? 'aim' : 'up', loose: { cart: n.held, candy, ...p, y: n.y - 0.5, t: 0, home }, on: n.on.map((c, i) => (i === n.held ? null : c)), held: null, slip: 0 }, 'slip', home ? 'It slipped, right into the chute!' : `The ${n.kit.names[candy].name} slipped. Slower with the heavy ones`);
    }
  }
  return n;
}
/** Seconds from letting go to being down the chute, or back on the cart. */
export const FALL = 0.9;

function arrive(s: ClawState, candy: Candy): ClawState {
  if (candy === 'coin') return tell({ ...s, phase: 'won', coins: s.coins + 1 }, 'won', `The ${s.kit.names.coin.name}!`);
  const needed = missing(s).includes(candy), got = [...s.got, candy], n = { ...s, got };
  if (!needed) return tell({ ...n, tries: s.tries + 1 }, 'spare', `A spare ${s.kit.names[candy].name}: it buys one more try`);
  const left = missing(n);
  // The first cart brings the coin, whatever it had before.
  if (!left.length && !s.coinOut) return tell({ ...n, coinOut: true, on: n.on.map((c, i) => (i === 0 ? 'coin' : c)) }, 'coin', `Here comes the ${s.kit.names.coin.name}!`);
  return tell(n, 'chute', `Still to bring: ${list(left, s.kit)}`);
}
export function list(candy: readonly Candy[], kit: ClawKit = CANDY_KIT): string {
  const count = new Map<Candy, number>(); for (const c of candy) count.set(c, (count.get(c) ?? 0) + 1);
  return [...count].map(([c, k]) => (k > 1 ? `${k} ${kit.names[c].plural}` : `one ${kit.names[c].name}`)).join(' and ');
}

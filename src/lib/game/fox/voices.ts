/**
 * Every sound of the fox game, made by rule (F316). MATT, 2026-12-30: "now add the sounds". Each is a few
 * swept tones and some filtered noise. Pure: seconds in, samples out. Seven of them are stand-ins: the game plays a real
 * recording in their place once it has loaded (recorded.ts).
 */
export const RATE = 24_000;
const TAU = Math.PI * 2;

function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
}
/** Values along a line of points [time 0..1, value], for a pitch or a loudness that moves. */
const along = (points: readonly (readonly [number, number])[], p: number) => {
  for (let i = 1; i < points.length; i++) if (p <= points[i][0]) { const [a, x] = points[i - 1], [b, y] = points[i]; return x + ((y - x) * (p - a)) / Math.max(1e-6, b - a); }
  return points[points.length - 1][1];
};
type Line = readonly (readonly [number, number])[];
interface Tone { at?: number; long: number; hz: Line; loud: Line; /** How loud each harmonic is, from the first. */ parts?: number[]; /** Trembling of the pitch: how much, and how often a second. */ shake?: [number, number]; rough?: number }
interface Air { at?: number; long: number; /** Only what is between these pitches is let through. */ low: Line; high: Line; loud: Line }

class Sheet {
  private data: Float32Array; private rnd: () => number;
  constructor(seconds: number, seed = 1) { this.data = new Float32Array(Math.round(seconds * RATE)); this.rnd = dice(seed); }
  tone({ at = 0, long, hz, loud, parts = [1], shake = [0, 0], rough = 0 }: Tone): this {
    const from = Math.round(at * RATE), n = Math.min(this.data.length - from, Math.round(long * RATE)); let phase = 0, wobble = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n; if (rough) wobble += (this.rnd() * rough - wobble) * 0.02;
      const f = along(hz, p) * (1 + shake[0] * Math.sin((TAU * shake[1] * i) / RATE) + wobble); phase += (TAU * f) / RATE;
      let v = 0; for (let k = 0; k < parts.length; k++) if (f * (k + 1) < RATE / 2.2) v += Math.sin(phase * (k + 1)) * parts[k];
      this.data[from + i] += v * along(loud, p);
    }
    return this;
  }
  air({ at = 0, long, low, high, loud }: Air): this {
    const from = Math.round(at * RATE), n = Math.min(this.data.length - from, Math.round(long * RATE)); let a = 0, b = 0, c = 0;
    for (let i = 0; i < n; i++) {
      const p = i / n, up = 1 - Math.exp((-TAU * along(high, p)) / RATE), down = 1 - Math.exp((-TAU * along(low, p)) / RATE);
      a += (this.rnd() - a) * up; b += (a - b) * up; c += (b - c) * down; // twice under the upper pitch, then off with what is under the lower
      this.data[from + i] += (b - c) * along(loud, p);
    }
    return this;
  }
  /** Many tiny bursts of noise, as earth, grass and dry leaves make. */
  grit({ at = 0, long, low, high, loud }: Air, count: number, each = 0.008): this {
    for (let i = 0; i < count; i++) { const p = (this.rnd() + 1) / 2, k = along(loud, p) * (0.25 + 0.75 * Math.abs(this.rnd())); this.air({ at: at + p * long, long: each * (0.6 + Math.abs(this.rnd())), low: [[0, along(low, p)]], high: [[0, along(high, p)]], loud: STRIKE.map(([t, v]) => [t, v * k]) as Line }); }
    return this;
  }
  /** Drops and bubbles: each a short clear tone that rises as the bubble closes. */
  drops({ at = 0, long, low, high, loud }: Air, count: number): this {
    for (let i = 0; i < count; i++) { const p = (this.rnd() + 1) / 2, hz = along(low, p) * (along(high, p) / along(low, p)) ** ((this.rnd() + 1) / 2), k = along(loud, p) * (0.3 + 0.7 * Math.abs(this.rnd())); this.tone({ at: at + p * long, long: Math.min(0.09, 26 / hz), hz: [[0, hz], [1, hz * 1.35]], loud: [[0, 0], [0.05, k], [0.4, k * 0.35], [1, 0]] }); }
    return this;
  }
  bell(at: number, hz: number, loud: number, long = 1.4): this {
    const fade: Line = [[0, 0], [0.004, 1], [0.12, 0.5], [0.4, 0.14], [1, 0]], by = (k: number): Line => fade.map(([t, v]) => [t, v * loud * k]);
    return this.tone({ at, long, hz: [[0, hz]], loud: by(1) }).tone({ at, long: long * 0.6, hz: [[0, hz * 2.76]], loud: by(0.3) });
  }
  /** At this loudness, with the ends brought to nothing so that it never clicks. */
  done(peak: number): Float32Array {
    let top = 0; for (const v of this.data) top = Math.max(top, Math.abs(v));
    const n = this.data.length, edge = Math.min(240, n >> 2);
    for (let i = 0; i < n; i++) this.data[i] *= (peak / (top || 1)) * Math.min(1, i / 48, (n - 1 - i) / edge);
    return this.data;
  }
}
const HUMP: Line = [[0, 0], [0.25, 1], [1, 0]], STRIKE: Line = [[0, 1], [0.15, 0.4], [1, 0]];

/** A fox's yip: up, over and down, with some grit in it. */
const yip = (s: Sheet, at: number, loud: number) => s.tone({ at, long: 0.17, hz: [[0, 520], [0.35, 1060], [1, 640]], loud: [[0, 0], [0.12, loud], [0.6, loud * 0.7], [1, 0]], parts: [1, 0.55, 0.38, 0.2, 0.1], rough: 0.5 });
/** The scream of something large: a hoarse tone that climbs and falls, and its own breath over it. */
const scream = (s: Sheet, at: number, long: number, hz: number) => s
  .tone({ at, long, hz: [[0, hz * 0.55], [0.16, hz * 1.25], [0.6, hz], [1, hz * 0.45]], loud: [[0, 0], [0.08, 1], [0.7, 0.8], [1, 0]], parts: [0.7, 1, 0.75, 0.5, 0.35, 0.2], shake: [0.035, 27], rough: 1.1 })
  .tone({ at, long, hz: [[0, hz * 0.27], [0.2, hz * 0.6], [1, hz * 0.2]], loud: [[0, 0], [0.1, 0.6], [1, 0]], parts: [1, 0.6, 0.4], shake: [0.06, 19], rough: 0.8 })
  .air({ at, long, low: [[0, 900]], high: [[0, 3000], [0.2, 7000], [1, 2500]], loud: [[0, 0], [0.12, 1.6], [0.8, 0.9], [1, 0]] });

const MAKE = {
  step: () => new Sheet(0.08, 3).air({ long: 0.08, low: [[0, 120]], high: [[0, 900], [1, 300]], loud: STRIKE }).done(0.16),
  jump: () => new Sheet(0.24, 4).air({ long: 0.24, low: [[0, 300]], high: [[0, 900], [1, 2600]], loud: HUMP }).tone({ long: 0.16, hz: [[0, 260], [1, 520]], loud: [[0, 0], [0.2, 0.25], [1, 0]] }).done(0.3),
  land: () => new Sheet(0.18, 5).tone({ long: 0.16, hz: [[0, 130], [1, 55]], loud: STRIKE }).air({ long: 0.12, low: [[0, 80]], high: [[0, 1200], [1, 300]], loud: STRIKE }).done(0.34),
  splash: () => new Sheet(1.3, 6).air({ long: 0.5, low: [[0, 400], [1, 900]], high: [[0, 6500], [1, 2500]], loud: [[0, 0], [0.05, 1.2], [0.3, 0.4], [1, 0]] }).drops({ at: 0.03, long: 1.1, low: [[0, 350], [1, 600]], high: [[0, 2200], [1, 3200]], loud: [[0, 0.5], [0.3, 0.4], [1, 0.08]] }, 90).done(0.5),
  sniff: () => { const s = new Sheet(0.62, 7); for (const at of [0, 0.17, 0.36]) s.air({ at, long: 0.13, low: [[0, 900]], high: [[0, 2600], [1, 5200]], loud: HUMP }); return s.done(0.3); },
  dig: () => { const s = new Sheet(1.1, 8); for (const at of [0, 0.23, 0.47, 0.71]) s.air({ at, long: 0.2, low: [[0, 500]], high: [[0, 2200], [1, 3800]], loud: [[0, 0], [0.4, 0.35], [1, 0]] }).grit({ at, long: 0.2, low: [[0, 700]], high: [[0, 5200]], loud: [[0, 0.3], [0.5, 1], [1, 0.1]] }, 46, 0.006); return s.done(0.36); },
  yip: () => { const s = new Sheet(0.5, 9); yip(s, 0, 1); yip(s, 0.23, 0.8); return s.done(0.5); },
  page: () => new Sheet(1.7, 10).air({ long: 0.3, low: [[0, 1500]], high: [[0, 6000]], loud: [[0, 0], [0.2, 0.8], [0.45, 0.2], [0.6, 0.7], [1, 0]] }).bell(0.22, 659, 0.5).bell(0.4, 988, 0.5).done(0.4),
  found: () => new Sheet(1.7).bell(0, 784, 0.6).bell(0.11, 988, 0.6).bell(0.22, 1319, 0.7).done(0.42),
  stone: () => new Sheet(1.3, 11).tone({ long: 0.2, hz: [[0, 110], [1, 60]], loud: STRIKE }).bell(0.02, 392, 0.8, 1.2).done(0.42),
  cold: () => new Sheet(0.9, 12).tone({ long: 0.85, hz: [[0, 330], [0.4, 262], [1, 196]], loud: [[0, 0], [0.05, 0.6], [1, 0]], parts: [1, 0.3] }).done(0.3),
  bloom: () => { const s = new Sheet(1.9); [523, 659, 784, 1047, 1319].forEach((hz, i) => s.bell(i * 0.075, hz, 0.4, 1.4)); return s.done(0.4); },
  lamp: () => { const s = new Sheet(3).air({ long: 0.6, low: [[0, 300]], high: [[0, 800], [1, 3000]], loud: HUMP }); [262, 392, 523, 659].forEach((hz, i) => s.bell(0.25 + i * 0.05, hz, 0.5, 2.6)); return s.done(0.5); },
  rumble: () => new Sheet(2.2, 13).air({ long: 2.2, low: [[0, 30]], high: [[0, 160], [0.5, 320], [1, 120]], loud: [[0, 0], [0.15, 1], [0.75, 0.9], [1, 0]] }).tone({ long: 2.1, hz: [[0, 48], [1, 38]], loud: [[0, 0], [0.2, 0.22], [1, 0]], parts: [1, 0.5, 0.3], rough: 2 }).done(0.55),
  /** One breath in and out, made to go round. */
  breath: () => new Sheet(4.2, 14).air({ at: 0.1, long: 1.6, low: [[0, 90]], high: [[0, 250], [1, 700]], loud: HUMP.map(([t, v]) => [t === 0.25 ? 0.7 : t, v * 0.7]) as Line }).air({ at: 1.9, long: 2.1, low: [[0, 70]], high: [[0, 620], [1, 180]], loud: HUMP }).tone({ at: 1.9, long: 1.9, hz: [[0, 58], [1, 44]], loud: [[0, 0], [0.3, 0.1], [1, 0]], parts: [1, 0.7, 0.5], shake: [0.2, 17] }).done(0.5),
  wings: () => { const s = new Sheet(2.1, 15); for (const at of [0, 0.62, 1.24]) s.air({ at, long: 0.75, low: [[0, 60]], high: [[0, 250], [0.35, 1100], [1, 200]], loud: [[0, 0], [0.35, 1], [1, 0]] }); return s.done(0.6); },
  scream: () => scream(new Sheet(1.7, 16), 0, 1.65, 880).done(0.72),
  fold: () => new Sheet(1.5, 17).air({ long: 1.4, low: [[0, 80]], high: [[0, 1300], [1, 260]], loud: [[0, 0], [0.2, 0.8], [0.5, 0.3], [0.6, 0.6], [1, 0]] }).done(0.4),
  crack: () => { const s = new Sheet(1.5, 18); for (const at of [0, 0.32, 0.4, 0.86, 0.92, 1.02, 1.3]) s.air({ at, long: 0.05, low: [[0, 1300]], high: [[0, 7000], [1, 2500]], loud: STRIKE }).tone({ at, long: 0.03, hz: [[0, 1500], [1, 700]], loud: STRIKE.map(([t, v]) => [t, v * 0.3]) as Line }); return s.done(0.45); },
  peep: () => { const s = new Sheet(0.8, 19); for (const [at, hz] of [[0, 1900], [0.26, 2250], [0.48, 2050]]) s.tone({ at, long: 0.2, hz: [[0, hz * 0.7], [0.3, hz], [1, hz * 0.75]], loud: [[0, 0], [0.15, 0.8], [1, 0]], parts: [1, 0.35, 0.15], shake: [0.04, 32], rough: 0.4 }); return s.done(0.42); },
  morning: () => { const s = new Sheet(6); for (const [i, hz] of [131, 196, 262, 330, 392, 523].entries()) s.tone({ long: 5.8, hz: [[0, hz * 0.997]], loud: [[0, 0], [0.35, 0.34 - i * 0.03], [0.6, 0.3 - i * 0.03], [1, 0]], parts: [1, 0.3, 0.12], shake: [0.003, 4.6] }); [523, 659, 784, 1047, 1319, 1568].forEach((hz, i) => s.bell(1.5 + i * 0.16, hz, 0.34, 2.6)); return s.done(0.55); },
};
export type SoundId = keyof typeof MAKE;
export const SOUNDS = Object.keys(MAKE) as SoundId[];
export const make = (id: SoundId): Float32Array => MAKE[id]();

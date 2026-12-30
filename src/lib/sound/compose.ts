/**
 * TUNES MADE BY RULE (F337.1). No model and nothing to download: a mood gives a scale, a speed, chords
 * and instruments, and a number picks the rest, so the same number always gives the same tune. The end
 * runs into the beginning, so it can play round and round behind a story or a game.
 * Pure: notes first, then samples.
 */
export const MOODS = {
  calm: { name: 'Calm', scale: [0, 2, 4, 7, 9], bpm: 72, chords: [[0, 4, 7], [9, 12, 16], [5, 9, 12], [7, 11, 14]], lead: 'bell', busy: 0.45, drums: false },
  playful: { name: 'Playful', scale: [0, 2, 4, 5, 7, 9, 11], bpm: 124, chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]], lead: 'pluck', busy: 0.75, drums: true },
  mystery: { name: 'Mysterious', scale: [0, 2, 3, 7, 8], bpm: 80, chords: [[0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 10, 14]], lead: 'bell', busy: 0.4, drums: false },
  brave: { name: 'Brave', scale: [0, 2, 3, 5, 7, 8, 10], bpm: 112, chords: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]], lead: 'pluck', busy: 0.65, drums: true },
  sleepy: { name: 'Sleepy', scale: [0, 2, 4, 7, 9], bpm: 58, chords: [[0, 4, 7], [5, 9, 12], [0, 4, 7], [7, 11, 14]], lead: 'pluck', busy: 0.35, drums: false },
} as const;
export type Mood = keyof typeof MOODS;
export const LENGTHS = [15, 30, 60] as const;
export const RATE = 24_000;

export type Voice = 'pad' | 'bass' | 'bell' | 'pluck' | 'tick';
/** Times in seconds; `midi` 60 is middle C. */
export type Note = { at: number; long: number; midi: number; loud: number; voice: Voice };
export type Tune = { mood: Mood; seed: number; seconds: number; bpm: number; notes: Note[] };

/** A small number generator that starts from the seed (mulberry32). */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function compose(mood: Mood, seed: number, seconds: number): Tune {
  const m = MOODS[mood], rnd = dice(seed), key = 57 + Math.floor(rnd() * 6);
  // Whole groups of four bars, so the chords are back home when it starts again. The speed gives way, not the length.
  const bars = Math.max(4, Math.round((seconds * m.bpm) / 240 / 4) * 4), beat = seconds / (bars * 4), notes: Note[] = [];
  const add = (voice: Voice, bar: number, beats: number, long: number, midi: number, loud: number) => notes.push({ voice, at: (bar * 4 + beats) * beat, long: long * beat, midi, loud });

  /** Two bars of steps on the scale, used again and again: a tune is something you hear twice. */
  const phrase = () => {
    let step = Math.floor(rnd() * 3); const out: { beats: number; step: number; long: number }[] = [];
    for (let half = 0; half < 16; half++) {
      const strong = half % 4 === 0;
      if (rnd() > (strong ? 0.92 : half % 2 ? m.busy * 0.55 : m.busy)) continue;
      step = Math.max(-2, Math.min(m.scale.length + 2, step + Math.round((rnd() - 0.5) * 4)));
      out.push({ beats: half / 2, step, long: strong ? 1.2 : 0.6 });
    }
    return out;
  };
  const pitch = (step: number, chord: readonly number[], home: boolean) => {
    const n = m.scale.length, tone = m.scale[((step % n) + n) % n] + Math.floor(step / n) * 12;
    if (!home) return tone;
    // On the strong beats it lands on a note of the chord, the nearest one.
    return [-12, 0, 12].flatMap((o) => chord.map((c) => c + o)).reduce((best, c) => (Math.abs(c - tone) < Math.abs(best - tone) ? c : best));
  };
  const first = phrase(), second = phrase();
  for (let bar = 0; bar < bars; bar++) {
    const chord = m.chords[bar % 4], quiet = bar % 8 >= 6 ? 0.85 : 1;
    for (const c of chord) add('pad', bar, 0, 4, key - 12 + (c % 12), 0.16);
    add('bass', bar, 0, 1.8, key - 24 + (chord[0] % 12), 0.34);
    if (m.drums || bar % 2) add('bass', bar, 2, 1.6, key - 24 + (chord[2] % 12), 0.24);
    // The two phrases go first, first, second, first.
    if (bar % 2 === 0) for (const p of (bar / 2) % 4 === 2 ? second : first) {
      const under = m.chords[(bar + Math.floor(p.beats / 4)) % 4];
      add(m.lead, bar, p.beats, p.long, key + 12 + pitch(p.step, under, p.beats % 2 === 0), 0.3 * quiet);
    }
    if (m.drums) for (let b = 0; b < 4; b += 0.5) add('tick', bar, b, 0.1, b % 1 ? 96 : 84, b % 2 === 1 ? 0.12 : 0.05);
  }
  return { mood, seed, seconds, bpm: 60 / beat, notes: notes.sort((a, b) => a.at - b.at) };
}

/** Harmonics (times the pitch, how loud, how fast it fades) of each instrument. */
const SOUND: Record<Exclude<Voice, 'tick'>, { parts: [number, number, number][]; rise: number; ring: number }> = {
  pad: { parts: [[1, 1, 0], [1.004, 0.7, 0], [2, 0.18, 0]], rise: 0.5, ring: 0.9 },
  bass: { parts: [[1, 1, 1.2], [2, 0.3, 3]], rise: 0.012, ring: 0.25 },
  bell: { parts: [[1, 1, 2.2], [2.76, 0.32, 4.5], [5.4, 0.12, 8]], rise: 0.004, ring: 1.4 },
  pluck: { parts: [[1, 1, 4], [2, 0.5, 6], [3, 0.25, 9], [4, 0.1, 12]], rise: 0.003, ring: 0.5 },
};

export function render(tune: Tune, rate = RATE): Float32Array {
  const size = Math.round(tune.seconds * rate), out = new Float32Array(size), rnd = dice(tune.seed ^ 0x51ed), tau = Math.PI * 2;
  for (const n of tune.notes) {
    const from = Math.round(n.at * rate);
    if (n.voice === 'tick') {
      const long = Math.round(0.045 * rate); let last = 0;
      for (let i = 0; i < long; i++) { const w = rnd() * 2 - 1; out[(from + i) % size] += (w - last) * n.loud * (1 - i / long) ** 3; last = w; }
      continue;
    }
    const s = SOUND[n.voice], hz = 440 * 2 ** ((n.midi - 69) / 12), held = n.long, long = Math.min(size, Math.round((held + s.ring) * rate));
    for (const [times, loud, fade] of s.parts) {
      if (hz * times > rate / 2.2) continue; // would come out as another note
      const w = (tau * hz * times) / rate;
      for (let i = 0; i < long; i++) {
        const t = i / rate, rise = Math.min(1, t / s.rise), let_go = t > held ? Math.max(0, 1 - (t - held) / s.ring) ** 2 : 1;
        // What rings past the end is heard at the beginning: that is what makes it go round.
        out[(from + i) % size] += Math.sin(w * i) * loud * n.loud * rise * let_go * Math.exp(-fade * t);
      }
    }
  }
  // A little echo, round the same corner, twice so it settles.
  const back = Math.round((60 / tune.bpm) * 0.75 * rate), wet = new Float32Array(out);
  for (let i = 0; i < size; i++) wet[i] += out[(i - back + size) % size] * 0.22 + out[(i - 2 * back + 2 * size) % size] * 0.08;
  let peak = 0; for (const x of wet) peak = Math.max(peak, Math.abs(x));
  if (peak) for (let i = 0; i < size; i++) wet[i] *= 0.8 / peak;
  return wet;
}

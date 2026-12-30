import { describe, expect, it } from 'vitest';
import { LENGTHS, MOODS, compose, render, type Mood } from '../compose';
import { encodeWav } from '../wav';
import { AUDIO, audioMapFrom, playable, soundRows } from '../sounds';

const moods = Object.keys(MOODS) as Mood[];
const loudness = (x: Float32Array, from: number, to: number) => Math.sqrt(x.subarray(from, to).reduce((n, v) => n + v * v, 0) / (to - from));

describe('tunes made by rule', () => {
  it('gives the same tune for the same number, and another for another', () => {
    expect(compose('calm', 7, 30)).toEqual(compose('calm', 7, 30));
    expect(compose('calm', 8, 30).notes).not.toEqual(compose('calm', 7, 30).notes);
  });
  it.each(moods)('%s: as long as asked, in key, with a tune over it, near its own speed', (mood) => {
    for (const seconds of LENGTHS) for (const seed of [1, 2, 3, 99]) {
      const t = compose(mood, seed, seconds), lead = t.notes.filter((n) => n.voice === MOODS[mood].lead);
      expect(lead.length).toBeGreaterThan(5);
      expect(t.notes.every((n) => n.at >= 0 && n.at < seconds)).toBe(true);
      expect(lead.every((n) => n.midi >= 60 && n.midi <= 98)).toBe(true);
      expect(Math.abs(t.bpm / MOODS[mood].bpm - 1)).toBeLessThan(0.35);
    }
  });
  it.each(moods)('%s: can be heard all the way through, never too loud, and goes round without a click', (mood) => {
    const rate = 8000, x = render(compose(mood, 5, 15), rate);
    expect(x.length).toBe(15 * rate);
    expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.801)).toBe(true);
    for (let s = 0; s < 15; s++) expect(loudness(x, s * rate, (s + 1) * rate)).toBeGreaterThan(0.01);
    // The step from the last sample to the first is no bigger than steps inside the tune.
    let biggest = 0; for (let i = 1; i < x.length; i++) biggest = Math.max(biggest, Math.abs(x[i] - x[i - 1]));
    expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(biggest);
  });
});

describe('sound files', () => {
  it('writes a WAV with the right length and clipped samples', () => {
    const w = encodeWav(Float32Array.from([0, 1, -1, 5]), 24000), v = new DataView(w.buffer);
    expect(new TextDecoder().decode(w.slice(0, 4))).toBe('RIFF');
    expect([v.getUint32(24, true), v.getUint32(40, true), w.length]).toEqual([24000, 8, 52]);
    expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32767, 32767]);
  });
});

describe('kept sounds', () => {
  const rows = soundRows({ id: 'a', kind: 'Music', name: 'Tune', url: 'data:audio/wav;base64,AA', seconds: 15.2, madeWith: 'rules', about: 'Calm', seed: 3 }, 1);
  it('keeps what made it, and finds the sound again', () => {
    expect(rows.map((r) => r.o.value)).toEqual(expect.arrayContaining(['rules', '15 s', '3']));
    expect([...audioMapFrom(rows).values()]).toEqual(['data:audio/wav;base64,AA']);
  });
  it('plays nothing rejected and nothing from an odd address', () => {
    expect(audioMapFrom(rows.map((r) => ({ ...r, status: 'rejected' as const }))).size).toBe(0);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example/a.mp3', 'https://example.org/a.mp3', '/\\evil']) expect(playable(bad), bad).toBe(false);
    expect(audioMapFrom(rows.map((r) => (r.p.value === AUDIO ? { ...r, o: { kind: 'literal' as const, value: 'javascript:1' } } : r))).size).toBe(0);
  });
});

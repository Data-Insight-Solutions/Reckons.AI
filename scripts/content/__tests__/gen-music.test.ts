// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkMusic, judgeMusic } from '../asset-checks.js';
import { MUSIC_MODELS, musicAvailability, musicRequest } from '../gen-music.js';

const good = { seconds: 30.02, channels: 2, meanDb: -19.8, peakDb: -3.8, longestQuiet: 2.1 };
describe('music from a description', () => {
  it('says what is missing, and that only Linux has been tried', () => {
    expect(musicAvailability('linux', () => true)).toEqual({ available: true });
    expect(musicAvailability('linux', (p) => !p.endsWith(MUSIC_MODELS[1].file)).reason).toContain('1 tool/model file(s) missing. Run scripts/content/gen-setup-music.sh');
    for (const os of ['darwin', 'win32'] as const) expect(musicAvailability(os, () => true)).toMatchObject({ available: false, reason: expect.stringContaining('only been set up and tried on Linux') });
  });
  it('hands the words over as words, and asks for more than is kept', () => {
    const r = musicRequest('a "$(touch x)" song', 30, 7); expect(r).toMatchObject({ caption: 'a "$(touch x)" song', seed: 7, lyrics: '[Instrumental]' }); expect(r.duration).toBeGreaterThan(30);
  });
  it('refuses the wrong length, silence, and a hole in the middle', () => {
    expect(judgeMusic(good, { seconds: 30 }).pass).toBe(true);
    for (const bad of [{ seconds: 24 }, { meanDb: -70 }, { meanDb: NaN }, { longestQuiet: 6 }]) expect(judgeMusic({ ...good, ...bad }, { seconds: 30 }).pass, JSON.stringify(bad)).toBe(false);
  });
});
const ffmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
describe.skipIf(!ffmpeg)('a real file', () => {
  it('is measured: a tone passes, silence does not, and a text is no sound', () => {
    const dir = mkdtempSync(join(tmpdir(), 'music-check-')), make = (signal: string, name: string) => { const f = join(dir, name); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', signal, '-t', '3', '-ac', '2', f]); return f; };
    try {
      expect(checkMusic(make('sine=440', 'tone.wav'), { seconds: 3 })).toMatchObject({ pass: true, measured: { seconds: 3, channels: 2 } });
      expect(checkMusic(make('anullsrc', 'none.wav'), { seconds: 3 }).problems.join()).toContain('silent');
      expect(checkMusic(import.meta.filename).problems.join()).toContain('not a playable sound');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

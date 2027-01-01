#!/usr/bin/env npx tsx
/**
 * The sounds of the candy claw machine (F326): six cut from real recordings, and a tune that a music model made on our own
 * computer, with the Make music plugin (F337.2).
 *
 *   npx tsx scripts/content/gen-music.ts "<TUNE>" --seconds=60 --seed=7 --out=~/.cache/reckons/claw/tune-60.mp3      once
 *   npx tsx scripts/game/claw-sounds.ts          fetch, check, cut, and write the credits
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cutSounds } from './cut-sounds';

const TUNE = 'Playful candy-colored arcade tune, bouncy marimba, light drums, happy, instrumental', RATE = 24_000;
const from = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'reckons', 'claw', 'tune-60.mp3');

await cutSounds('claw', 'scripts/game/claw-sounds.ts', `
tune.mp3 is not a recording. ACE-Step 1.5 (MIT, https://github.com/ACE-Step/ACE-Step-1.5) made it on our own computer from
these words: "${TUNE}", seed 7. It was cut so that it goes round.
`, {
  motor: { cuts: [{ clip: 14118, at: 3.4, long: 0.8, pitch: 1.15, floor: 90, fade: 0.35 }], mean: -29, does: 'the claw going down' },
  grab: { cuts: [{ clip: 386196, at: 0.1, long: 0.4, pitch: 1.25, floor: 90, fade: 0.2 }], mean: -21, does: 'the claw closing' },
  pop: { cuts: [{ clip: 431448, at: 0.17, long: 0.22, pitch: 1.25, floor: 90, fade: 0.1 }], mean: -20, does: 'a sweet let go, or slipping' },
  chute: { cuts: [{ clip: 426266, at: 4.55, long: 0.6, pitch: 1.2, floor: 90, fade: 0.25 }], mean: -21, does: 'a sweet going down the chute' },
  ding: { cuts: [{ clip: 394795, at: 0.04, long: 0.9, pitch: 1.1, floor: 120, fade: 0.5 }], mean: -22, does: 'one more try, or the coin coming out' },
  won: { cuts: [{ clip: 209578, at: 0, long: 1.8, pitch: 1, floor: 80, fade: 0.8 }, { clip: 267248, at: 0.3, long: 4, pitch: 1, floor: 100, fade: 1.8, loud: 0.5 }], mean: -18, does: 'the gold coin' },
});

if (!existsSync(from)) throw new Error(`No tune at ${from}. See the top of this script.`);
const wave = execFileSync('ffmpeg', ['-v', 'error', '-i', from, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }), a = new Float32Array(wave.buffer, wave.byteOffset, wave.length >> 2);
// How long is one round? The length after which the beat goes on as if nothing had happened: how loud it is, 100 times a second, laid over itself later on.
const HOP = RATE / 100, loud = Float32Array.from({ length: Math.floor(a.length / HOP) }, (_, i) => { let s = 0; for (let k = 0; k < HOP; k++) s += a[i * HOP + k] ** 2; return Math.log(1e-5 + s / HOP); }), hit = loud.map((v, i) => Math.max(0, v - (loud[i - 1] ?? v)));
const START = 6, like = (x: Float32Array, i: number, j: number, n: number) => { let xy = 0, xx = 0, yy = 0; for (let k = 0; k < n; k++) { xy += x[i + k] * x[j + k]; xx += x[i + k] ** 2; yy += x[j + k] ** 2; } return xy / Math.sqrt(xx * yy + 1e-12); };
let best = { hops: 0, fit: -1 }; for (let hops = 2000; hops <= 3600; hops++) { const fit = like(hit, START * 100, START * 100 + hops, 800); if (fit > best.fit) best = { hops, fit }; }
let fine = { n: best.hops * HOP, fit: -1 }; for (let n = best.hops * HOP - 2 * HOP; n <= best.hops * HOP + 2 * HOP; n += 2) { const fit = like(a, START * RATE, START * RATE + n, RATE); if (fit > fine.fit) fine = { n, fit }; }
const round = fine.n / RATE, over = 0.12, out = 'static/sound/claw/tune.mp3';
// The end runs into the beginning over a tenth of a second, and the first 0.4 s come again after it, as clips.ts wants.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-filter_complex', `[0]aresample=${RATE * 2},asplit=3[x][y][z];[x]atrim=start=${START + over}:end=${START + round + over},asetpts=PTS-STARTPTS,afade=t=out:st=${round - over}:d=${over}:curve=qsin[a];[y]atrim=start=${START}:end=${START + over},asetpts=PTS-STARTPTS,afade=t=in:d=${over}:curve=qsin,adelay=${(round - over) * 1000}:all=1[b];[z]atrim=start=${START + over}:end=${START + over + 0.4},asetpts=PTS-STARTPTS,adelay=${round * 1000}:all=1[c];[a][b][c]amix=inputs=3:duration=longest:normalize=0,volume=-9dB`, '-map_metadata', '-1', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '96k', out]);
console.log(`tune     ${readFileSync(out).length} bytes, goes round every ${round.toFixed(3)} s (beat ${best.fit.toFixed(2)}, wave ${fine.fit.toFixed(2)}): put that in src/routes/claw/+page.svelte`);

#!/usr/bin/env npx tsx
/**
 * Seven sounds of the fox game cut from real recordings (F316). MATT, 2026-12-30: "use real recordings similar to the
 * object libraries. As long as reference and licensing allows".
 *
 *   npx tsx scripts/game/fox-sounds.ts          fetch, check, cut, and write the credits
 *
 * Every recording is CC0, read from the data set's own record of that clip, and the script stops if one is not. They
 * come from FSD50K, which publishes each clip with its license, title and author; the version is pinned. Needs ffmpeg.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const FROM = 'https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/ccf1acaff12f3f4a4c10052dddafbb6d22152c9b';
const CACHE = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'reckons', 'fsd50k'), OUT = 'static/sound/fox', CREDITS = 'static/assets/licenses/fox-sounds.txt';
const RATE = 24_000;

/** at, long: seconds in the recording. pitch: under 1 is slower and deeper. floor: what is under this pitch is taken out. fade: seconds. */
interface Cut { clip: number; at: number; long: number; pitch: number; floor: number; fade: number; loud?: number }
/** mean: how loud on average, in decibels, so that the sounds keep their balance. pad: silence before and after, in seconds. */
const SOUNDS: Record<string, { cuts: Cut[]; mean: number; pad?: [number, number]; does: string }> = {
  'step-1': { cuts: [{ clip: 362249, at: 2.99, long: 0.28, pitch: 1, floor: 90, fade: 0.06 }], mean: -31, does: 'a paw in the grass' },
  'step-2': { cuts: [{ clip: 362249, at: 6.6, long: 0.28, pitch: 1, floor: 90, fade: 0.06 }], mean: -31, does: 'the next paw' },
  land: { cuts: [{ clip: 422751, at: 0.03, long: 0.45, pitch: 1, floor: 50, fade: 0.1 }], mean: -24, does: 'landing after a jump' },
  splash: { cuts: [{ clip: 417752, at: 0.2, long: 1.6, pitch: 1.3, floor: 150, fade: 0.5 }], mean: -21, does: 'falling into water' },
  sniff: { cuts: [{ clip: 260248, at: 0.6, long: 1.3, pitch: 1, floor: 200, fade: 0.1 }], mean: -25, does: 'the nose' },
  yip: { cuts: [{ clip: 155309, at: 0.08, long: 0.66, pitch: 1.45, floor: 300, fade: 0.04 }], mean: -18, does: "the fox's call, a small dog's bark made higher" },
  breath: { cuts: [{ clip: 432996, at: 10.7, long: 1.5, pitch: 0.7, floor: 60, fade: 0.4 }], mean: -21, pad: [0.3, 1.8], does: "the nest, a man's snore made slower" },
  scream: { cuts: [{ clip: 424141, at: 1.15, long: 0.95, pitch: 0.7, floor: 150, fade: 0.2 }, { clip: 387543, at: 0.84, long: 0.6, pitch: 0.5, floor: 100, fade: 0.2, loud: 0.6 }], mean: -16, does: 'the pterodactyl, a crane and a crow made slower, together' },
};

async function get(path: string): Promise<Buffer> {
  const at = join(CACHE, path.replaceAll('/', '-')); if (existsSync(at)) return readFileSync(at);
  const r = await fetch(`${FROM}/${path}`); if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); mkdirSync(CACHE, { recursive: true }); writeFileSync(at, b); return b;
}
const about = JSON.parse((await get('metadata/dev_clips_info_FSD50K.json')).toString()) as Record<string, { title: string; uploader: string; license: string }>;
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'info', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
const meanOf = (file: string) => { const said = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -i "$0" -af volumedetect -f null - 2>&1', file], { encoding: 'utf8' }); return Number(/mean_volume: (\S+) dB/.exec(said)![1]); };

mkdirSync(OUT, { recursive: true });
const lines: string[] = [];
for (const [name, s] of Object.entries(SOUNDS)) {
  const inputs: string[] = [], chains: string[] = [];
  for (const [i, c] of s.cuts.entries()) {
    const it = about[c.clip]; if (!/creativecommons\.org\/publicdomain\/zero\//.test(it.license)) throw new Error(`${c.clip} is not CC0: ${it.license}`);
    const wav = await get(`clips/dev/${c.clip}.wav`), rate = 48_000;
    inputs.push('-ss', String(c.at), '-t', String(c.long), '-i', join(CACHE, `clips-dev-${c.clip}.wav`));
    chains.push(`[${i}]aresample=${rate},asetrate=${rate * c.pitch},aresample=${RATE},highpass=f=${c.floor},afade=t=in:d=0.005,areverse,afade=t=in:d=${c.fade},areverse,volume=${c.loud ?? 1}[c${i}]`);
    lines.push(`${name}.mp3 — ${s.does}\n  "${it.title}" by ${it.uploader}, https://freesound.org/s/${c.clip}/\n  ${it.license}\n  sha256 of the recording: ${createHash('sha256').update(wav).digest('hex')}\n`);
  }
  const mix = `${chains.join(';')};${s.cuts.map((_, i) => `[c${i}]`).join('')}amix=inputs=${s.cuts.length}:duration=longest:normalize=0`, raw = join(CACHE, `${name}.wav`), out = join(OUT, `${name}.mp3`);
  ff([...inputs, '-filter_complex', mix, '-ac', '1', '-c:a', 'pcm_f32le', raw]);
  const [before, after] = s.pad ?? [0, 0];
  ff(['-i', raw, '-af', `volume=${s.mean - meanOf(raw)}dB,alimiter=limit=0.8:level=0,adelay=${before * 1000},apad=pad_dur=${after}`, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', out]);
  console.log(name.padEnd(8), `${readFileSync(out).length} bytes, mean ${meanOf(out)} dB`);
}
writeFileSync(CREDITS, `Recorded sounds of the fox game (static/sound/fox)

Each is cut from a recording that its author gave to everybody under Creative Commons Zero (CC0). CC0 asks for no credit;
it is given here gladly. The recordings come from FSD50K (Fonseca and others, 2020, https://zenodo.org/records/4060432),
which lists the license of each clip. They were cut, made higher or lower, and mixed by scripts/game/fox-sounds.ts.
Every other sound of the game is made by rule, in src/lib/game/fox/voices.ts.

${lines.join('\n')}`);

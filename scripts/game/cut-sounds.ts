/**
 * Cuts the recorded sounds of a game out of real recordings (F316, F315), and writes who made them. Every recording is
 * CC0, read from the data set's own record of that clip, and it stops if one is not. They come from FSD50K, which
 * publishes each clip with its license, title and author; the version is pinned. Needs ffmpeg.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const FROM = 'https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/ccf1acaff12f3f4a4c10052dddafbb6d22152c9b';
const CACHE = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'reckons', 'fsd50k'), RATE = 24_000;

/** at, long: seconds in the recording. pitch: under 1 is slower and deeper. floor: what is under this pitch is taken out. fade: seconds. part: which half of the data set, `dev` if not said. */
export interface Cut { clip: number; part?: 'dev' | 'eval'; at: number; long: number; pitch: number; floor: number; fade: number; loud?: number }
/** mean: how loud on average, in decibels, so that the sounds keep their balance. pad: silence before and after, in seconds. round: goes on without end; its end runs into its beginning, over this many seconds, and the first 0.4 s come again after it. */
export interface Sound { cuts: Cut[]; mean: number; pad?: [number, number]; round?: number; does: string }

async function get(path: string): Promise<Buffer> {
  const at = join(CACHE, path.replaceAll('/', '-')); if (existsSync(at)) return readFileSync(at);
  const r = await fetch(`${FROM}/${path}`); if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); mkdirSync(CACHE, { recursive: true }); writeFileSync(at, b); return b;
}
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'info', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
const meanOf = (file: string) => { const said = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -i "$0" -af volumedetect -f null - 2>&1', file], { encoding: 'utf8' }); return Number(/mean_volume: (\S+) dB/.exec(said)![1]); };

export async function cutSounds(game: string, script: string, rest: string, sounds: Record<string, Sound>): Promise<void> {
  const out = `static/sound/${game}`, credits = `static/assets/licenses/${game}-sounds.txt`, lines: string[] = [];
  const about = { dev: null, eval: null } as Record<'dev' | 'eval', Record<string, { title: string; uploader: string; license: string }> | null>;
  mkdirSync(out, { recursive: true });
  for (const [name, s] of Object.entries(sounds)) {
    const inputs: string[] = [], chains: string[] = [];
    for (const [i, c] of s.cuts.entries()) {
      const part = c.part ?? 'dev', it = (about[part] ??= JSON.parse((await get(`metadata/${part}_clips_info_FSD50K.json`)).toString()))![c.clip];
      if (!/creativecommons\.org\/publicdomain\/zero\//.test(it.license)) throw new Error(`${c.clip} is not CC0: ${it.license}`);
      const wav = await get(`clips/${part}/${c.clip}.wav`), rate = 48_000;
      inputs.push('-ss', String(c.at), '-t', String(c.long), '-i', join(CACHE, `clips-${part}-${c.clip}.wav`));
      chains.push(`[${i}]aresample=${rate},asetrate=${rate * c.pitch},aresample=${RATE},highpass=f=${c.floor}${s.round ? '' : `,afade=t=in:d=0.005,areverse,afade=t=in:d=${c.fade},areverse`},volume=${c.loud ?? 1}[c${i}]`);
      lines.push(`${name}.mp3 — ${s.does}\n  "${it.title}" by ${it.uploader}, https://freesound.org/s/${c.clip}/\n  ${it.license}\n  sha256 of the recording: ${createHash('sha256').update(wav).digest('hex')}\n`);
    }
    const mix = `${chains.join(';')};${s.cuts.map((_, i) => `[c${i}]`).join('')}amix=inputs=${s.cuts.length}:duration=longest:normalize=0`, raw = join(CACHE, `${game}-${name}.wav`), file = join(out, `${name}.mp3`);
    const f = s.round ?? 0, all = s.cuts[0].long / s.cuts[0].pitch, period = all - f;
    const round = f ? `[m];[m]asplit=3[a][b][c];[a]atrim=start=${f},asetpts=PTS-STARTPTS,afade=t=out:st=${period - f}:d=${f}:curve=qsin[a1];[b]atrim=end=${f},afade=t=in:d=${f}:curve=qsin,adelay=${(period - f) * 1000}[b1];[c]atrim=start=${f}:end=${f + 0.4},asetpts=PTS-STARTPTS,adelay=${period * 1000}[c1];[a1][b1][c1]amix=inputs=3:duration=longest:normalize=0` : '';
    ff([...inputs, '-filter_complex', mix + round, '-ac', '1', '-c:a', 'pcm_f32le', raw]);
    const [before, after] = s.pad ?? [0, 0];
    ff(['-i', raw, '-af', `volume=${s.mean - meanOf(raw)}dB,alimiter=limit=0.8:level=0,adelay=${before * 1000},apad=pad_dur=${after}`, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', file]);
    console.log(name.padEnd(8), `${readFileSync(file).length} bytes, mean ${meanOf(file)} dB`);
  }
  writeFileSync(credits, `Recorded sounds of the ${game} game (static/sound/${game})

Each is cut from a recording that its author gave to everybody under Creative Commons Zero (CC0). CC0 asks for no credit;
it is given here gladly. The recordings come from FSD50K (Fonseca and others, 2020, https://zenodo.org/records/4060432),
which lists the license of each clip. They were cut, made higher or lower, and mixed by ${script}.
${rest}
${lines.join('\n')}`);
}

#!/usr/bin/env npx tsx
/**
 * Music from a description, on the person's own machine (F337.2).
 *
 *   acestep.cpp (MIT) + ACE-Step 1.5 turbo Q8 (MIT)      text → 48 kHz stereo → MP3
 *
 * Two programs run after each other: ace-lm plans the piece from the words, ace-synth plays the plan. The model ends
 * with 3 to 6 seconds of near silence and plays as loud as it can (measured 2026-12-29), so more is asked for than is
 * kept: it is cut to the asked length, faded out, and brought to an even level.
 *
 *   npx tsx scripts/content/gen-music.ts "Calm piano and strings" --seconds=30 --seed=7 --out=calm.mp3
 *
 * scripts/content/gen-setup-music.sh installs it. Like the other tools it is a command, accepted by a check and never
 * by its exit code.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MUSIC_SECONDS, OUTPUT_FILES } from '../../src/lib/generation/protocol.js';
import { checkMusic, type Check } from './asset-checks.js';
import type { StageReceipt } from './gen-assets.js';

const GEN = process.env.RECKONS_GEN_HOME ?? join(homedir(), '.local/share/reckons/gen');
const SRC = join(GEN, 'src/acestep.cpp'), BUILD = join(SRC, 'build'), MODELS = join(GEN, 'models/acestep');
const FROM = 'https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF';
export const MUSIC_MODELS = [
  { role: 'planner', file: 'acestep-5Hz-lm-1.7B-Q8_0.gguf', license: 'MIT' },
  { role: 'diffusion', file: 'acestep-v15-turbo-Q8_0.gguf', license: 'MIT' },
  { role: 'text encoder', file: 'Qwen3-Embedding-0.6B-Q8_0.gguf', license: 'Apache-2.0' },
  { role: 'vae', file: 'vae-BF16.gguf', license: 'MIT' },
] as const;
/** Asked for beyond what is kept, for the quiet ending. */
const SPARE = 8, FADE = 2.5, LEVEL = -16;

export function musicAvailability(platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): { available: boolean; reason?: string } {
  if (platform !== 'linux') return { available: false, reason: 'music: it has only been set up and tried on Linux.' };
  const missing = [join(BUILD, 'ace-lm'), join(BUILD, 'ace-synth'), ...MUSIC_MODELS.map((m) => join(MODELS, m.file))].filter((p) => !exists(p));
  return missing.length ? { available: false, reason: `music: ${missing.length} tool/model file(s) missing. Run scripts/content/gen-setup-music.sh on the runner machine.` } : { available: true };
}

/** What acestep.cpp is asked. Everything but the words, the length and the seed is fixed here. */
export const musicRequest = (prompt: string, seconds: number, seed: number) => ({
  lm_model: MUSIC_MODELS[0].file, synth_model: MUSIC_MODELS[1].file, caption: prompt, lyrics: '[Instrumental]', duration: seconds + SPARE, seed,
  inference_steps: 8, guidance_scale: 1, shift: 3, output_format: 'wav16',
});

/** Text → MP3. The scratch files are gone afterwards. */
export function generateMusic(prompt: string, seconds: number, seed: number, out: string): void {
  const work = mkdtempSync(join(tmpdir(), 'reckons-music-'));
  // The first folder holds the graphics loader on a system without one; the installer puts it there.
  const env = { ...process.env, LD_LIBRARY_PATH: [join(GEN, 'lib/vk/usr/lib/x86_64-linux-gnu'), BUILD, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
  const run = (program: string, request: string) => execFileSync(join(BUILD, program), ['--models', MODELS, '--request', join(work, request)], { cwd: work, env, stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 << 20 });
  try {
    writeFileSync(join(work, 'music.json'), JSON.stringify(musicRequest(prompt, seconds, seed)));
    run('ace-lm', 'music.json'); run('ace-synth', 'music0.json'); // each adds a number to the name it was given
    const cut = `atrim=end=${seconds},afade=t=in:d=0.02,afade=t=out:st=${seconds - FADE}:d=${FADE}`;
    const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', join(work, 'music00.wav'), ...args], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
    // Measured first, then set by one fixed amount: the loud and quiet parts keep their distance.
    const said = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -nostats -i "$0" -af "$1,loudnorm=I=$2:TP=-1.5:print_format=json" -f null - 2>&1', join(work, 'music00.wav'), cut, String(LEVEL)], { encoding: 'utf8' });
    const heard = JSON.parse(said.slice(said.lastIndexOf('{'), said.lastIndexOf('}') + 1)) as { input_i: string; input_tp: string };
    const loud = Number(heard.input_i), gain = Number.isFinite(loud) ? Math.min(LEVEL - loud, -1.5 - Number(heard.input_tp)) : 0;
    ff(['-af', `${cut},volume=${gain.toFixed(2)}dB`, '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '160k', out]);
  } finally { rmSync(work, { recursive: true, force: true }); }
}

export async function stageMusic(brief: { prompt: string; seconds: number; seed: number }, dir: string, hash: (file: string) => Promise<string>): Promise<StageReceipt> {
  const out = join(dir, OUTPUT_FILES.music), t = Date.now();
  generateMusic(brief.prompt, brief.seconds, brief.seed, out);
  const bytes = readFileSync(out), check: Check = checkMusic(out, { seconds: brief.seconds });
  const models = await Promise.all(MUSIC_MODELS.map(async (m) => { const file = join(MODELS, m.file); return { ...m, sha256: await hash(file), bytes: statSync(file).size, source: FROM }; }));
  const commit = execFileSync('git', ['-C', SRC, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  return {
    stage: 'music', tool: { name: 'acestep.cpp', license: 'MIT', version: `commit ${commit} (Vulkan build)`, repo: 'https://github.com/ServeurpersoCom/acestep.cpp' },
    models, input: { prompt: brief.prompt }, settings: { seconds: brief.seconds, steps: 8, seed: brief.seed, kbps: 160 }, ranAt: new Date(t).toISOString(),
    durationS: Math.round((Date.now() - t) / 100) / 10, output: { file: OUTPUT_FILES.music, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }, check,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), prompt = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const seconds = Number(arg('seconds') ?? 30), out = arg('out'), can = musicAvailability();
  if (!prompt || !out || !(MUSIC_SECONDS as readonly number[]).includes(seconds)) { console.error(`Usage: gen-music.ts "what it should sound like" --out=file.mp3 [--seconds=${MUSIC_SECONDS.join('|')}] [--seed=n]`); process.exit(2); }
  if (!can.available) { console.error(can.reason); process.exit(1); }
  const dir = mkdtempSync(join(tmpdir(), 'reckons-music-out-'));
  try {
    const r = await stageMusic({ prompt, seconds, seed: Number(arg('seed') ?? 1) }, dir, async (f) => createHash('sha256').update(f).digest('hex'));
    copyFileSync(join(dir, OUTPUT_FILES.music), out); console.log(`${out}: ${r.durationS} s to make`, JSON.stringify(r.check)); if (!r.check.pass) process.exitCode = 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

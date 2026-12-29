/**
 * PICTURE → MESH on this machine (F321.1): one picture of one object becomes a textured GLB.
 *
 *   npm run gen:mesh -- --image=dragon.png --out=dragon.glb
 *   npm run gen:mesh -- --title=Dragon      draws the picture first, with the local image model
 *     --triangles=250000  --texture=2048  --resolution=1024  --seed=7
 *     --gpu=1             default: the cooler card with room (a hot one slows down: about 240 s against 80 s of work, 2026-12-28)
 *
 * Runs the worker of TRELLIS Studio (MIT) with base TRELLIS.2 (MIT) and DINOv3 (its own licence,
 * accepted on the machine that installs it). The worker is one process per object: nothing stays in
 * GPU memory and no server is started. Studio's own profiles are not used, because their materials
 * come from FLUX, which is non-commercial. A receipt with time, memory and hashes goes beside the GLB.
 *
 * Studio lives OUTSIDE the repository, in RECKONS_TRELLIS_HOME (default
 * ~/.local/share/reckons/trellis-studio). Only use pictures you have the rights to.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { checkGlb } from './blender-render.js';

const arg = (k: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const STUDIO = process.env.RECKONS_TRELLIS_HOME ?? join(homedir(), '.local/share/reckons/trellis-studio');
const fail = (m: string): never => { console.error(m); process.exit(1); };
const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');
const whole = (k: string, d: number, ok: (n: number) => boolean): number => { const n = Number(arg(k, String(d))); return Number.isInteger(n) && ok(n) ? n : fail(`--${k}=${arg(k)} is not allowed.`); };

const title = arg('title').slice(0, 120), out = resolve(arg('out', `${title ? title.replace(/[^\w-]+/g, '-') : basename(arg('image'), extname(arg('image')))}.glb`));
const image = arg('image') ? resolve(arg('image')) : title ? out.replace(/\.glb$/, '.png') : fail('Give --image=FILE or --title=NAME.');
const settings = {
  name: basename(out, '.glb').slice(0, 60), preset: 'high_detail', texture_method: 'trellis', height_m: 1, remove_bg: true,
  seed: whole('seed', 7, (n) => n >= 0), triangles: whole('triangles', 250_000, (n) => n >= 1000 && n <= 800_000),
  texture_size: whole('texture', 2048, (n) => [1024, 2048, 4096].includes(n)), resolution: whole('resolution', 1024, (n) => [512, 1024, 1536].includes(n)),
};
const python = join(STUDIO, '.venv/bin/python');
if (arg('image') && !existsSync(image)) fail(`No such picture: ${image}`);
if (!existsSync(python)) fail(`TRELLIS Studio is not installed in ${STUDIO}.`);

if (!arg('image')) {
  console.log('Drawing the picture');
  const { generateImagePng } = await import('./gen-assets.js');
  mkdirSync(dirname(image), { recursive: true });
  generateImagePng(`${title}. Single complete object, centred, entire object in frame with margin, three-quarter view, plain light grey seamless background, soft even studio light, no cast shadow, no text, sharp focus, highly detailed game asset.`, settings.seed, image, 1024);
}

type Gpu = { index: string; uuid: string; free: number; used: number; heat: number };
const gpus = (): Gpu[] => execFileSync('nvidia-smi', ['--query-gpu=index,uuid,memory.free,memory.used,temperature.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim().split('\n').map((l) => { const [index, uuid, free, used, heat] = l.split(', '); return { index, uuid, free: Number(free), used: Number(used), heat: Number(heat) }; });
const gpu = arg('gpu') ? gpus().find((g) => g.index === arg('gpu')) ?? fail(`No GPU ${arg('gpu')}.`) : gpus().sort((a, b) => Number(b.free >= 16_000) - Number(a.free >= 16_000) || a.heat - b.heat)[0];
if (gpu.free < 16_000) fail(`GPU ${gpu.index} has ${gpu.free} MiB free; 16,000 is needed. Unload the local model first.`);
const env = { ...process.env, CUDA_VISIBLE_DEVICES: gpu.uuid };
// Measured 2026-12-28: no new CUDA program can start while stable-diffusion.cpp (Vulkan) is running.
for (let i = 0; ; i++) {
  try { execFileSync(python, ['-c', 'import torch; torch.cuda.init()'], { env, stdio: 'ignore' }); break; } catch { /* busy */ }
  if (i === 20) fail('CUDA will not start. Another graphics job, such as image generation, may be blocking it.');
  if (!i) console.log('Waiting for the graphics driver');
  await new Promise((r) => setTimeout(r, 10_000));
}

const job = mkdtempSync(join(tmpdir(), 'reckons-mesh-')), started = Date.now();
let peak = 0;
const watch = setInterval(() => { try { peak = Math.max(peak, gpus().find((g) => g.uuid === gpu.uuid)?.used ?? 0); } catch { /* try again */ } }, 1000);
try {
  await sharp(image).rotate().png().toFile(join(job, 'input.png'));
  writeFileSync(join(job, 'settings.json'), JSON.stringify(settings));
  const child = spawn(python, [join(STUDIO, 'worker.py'), job], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  const read = (b: Buffer): void => { log += b; for (const l of String(b).split('\n')) if (l.startsWith('STAGE')) console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${l.slice(6)}`); };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  const code = await new Promise<number | null>((ok) => child.on('close', ok));
  if (code) throw new Error(`The worker stopped:\n${log.slice(-1500)}`);
  const result = JSON.parse(readFileSync(join(job, 'result.json'), 'utf8')) as Record<string, unknown>, made = join(job, 'model.glb'), check = checkGlb(made);
  if (!check.ok) throw new Error(`The mesh did not pass: ${JSON.stringify(check)}`);
  mkdirSync(dirname(out), { recursive: true });
  copyFileSync(made, out);
  if (arg('image')) copyFileSync(join(job, 'input.png'), out.replace(/\.glb$/, '') + '.png'); // what it was made from
  const receipt = {
    tool: 'TRELLIS Studio worker (MIT), TRELLIS.2 (MIT), DINOv3 (DINOv3 License)', ranAt: new Date(started).toISOString(), durationS: Math.round((Date.now() - started) / 1000),
    input: { ...(title ? { title } : {}), file: basename(image), sha256: sha(image) }, settings, output: { file: basename(out), sha256: sha(out), bytes: readFileSync(out).length },
    triangles: result.triangles, rawTriangles: result.raw_triangles, peakCardMiB: peak, cardMiBBefore: gpu.used, check,
  };
  writeFileSync(out.replace(/\.glb$/, '') + '.receipt.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(`${out}: ${result.triangles} triangles, ${receipt.durationS} s, ${(peak / 1024).toFixed(1)} GiB used on the card at most`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  clearInterval(watch);
  rmSync(job, { recursive: true, force: true });
}

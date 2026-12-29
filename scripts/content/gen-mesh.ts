/**
 * PICTURE → MESH on this machine (F321.1): one picture of one object becomes a textured GLB.
 *
 *   npm run gen:mesh -- --image=dragon.png --out=dragon.glb
 *   npm run gen:mesh -- --title=Dragon      draws the picture first, with the local image model
 *     --figure                            a person or character: draws them standing, arms out, hands empty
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
import { figurePicturePrompt, modelPicturePrompt } from '../../src/lib/generation/mesh-prompt.js';
import { checkGlb } from './blender-render.js';

export const TRELLIS_HOME = process.env.RECKONS_TRELLIS_HOME ?? join(homedir(), '.local/share/reckons/trellis-studio');
export const TRELLIS_PYTHON = join(TRELLIS_HOME, '.venv/bin/python');

export interface MeshSettings { seed: number; triangles: number; texture: number; resolution: number }
export const MESH_DEFAULTS: MeshSettings = { seed: 7, triangles: 250_000, texture: 2048, resolution: 1024 };
/**
 * Studio's `high_detail` preset takes the surface as it comes and never closes it: on the archer (2026-12-28) both
 * upper arms were missing and the bowstring was dots, which the texture hid. Rebuilding the whole surface, the way
 * Studio's own figure recipe does, gave the same object from the same picture with nothing missing. Judge a mesh
 * WITHOUT its texture.
 */
const REBUILD = { mesh_mode: 'remesh', pre_simplify: false, remesh_resolution: 1024, remesh_band: 1, remesh_project: 0, repair_holes: true };
export interface MeshRun {
  settings: Record<string, unknown>; startedAt: Date; durationS: number;
  triangles: number; rawTriangles: number; peakCardMiB: number; cardMiBBefore: number; check: ReturnType<typeof checkGlb>;
}

type Gpu = { index: string; uuid: string; free: number; used: number; heat: number };
const gpus = (): Gpu[] => execFileSync('nvidia-smi', ['--query-gpu=index,uuid,memory.free,memory.used,temperature.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).trim().split('\n').map((l) => { const [index, uuid, free, used, heat] = l.split(', '); return { index, uuid, free: Number(free), used: Number(used), heat: Number(heat) }; });

/**
 * One picture in, one checked GLB out. Throws with a sentence a person can act on. `scratch` holds the worker's
 * files; give a folder that is cleaned up by the caller when this process may be killed part way.
 */
export async function makeMesh(image: string, out: string, o: Partial<MeshSettings> & { gpu?: string; scratch?: string; say?: (line: string) => void } = {}): Promise<MeshRun> {
  const s = { ...MESH_DEFAULTS, ...o }, say = o.say ?? (() => {});
  if (!existsSync(TRELLIS_PYTHON)) throw new Error(`TRELLIS Studio is not installed in ${TRELLIS_HOME}.`);
  const settings = { name: basename(out, '.glb').slice(0, 60), preset: 'high_detail', texture_method: 'trellis', height_m: 1, remove_bg: true, seed: s.seed, triangles: s.triangles, texture_size: s.texture, resolution: s.resolution, generation_options: REBUILD };
  const gpu = o.gpu ? gpus().find((g) => g.index === o.gpu) : gpus().sort((a, b) => Number(b.free >= 16_000) - Number(a.free >= 16_000) || a.heat - b.heat)[0];
  if (!gpu) throw new Error(`No GPU ${o.gpu ?? ''} was found.`);
  if (gpu.free < 16_000) throw new Error(`GPU ${gpu.index} has ${gpu.free} MiB free; 16,000 is needed. Unload the local model first.`);
  const env = { ...process.env, CUDA_VISIBLE_DEVICES: gpu.uuid };
  // Measured 2026-12-28: no new CUDA program can start while stable-diffusion.cpp (Vulkan) is running.
  for (let i = 0; ; i++) {
    try { execFileSync(TRELLIS_PYTHON, ['-c', 'import torch; torch.cuda.init()'], { env, stdio: 'ignore' }); break; } catch { /* busy */ }
    if (i === 20) throw new Error('CUDA will not start. Another graphics job, such as image generation, may be blocking it.');
    if (!i) say('Waiting for the graphics driver');
    await new Promise((r) => setTimeout(r, 10_000));
  }
  const job = mkdtempSync(join(o.scratch ?? tmpdir(), 'reckons-mesh-')), started = Date.now();
  let peak = 0;
  const watch = setInterval(() => { try { peak = Math.max(peak, gpus().find((g) => g.uuid === gpu.uuid)?.used ?? 0); } catch { /* try again */ } }, 1000);
  try {
    await sharp(image).rotate().png().toFile(join(job, 'input.png'));
    writeFileSync(join(job, 'settings.json'), JSON.stringify(settings));
    const child = spawn(TRELLIS_PYTHON, [join(TRELLIS_HOME, 'worker.py'), job], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    const read = (b: Buffer): void => { log += b; for (const l of String(b).split('\n')) if (l.startsWith('STAGE')) say(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${l.slice(6)}`); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    const code = await new Promise<number | null>((ok) => child.on('close', ok));
    if (code !== 0) throw new Error(`The worker stopped:\n${log.slice(-1500)}`);
    const result = JSON.parse(readFileSync(join(job, 'result.json'), 'utf8')) as Record<string, unknown>;
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(join(job, 'model.glb'), out);
    return {
      settings, startedAt: new Date(started), durationS: Math.round((Date.now() - started) / 1000),
      triangles: Number(result.triangles), rawTriangles: Number(result.raw_triangles), peakCardMiB: peak, cardMiBBefore: gpu.used, check: checkGlb(out),
    };
  } finally {
    clearInterval(watch);
    rmSync(job, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const arg = (k: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const whole = (k: string, d: number, ok: (n: number) => boolean): number => { const n = Number(arg(k, String(d))); if (!Number.isInteger(n) || !ok(n)) throw new Error(`--${k}=${arg(k)} is not allowed.`); return n; };
  const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');
  const title = arg('title').slice(0, 120), given = arg('image');
  if (!given && !title) throw new Error('Give --image=FILE or --title=NAME.');
  const out = resolve(arg('out', `${title ? title.replace(/[^\w-]+/g, '-') : basename(given, extname(given))}.glb`));
  const image = given ? resolve(given) : out.replace(/\.glb$/, '.png');
  const settings: MeshSettings = {
    seed: whole('seed', MESH_DEFAULTS.seed, (n) => n >= 0), triangles: whole('triangles', MESH_DEFAULTS.triangles, (n) => n >= 1000 && n <= 800_000),
    texture: whole('texture', MESH_DEFAULTS.texture, (n) => [1024, 2048, 4096].includes(n)), resolution: whole('resolution', MESH_DEFAULTS.resolution, (n) => [512, 1024, 1536].includes(n)),
  };
  if (given && !existsSync(image)) throw new Error(`No such picture: ${image}`);
  if (!existsSync(TRELLIS_PYTHON)) throw new Error(`TRELLIS Studio is not installed in ${TRELLIS_HOME}.`);
  if (!given) {
    console.log('Drawing the picture');
    const { generateImagePng } = await import('./gen-assets.js');
    mkdirSync(dirname(image), { recursive: true });
    generateImagePng((process.argv.includes('--figure') ? figurePicturePrompt : modelPicturePrompt)(title), settings.seed, image, 1024);
  }
  const run = await makeMesh(image, out, { ...settings, ...(arg('gpu') ? { gpu: arg('gpu') } : {}), say: console.log });
  if (!run.check.ok) { rmSync(out, { force: true }); throw new Error(`The mesh did not pass: ${JSON.stringify(run.check)}`); }
  const copy = out.replace(/\.glb$/, '') + '.png'; // what it was made from
  if (given && copy !== image) await sharp(image).rotate().png().toFile(copy);
  writeFileSync(out.replace(/\.glb$/, '') + '.receipt.json', JSON.stringify({
    tool: 'TRELLIS Studio worker (MIT), TRELLIS.2 (MIT), DINOv3 (DINOv3 License)', ranAt: run.startedAt.toISOString(), durationS: run.durationS,
    input: { ...(title ? { title } : {}), file: basename(image), sha256: sha(image) }, settings: run.settings, output: { file: basename(out), sha256: sha(out), bytes: readFileSync(out).length },
    triangles: run.triangles, rawTriangles: run.rawTriangles, peakCardMiB: run.peakCardMiB, cardMiBBefore: run.cardMiBBefore, check: run.check,
  }, null, 2) + '\n');
  console.log(`${out}: ${run.triangles} triangles, ${run.durationS} s, ${(run.peakCardMiB / 1024).toFixed(1)} GiB used on the card at most`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  // Not awaited: main() loads gen-assets.ts, which itself loads this file and would wait for it forever.
  void main().catch((e) => { console.error((e as Error).message); process.exitCode = 1; });
}

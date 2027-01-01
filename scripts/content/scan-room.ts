#!/usr/bin/env npx tsx
/**
 * Reconstruct a scanned room into a Gaussian splat on the person's own machine (F58.9.6 / kb:room-scan-capture).
 *
 *   input   a Stray Scanner export folder (rgb.mp4, odometry.csv, camera_matrix.csv, depth/) or any video file
 *   stages  frames  ffmpeg extracts ~200 frames, the blurriest dropped (Laplacian variance)
 *           poses   COLMAP (pycolmap) sequential matching + incremental mapping
 *           train   Brush (Apache-2.0) trains a splat from the COLMAP folder
 *           check   COLMAP registered >= 50% of the frames AND asset-checks.ts accepts the PLY
 *           crop    drop floaters outside the robust (1st-99th percentile + margin) box of the Gaussian centres
 *           compress a LOSSY copy (splat.spz by default; --format sog needs a GPU via RECKONS_SPLAT_GPU) converted back and count/extent-checked
 *   output  <out>/splat.ply, <out>/splat.<sog|spz> and <out>/receipt.json (origin "reconstructed")
 *
 * A RECONSTRUCTED SPLAT RECORDS WHAT WAS THERE; the receipt is what says so. The tools' exit codes are
 * not evidence: a stage that exits 0 but registers 3 frames, or writes a PLY of NaNs, fails here.
 *
 * Stray Scanner's ARKit poses and depth are NOT used in this version: the app does not document the axis
 * or quaternion convention, so COLMAP recomputes poses from the video. odometry.csv is parsed only to
 * cross-check the frame count and report the path length.
 *
 * Attach (F58.9.20): --space=<slug> [--workspace=<dir>] [--label=<text>] copies the finished splat to
 *          <workspace>/kbs/<slug>/assets/splats/<content id>.spz and queues PENDING rows addressed to that
 *          space (never confirmed). The space is checked BEFORE the half-hour reconstruction starts.
 *          --attach=<finished scan dir> --space=<slug> does only that, for a scan that already finished.
 *          --derived-from=<node IRI> (repeatable) states <splat> urn:kbase:predicate/reconstructed-from <IRI>; --link-from=<subject IRI>,<predicate IRI>
 *          (repeatable) states <subject> <predicate> <splat>. With neither, ONE question row asks which capture it is a scan of.
 *          --links-only adds just those link rows to a splat that is already attached.
 *
 * Curated frames (F58.9.6.1): a folder of jpg/png images that is not a Stray export is used AS GIVEN. Extraction and the automatic
 *          sharpness selection are skipped; the receipt records source "curated", the count and a hash of the folder's contents.
 *
 * Usage:   npm run scan:room -- <input> [--out dir] [--steps 30000] [--frames 200] [--space slug]
 *          npm run scan:room -- --attach=<scan dir> --space=<slug> [--workspace dir]
 *          npm run scan:room -- --check <out dir>      verify a finished scan's receipt, hash and splat
 * Tools:   scripts/content/gen-setup.sh installs them into RECKONS_GEN_HOME (~/.local/share/reckons/gen).
 * Output stays out of git: the default out dir is ~/.local/share/reckons/scans/<input-hash>.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import sharp from 'sharp';
import { assertLinkIris, attachFinishedScan, attachSplat, jobResult, parseLinkFrom, requireSpace, resolveWorkspace, type AttachResult, type Links } from './scan-attach.js';
import { checkSplat } from './asset-checks.js';
import { readPriorState } from './scan-state.js';
import { compressSplat, cropPly, reducePly, verifyCompressed, type CompressFormat } from './splat-compress.js';
import { plyCentres } from '../../src/lib/3d/splat-check.js';
import { robustExtent } from '../../src/lib/3d/robust-extent.js';
import { judgeJoin, captureOfFrame, type MultiRecord } from './scan-multi-lib.js';
import {
  chooseFps, detectInput, folderContentHash, isCuratedFrames, judgeCropKept, judgeRegistration, MIN_CURATED_IMAGES, parseOdometry, pathLength, selectSharpest, TRAIN_STATE_FILE,
  validateReceipt, type FramesRecord, type ScanReceipt,
} from './scan-room-lib.js';

const GEN = process.env.RECKONS_GEN_HOME ?? join(homedir(), '.local/share/reckons/gen');
const PY = join(GEN, 'venv/bin/python');
const BRUSH = join(GEN, 'bin/brush/brush_app');
const VK_LIB = join(GEN, 'lib/vk/usr/lib/x86_64-linux-gnu');
const COLMAP_PY = resolve(import.meta.dirname, 'scan_colmap.py');

class StageError extends Error {
  constructor(public stage: string, msg: string) { super(`[${stage}] ${msg}`); }
}

function sha256File(file: string): Promise<string> {
  const h = createHash('sha256');
  return new Promise((ok, bad) => createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad));
}

function arg(argv: string[], name: string, fallback?: string): string | undefined {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return fallback;
  return argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
}

/** Variance of a Laplacian-filtered 480-wide greyscale copy: a standard cheap blur score. */
async function sharpness(file: string): Promise<number> {
  const { data } = await sharp(file).resize(480).greyscale()
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 })
    .raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sumSq = 0;
  for (const v of data) { sum += v; sumSq += v * v; }
  const mean = sum / data.length;
  return sumSq / data.length - mean * mean;
}

function probe(video: string) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,height,avg_frame_rate,nb_frames:format=duration', '-of', 'json', video], { encoding: 'utf8' }));
  const [n, d] = String(j.streams[0].avg_frame_rate).split('/').map(Number);
  return { width: j.streams[0].width as number, height: j.streams[0].height as number, fps: d ? n / d : n, durationS: Number(j.format.duration) };
}

function run(stage: string, cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): string {
  const r = spawnSync(cmd, args, { env, encoding: 'utf8', maxBuffer: 256 << 20 });
  if (r.error) throw new StageError(stage, `${cmd} could not start: ${r.error.message}`);
  if (r.status !== 0) throw new StageError(stage, `${basename(cmd)} exited ${r.status}\n${(r.stderr || r.stdout).split('\n').slice(-15).join('\n')}`);
  return r.stdout + r.stderr;
}

export async function scanRoom(argv: string[]): Promise<ScanReceipt> {
  const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && /^--(out|steps|frames|format|max-gaussians|sh-degree|max-scale-fraction|space|workspace|attach|label|derived-from|link-from|captures-file)$/.test(argv[i - 1])));
  const inputArg = positional[0];
  if (!inputArg) throw new Error('usage: npm run scan:room -- <Stray Scanner folder | video file> [--out dir] [--steps N] [--frames N]');
  const inputPath = resolve(inputArg);
  if (!existsSync(inputPath)) throw new Error(`no such input: ${inputPath}`);
  const isDir = statSync(inputPath).isDirectory();
  const input = detectInput(inputPath, isDir, isDir ? readdirSync(inputPath) : []);
  for (const [what, p] of [['COLMAP (pycolmap venv)', PY], ['Brush', BRUSH]] as const) {
    if (!existsSync(p)) throw new Error(`${what} not installed at ${p} — run scripts/content/gen-setup.sh`);
  }
  const steps = Number(arg(argv, 'steps', '30000'));
  const target = Number(arg(argv, 'frames', '200'));

  // For a curated folder the "input" is the whole set: its hash covers every file name and content.
  const curated = input.kind === 'images'
    ? await Promise.all(input.images.map(async (name) => ({ name, sha256: await sha256File(join(input.dir, name)), bytes: statSync(join(input.dir, name)).size })))
    : null;
  if (curated && curated.length < MIN_CURATED_IMAGES) throw new Error(`only ${curated.length} images in ${inputPath}; a scan needs at least ${MIN_CURATED_IMAGES} overlapping frames`);
  const inputHash = curated ? folderContentHash(curated) : await sha256File((input as { video: string }).video);
  const out = resolve(arg(argv, 'out') ?? join(homedir(), '.local/share/reckons/scans', inputHash.slice(0, 12)));
  mkdirSync(out, { recursive: true });
  const work = join(out, 'work');
  // --resume: keep the trained splat (splat.uncropped.ply) and its receipt, and redo only crop, reduce and compress
  // with new settings. It exists because training is half an hour and the later stages take seconds.
  const prior = argv.includes('--resume') ? readPriorState(out) : null;
  if (argv.includes('--resume') && !prior) throw new Error(`--resume needs receipt.json or ${TRAIN_STATE_FILE} in the out dir`);
  if (prior) {
    if (!existsSync(join(out, 'splat.uncropped.ply'))) throw new Error('--resume needs splat.uncropped.ply in the out dir');
    if (prior.crop && await sha256File(join(out, 'splat.uncropped.ply')) !== prior.crop.uncropped.sha256) throw new Error('--resume: splat.uncropped.ply does not match the receipt');
    if (prior.input.sha256 !== inputHash) throw new Error('--resume: the receipt was made from a different input');
  } else {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(join(work, 'cand'), { recursive: true });
    mkdirSync(join(work, 'images'), { recursive: true });
  }
  const notes: string[] = prior ? [...prior.notes] : [];
  const stagesS: Record<string, number> = prior ? { ...prior.stagesS } : {};
  const timed = async <T>(name: string, f: () => Promise<T> | T) => {
    const t = Date.now();
    try { return await f(); } finally { stagesS[name] = Number(((Date.now() - t) / 1000).toFixed(1)); console.log(`   ${name}: ${stagesS[name]}s`); }
  };

  // The phone's own pose log, when there is one: cross-check only.
  const info = input.kind === 'images' ? null : probe(input.video);
  if (input.kind === 'stray' && info) {
    const rows = parseOdometry(readFileSync(join(input.dir, 'odometry.csv'), 'utf8'));
    const approxFrames = Math.round(info.durationS * info.fps);
    notes.push(`odometry.csv: ${rows.length} poses, ${pathLength(rows).toFixed(2)} m travelled (video about ${approxFrames} frames); phone poses and depth not used`);
    if (Math.abs(rows.length - approxFrames) > Math.max(5, approxFrames * 0.05)) notes.push('odometry row count differs from the video frame count by more than 5%');
  }

  // MULTI-SCAN (F58.9.19): scan-multi.ts pools the frames of several captures into one curated folder and passes the manifest here.
  const multiManifest = arg(argv, 'captures-file') ? JSON.parse(readFileSync(resolve(arg(argv, 'captures-file') as string), 'utf8')) as {
    matcher: MultiRecord['matcher']; matcherReason: string; vocabTree: string | null;
    captures: { name: string; source: string; keyframes: number; camera: string }[];
  } : null;
  let multi: MultiRecord | undefined = prior?.multi;
  let extracted = 0, kept = 0, registered = 0, pycolmap = 'unknown';
  const fps = info ? chooseFps(info.durationS, info.fps, Math.round(target * 1.25)) : 0;
  const ply = join(out, 'splat.ply');
  const uncropped = join(out, 'splat.uncropped.ply');
  let registration = judgeRegistration(0, 0);
  if (prior) {
    ({ kept, registered } = prior.frames);
    extracted = isCuratedFrames(prior.frames) ? prior.frames.supplied : prior.frames.extracted;
    pycolmap = prior.tools.pycolmap;
    registration = prior.checks.registration;
    copyFileSync(uncropped, ply);
    console.log('== resume: frames, poses and training are kept from the earlier run');
  } else {
  // ── frames
  if (input.kind === 'images') {
    // Supplied by the owner after looking at every frame: no extraction, no scoring, no dropping. Names are kept, because
    // COLMAP's sequential matching follows file-name order and the folder is in capture order.
    console.log(`== frames (${input.images.length} images supplied, used as given)`);
    await timed('frames', () => {
      for (const f of input.images) copyFileSync(join(input.dir, f), join(work, 'images', f));
      extracted = kept = input.images.length;
    });
    notes.push(`frames supplied by the owner (curated, ${kept} images, folder sha256 ${inputHash.slice(0, 12)}); no extraction and no automatic blur selection were run`);
  } else if (info) {
  console.log(`== frames (${info.width}x${info.height}, ${info.durationS.toFixed(1)} s, ${info.fps.toFixed(1)} fps)`);
  await timed('frames', async () => {
    run('frames', 'ffmpeg', ['-v', 'error', '-y', '-i', input.video, '-vf', `fps=${fps},scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease`, '-q:v', '2', join(work, 'cand', '%05d.jpg')]);
    const cands = readdirSync(join(work, 'cand')).filter((f) => f.endsWith('.jpg')).sort();
    extracted = cands.length;
    if (extracted < 20) throw new StageError('frames', `only ${extracted} frames extracted; need a video with at least a few seconds of motion`);
    const scores: number[] = [];
    for (const f of cands) scores.push(await sharpness(join(work, 'cand', f)));
    const keepIdx = selectSharpest(scores, Math.min(extracted, target));
    for (const i of keepIdx) copyFileSync(join(work, 'cand', cands[i]), join(work, 'images', cands[i]));
    kept = keepIdx.length;
  });
  console.log(`   ${extracted} extracted at ${fps} fps, ${kept} kept after dropping the blurriest`);
  }

  // ── poses
  console.log(`== poses (COLMAP, ${multiManifest ? `${multiManifest.matcher} matching across ${multiManifest.captures.length} captures, one camera each` : 'sequential matching'})`);
  let registered = 0, pycolmap = 'unknown';
  if (multiManifest) writeFileSync(join(work, 'captures.json'), JSON.stringify({ matcher: multiManifest.matcher, vocabTree: multiManifest.vocabTree }));
  await timed('poses', () => {
    const o = run('poses', PY, [COLMAP_PY, work]);
    const line = o.trim().split('\n').reverse().find((l) => l.startsWith('{'));
    if (!line) throw new StageError('poses', `no result from COLMAP\n${o.slice(-600)}`);
    const j = JSON.parse(line);
    registered = j.registered; pycolmap = j.version ?? 'unknown';
    notes.push(`colmap: ${j.models} model(s), ${j.points} sparse points, features ${j.featuresS}s, matching ${j.matchingS}s, mapping ${j.mappingS}s`);
  });
  registration = judgeRegistration(registered, kept);
  console.log(`   registered ${registered} of ${kept}`);
  if (multiManifest) {
    // Every capture must be in the ONE model written for training; a capture COLMAP left in another sub-model is a failure, not a smaller scan.
    const listing = JSON.parse(readFileSync(join(work, 'models.json'), 'utf8')) as { models: string[][] };
    const supplied: Record<string, number> = {};
    for (const f of readdirSync(join(work, 'images'))) { const c = captureOfFrame(f); supplied[c] = (supplied[c] ?? 0) + 1; }
    const verdict = judgeJoin(supplied, listing);
    for (const c of verdict.captures) console.log(`   capture ${c.name}: ${c.registered} of ${c.supplied} registered${c.joined ? '' : '  DID NOT JOIN'}`);
    console.log(`   ${verdict.modelsFound} COLMAP model(s); ${verdict.singleModel ? 'every capture is in the largest one' : 'NOT every capture is in one model'}`);
    multi = {
      matcher: multiManifest.matcher, matcherReason: multiManifest.matcherReason, modelsFound: verdict.modelsFound, singleModel: verdict.singleModel,
      captures: verdict.captures.map((c) => { const m = multiManifest.captures.find((x) => x.name === c.name); return { ...c, source: m?.source ?? '?', keyframes: m?.keyframes ?? c.supplied, camera: m?.camera ?? 'SIMPLE_RADIAL' }; }),
    };
    writeFileSync(join(out, 'multi-receipt.json'), JSON.stringify(multi, null, 2) + '\n');
    if (!verdict.singleModel) throw new StageError('poses', verdict.failures.join('; '));
  }
  if (!registration.pass) throw new StageError('poses', registration.problems.join('; '));

  // ── train
  console.log(`== train (Brush, ${steps} steps)`);
  rmSync(ply, { force: true });
  await timed('train', () => {
    run('train', BRUSH, [work, '--total-steps', String(steps), '--export-every', String(steps), '--export-path', out, '--export-name', 'splat.ply',
      '--eval-every', String(steps * 10), '--seed', '42'],
      { ...process.env, LD_LIBRARY_PATH: `${VK_LIB}:${process.env.LD_LIBRARY_PATH ?? ''}` });
  });
  if (!existsSync(ply)) throw new StageError('train', `Brush exited 0 but wrote no ${ply} (it wrote: ${readdirSync(out).join(', ')})`);
  // Kept so that a failure in crop, reduce or compress does not lose the half hour of training (--resume reads it).
  writeFileSync(join(out, TRAIN_STATE_FILE), JSON.stringify({
    input: { kind: input.kind, name: basename(inputPath), sha256: inputHash, bytes: curated ? curated.reduce((n, c) => n + c.bytes, 0) : statSync((input as { video: string }).video).size },
    frames: input.kind === 'images' ? { source: 'curated', supplied: kept, kept, registered, folderSha256: inputHash } : { extracted, kept, registered, fps },
    tools: { ffmpeg: run('frames', 'ffmpeg', ['-version']).split('\n')[0], pycolmap, brush: run('train', BRUSH, ['--version']).trim() },
    stagesS, checks: { registration, splat: checkSplat(ply) }, notes,
  }, null, 2));
  }

  // ── crop: drop floaters far outside the room, so they neither inflate the extent nor the compressed file
  // Large Gaussians draw the long streaks seen outside a room's walls (measured 2026-10-14: removing the 1.8% above
  // 2% of the extent took the streaks away), so they are dropped with the floaters. Log-space sizes are not used: stats and -V read linear scale.
  const maxScaleFraction = Number(arg(argv, 'max-scale-fraction', '0.02'));
  console.log('== crop');
  let crop: ScanReceipt['crop'];
  await timed('crop', async () => {
    const raw = checkSplat(ply);
    if (!raw.pass) throw new StageError('crop', `trained splat failed its check: ${raw.problems.join('; ')}`);
    const re = robustExtent(await plyCentres(new Uint8Array(readFileSync(ply)), 500_000));
    if (!re) throw new StageError('crop', 'no usable Gaussian centres');
    rmSync(uncropped, { force: true });
    renameSync(ply, uncropped);
    const maxScale = maxScaleFraction > 0 ? maxScaleFraction * Math.min(raw.measured.extent as number, re.extent) : undefined;
    cropPly(uncropped, ply, re.box, maxScale);
    const after = checkSplat(ply);
    if (!after.pass) throw new StageError('crop', `cropped splat failed its check: ${after.problems.join('; ')}`);
    const before = Number(raw.measured.count), kept = Number(after.measured.count);
    const share = judgeCropKept(before, kept);
    if (!share.pass) throw new StageError('crop', share.problems.join('; '));
    crop = {
      box: { min: re.box.min.map((v) => Number(v.toFixed(4))), max: re.box.max.map((v) => Number(v.toFixed(4))) },
      before, after: kept, removed: before - kept, rawExtent: Number(raw.measured.rawExtent), extent: Number(after.measured.rawExtent),
      maxScale: maxScale === undefined ? null : Number(maxScale.toFixed(4)),
      uncropped: { file: 'splat.uncropped.ply', sha256: await sha256File(uncropped), bytes: statSync(uncropped).size },
    };
    console.log(`   ${before} -> ${kept} Gaussians (${before - kept} floaters and oversized Gaussians dropped), extent ${crop.rawExtent} -> ${crop.extent}`);
  });

  // ── reduce (optional, lossy): --max-gaussians N and/or --sh-degree 0..3, so the shipped file fits a budget
  const maxG = arg(argv, 'max-gaussians') ? Number(arg(argv, 'max-gaussians')) : null;
  const shDeg = arg(argv, 'sh-degree') !== undefined ? Number(arg(argv, 'sh-degree')) : null;
  let reduce: ScanReceipt['reduce'];
  if (maxG || shDeg !== null) {
    console.log(`== reduce (max ${maxG ?? 'any'} Gaussians, SH degree ${shDeg ?? 'kept'})`);
    await timed('reduce', () => {
      const full = join(out, 'splat.cropped.ply');
      rmSync(full, { force: true });
      renameSync(ply, full);
      reducePly(full, ply, { shDegree: shDeg ?? undefined, maxGaussians: maxG ?? undefined });
      const before = Number(checkSplat(full).measured.count), after = Number(checkSplat(ply).measured.count);
      reduce = { before, after, shDegree: shDeg, maxGaussians: maxG };
      console.log(`   ${before} -> ${after} Gaussians`);
    });
  }

  // ── check
  console.log('== check');
  const splat = checkSplat(ply);
  if (!splat.pass) throw new StageError('check', `splat check failed: ${splat.problems.join('; ')}`);

  // ── compress (lossy; the PLY stays the record, the compressed copy is what a browser should load)
  console.log('== compress');
  let compressed: ScanReceipt['compressed'];
  await timed('compress', () => {
    const c = compressSplat(ply, { format: (arg(argv, 'format') as CompressFormat | undefined) });
    if (!c.check.pass) throw new StageError('compress', `compressed copy failed its decode check: ${c.check.problems.join('; ')}`);
    compressed = { format: c.format, lossy: true, file: c.file, sha256: c.sha256, bytes: c.bytes, ratio: c.ratio, gaussians: c.gaussians, extent: c.extent, check: { pass: c.check.pass, problems: c.check.problems } };
    console.log(`   ${c.file}: ${(c.bytes / 1e6).toFixed(2)} MB, ${c.ratio}x smaller than the PLY (lossy)`);
  });

  const registeredCount = Number(registration.measured?.registered ?? registered);
  const framesRecord = (): FramesRecord => input.kind === 'images'
    ? { source: 'curated', supplied: kept, kept, registered: registeredCount, folderSha256: inputHash }
    : { extracted, kept, registered: registeredCount, fps };
  const receipt: ScanReceipt = {
    origin: 'reconstructed',
    input: { kind: input.kind, name: basename(inputPath), sha256: inputHash, bytes: curated ? curated.reduce((n, c) => n + c.bytes, 0) : statSync((input as { video: string }).video).size },
    // ONE MEASURE, ONE FIELD (F74.15): the summary figure IS the check's measured value, taken
    // from the check at write time — there is no second copy to drift from. (Before this, the
    // receipt read the outer variable that the fresh-run branch's own `registered` shadows, so fresh runs wrote 0 here
    // while the check had measured the true count.) A resumed receipt written before
    // checks carried a measured count falls back to the count it already recorded.
    frames: framesRecord(),
    tools: {
      ffmpeg: run('frames', 'ffmpeg', ['-version']).split('\n')[0],
      pycolmap,
      brush: run('train', BRUSH, ['--version']).trim(),
    },
    settings: { totalSteps: steps, ...(input.kind === 'images' ? {} : { targetFrames: target }), matching: multi ? `${multi.matcher} across captures` : 'sequential overlap 10', cameraModel: multi ? 'SIMPLE_RADIAL, one camera per capture' : 'SIMPLE_RADIAL single camera', minRegisteredFraction: 0.5, seed: 42 },
    stagesS,
    gaussians: Number(splat.measured.count),
    output: { file: 'splat.ply', sha256: await sha256File(ply), bytes: statSync(ply).size },
    checks: { registration, splat },
    multi,
    crop,
    reduce,
    compressed,
    ranAt: new Date().toISOString(),
    notes,
  };
  const bad = validateReceipt(receipt);
  if (bad.length) throw new StageError('check', `receipt invalid: ${bad.join('; ')}`);
  writeFileSync(join(out, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  rmSync(join(work, 'cand'), { recursive: true, force: true });
  console.log(`== done: ${ply} (${receipt.gaussians} Gaussians, ${(receipt.output.bytes / 1e6).toFixed(1)} MB)\n   receipt: ${join(out, 'receipt.json')}`);
  return receipt;
}

/** `--check <out dir>`: re-verify a finished scan from its receipt alone (the F166 done-when). */
export async function checkScan(dir: string): Promise<string[]> {
  const rf = join(resolve(dir), 'receipt.json');
  if (!existsSync(rf)) return [`no receipt.json in ${dir}`];
  const r = JSON.parse(readFileSync(rf, 'utf8')) as ScanReceipt;
  const problems = validateReceipt(r);
  const ply = join(resolve(dir), r.output?.file ?? 'splat.ply');
  if (!existsSync(ply)) return [...problems, `missing ${ply}`];
  if (await sha256File(ply) !== r.output.sha256) problems.push('splat.ply does not match the receipt hash');
  const c = checkSplat(ply);
  if (!c.pass) problems.push(...c.problems);
  if (r.compressed) problems.push(...verifyCompressed(resolve(dir), r.compressed));
  return problems;
}

/**
 * `--export <scan dir> <dest dir> [--synthetic "note"]`: publish a finished scan into the repository.
 * Copies ONLY the compressed splat and a receipt that says so (the PLY is far too big to commit and
 * stays in the scan dir). The scan is re-verified first, and the copy is verified after.
 */
export async function exportScan(dir: string, dest: string, syntheticNote?: string): Promise<void> {
  const problems = await checkScan(dir);
  if (problems.length) throw new Error(`refusing to publish a scan that does not verify:\n${problems.join('\n')}`);
  const r = JSON.parse(readFileSync(join(resolve(dir), 'receipt.json'), 'utf8')) as ScanReceipt;
  if (!r.compressed) throw new Error('this scan has no compressed copy to publish');
  mkdirSync(resolve(dest), { recursive: true });
  copyFileSync(join(resolve(dir), r.compressed.file), join(resolve(dest), r.compressed.file));
  const published: ScanReceipt = {
    ...r,
    synthetic: syntheticNote ? { note: syntheticNote, generator: 'scripts/content/scan-synthetic-room.py' } : undefined,
    published: { files: [r.compressed.file, 'receipt.json'], note: `${r.output.file} (${(r.output.bytes / 1e6).toFixed(1)} MB) and ${r.crop?.uncropped.file ?? 'the uncropped PLY'} are not committed; hashes are recorded here. Verify the committed copy with npm run gen:check.` },
  };
  writeFileSync(join(resolve(dest), 'receipt.json'), JSON.stringify(published, null, 2) + '\n');
  console.log(`published ${r.compressed.file} and receipt.json to ${dest}`);
}

/** When run by the local queue, record what the job produced where the worker will read it (DoneJob.result). */
function reportResult(r: AttachResult): void {
  console.log(`attached ${r.url} to space "${r.space}": ${r.copied ? 'copied' : 'already there'}, ${r.rows} row(s) queued as pending, ${r.rowsAlreadyQueued} already queued`);
  const out = process.env.RECKONS_JOB_RESULT;
  if (out) writeFileSync(out, JSON.stringify(jobResult(r)) + '\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const space = arg(a, 'space');
  const finished = arg(a, 'attach');
  const label = arg(a, 'label');
  const workspace = () => resolveWorkspace(arg(a, 'workspace'));
  const many = (name: string) => a.filter((x) => x.startsWith(`--${name}=`)).map((x) => x.slice(name.length + 3));
  const links = (): Links => { const l = { derivedFrom: many('derived-from'), linkFrom: parseLinkFrom(many('link-from')) }; assertLinkIris(l); return l; };
  const linksOnly = a.includes('--links-only');
  const run = a[0] === '--export'
    ? exportScan(a[1], a[2], arg(a, 'synthetic')).then(() => undefined)
    : a[0] === '--check'
    ? checkScan(a[1] ?? '.').then((p) => { if (p.length) throw new Error(p.join('\n')); console.log('scan receipt and splat verified'); })
    : finished !== undefined
    ? Promise.resolve().then(() => {
        if (!space) throw new Error('--attach needs --space=<space slug>');
        reportResult(attachFinishedScan({ scanDir: finished, workspace: workspace(), space, label, links: links(), linksOnly }));
      })
    : Promise.resolve().then(() => { if (space) { requireSpace(workspace(), space); links(); } }).then(() => scanRoom(a)).then((receipt) => {
        if (!space) return;
        const out = resolve(arg(a, 'out') ?? join(homedir(), '.local/share/reckons/scans', receipt.input.sha256.slice(0, 12)));
        if (!receipt.compressed) throw new Error('the scan finished but has no compressed copy to attach');
        reportResult(attachSplat({ splat: join(out, receipt.compressed.file), workspace: workspace(), space, label, links: links() }));
      });
  run.catch((e) => { console.error(`\nFAILED ${e.message}`); process.exit(1); });
}

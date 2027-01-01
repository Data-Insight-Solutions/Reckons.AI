/**
 * Extracts the fox game's side-mode sprite sheet from a generated gallop GIF.
 *
 * Source of the default art: Matt's Gemini / Nano-Banana-3 generation set
 * (`Fox-20261221T183030Z-1-001`, downloaded 2026-12-21). The GIF frames are
 * opaque light-gray; the game needs transparency, so each frame is keyed by a
 * border flood-fill (Euclidean RGB distance to the border-averaged background
 * colour), a one-pass fringe erosion trims the anti-aliased halo, and every
 * frame is bottom-aligned to a common ground row so the fox's feet do not jump
 * between cells in game.
 *
 * Usage:
 *   npx tsx scripts/game/extract-fox-sprites.ts --in=<gif> --out=<dir> [--frames=0,4,8,12,16,20,24] [--tol=24] [--pocket-tol=24]
 *
 * --tol keys the background connected to the image border; --pocket-tol keys
 * ENCLOSED background pockets (the gap between standing legs, sealed by the
 * silhouette). Colour alone cannot separate backdrop from white fur — shaded fur
 * sits inside the border tol of the backdrop — so enclosed components are voted
 * on twice: CHROMA (flat backdrop is neutral, fox white fur is warm) and AREA
 * (real pockets are >=91 px, fur pinholes <=29 px at 512x288). Both guards are
 * needed; see keyEnclosedBackground.
 *
 * Writes <out>/gallop-sheet.png (cells in a single row, in --frames order) and
 * <out>/receipt.json recording the source md5, the frame indices and the
 * processing steps, so the derived asset always carries its provenance.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';

const FRAME_W = 512;
const FRAME_H = 288;
const GROUND_ROW = FRAME_H - 1;

interface Args {
  input: string;
  outDir: string;
  frames: number[];
  tol: number;
  pocketTol: number;
}

function parseArgs(): Args {
  const args: Args = { input: '', outDir: 'static/img/fox', frames: [0, 4, 8, 12, 16, 20, 24], tol: 24, pocketTol: 24 };
  for (const argv of process.argv.slice(2)) {
    const m = /^--([\w-]+)=(.*)$/s.exec(argv);
    if (!m) continue;
    const [, key, value] = m;
    if (key === 'in') args.input = value;
    else if (key === 'out') args.outDir = value;
    else if (key === 'tol') args.tol = Number(value);
    else if (key === 'pocket-tol') args.pocketTol = Number(value);
    else if (key === 'frames') args.frames = value.split(',').map((n) => Number(n.trim()));
  }
  if (!args.input) {
    console.error('usage: extract-fox-sprites.ts --in=<gif> [--out=<dir>] [--frames=csv] [--tol=n] [--pocket-tol=n]');
    process.exit(1);
  }
  if (args.frames.some((n) => !Number.isInteger(n) || n < 0)) {
    console.error('--frames must be a comma-separated list of non-negative integers');
    process.exit(1);
  }
  return args;
}

/** Flood-fills background pixels (within `tol` Euclidean RGB of `bg`) from every border seed. */
function keyOutBackground(raw: Uint8Array, bg: [number, number, number], tol: number): Uint8Array {
  const alpha = new Uint8Array(FRAME_W * FRAME_H); // 1 = keep, 0 = keyed out
  const seen = new Uint8Array(FRAME_W * FRAME_H);
  const stack: number[] = [];
  const tol2 = tol * tol;
  const dist2 = (i: number): number => {
    const r = raw[i * 4] - bg[0];
    const g = raw[i * 4 + 1] - bg[1];
    const b = raw[i * 4 + 2] - bg[2];
    return r * r + g * g + b * b;
  };
  const push = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= FRAME_W || y >= FRAME_H) return;
    const i = y * FRAME_W + x;
    if (seen[i]) return;
    seen[i] = 1;
    if (dist2(i) <= tol2) {
      alpha[i] = 0;
      stack.push(i);
    }
  };
  for (let x = 0; x < FRAME_W; x++) {
    push(x, 0);
    push(x, FRAME_H - 1);
  }
  for (let y = 0; y < FRAME_H; y++) {
    push(0, y);
    push(FRAME_W - 1, y);
  }
  while (stack.length) {
    const i = stack.pop() as number;
    const x = i % FRAME_W;
    const y = (i - x) / FRAME_W;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
  // Flooded pixels are background; everything else keeps its source opacity.
  for (let i = 0; i < alpha.length; i++) alpha[i] = !seen[i] && raw[i * 4 + 3] > 0 ? 1 : 0;
  return alpha;
}

/**
 * Keys out ENCLOSED background pockets: background-coloured components the
 * border flood-fill cannot reach because the fox's own silhouette seals them
 * (the gap between standing legs is a closed window onto the backdrop). The
 * border flood only removes background connected to the image border; these
 * pockets are topological holes, so they get their own connected-component
 * pass over the same colour test.
 *
 * Colour alone cannot separate backdrop from the fox's white fur (both sit in
 * the same RGB neighbourhood), so each candidate component is voted on by
 * CHROMA: the flat backdrop is neutral grey (max-min channel spread <= 8)
 * while the fox's white fur is warm cream. A component is keyed only when its
 * pixels are neutral-majority; warm-majority components (fur patches) survive
 * even at a loose tolerance.
 */
function keyEnclosedBackground(alpha: Uint8Array, raw: Uint8Array, bg: [number, number, number], tol: number): number {
  const tol2 = tol * tol;
  // Shaded white fur can fall inside the backdrop colour neighbourhood, so the
  // chroma vote alone leaves tiny neutral-majority pinholes in the fur. Area
  // separates them: real backdrop pockets (leg gaps, body arches) are orders of
  // magnitude larger than fur pinholes. FOX_MIN_KEY_AREA overrides for measurement.
  const minKeyArea = process.env.FOX_MIN_KEY_AREA ? Number(process.env.FOX_MIN_KEY_AREA) : 48;
  const sizes: number[] = [];
  const inS = new Uint8Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) {
    const r = raw[i * 4] - bg[0];
    const g = raw[i * 4 + 1] - bg[1];
    const b = raw[i * 4 + 2] - bg[2];
    inS[i] = r * r + g * g + b * b <= tol2 ? 1 : 0;
  }
  const seen = new Uint8Array(alpha.length);
  const stack: number[] = [];
  const comp: number[] = [];
  let removed = 0;
  let components = 0;
  for (let start = 0; start < alpha.length; start++) {
    if (!inS[start] || seen[start] || !alpha[start]) continue; // alpha already keyed here = border-connected
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    comp.length = 0;
    let neutral = 0;
    let warm = 0;
    while (stack.length) {
      const i = stack.pop() as number;
      comp.push(i);
      const spread = Math.max(raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2]) - Math.min(raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2]);
      if (spread <= 8) neutral++;
      else warm++;
      const x = i % FRAME_W;
      const y = (i - x) / FRAME_W;
      const push = (j: number): void => {
        if (inS[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      };
      if (x > 0) push(i - 1);
      if (x < FRAME_W - 1) push(i + 1);
      if (y > 0) push(i - FRAME_W);
      if (y < FRAME_H - 1) push(i + FRAME_W);
    }
    if (neutral > warm) {
      sizes.push(comp.length);
      if (comp.length > minKeyArea) {
        components++;
        for (const i of comp) {
          alpha[i] = 0;
          removed++;
        }
      }
    }
  }
  if (components) console.log(`  enclosed background pockets: ${components} neutral-majority component(s), ${removed} px removed`);
  if (process.env.FOX_STAGE_LOG) {
    sizes.sort((a, b) => a - b);
    console.log(`  enclosed component sizes: ${sizes.join(",")}`);
  }
  return removed;
}

/**
 * Drops dust specks: opaque components smaller than `minArea`. The generated
 * backdrop carries a few stray light flecks that are not background-coloured
 * enough for the colour test but are far smaller than any fox body part, so
 * area separates them deterministically.
 */
function despeckle(alpha: Uint8Array, minArea: number): number {
  const seen = new Uint8Array(alpha.length);
  const stack: number[] = [];
  let removed = 0;
  let components = 0;
  for (let start = 0; start < alpha.length; start++) {
    if (!alpha[start] || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    const comp: number[] = [];
    while (stack.length) {
      const i = stack.pop() as number;
      comp.push(i);
      const x = i % FRAME_W;
      const y = (i - x) / FRAME_W;
      const push = (j: number): void => {
        if (alpha[j] && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      };
      if (x > 0) push(i - 1);
      if (x < FRAME_W - 1) push(i + 1);
      if (y > 0) push(i - FRAME_W);
      if (y < FRAME_H - 1) push(i + FRAME_W);
    }
    if (comp.length < minArea) {
      components++;
      removed += comp.length;
      for (const i of comp) alpha[i] = 0;
    }
  }
  if (components) console.log(`  despeckle: ${components} component(s) under ${minArea}px, ${removed} px removed`);
  return removed;
}

/**
 * Drops the source GIF's soft ground shadow: neutral, light pixels in the few
 * rows around the keyed feet line. The fox's own white chest ends ~20 rows
 * above the feet and the tail tip sits mid-frame, so a row window anchored on
 * the keyed feet line removes the shadow pool without touching either.
 */
function dropGroundShadow(alpha: Uint8Array, raw: Uint8Array): void {
  let feet = -1;
  for (let i = alpha.length - 1; i >= 0; i--) {
    if (alpha[i]) {
      feet = Math.floor(i / FRAME_W);
      break;
    }
  }
  if (feet < 0) return;
  for (let y = Math.max(0, feet - 6); y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const i = y * FRAME_W + x;
      if (!alpha[i]) continue;
      const r = raw[i * 4];
      const g = raw[i * 4 + 1];
      const b = raw[i * 4 + 2];
      if (Math.max(r, g, b) - Math.min(r, g, b) <= 14 && Math.min(r, g, b) > 170) alpha[i] = 0;
    }
  }
}

/** One erosion pass: drops opaque pixels close to the background colour that touch a keyed-out pixel. */
function erodeFringe(alpha: Uint8Array, raw: Uint8Array, bg: [number, number, number], tol: number): void {
  const limit = (tol + 24) * (tol + 24);
  const drop = new Uint8Array(alpha.length);
  const dist2 = (i: number): number => {
    const r = raw[i * 4] - bg[0];
    const g = raw[i * 4 + 1] - bg[1];
    const b = raw[i * 4 + 2] - bg[2];
    return r * r + g * g + b * b;
  };
  for (let y = 0; y < FRAME_H; y++) {
    for (let x = 0; x < FRAME_W; x++) {
      const i = y * FRAME_W + x;
      if (!alpha[i]) continue;
      const touched =
        (x > 0 && !alpha[i - 1]) || (x < FRAME_W - 1 && !alpha[i + 1]) || (y > 0 && !alpha[i - FRAME_W]) || (y < FRAME_H - 1 && !alpha[i + FRAME_W]);
      if (touched && dist2(i) <= limit) drop[i] = 1;
    }
  }
  for (let i = 0; i < alpha.length; i++) if (drop[i]) alpha[i] = 0;
}

async function extractFrame(gifPath: string, index: number, pocketTol: number): Promise<{ raw: Uint8Array; alpha: Uint8Array; bottom: number; kept: number }> {
  const { data, info } = await sharp(gifPath, { page: index }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== FRAME_W || info.height !== FRAME_H) {
    throw new Error(`frame ${index}: expected ${FRAME_W}x${FRAME_H}, got ${info.width}x${info.height}`);
  }
  const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  // Background reference: average of the border pixels.
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const sample = (x: number, y: number): void => {
    const i = (y * FRAME_W + x) * 4;
    r += raw[i];
    g += raw[i + 1];
    b += raw[i + 2];
    n++;
  };
  for (let x = 0; x < FRAME_W; x += 8) {
    sample(x, 0);
    sample(x, FRAME_H - 1);
  }
  for (let y = 0; y < FRAME_H; y += 8) {
    sample(0, y);
    sample(FRAME_W - 1, y);
  }
  const bg: [number, number, number] = [r / n, g / n, b / n];
  const alpha = keyOutBackground(raw, bg, 24);
  const count = (): number => alpha.reduce((n, a) => n + a, 0);
  if (process.env.FOX_STAGE_LOG) console.log(`  stage border-flood kept ${count()}`);
  keyEnclosedBackground(alpha, raw, bg, pocketTol);
  if (process.env.FOX_STAGE_LOG) console.log(`  stage enclosed kept ${count()}`);
  erodeFringe(alpha, raw, bg, 24);
  if (process.env.FOX_STAGE_LOG) console.log(`  stage erode kept ${count()}`);
  dropGroundShadow(alpha, raw);
  if (process.env.FOX_STAGE_LOG) console.log(`  stage shadow kept ${count()}`);
  despeckle(alpha, 200);
  if (process.env.FOX_STAGE_LOG) console.log(`  stage despeckle kept ${count()}`);
  let bottom = -1;
  let kept = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i]) {
      kept++;
      const y = Math.floor(i / FRAME_W);
      if (y > bottom) bottom = y;
    }
  }
  return { raw, alpha, bottom, kept };
}

async function main(): Promise<void> {
  const args = parseArgs();
  const gif = readFileSync(args.input);
  const md5 = createHash('md5').update(gif).digest('hex');
  const meta = await sharp(args.input).metadata();
  if (meta.pages === undefined || meta.pages < Math.max(...args.frames) + 1) {
    console.error(`${basename(args.input)} has ${meta.pages} pages; --frames asks for up to ${Math.max(...args.frames)}`);
    process.exit(1);
  }

  const cells: Buffer[] = [];
  for (const index of args.frames) {
    const { raw, alpha, bottom, kept } = await extractFrame(args.input, index, args.pocketTol);
    const dy = GROUND_ROW - bottom; // bottom-align feet to a common ground row
    const cell = Buffer.alloc(FRAME_W * FRAME_H * 4);
    for (let y = 0; y < FRAME_H; y++) {
      const sy = y - dy;
      for (let x = 0; x < FRAME_W; x++) {
        const si = sy * FRAME_W + x;
        const di = (y * FRAME_W + x) * 4;
        if (sy < 0 || sy >= FRAME_H || !alpha[si]) continue; // leave transparent
        cell[di] = raw[si * 4];
        cell[di + 1] = raw[si * 4 + 1];
        cell[di + 2] = raw[si * 4 + 2];
        cell[di + 3] = 255;
      }
    }
    cells.push(cell);
    console.log(`frame ${String(index).padStart(2, '0')}: kept ${kept} px, feet row ${bottom}, dy ${dy}`);
  }

  // Cells sit side by side: row y of every cell lands at row y of the sheet,
  // offset horizontally by its cell index. Per-row copy keeps the strides right.
  const sheet = Buffer.alloc(FRAME_W * args.frames.length * FRAME_H * 4);
  cells.forEach((cell, c) => {
    for (let y = 0; y < FRAME_H; y++) {
      cell.copy(sheet, y * FRAME_W * args.frames.length * 4 + c * FRAME_W * 4, y * FRAME_W * 4, (y + 1) * FRAME_W * 4);
    }
  });

  mkdirSync(args.outDir, { recursive: true });
  const sheetPath = join(args.outDir, 'gallop-sheet.png');
  await sharp(sheet, { raw: { width: FRAME_W * args.frames.length, height: FRAME_H, channels: 4 } }).png().toFile(sheetPath);
  const receipt = {
    generated: new Date().toISOString().slice(0, 10),
    source: { file: basename(args.input), md5, generator: 'Gemini / Nano-Banana-3, generated by Matt, downloaded 2026-12-21' },
    frames: args.frames,
    cell: [FRAME_W, FRAME_H],
    cells: args.frames.length,
    processing:
      'border flood-fill key (Euclidean RGB tol 24 vs border-averaged background) + enclosed-pocket key (chroma-majority vote + >48px area floor) + 1px fringe erosion + ground-shadow drop + <200px despeckle + bottom-align feet to ground row',
    consumer: 'src/lib/game/objects/fox-sprite.ts (fox game side mode)',
  };
  writeFileSync(join(args.outDir, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(`wrote ${sheetPath} (${FRAME_W * args.frames.length}x${FRAME_H}) and receipt.json`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
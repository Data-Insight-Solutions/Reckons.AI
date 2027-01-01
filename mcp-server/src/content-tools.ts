/**
 * Content tools — F299.4 (kb:cad-creation, clause "the same as a tool") and kb:blender-mcp
 * Phase 1: cad_generate, blender_render.
 *
 * The MCP server is a standalone package (tsconfig rootDir: src), so it CANNOT import the
 * build chain in scripts/. It drives it the same way local-jobs.ts drives the defined jobs —
 * by spawning the repository's own script (`npx tsx scripts/content/cad/run.ts … --json`) and
 * reading its one-line machine-readable result. The chain stays ONE implementation: part spec
 * → build123d → STEP/STL → Blender, with the receipt and the black-frame guard already built
 * in. This file only bridges from the part spec entity in the KB to that script, and reports
 * the result — or the stage that failed, which the chain's --json mode names.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MultiKBReader, Triple } from './kb-reader.js';
import { defaultCtx } from './local-jobs.js';

export interface ContentCtx {
  /** Repository root holding scripts/. RECKONS_ROOT, else the git common dir (like local-jobs). */
  root: string;
}

export function contentCtx(): ContentCtx {
  return { root: defaultCtx().root };
}

export interface ContentToolResult { ok: boolean; text: string }

const PRED = 'urn:kbase:predicate/';

export interface GraphPartSpec {
  kind: 'bracket' | 'enclosure' | 'ring';
  name: string;
  params: Record<string, number>;
}

/**
 * Parse the F299 part-spec format (p:part-kind + p:param-*) from one entity's triples.
 * `p:param-width-mm` becomes the parameter `width_mm` (dashes in the predicate, underscores in
 * the spec — the mapping the predicate list in src/lib/rdf/types.ts already implies).
 * Throws naming the missing piece; an unparseable spec is an error, not a guess.
 */
export function specFromTriples(iri: string, triples: Triple[]): GraphPartSpec {
  const own = triples.filter((t) => t.subject === iri && t.objectIsLiteral);
  const val = (pred: string) => own.find((t) => t.predicate === PRED + pred)?.object;
  const kind = val('part-kind');
  if (kind !== 'bracket' && kind !== 'enclosure' && kind !== 'ring') {
    throw new Error(`${iri} has no p:part-kind — a part spec needs p:part-kind "bracket", "enclosure" or "ring" (F299 format)`);
  }
  const params: Record<string, number> = {};
  for (const t of own) {
    if (!t.predicate.startsWith(PRED + 'param-')) continue;
    const key = t.predicate.slice(PRED.length + 'param-'.length).replace(/-/g, '_');
    const v = Number(t.object);
    if (!Number.isFinite(v)) throw new Error(`${iri} p:${t.predicate.slice(PRED.length)} is not a number: "${t.object}"`);
    params[key] = v;
  }
  if (Object.keys(params).length === 0) throw new Error(`${iri} has a p:part-kind but no p:param-* triples — nothing to build from`);
  return { kind, name: iri.split('/').pop() ?? iri, params };
}

/** The last line of a command's stdout that parses as a JSON object (the chain's --json contract). */
function lastJsonLine(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{'));
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const v = JSON.parse(lines[i]);
      if (v && typeof v === 'object') return v as Record<string, unknown>;
    } catch { /* keep looking */ }
  }
  return null;
}

/**
 * cad_generate: part spec entity → the F299 chain → STEP/STL/GLB + receipt.
 * Runs the FULL chain (build123d and the Blender stage) — a part with no GLB would be only
 * half of the done-test. Returns ok:false with the failing stage named, never an exception.
 */
export function cadGenerate(ctx: ContentCtx, kb: MultiKBReader, params: { spec: string; out?: string; kb?: string }): ContentToolResult {
  let iri = params.spec;
  if (!iri.startsWith('urn:')) {
    const resolved = kb.resolveLabel(params.spec, params.kb);
    if (!resolved) return { ok: false, text: `cad_generate: no entity matches "${params.spec}" — pass the part spec's IRI (e.g. urn:kbase:concept/…-spec)` };
    iri = resolved;
  }

  let spec: GraphPartSpec;
  try {
    spec = specFromTriples(iri, kb.triplesAbout(iri, params.kb));
  } catch (e) {
    return { ok: false, text: `cad_generate: ${(e as Error).message}` };
  }

  const work = mkdtempSync(path.join(os.tmpdir(), 'reckons-cad-'));
  const specFile = path.join(work, 'part-spec.json');
  writeFileSync(specFile, JSON.stringify(spec, null, 2));
  const args = ['tsx', path.join(ctx.root, 'scripts', 'content', 'cad', 'run.ts'), '--spec', specFile, '--blender', '--json'];
  if (params.out) args.push('--out', path.resolve(params.out));

  let stdout = '';
  try {
    stdout = execFileSync('npx', args, { cwd: ctx.root, encoding: 'utf8', timeout: 15 * 60 * 1000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const err = e as { stdout?: string | Buffer; stderr?: string | Buffer; code?: string | number; message?: string };
    const j = lastJsonLine(String(err?.stdout ?? ''));
    if (j && j.ok === false) return { ok: false, text: `cad_generate failed at stage ${String(j.stage)}: ${String(j.error)}` };
    if (err?.code === 'ENOENT') return { ok: false, text: 'cad_generate: npx/tsx is not reachable, so the build chain could not be started' };
    const detail = String(err?.stderr ?? '').trim().split('\n').slice(-3).join(' | ');
    return { ok: false, text: `cad_generate failed before the chain reported a stage: ${detail || err?.message || 'unknown error'}` };
  }

  const j = lastJsonLine(stdout);
  if (!j || j.ok !== true) return { ok: false, text: `cad_generate: the chain produced no result (last output: ${stdout.trim().slice(-400) || '(none)'})` };

  const outDir = String(j.outDir);
  const receipt = j.receipt as {
    spec?: { name?: string }; kind?: string;
    bboxMm?: { x: number; y: number; z: number };
    volumeMm3?: number;
    tools?: { build123d?: string; ocp?: string; python?: string; blender?: string };
    files?: Record<string, { name: string; sha256: string; bytes: number }>;
    blender?: { frames: unknown[] };
  };
  const lines: string[] = [`Built ${receipt.spec?.name ?? spec.name} (${receipt.kind ?? spec.kind}) — origin: modelled from parameters`];
  for (const [label, key] of [['STEP', 'step'], ['STL', 'stl'], ['GLB', 'glb']] as const) {
    const f = receipt.files?.[key];
    if (f && existsSync(path.join(outDir, f.name))) lines.push(`- ${label.padEnd(4)} ${path.join(outDir, f.name)}  (${f.bytes} bytes, sha256 ${f.sha256.slice(0, 12)}…)`);
  }
  if (receipt.bboxMm) lines.push(`- box    ${receipt.bboxMm.x} x ${receipt.bboxMm.y} x ${receipt.bboxMm.z} mm (measured by the CAD kernel, checked within 0.1 mm of the spec)`);
  if (typeof receipt.volumeMm3 === 'number') lines.push(`- vol    ${receipt.volumeMm3.toFixed(1)} mm3`);
  if (receipt.tools) lines.push(`- tools  build123d ${receipt.tools.build123d}, OCP ${receipt.tools.ocp}, Python ${receipt.tools.python}${receipt.tools.blender ? `, ${receipt.tools.blender}` : ''}`);
  if (Array.isArray(receipt.blender?.frames)) lines.push(`- shows  ${receipt.blender!.frames.length} turntable frames + GLB in ${outDir}`);
  lines.push(`- receipt ${path.join(outDir, 'cad-receipt.json')}`);
  return { ok: true, text: lines.join('\n') };
}

/** A caller-supplied number outside the range the renderer can honour is a mistake — say so,
 *  do not guess a nearby value (the reply is read by an agent that would act on a silent fix). */
function inRange(name: string, v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v) || v < lo || v > hi) throw new Error(`${name} must be a number between ${lo} and ${hi}, got ${v}`);
  return v;
}

export interface BlenderRenderParams {
  glb: string;
  resolution?: number;
  azimuth_deg?: number;
  elevation_deg?: number;
  distance_factor?: number;
  out?: string;
}

/**
 * blender_render: a GLB model in, a verified PNG + render-receipt.json out (kb:blender-mcp
 * Phase 1). Blender is the RENDER stage only — the geometry is whatever the file contains.
 * Drives the same one-line --json contract as cad_generate drives on the CAD chain; the black-
 * frame guard inside decides whether the image is an image. Failure names the stage:
 * "environment" (no Blender), "render" (Blender itself), or the acceptance check's reason.
 */
export function blenderRender(ctx: ContentCtx, params: BlenderRenderParams): ContentToolResult {
  const glb = path.resolve(params.glb);
  if (!existsSync(glb)) {
    return { ok: false, text: `blender_render: no file at ${glb} — pass the .glb to render (cad_generate produces one)` };
  }

  let resolution: number;
  let camera: { azimuth_deg: number; elevation_deg: number; distance_factor: number };
  try {
    resolution = Math.round(inRange('resolution', params.resolution ?? 800, 64, 4096));
    camera = {
      azimuth_deg: inRange('azimuth_deg', params.azimuth_deg ?? 45, -360, 360),
      elevation_deg: inRange('elevation_deg', params.elevation_deg ?? 25, -85, 85),
      distance_factor: inRange('distance_factor', params.distance_factor ?? 2.0, 0.5, 50),
    };
  } catch (e) {
    return { ok: false, text: `blender_render: ${(e as Error).message}` };
  }

  const out = path.resolve(params.out ?? path.join(path.dirname(glb), 'render.png'));
  const scene = {
    objects: [{ shape: 'glb', glb }],
    resolution: [resolution, resolution],
    samples: 24,
    background: [0.12, 0.13, 0.16],
    autoFrame: camera,
  };

  const work = mkdtempSync(path.join(os.tmpdir(), 'reckons-render-'));
  const sceneFile = path.join(work, 'scene.json');
  writeFileSync(sceneFile, JSON.stringify(scene));

  let stdout = '';
  try {
    stdout = execFileSync(
      'npx',
      ['tsx', path.join(ctx.root, 'scripts', 'content', 'blender-render.ts'), '--scene', sceneFile, '--out', out, '--json'],
      { cwd: ctx.root, encoding: 'utf8', timeout: 10 * 60 * 1000, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (e) {
    const err = e as { stdout?: string | Buffer; stderr?: string | Buffer; code?: string | number; message?: string };
    const j = lastJsonLine(String(err?.stdout ?? ''));
    if (j && j.ok === false) return { ok: false, text: `blender_render failed at stage ${String(j.stage)}: ${String(j.error)}` };
    if (err?.code === 'ENOENT') return { ok: false, text: 'blender_render: npx/tsx is not reachable, so Blender could not be started' };
    const detail = String(err?.stderr ?? '').trim().split('\n').slice(-3).join(' | ');
    return { ok: false, text: `blender_render failed before it reported a stage: ${detail || err?.message || 'unknown error'}` };
  }

  const j = lastJsonLine(stdout);
  if (!j || j.ok !== true) {
    const check = j?.check as { reason?: string } | undefined;
    return { ok: false, text: `blender_render: the render failed the acceptance check — ${check?.reason ?? 'no result line'} (last output: ${stdout.trim().slice(-400) || '(none)'})` };
  }

  // The receipt: proof this image IS a render of this model — the input's hash, the output's
  // hash, the camera used, the guard's verdict, the Blender version. Same shape of promise as
  // cad-receipt.json, without the CAD kernel's part of it.
  const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
  const check = j.check as { ok: boolean; reason?: string; variation?: number };
  const receipt = {
    schema: 1,
    origin: 'rendered from model file',
    input: { name: path.basename(glb), path: glb, sha256: sha(glb), bytes: statSync(glb).size },
    output: { name: path.basename(out), path: out, sha256: sha(out), bytes: statSync(out).size },
    resolution: [resolution, resolution],
    camera,
    check: { ok: check.ok, reason: check.reason, variation: check.variation },
    blenderExit: j.blenderExit,
    tools: { blender: String(j.blender ?? 'unknown') },
    renderedAt: new Date().toISOString(),
  };
  mkdirSync(path.dirname(out), { recursive: true });
  const receiptPath = path.join(path.dirname(out), 'render-receipt.json');
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');

  const lines = [
    `Rendered ${path.basename(glb)} → ${out}`,
    `- image   ${receipt.output.bytes} bytes, sha256 ${receipt.output.sha256.slice(0, 12)}…`,
    `- input   ${receipt.input.bytes} bytes, sha256 ${receipt.input.sha256.slice(0, 12)}…`,
    `- camera  azimuth ${camera.azimuth_deg}°, elevation ${camera.elevation_deg}°, ${resolution}×${resolution}${typeof check.variation === 'number' ? `, ${(check.variation * 100).toFixed(0)}% of pixels vary` : ''}`,
    `- blender ${receipt.tools.blender}`,
    `- receipt ${receiptPath}`,
  ];
  return { ok: true, text: lines.join('\n') };
}

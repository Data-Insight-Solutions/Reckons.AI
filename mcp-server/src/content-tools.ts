/**
 * Content tools — F299.4 (kb:cad-creation, clause "the same as a tool"): cad_generate.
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
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  kind: 'bracket' | 'enclosure';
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
  if (kind !== 'bracket' && kind !== 'enclosure') {
    throw new Error(`${iri} has no p:part-kind — a part spec needs p:part-kind "bracket" or "enclosure" (F299 format)`);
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

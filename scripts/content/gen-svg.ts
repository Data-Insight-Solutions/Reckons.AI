#!/usr/bin/env -S npx tsx
/**
 * gen-svg — agent-tier (F74.3) SVG asset generation on the LOCAL deputy (qwen4).
 *
 * The deputy-runnable batch path for F58's local SVG backend. Mirrors the
 * ground → prompt → VALIDATE → emit-proposal discipline of the other offline
 * agent jobs: it never writes to a KB or to source/TTL. It writes the generated
 * .svg to an output directory (like cad_generate writes STEP/STL/GLB) and, when
 * an entity is named, appends a pending kpred:icon2d proposal for human review.
 *
 * On top of the deterministic structural+safety gate in generate-svg.ts, this
 * harness adds the gate a pure validator cannot: it rasterizes the SVG with
 * Inkscape and rejects a blank frame — the image has to actually be an image.
 *
 * Opt-in: requires OLLAMA_BASE_URL (and a local qwen4). Example:
 *   OLLAMA_BASE_URL=http://localhost:11434 npx tsx scripts/content/gen-svg.ts \
 *     --entity=urn:kbase:concept/alpha --prompt="a friendly knowledge node" --out=reckons-workspace/generated/svg
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const PENDING = 'reckons-workspace/knowledge.pending.jsonl';
const DEFAULT_OUT = 'reckons-workspace/generated/svg';
const MIN_NONBLANK = 0.02; // at least 2% of pixels drawn

function arg(name: string, fallback = ''): string {
  const pref = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(pref));
  if (hit) return hit.slice(pref.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) return process.argv[idx + 1];
  return fallback;
}

function have(cmd: string): boolean {
  try {
    execFileSync('bash', ['-lc', `command -v ${cmd}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Render with Inkscape and return the fraction of non-transparent pixels, or null if unrenderable. */
function nonBlankFraction(svgPath: string, pngPath: string): number | null {
  if (!have('inkscape')) return null;
  try {
    execFileSync('inkscape', [svgPath, '--export-type=png', '--export-filename', pngPath, '-w', '256', '-h', '256'], {
      stdio: 'ignore',
      timeout: 60_000,
    });
  } catch {
    return 0; // Inkscape refused to render it => treat as blank/invalid
  }
  try {
    const out = execFileSync(
      'python3',
      ['-c', `from PIL import Image;im=Image.open('${pngPath}').convert('RGBA');d=im.getdata();print(sum(1 for p in d if p[3]>10)/len(d))`],
      { encoding: 'utf8', timeout: 30_000 },
    );
    return parseFloat(out.trim());
  } catch {
    return null; // PIL unavailable: cannot measure, don't fail on it
  }
}

async function main(): Promise<void> {
  const base = process.env.OLLAMA_BASE_URL;
  if (!base) {
    console.error(
      'gen-svg is disabled: set OLLAMA_BASE_URL (e.g. http://localhost:11434) and ensure a local qwen4 is available.',
    );
    process.exit(2);
  }
  const prompt = arg('prompt');
  if (!prompt) {
    console.error('Usage: gen-svg --prompt="…" [--mode=icon|diagram] [--entity=IRI --kb=space] [--slug=…] [--size=N] [--facts="…"] [--out=dir]');
    process.exit(2);
  }
  const entity = arg('entity') || undefined;
  const kb = arg('kb') || undefined;
  const slug = arg('slug') || undefined;
  const modeArg = arg('mode', 'icon');
  const mode: 'icon' | 'diagram' = modeArg === 'diagram' ? 'diagram' : 'icon';
  const size = Number(arg('size', '')) || undefined;
  const facts = arg('facts', '');
  const outDir = arg('out', DEFAULT_OUT);

  // Dynamic import so OLLAMA_BASE_URL (read at module load in ollama-client) is already set.
  const { generateSvg } = await import('../../mcp-server/src/generate-svg.js');

  console.log(`[gen-svg] generating ${mode} via local qwen4${entity ? ` for ${entity}` : ''}…`);
  const result = await generateSvg({ prompt, entity, slug, size, mode }, facts);

  if (!result.validation.valid) {
    console.error(`[gen-svg] REJECTED (structural): ${result.validation.issues.join('; ')}`);
    process.exit(1);
  }

  mkdirSync(outDir, { recursive: true });
  const svgPath = path.join(outDir, `${result.slug}.svg`);
  writeFileSync(svgPath, result.svg);
  console.log(`[gen-svg] wrote ${svgPath} (${result.validation.bytes} bytes, ${result.validation.elementCount} elements)`);

  // Render gate: the image must actually be an image.
  const pngPath = path.join(outDir, `.${result.slug}.check.png`);
  const frac = nonBlankFraction(svgPath, pngPath);
  try { rmSync(pngPath); } catch { /* ignore */ }
  if (frac === null) {
    console.warn('[gen-svg] render gate skipped (inkscape or PIL unavailable) — accepted on structural validity only.');
  } else if (frac < MIN_NONBLANK) {
    console.error(`[gen-svg] REJECTED (render): only ${(frac * 100).toFixed(1)}% of the canvas is drawn — blank/near-blank.`);
    process.exit(1);
  } else {
    console.log(`[gen-svg] render gate passed: ${(frac * 100).toFixed(0)}% of the canvas drawn.`);
  }

  if (result.proposal) {
    if (!kb) {
      console.warn(
        `[gen-svg] SVG kept at ${svgPath}, but NO proposal emitted: pass --kb=<space> to name the space the ` +
          `kpred:icon2d proposal is for (it is never guessed).`,
      );
      return;
    }
    const { appendPendingRows } = await import('../../mcp-server/src/pending-file.js');
    appendPendingRows(
      PENDING,
      [
        {
          subject: result.proposal.subject,
          predicate: result.proposal.predicate,
          object: result.proposal.object,
          type: result.proposal.type,
          agent: result.proposal.agent,
          note: result.proposal.note,
          priority: 'normal',
        },
      ],
      { kb },
    );
    // The object is usually a long inline data: URL — log its shape, not its bytes.
    const objShape = result.proposal.object.startsWith('data:')
      ? `inline data:image/svg+xml (${result.proposal.object.length} chars)`
      : result.proposal.object;
    console.log(`[gen-svg] proposal queued -> ${PENDING} (${result.proposal.subject} kpred:icon2d ${objShape})`);
    console.log(`[gen-svg] SVG file also at ${svgPath}; a human reviews the inline preview and moves the asset into static/svg/ on accept.`);
  } else {
    console.log('[gen-svg] no entity named — SVG written, no icon2d proposal emitted.');
  }
}

main().catch((e) => {
  console.error(`[gen-svg] failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});

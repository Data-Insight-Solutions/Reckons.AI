/**
 * F299.1 / F299.2 — the pure parts of the CAD path (spec rules, script generation, receipt check)
 * run everywhere. The one integration test needs the optional build123d virtualenv and is skipped
 * without it, so CI never depends on a CAD kernel.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { specToBuild123d } from '../generate';
import { checkReceipt, type CadReceipt } from '../receipt';
import { buildPart, cadAvailable } from '../run';
import { ALL_PARAM_NAMES, expectedBbox, specSha256, validateSpec, type PartSpec } from '../spec';
import { CAD_PARAM_PREDICATES } from '../../../../src/lib/rdf/types';
import { sceneToPython } from '../../blender-render';

const bracket = (over: Record<string, number> = {}): PartSpec => ({
  kind: 'bracket',
  name: 'test-bracket',
  params: { width_mm: 60, height_mm: 40, depth_mm: 35, thickness_mm: 4, hole_diameter_mm: 5, hole_count: 2, fillet_mm: 6, ...over },
});
const enclosure = (over: Record<string, number> = {}): PartSpec => ({
  kind: 'enclosure',
  name: 'test-box',
  params: { width_mm: 80, depth_mm: 50, height_mm: 30, wall_mm: 2, corner_radius_mm: 5, lip_height_mm: 3, ...over },
});
/** The ring Matt's scan measured (F299.5): US 9 shank, a ~23.8 mm square face, a marquise red
 *  centre stone, a clear-stone border, "CONFERENCE CHAMPION" on one side panel. */
const ring = (over: Record<string, number> = {}): PartSpec => ({
  kind: 'ring',
  name: 'test-ring',
  params: {
    inner_diameter_mm: 18.9, band_thickness_mm: 2.0, band_width_mm: 4.0,
    face_width_mm: 23.8, face_height_mm: 23.8, face_depth_mm: 3.0, face_embed_mm: 0.5,
    center_stone_width_mm: 7.0, center_stone_height_mm: 4.0, center_stone_length_mm: 4.0,
    stone_embed_mm: 0.3, border_stone_size_mm: 2.0, border_stone_length_mm: 1.5, border_stone_gap_mm: 1.0,
    engrave_depth_mm: 0.4, engrave_font_size_mm: 1.2, ...over,
  },
});

describe('part spec validation', () => {
  it('accepts a complete bracket and a complete enclosure', () => {
    expect(validateSpec(bracket())).toEqual([]);
    expect(validateSpec(enclosure())).toEqual([]);
  });
  it('refuses a missing parameter', () => {
    const s = bracket();
    delete s.params.fillet_mm;
    expect(validateSpec(s).join()).toContain('missing parameter fillet_mm');
  });
  it('refuses negative, non-finite and fractional-count values', () => {
    expect(validateSpec(bracket({ thickness_mm: -1 })).join()).toContain('negative');
    expect(validateSpec(bracket({ width_mm: NaN })).join()).toContain('finite');
    expect(validateSpec(bracket({ hole_count: 1.5 })).join()).toContain('whole number');
  });
  it('refuses absurd sizes instead of clamping them', () => {
    expect(validateSpec(bracket({ width_mm: 100000 })).join()).toContain('outside');
    expect(validateSpec(enclosure({ wall_mm: 0.01 })).join()).toContain('outside');
  });
  it('refuses geometry that cannot be built', () => {
    expect(validateSpec(bracket({ hole_diameter_mm: 40 })).join()).toContain('hole');
    expect(validateSpec(bracket({ thickness_mm: 20 })).join()).toContain('thickness');
    expect(validateSpec(enclosure({ wall_mm: 25 })).length).toBeGreaterThan(0);
  });
  it('refuses unknown kinds and unknown parameters', () => {
    expect(validateSpec({ kind: 'gear', name: 'g', params: {} }).join()).toContain('unknown part kind');
    expect(validateSpec({ ...bracket(), params: { ...bracket().params, extra: 1 } }).join()).toContain('unknown parameter extra');
  });
  it('accepts a complete ring (F299.5)', () => {
    expect(validateSpec(ring())).toEqual([]);
  });
  it('refuses a ring whose inscription does not fit the side panel', () => {
    expect(validateSpec(ring({ face_height_mm: 12 })).join()).toContain('the side panel it is engraved on');
    expect(validateSpec(ring({ face_depth_mm: 0.5 })).join()).toContain('the side panel is deep');
  });
  it('refuses a ring whose stones, embed or face do not fit', () => {
    expect(validateSpec(ring({ center_stone_width_mm: 30 })).join()).toContain('wider than the face');
    expect(validateSpec(ring({ border_stone_gap_mm: 10 })).join()).toContain('border stones do not fit');
    expect(validateSpec(ring({ center_stone_length_mm: 0.6 })).join()).toContain('does not protrude');
    expect(validateSpec(ring({ face_embed_mm: 3 })).join()).toContain('embeds as deep as the band');
  });
  it('promises the ring box the scan measured: 23.8 x 29.1 x 23.8 mm', () => {
    const bb = expectedBbox(ring());
    expect(bb.x).toBeCloseTo(23.8, 6);
    expect(bb.y).toBeCloseTo(29.1, 6);
    expect(bb.z).toBeCloseTo(23.8, 6);
  });
  it('hashes the same spec the same way whatever the key order', () => {
    const a = bracket();
    const b: PartSpec = { ...a, params: Object.fromEntries(Object.entries(a.params).reverse()) };
    expect(specSha256(a)).toBe(specSha256(b));
    expect(specSha256(a)).not.toBe(specSha256(bracket({ width_mm: 61 })));
  });
  it('keeps the graph predicate list in step with the spec parameters', () => {
    const names = CAD_PARAM_PREDICATES.map((p) => p.replace('urn:kbase:predicate/', ''));
    for (const n of ALL_PARAM_NAMES) expect(names).toContain(`param-${n.replace(/_/g, '-')}`);
  });
});

describe('build123d script generation', () => {
  it('is deterministic: the same spec gives a byte-identical script', () => {
    expect(specToBuild123d(bracket())).toBe(specToBuild123d(bracket()));
    expect(specToBuild123d(enclosure())).toBe(specToBuild123d(enclosure()));
  });
  it('changes when a parameter changes, and never embeds an output path', () => {
    const a = specToBuild123d(bracket());
    expect(specToBuild123d(bracket({ width_mm: 61 }))).not.toBe(a);
    expect(a).toContain('sys.argv[1]');
    expect(a).not.toMatch(/\/home\/|\/tmp\//);
  });
  it('refuses to generate from an invalid spec', () => {
    expect(() => specToBuild123d(bracket({ hole_count: -1 }))).toThrow(/invalid part spec/);
  });
  it('is deterministic for the ring, engraves CONFERENCE CHAMPION on the side panel, never the face', () => {
    const s = specToBuild123d(ring());
    expect(s).toBe(specToBuild123d(ring()));
    expect(s).toContain('CONFERENCE CHAMPION');
    expect(s).toContain('rotate(Axis.Y, -90)');
    expect(s).not.toContain('rotate(Axis.X, -90)');
  });
});

describe('receipt check', () => {
  const good = (): CadReceipt => {
    const spec = bracket();
    const f = { name: 'x', sha256: 'a', bytes: 1 };
    return {
      schema: 1, spec, specSha256: specSha256(spec), scriptSha256: 'b',
      tools: { build123d: '0', ocp: '0', python: '3' },
      volumeMm3: 17000, bboxMm: expectedBbox(spec), files: { step: f, stl: f },
      origin: 'modelled from parameters', builtAt: '2026-11-17T00:00:00Z',
    };
  };
  it('passes a receipt whose box matches the spec', () => expect(checkReceipt(good())).toEqual([]));
  it('accepts a 0.09 mm error and rejects a 0.2 mm one', () => {
    const near = good(); near.bboxMm = { ...near.bboxMm, x: 60.09 };
    expect(checkReceipt(near)).toEqual([]);
    const far = good(); far.bboxMm = { ...far.bboxMm, z: 40.2 };
    expect(checkReceipt(far).join()).toContain('bounding box z');
  });
  it('rejects a tampered spec, a wrong origin and an impossible volume', () => {
    const t = good(); t.spec = bracket({ width_mm: 70 });
    expect(checkReceipt(t).join()).toContain('specSha256');
    const o = good(); (o as any).origin = 'scanned';
    expect(checkReceipt(o).join()).toContain('origin');
    const v = good(); v.volumeMm3 = 1e9;
    expect(checkReceipt(v).join()).toContain('exceeds');
  });
  it('rejects a file whose bytes changed after the receipt was written', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-test-'));
    writeFileSync(path.join(dir, 'part.step'), 'one');
    writeFileSync(path.join(dir, 'part.stl'), 'two');
    const r = good();
    r.files = { step: { name: 'part.step', sha256: 'deadbeef', bytes: 3 }, stl: { name: 'part.stl', sha256: 'deadbeef', bytes: 3 } };
    expect(checkReceipt(r, dir).filter((p) => p.includes('differs'))).toHaveLength(2);
  });
});

describe('STL scene object for Blender', () => {
  it('imports the file and applies material finish only when asked', () => {
    const py = sceneToPython({ objects: [{ shape: 'stl', stl: '/x/part.stl', scale: 0.01, metallic: 0.6 }] }, '/x/o.png');
    expect(py).toContain('stl_import');
    expect(py).toContain('Metallic');
    expect(sceneToPython({ objects: [{ shape: 'cube' }] }, '/x/o.png')).not.toContain('Metallic');
  });
});

// The root vitest runs under jsdom, where import.meta.url is not a file: URL (same trap the
// root vitest.config.ts alias works around). The suite runs from the repository root, so the
// chain entry point resolves from the working directory.
const RUN_TS = path.resolve(process.cwd(), 'scripts', 'content', 'cad', 'run.ts');

/** Run the chain with --json and keep its result line even on a non-zero exit (an error IS the
 *  expected output here — the contract is "one JSON line that names the failing stage"). */
function runJson(args: string[]): { code: number; stdout: string } {
  try {
    return { code: 0, stdout: execFileSync('npx', ['tsx', RUN_TS, ...args], { encoding: 'utf8', timeout: 10 * 60 * 1000, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    // execFileSync puts a non-zero EXIT CODE in `status`; `code` is a spawn error string
    // (ENOENT ...) or undefined. Reading `code` made every failure look like exit 1, so the
    // stage-"spec" test passed by coincidence and the stage-"environment" test (exit 2) failed
    // the first time it ran on a machine without build123d (CI, 2026-12-01).
    const err = e as { status?: number | null; stdout?: string | Buffer };
    return { code: typeof err.status === 'number' ? err.status : 1, stdout: String(err.stdout ?? '') };
  }
}
const resultLine = (stdout: string) => JSON.parse(stdout.trim().split('\n').pop() ?? 'null') as Record<string, unknown>;
const blenderIsHere = (() => {
  if (existsSync('/snap/bin/blender') || existsSync('/usr/bin/blender')) return true;
  try { execFileSync('command', ['-v', 'blender'], { stdio: 'ignore' }); return true; } catch { return false; }
})();

describe('the --json machine contract (for the cad_generate tool)', () => {
  it('a spec the chain would reject fails at stage "spec" without needing the CAD tools', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-json-'));
    const specFile = path.join(dir, 'spec.json');
    writeFileSync(specFile, JSON.stringify({ kind: 'bracket', name: 'incomplete', params: { width_mm: 60 } }));
    const r = runJson(['--spec', specFile, '--json']);
    expect(r.code).toBe(1);
    const line = resultLine(r.stdout);
    expect(line.ok).toBe(false);
    expect(line.stage).toBe('spec');
    expect(String(line.error)).toContain('missing parameter');
  });

  it('a valid spec with no CAD tools fails at stage "environment", not "build"', { skip: cadAvailable() }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-json-'));
    const specFile = path.join(dir, 'spec.json');
    writeFileSync(specFile, JSON.stringify(bracket()));
    const r = runJson(['--spec', specFile, '--json']);
    expect(r.code).toBe(2);
    const line = resultLine(r.stdout);
    expect(line.ok).toBe(false);
    expect(line.stage).toBe('environment');
  });

  it('a full build prints exactly one result line carrying the receipt', { skip: !(cadAvailable() && blenderIsHere), timeout: 600_000 }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-json-'));
    const specFile = path.join(dir, 'spec.json');
    const out = path.join(dir, 'built');
    writeFileSync(specFile, JSON.stringify(bracket()));
    const r = runJson(['--spec', specFile, '--out', out, '--blender', '--json']);
    expect(r.code).toBe(0);
    const lines = r.stdout.trim().split('\n').filter((l) => l.startsWith('{'));
    expect(lines).toHaveLength(1);
    const line = resultLine(r.stdout);
    expect(line.ok).toBe(true);
    expect(line.outDir).toBe(out);
    const receipt = line.receipt as { files: Record<string, { name: string }>; blender: { frames: unknown[] } };
    expect(receipt.files.glb.name).toBe('part.glb');
    expect(receipt.blender.frames).toHaveLength(4);
  }, 600_000);
});

describe.skipIf(!cadAvailable())('build123d integration (needs the optional venv)', () => {
  it('builds a bracket whose measured box matches the spec', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-int-'));
    const { receipt } = buildPart(bracket(), dir);
    expect(receipt.bboxMm.x).toBeCloseTo(60, 1);
    expect(receipt.bboxMm.z).toBeCloseTo(40, 1);
    expect(checkReceipt(receipt, dir)).toEqual([]);
    expect(readFileSync(path.join(dir, 'part.step'), 'utf8')).toContain('ISO-10303');
  }, 120_000);
  it('builds an enclosure with a lip', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-int-'));
    const { receipt } = buildPart(enclosure(), dir);
    expect(receipt.bboxMm.y).toBeCloseTo(50, 1);
    expect(receipt.volumeMm3).toBeGreaterThan(0);
  }, 120_000);
  it('builds the ring whose measured box matches the spec within 0.1 mm', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cad-int-'));
    const { receipt } = buildPart(ring(), dir);
    expect(receipt.bboxMm.x).toBeCloseTo(23.8, 1);
    expect(receipt.bboxMm.y).toBeCloseTo(29.1, 1);
    expect(receipt.bboxMm.z).toBeCloseTo(23.8, 1);
    expect(checkReceipt(receipt, dir)).toEqual([]);
    expect(readFileSync(path.join(dir, 'part.step'), 'utf8')).toContain('ISO-10303');
  }, 180_000);
});

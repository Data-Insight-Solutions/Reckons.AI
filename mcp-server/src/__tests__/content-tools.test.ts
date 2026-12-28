import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unwatchFile, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MultiKBReader } from '../kb-reader.js';
import { blenderRender, cadGenerate, specFromTriples, type ContentCtx } from '../content-tools.js';

let dir: string;
let kb: MultiKBReader;
/** Repository root holding scripts/ — this test lives in mcp-server/src/__tests__/, three levels down. */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ctx: ContentCtx = { root: REPO_ROOT };

/** Optional local tools, checked once — the integration tests skip cleanly without them.
 *  Never run a second Blender consumer while a suite is running; inside a suite the tests are
 *  the only ones. */
const hasCad = existsSync(process.env.CAD_PYTHON ?? path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local/share'), 'reckons/venvs/cad/bin/python'));
const hasBlender = (() => { try { execSync('command -v blender', { stdio: 'ignore' }); return true; } catch { return existsSync('/snap/bin/blender') || existsSync('/usr/bin/blender'); } })();

const TTL = `@prefix rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs:  <http://www.w3.org/2000/01/rdf-schema#> .
@prefix kb:    <urn:kbase:concept/> .
@prefix ktype: <urn:kbase:type/> .
@prefix p:     <urn:kbase:predicate/> .

kb:test-l-bracket-spec a ktype:Concept ;
  rdfs:label "L-bracket 60" ;
  p:part-kind "bracket" ;
  p:param-width-mm 60 ;
  p:param-height-mm 40 ;
  p:param-depth-mm 35 ;
  p:param-thickness-mm 4 ;
  p:param-hole-diameter-mm 5 ;
  p:param-hole-count 2 ;
  p:param-fillet-mm 6 .

kb:ring-spec a ktype:Concept ;
  rdfs:label "Championship ring" ;
  p:part-kind "ring" ;
  p:param-inner-diameter-mm 18.9 ;
  p:param-band-thickness-mm 2.0 ;
  p:param-band-width-mm 4.0 ;
  p:param-face-width-mm 23.8 ;
  p:param-face-height-mm 23.8 ;
  p:param-face-depth-mm 3.0 ;
  p:param-face-embed-mm 0.5 ;
  p:param-center-stone-width-mm 7.0 ;
  p:param-center-stone-height-mm 4.0 ;
  p:param-center-stone-length-mm 4.0 ;
  p:param-stone-embed-mm 0.3 ;
  p:param-border-stone-size-mm 2.0 ;
  p:param-border-stone-length-mm 1.5 ;
  p:param-border-stone-gap-mm 1.0 ;
  p:param-engrave-depth-mm 0.4 ;
  p:param-engrave-font-size-mm 1.2 .

kb:incomplete-spec p:part-kind "bracket" ; p:param-width-mm 60 .

kb:bad-param p:part-kind "bracket" ; p:param-width-mm "abc" .
`;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'content-tools-'));
  mkdirSync(path.join(dir, 'kbs', 'testkb'), { recursive: true });
  writeFileSync(path.join(dir, 'kbs', 'testkb', 'testkb.ttl'), TTL);
  kb = new MultiKBReader(dir);
});
afterEach(() => {
  unwatchFile(path.join(dir, 'kbs', 'testkb', 'testkb.ttl'));
  rmSync(dir, { recursive: true, force: true });
});

describe('specFromTriples (F299 part-spec format)', () => {
  it('maps p:part-kind and p:param-* into the chain part spec, dashes to underscores', () => {
    const s = specFromTriples('urn:kbase:concept/test-l-bracket-spec', kb.triplesAbout('urn:kbase:concept/test-l-bracket-spec'));
    expect(s.kind).toBe('bracket');
    expect(s.name).toBe('test-l-bracket-spec');
    expect(s.params).toEqual({
      width_mm: 60, height_mm: 40, depth_mm: 35, thickness_mm: 4,
      hole_diameter_mm: 5, hole_count: 2, fillet_mm: 6,
    });
  });

  it('parses all sixteen ring parameters, dashes to underscores (F299.5)', () => {
    const s = specFromTriples('urn:kbase:concept/ring-spec', kb.triplesAbout('urn:kbase:concept/ring-spec'));
    expect(s.kind).toBe('ring');
    expect(s.name).toBe('ring-spec');
    expect(Object.keys(s.params).sort()).toEqual([
      'band_thickness_mm', 'band_width_mm', 'border_stone_gap_mm', 'border_stone_length_mm', 'border_stone_size_mm',
      'center_stone_height_mm', 'center_stone_length_mm', 'center_stone_width_mm', 'engrave_depth_mm', 'engrave_font_size_mm',
      'face_depth_mm', 'face_embed_mm', 'face_height_mm', 'face_width_mm', 'inner_diameter_mm', 'stone_embed_mm',
    ]);
    expect(s.params.inner_diameter_mm).toBe(18.9);
    expect(s.params.center_stone_width_mm).toBe(7.0);
  });

  it('rejects a kind the chain cannot build, naming the entity', () => {
    expect(() => specFromTriples('urn:kbase:concept/other', [
      { subject: 'urn:kbase:concept/other', predicate: 'urn:kbase:predicate/part-kind', object: 'gearbox', objectIsLiteral: true },
    ])).toThrow(/part-kind/);
  });

  it('rejects a parameter that is not a number', () => {
    expect(() => specFromTriples('urn:kbase:concept/bad-param', kb.triplesAbout('urn:kbase:concept/bad-param')))
      .toThrow(/not a number/);
  });

  it('rejects a kind with no parameters — nothing to build from', () => {
    const iri = 'urn:kbase:concept/no-params';
    expect(() => specFromTriples(iri, [
      { subject: iri, predicate: 'urn:kbase:predicate/part-kind', object: 'bracket', objectIsLiteral: true },
    ])).toThrow(/no p:param-/);
  });
});

describe('cad_generate', () => {
  it('resolves a spec by label, and refuses a label nothing matches', () => {
    expect(kb.resolveLabel('test-l-bracket-spec')).toBe('urn:kbase:concept/test-l-bracket-spec');
    const r = cadGenerate(ctx, kb, { spec: 'not-a-spec-anywhere' });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('no entity matches');
  });

  it('fails at stage "spec" for a spec the chain would reject (no CAD tools needed)', () => {
    const r = cadGenerate(ctx, kb, { spec: 'urn:kbase:concept/incomplete-spec', out: path.join(dir, 'out') });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('stage spec');
  });

  describe.skipIf(!(hasCad && hasBlender))('full chain (needs the build123d venv and Blender)', { timeout: 600_000 }, () => {
    it('builds the bracket to STEP + STL + GLB and reports the measured box', () => {
      const out = path.join(dir, 'built');
      const r = cadGenerate(ctx, kb, { spec: 'urn:kbase:concept/test-l-bracket-spec', out });
      expect(r.ok).toBe(true);
      for (const f of ['part.step', 'part.stl', 'part.glb', 'cad-receipt.json']) {
        expect(existsSync(path.join(out, f)), f).toBe(true);
      }
      expect(r.text).toContain('STEP');
      expect(r.text).toContain('GLB');
      const receipt = JSON.parse(readFileSync(path.join(out, 'cad-receipt.json'), 'utf8'));
      expect(receipt.bboxMm).toEqual({ x: 60, y: 35, z: 40 });
      expect(receipt.blender.frames.length).toBe(4);
    });
  });
});

describe('blender_render', () => {
  it('refuses a path that has no file — no tools needed to know', () => {
    const r = blenderRender(ctx, { glb: path.join(dir, 'nope.glb') });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('no file at');
  });

  it('refuses a resolution that is not a number, naming what it expects', () => {
    const glb = path.join(dir, 'dummy.glb');
    writeFileSync(glb, 'a file, so the path check passes and the parameter check is what fires');
    const r = blenderRender(ctx, { glb, resolution: -3 });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('between 64 and 4096');
  });

  describe.skipIf(!hasBlender)('full render (needs headless Blender)', { timeout: 300_000 }, () => {
    it('renders a small GLB, passes the black-frame guard, and writes a receipt that hashes the real files', () => {
      const d = path.join(dir, 'tiny');
      mkdirSync(d, { recursive: true });
      // A tiny GLB first — the very CLI the tool drives, exporting one cube.
      const sceneFile = path.join(d, 'scene.json');
      writeFileSync(sceneFile, JSON.stringify({ objects: [{ shape: 'cube', color: [0.8, 0.3, 0.2] }], resolution: [160, 160], samples: 16 }));
      const glb = path.join(d, 'cube.glb');
      execSync(`npx tsx "${path.join(REPO_ROOT, 'scripts', 'content', 'blender-render.ts')}" --scene "${sceneFile}" --out "${glb}" --format glb`, { cwd: REPO_ROOT, encoding: 'utf8', timeout: 240_000, stdio: 'pipe' });

      const out = path.join(d, 'render.png');
      const r = blenderRender(ctx, { glb, resolution: 240, azimuth_deg: 60, elevation_deg: 20, out });
      expect(r.ok, r.text).toBe(true);
      expect(existsSync(out)).toBe(true);

      const receiptPath = path.join(d, 'render-receipt.json');
      expect(existsSync(receiptPath)).toBe(true);
      const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
      expect(receipt.origin).toBe('rendered from model file');
      expect(receipt.camera).toEqual({ azimuth_deg: 60, elevation_deg: 20, distance_factor: 2.0 });
      expect(receipt.resolution).toEqual([240, 240]);
      expect(receipt.check.ok).toBe(true);
      expect(String(receipt.tools.blender)).toMatch(/Blender/);
      const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
      expect(receipt.input.sha256).toBe(sha(glb));
      expect(receipt.output.sha256).toBe(sha(out));
      expect(r.text).toContain(out);
      expect(r.text).toContain('receipt');
    });
  });
});

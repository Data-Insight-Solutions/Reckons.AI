import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unwatchFile, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { MultiKBReader } from '../kb-reader.js';
import { cadGenerate, specFromTriples, type ContentCtx } from '../content-tools.js';

let dir: string;
let kb: MultiKBReader;
/** Repository root holding scripts/ — this test lives in mcp-server/src/__tests__/, three levels down. */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ctx: ContentCtx = { root: REPO_ROOT };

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

  // The full chain needs BOTH optional local tools (build123d venv and headless Blender).
  // Never run these alongside another Blender consumer — this suite is their only user here.
  const hasCad = existsSync(process.env.CAD_PYTHON ?? path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local/share'), 'reckons/venvs/cad/bin/python'));
  const hasBlender = (() => { try { execSync('command -v blender', { stdio: 'ignore' }); return true; } catch { return existsSync('/snap/bin/blender') || existsSync('/usr/bin/blender'); } })();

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

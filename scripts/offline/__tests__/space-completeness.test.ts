import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Parser } from 'n3';
import type { Quad } from 'n3';
import { tally, readSpace, defaultPrivateRoot } from '../space-completeness';

/**
 * F330 — a space is only as interesting as its data. These tests pin what the script COUNTS, on
 * synthetic data only: no private space is read here, and none of the fixtures holds a real place.
 */
const TURTLE = `
@prefix kb:    <urn:kbase:concept/> .
@prefix kpred: <urn:kbase:predicate/> .
@prefix ktype: <urn:kbase:type/> .
@prefix rdfs:  <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .

kb:terrace-row rdf:type ktype:Planting ;
    rdfs:label "A row" ;
    kpred:description "Something with a label and a description." ;
    kpred:has-status "functional" ;
    kpred:source-of kb:lidar-tile .

kb:half-known rdf:type ktype:Place ;
    kpred:elevation "?" .

kb:bare-only rdf:type ktype:Thing .

kb:nameless rdf:type ktype:Thing ;
    kpred:relates-to kb:terrace-row .
`;

let dir: string;
beforeEachSafe();
function beforeEachSafe() {
  dir = mkdtempSync(path.join(tmpdir(), 'space-completeness-'));
}
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function parse(text: string): Quad[] {
  return [...new Parser({ format: 'turtle' }).parse(text)];
}

describe('tally — counts what a space holds and nothing else', () => {
  const t = tally('synthetic', parse(TURTLE));

  it('counts typed entities, unlabelled ones and partial facts separately', () => {
    expect(t.entities).toBe(4); // terrace-row, half-known, bare-only, nameless
    expect(t.labelled).toBe(1);
    expect(t.described).toBe(1);
    expect(t.partial).toBe(1); // the "?" object F32 holds as a question
    expect(t.provenance).toBe(1); // kpred:source-of
  });

  it('recognises an entity whose only connection is its type', () => {
    expect(t.lonely).toBe(1); // bare-only
  });

  it('counts a status without interpreting it', () => {
    expect(t.statuses).toEqual({ functional: 1 });
  });

  it('reports zero rather than throwing on an empty space', () => {
    const empty = tally('empty', []);
    expect(empty.entities).toBe(0);
    expect(empty.partial).toBe(0);
    expect(empty.statuses).toEqual({});
  });
});

describe('readSpace — reads a space folder by extension, and counts a file that does not parse', () => {
  it('reads a .ttl space', () => {
    mkdirSync(path.join(dir, 'synthetic'), { recursive: true });
    writeFileSync(path.join(dir, 'synthetic', 'synthetic.ttl'), TURTLE);
    const { quads, files, parseErrors } = readSpace(path.join(dir, 'synthetic'));
    expect(files).toBe(1);
    expect(parseErrors).toBe(0);
    expect(quads.length).toBeGreaterThan(0);
  });

  it('counts a broken file instead of losing the whole space', () => {
    mkdirSync(path.join(dir, 'broken'), { recursive: true });
    writeFileSync(path.join(dir, 'broken', 'good.ttl'), TURTLE);
    writeFileSync(path.join(dir, 'broken', 'bad.ttl'), 'this is not RDF @@@');
    const { files, parseErrors } = readSpace(path.join(dir, 'broken'));
    expect(files).toBe(2);
    expect(parseErrors).toBe(1);
  });

  it('returns empty counts for a space that is not there', () => {
    const { quads, files, parseErrors } = readSpace(path.join(dir, 'nope'));
    expect(quads).toHaveLength(0);
    expect(files).toBe(0);
    expect(parseErrors).toBe(0);
  });
});

describe('defaultPrivateRoot', () => {
  it('is absolute and outside any checkout', () => {
    const root = defaultPrivateRoot();
    expect(path.isAbsolute(root)).toBe(true);
    expect(root).toContain('reckons');
  });
});
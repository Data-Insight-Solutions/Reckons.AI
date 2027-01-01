/**
 * Done-test for scripts/offline/space-nav-layer.ts (the promoted "blob fix").
 *
 * Two kinds of fixture:
 *  - a synthetic TTL in the app's annotated-export shape (the reified rdf:Statement form that
 *    renderSpace in scripts/agent/queue-to-space.ts writes), asserting bookkeeping is never grouped;
 *  - one REAL repo file (static/starter-data-insight-solutions.ttl — a public generated example,
 *    not a personal capture), asserting the fix that round 1 lacked: on 572 reified statement
 *    nodes, round 1 parented almost everything into an "Other" group; round 2 must group only
 *    domain entities and produce no catch-all group.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Parser } from 'n3';
import { addNavLayer } from '../space-nav-layer.js';

const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const NAV_ORDER = 'urn:reckons:nav/order';
const PERSON_GROUP = 'urn:kbase:concept/navgroup-person';
const PLACE_GROUP = 'urn:kbase:concept/navgroup-place';

/** 6 typed entities across 2 built-in types (4 Person, 2 Place), no grouping of any kind. */
const FIXTURE = `@prefix ex: <urn:example:test/> .
@prefix ktype: <urn:kbase:type/> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

ex:alice a ktype:Person ; rdfs:label "Alice" .
ex:bob a ktype:Person ; rdfs:label "Bob" .
ex:carol a ktype:Person ; rdfs:label "Carol" .
ex:dave a ktype:Person ; rdfs:label "Dave" .
ex:paris a ktype:Place ; rdfs:label "Paris" .
ex:lime a ktype:Place ; rdfs:label "Lime" .
`;

const parse = (ttl: string) => [...new Parser().parse(ttl)];
const subj = (q: { subject: { value: string } }) => q.subject.value;
const parentsOf = (quads: ReturnType<typeof parse>, entity: string) =>
  quads.filter((q) => subj(q) === entity && q.predicate.value === SKOS_BROADER);

describe('addNavLayer', () => {
  const out = addNavLayer(FIXTURE);
  const outQuads = parse(out);
  const inQuads = parse(FIXTURE);

  it('the output parses with n3', () => {
    expect(() => parse(out)).not.toThrow();
    expect(outQuads.length).toBeGreaterThan(inQuads.length);
  });

  it('preserves every original triple byte-for-byte as a prefix', () => {
    expect(out.startsWith(FIXTURE)).toBe(true);
    const before = new Set(inQuads.map((q) => q.toString()));
    const after = new Set(outQuads.map((q) => q.toString()));
    for (const q of before) expect(after.has(q)).toBe(true);
  });

  it('adds exactly 2 group nodes (one per built-in type present)', () => {
    const groups = new Set(
      outQuads.filter((q) => subj(q).startsWith('urn:kbase:concept/navgroup-')).map(subj)
    );
    expect([...groups].sort()).toEqual([PERSON_GROUP, PLACE_GROUP].sort());
  });

  it('gives each entity exactly one skos:broader to the correct group', () => {
    const expected: Record<string, string> = {
      'urn:example:test/alice': PERSON_GROUP,
      'urn:example:test/bob': PERSON_GROUP,
      'urn:example:test/carol': PERSON_GROUP,
      'urn:example:test/dave': PERSON_GROUP,
      'urn:example:test/paris': PLACE_GROUP,
      'urn:example:test/lime': PLACE_GROUP,
    };
    for (const [entity, group] of Object.entries(expected)) {
      const parents = parentsOf(outQuads, entity);
      expect(parents).toHaveLength(1);
      expect(parents[0].object.value).toBe(group);
    }
  });

  it('gives an entity with two built-in types one parent, not two', () => {
    const out = addNavLayer('<urn:x:a> a <urn:kbase:type/Person>, <urn:kbase:type/Place> .\n');
    expect(out.match(/skos:broader/g)).toHaveLength(1);
  });

  it('orders groups by size descending (Person 4 > Place 2 → 10, 20)', () => {
    const order = (iri: string) =>
      outQuads.find((q) => subj(q) === iri && q.predicate.value === NAV_ORDER)?.object.value;
    expect(order(PERSON_GROUP)).toBe('10');
    expect(order(PLACE_GROUP)).toBe('20');
  });

  it('types each group node as Concept with a human label', () => {
    const type = outQuads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === 'urn:kbase:type/Concept');
    const groupSubjects = new Set(type.map(subj).filter((s) => s.startsWith('urn:kbase:concept/navgroup-')));
    expect([...groupSubjects].sort()).toEqual([PERSON_GROUP, PLACE_GROUP].sort());
    const labels = outQuads
      .filter((q) => q.predicate.value === 'http://www.w3.org/2000/01/rdf-schema#label' && groupSubjects.has(subj(q)))
      .map((q) => q.object.value)
      .sort();
    expect(labels).toEqual(['Person', 'Place']);
  });

  it('is idempotent: addNavLayer(addNavLayer(x)) === addNavLayer(x)', () => {
    expect(addNavLayer(addNavLayer(FIXTURE))).toBe(addNavLayer(FIXTURE));
  });

  it('never adds a second parent to an entity that already has a skos:broader', () => {
    const withParent = FIXTURE + 'ex:alice skos:broader ex:paris .\n';
    const layered = addNavLayer(withParent);
    const parents = parentsOf(parse(layered), 'urn:example:test/alice');
    expect(parents).toHaveLength(1); // still the original one, not a navgroup parent
    expect(parents[0].object.value).toBe('urn:example:test/paris');
  });

  it('returns the document unchanged when there is nothing to layer (empty input)', () => {
    expect(addNavLayer('')).toBe('');
  });

  it('leaves entities with no built-in type UNGROUPED — there is no catch-all group', () => {
    // Round 1 put these in a navgroup-other "Other" group; round 2 must not. A catch-all is still
    // one cluster, which is the defect this tool exists to fix.
    const fx = FIXTURE + 'ex:note a <urn:example:custom/Weird> .\nex:paris ex:mentions ex:note .\n';
    const layered = addNavLayer(fx);
    const quads = parse(layered);
    const groups = new Set(quads.filter((q) => subj(q).startsWith('urn:kbase:concept/navgroup-')).map(subj));
    expect([...groups].sort()).toEqual([PERSON_GROUP, PLACE_GROUP].sort()); // no navgroup-other
    expect(parentsOf(quads, 'urn:example:test/note')).toHaveLength(0);
    expect(addNavLayer(addNavLayer(fx))).toBe(addNavLayer(fx));
  });
});

describe('addNavLayer on the app-export shape (reified statements)', () => {
  // The exact reified form renderSpace (scripts/agent/queue-to-space.ts) writes: one named
  // <urn:kbase:stmt/…> block per fact (rdf:type rdf:Statement + rdf:subject/predicate/object +
  // meta:status/meta:confidence), one meta:Source node, plus a blank-node subject and two real
  // domain entities. Bookkeeping must never receive a skos:broader; only the domain entities do.
  const EXPORT_FIXTURE = `@prefix ex: <urn:example:test/> .
@prefix ktype: <urn:kbase:type/> .
@prefix meta: <urn:kbase:meta/> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dc: <http://purl.org/dc/terms/> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

<urn:reckons:kb> <urn:reckons:meta/kbStableId> "abc" .

<urn:kbase:src/example>
    rdf:type meta:Source ;
    dc:title "Example" ;
    dc:created "2026-01-01T00:00:00.000Z"^^xsd:dateTime .

<urn:kbase:stmt/fact-1>
    rdf:type rdf:Statement ;
    rdf:subject ex:alice ;
    rdf:predicate ex:knows ;
    rdf:object ex:bob ;
    meta:status "confirmed" ;
    meta:confidence "1"^^xsd:decimal .

<urn:kbase:stmt/fact-2>
    rdf:type rdf:Statement ;
    rdf:subject ex:bob ;
    rdf:predicate ex:works-for ;
    rdf:object "Acme" ;
    meta:status "confirmed" ;
    meta:confidence "1"^^xsd:decimal .

_:anon rdf:type ktype:Person .

ex:alice a ktype:Person ; rdfs:label "Alice" .
ex:bob a ktype:Person ; rdfs:label "Bob" .
ex:paris a ktype:Place ; rdfs:label "Paris" .
`;

  it('the output parses and preserves every original triple', () => {
    const out = addNavLayer(EXPORT_FIXTURE);
    expect(() => parse(out)).not.toThrow();
    const before = new Set(parse(EXPORT_FIXTURE).map((q) => q.toString()));
    const after = new Set(parse(out).map((q) => q.toString()));
    for (const q of before) expect(after.has(q)).toBe(true);
  });

  it('groups only the domain entities: no rdf:Statement node, no meta-typed node, no blank node gets a skos:broader', () => {
    const quads = parse(addNavLayer(EXPORT_FIXTURE));
    // Which subjects are bookkeeping? typed rdf:Statement, carrying a reified predicate, or typed
    // with anything in urn:kbase:meta/.
    const bookkeeping = new Set<string>();
    for (const q of quads) {
      const s = subj(q);
      if (!s.startsWith('_:')) {
        if (q.predicate.value === RDF_TYPE && q.object.value === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#Statement') bookkeeping.add(s);
        if (q.predicate.value.endsWith('#subject') || q.predicate.value.endsWith('#predicate') || q.predicate.value.endsWith('#object')) bookkeeping.add(s);
        if (q.predicate.value === RDF_TYPE && q.object.value.startsWith('urn:kbase:meta/')) bookkeeping.add(s);
      }
    }
    expect(bookkeeping.size).toBeGreaterThan(0); // the fixture really has bookkeeping nodes
    for (const q of quads) {
      if (q.predicate.value !== SKOS_BROADER) continue;
      expect(bookkeeping.has(subj(q))).toBe(false);
      expect(subj(q).startsWith('_:')).toBe(false); // no blank node is ever parented
    }
    // And the domain entities are grouped exactly as before: Person ×2, Place ×1.
    const groups = new Set(quads.filter((q) => subj(q).startsWith('urn:kbase:concept/navgroup-')).map(subj));
    expect([...groups].sort()).toEqual([PERSON_GROUP, PLACE_GROUP].sort());
    expect(parentsOf(quads, 'urn:example:test/alice')).toHaveLength(1);
    expect(parentsOf(quads, 'urn:example:test/bob')).toHaveLength(1);
    expect(parentsOf(quads, 'urn:example:test/paris')).toHaveLength(1);
  });

  it('is idempotent on the export shape', () => {
    expect(addNavLayer(addNavLayer(EXPORT_FIXTURE))).toBe(addNavLayer(EXPORT_FIXTURE));
  });

  it('reports counts via the stats argument', () => {
    const stats = { groupsAdded: -1, ungrouped: -1 };
    addNavLayer(EXPORT_FIXTURE, stats);
    expect(stats.groupsAdded).toBe(2); // person, place
    expect(stats.ungrouped).toBeGreaterThanOrEqual(0);
    const again = { groupsAdded: -1, ungrouped: -1 };
    addNavLayer(addNavLayer(EXPORT_FIXTURE), again);
    expect(again.groupsAdded).toBe(0); // second pass adds nothing
  });
});

describe('addNavLayer on real data: static/starter-data-insight-solutions.ttl', () => {
  // The file that exposed round 1's defect: 572 reified rdf:Statement nodes. Round 1 sent 626 of
  // its 646 parent links into an "Other" group, almost all bookkeeping. Round 2 must parent only
  // domain entities and create no catch-all group.
  // Vitest runs from the repo root; resolve against cwd rather than import.meta.url (which is not
  // always a file: URL under the vite module runner).
  const ttl = readFileSync(`${process.cwd()}/static/starter-data-insight-solutions.ttl`, 'utf8');

  it('adds at least 3 groups, all for built-in types, and no "Other" group', () => {
    const stats = { groupsAdded: 0, ungrouped: 0 };
    const quads = parse(addNavLayer(ttl, stats));
    const groups = new Set(quads.filter((q) => subj(q).startsWith('urn:kbase:concept/navgroup-')).map(subj));
    expect(stats.groupsAdded).toBeGreaterThanOrEqual(3);
    expect(groups.size).toBe(stats.groupsAdded);
    expect([...groups].some((g) => g.endsWith('other'))).toBe(false); // no catch-all
    // No group is labelled "Other".
    const labels = quads
      .filter((q) => groups.has(subj(q)) && q.predicate.value === 'http://www.w3.org/2000/01/rdf-schema#label')
      .map((q) => q.object.value);
    expect(labels).not.toContain('Other');
  });

  it('parents zero rdf:Statement, meta-typed or reified-predicate nodes', () => {
    const quads = parse(addNavLayer(ttl));
    const bookkeeping = new Set<string>();
    for (const q of quads) {
      const s = subj(q);
      if (s.startsWith('_:')) continue;
      if (q.predicate.value === RDF_TYPE && q.object.value === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#Statement') bookkeeping.add(s);
      if (q.predicate.value.endsWith('#subject') || q.predicate.value.endsWith('#predicate') || q.predicate.value.endsWith('#object')) bookkeeping.add(s);
      if (q.predicate.value === RDF_TYPE && q.object.value.startsWith('urn:kbase:meta/')) bookkeeping.add(s);
    }
    expect(bookkeeping.size).toBeGreaterThan(500); // the 572 statements really are there
    const parented = quads.filter((q) => q.predicate.value === SKOS_BROADER).map(subj);
    const bad = parented.filter((s) => bookkeeping.has(s));
    expect(bad).toEqual([]);
    expect(parented.filter((s) => s.startsWith('_:'))).toEqual([]);
  });

  it('preserves every original triple and is idempotent', () => {
    const out = addNavLayer(ttl);
    expect(out.startsWith(ttl)).toBe(true); // append-only: original bytes are a prefix
    const before = new Set(parse(ttl).map((q) => q.toString()));
    const after = new Set(parse(out).map((q) => q.toString()));
    for (const q of before) expect(after.has(q)).toBe(true);
    expect(addNavLayer(addNavLayer(ttl))).toBe(addNavLayer(ttl));
  });
});
import { describe, it, expect } from 'vitest';
import {
  CONTAINMENT_DEFAULTS,
  containmentEdges,
  breakCycles,
} from '../containment';
import type { Statement } from '../types';

const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
const PART_OF = 'urn:kbase:predicate/part-of';
const DEPENDS_ON = 'urn:kbase:predicate/depends-on';
const HAS_PART = 'urn:kbase:predicate/has-part';
const HAS_PHASE = 'urn:kbase:predicate/has-phase';

let seq = 0;
function mkFact(s: string, p: string, o: string, status: Statement['status'] = 'confirmed'): Statement {
  seq += 1;
  return {
    id: `test-${seq}`,
    s: { kind: 'iri', value: s },
    p: { kind: 'iri', value: p },
    o: { kind: 'iri', value: o },
    g: { kind: 'iri', value: 'urn:test' },
    sourceId: 'test',
    status,
    confidence: 1,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('containmentEdges', () => {
  it('part-of and has-phase each give the child its right parent', () => {
    const facts = [
      mkFact('urn:phase-a', PART_OF, 'urn:feature'),
      mkFact('urn:feature', HAS_PHASE, 'urn:phase-b'),
    ];
    const edges = containmentEdges(facts);
    expect(edges).toHaveLength(2);
    for (const e of edges) expect(e.parent).toBe('urn:feature');
    expect(edges).toContainEqual({ child: 'urn:phase-a', parent: 'urn:feature', predicate: PART_OF });
    expect(edges).toContainEqual({ child: 'urn:phase-b', parent: 'urn:feature', predicate: HAS_PHASE });
  });

  it('skos:broader and depends-on both point up, subject inside object', () => {
    const edges = containmentEdges([
      mkFact('urn:child', SKOS_BROADER, 'urn:parent'),
      mkFact('urn:dependent', DEPENDS_ON, 'urn:prerequisite'),
    ]);
    expect(edges).toEqual([
      { child: 'urn:child', parent: 'urn:parent', predicate: SKOS_BROADER },
      { child: 'urn:dependent', parent: 'urn:prerequisite', predicate: DEPENDS_ON },
    ]);
  });

  it('has-part gives the same edge as its part-of mirror', () => {
    const fromHasPart = containmentEdges([mkFact('urn:feature', HAS_PART, 'urn:phase')]);
    const fromPartOf = containmentEdges([mkFact('urn:phase', PART_OF, 'urn:feature')]);
    expect(fromHasPart[0].child).toBe(fromPartOf[0].child);
    expect(fromHasPart[0].parent).toBe(fromPartOf[0].parent);
  });

  it('skips superseded and rejected facts', () => {
    const edges = containmentEdges([
      mkFact('urn:a', PART_OF, 'urn:b', 'superseded'),
      mkFact('urn:c', PART_OF, 'urn:d', 'rejected'),
      mkFact('urn:e', PART_OF, 'urn:f', 'confirmed'),
    ]);
    expect(edges).toEqual([{ child: 'urn:e', parent: 'urn:f', predicate: PART_OF }]);
  });

  it('skips facts whose object is not an IRI and predicates off the list', () => {
    const labelFact = mkFact('urn:a', 'http://www.w3.org/2000/01/rdf-schema#label', 'A name');
    labelFact.o = { kind: 'literal', value: 'A name' };
    const facts: Statement[] = [
      mkFact('urn:a', PART_OF, 'urn:b'),
      labelFact,
      mkFact('urn:a', 'urn:kbase:predicate/relates-to', 'urn:b'),
    ];
    expect(containmentEdges(facts)).toEqual([{ child: 'urn:a', parent: 'urn:b', predicate: PART_OF }]);
  });

  it('honours a caller-supplied predicate list', () => {
    const edges = containmentEdges(
      [mkFact('urn:a', PART_OF, 'urn:b')],
      [{ predicate: HAS_PART, direction: 'down' }],
    );
    expect(edges).toEqual([]);
  });
});

describe('breakCycles', () => {
  it('leaves a cycle-free list untouched and reports nothing', () => {
    const edges = [
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
      { child: 'urn:b', parent: 'urn:c', predicate: PART_OF },
    ];
    const result = breakCycles(edges);
    expect(result.removed).toEqual([]);
    expect(result.edges).toEqual(edges);
  });

  it('a cycle of three: one edge is removed and reported, the other two are kept', () => {
    const edges = [
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
      { child: 'urn:b', parent: 'urn:c', predicate: PART_OF },
      { child: 'urn:c', parent: 'urn:a', predicate: PART_OF },
    ];
    const result = breakCycles(edges);
    expect(result.removed).toHaveLength(1);
    expect(result.edges).toHaveLength(2);
    // The victim is the LAST edge in the deterministic order (child, parent, predicate).
    expect(result.removed[0]).toEqual({ child: 'urn:c', parent: 'urn:a', predicate: PART_OF });
    expect(result.edges).toEqual([
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
      { child: 'urn:b', parent: 'urn:c', predicate: PART_OF },
    ]);
  });

  it('a fact that names itself as its own parent is reported and dropped', () => {
    const result = breakCycles([
      { child: 'urn:a', parent: 'urn:a', predicate: PART_OF },
      { child: 'urn:a', parent: 'urn:b', predicate: HAS_PART },
    ]);
    expect(result.removed).toEqual([{ child: 'urn:a', parent: 'urn:a', predicate: PART_OF }]);
    expect(result.edges).toEqual([{ child: 'urn:a', parent: 'urn:b', predicate: HAS_PART }]);
  });

  it('breaks every cycle when two share an edge, one removal at a time', () => {
    const edges = [
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
      { child: 'urn:b', parent: 'urn:a', predicate: HAS_PART },
      { child: 'urn:c', parent: 'urn:a', predicate: PART_OF },
      { child: 'urn:a', parent: 'urn:c', predicate: HAS_PHASE },
    ];
    const result = breakCycles(edges);
    expect(result.removed.length).toBeGreaterThanOrEqual(2);
    // What is left holds no cycle.
    expect(breakCycles(result.edges).removed).toEqual([]);
  });

  it('keeps the input list in its original order apart from the removals', () => {
    const edges = [
      { child: 'urn:b', parent: 'urn:c', predicate: PART_OF },
      { child: 'urn:c', parent: 'urn:a', predicate: PART_OF },
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
    ];
    const result = breakCycles(edges);
    // Victim: last in (child, parent, predicate) order is c→a.
    expect(result.removed[0]).toEqual({ child: 'urn:c', parent: 'urn:a', predicate: PART_OF });
    expect(result.edges).toEqual([
      { child: 'urn:b', parent: 'urn:c', predicate: PART_OF },
      { child: 'urn:a', parent: 'urn:b', predicate: PART_OF },
    ]);
  });
});

describe('CONTAINMENT_DEFAULTS', () => {
  it('lists each predicate once, with a direction', () => {
    expect(CONTAINMENT_DEFAULTS).toHaveLength(5);
    const predicates = CONTAINMENT_DEFAULTS.map(d => d.predicate);
    expect(new Set(predicates).size).toBe(5);
    for (const d of CONTAINMENT_DEFAULTS) {
      expect(['up', 'down']).toContain(d.direction);
    }
  });
});

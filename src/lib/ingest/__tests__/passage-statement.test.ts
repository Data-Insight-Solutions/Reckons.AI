import { describe, expect, it } from 'vitest';
import type { Source } from '../../rdf/types';
import { canWritePassageStatement, passageStatements } from '../passage-statement';

const text = 'The harbor ferry leaves Pier Nine at dawn. It carries forty people.';
const source: Source = { id: 'memo', title: 'Harbor memo', uri: 'note://memo', kind: 'note', ingestedAt: 1, hash: 'hash-1' };
const base = { subject: 'Harbor Ferry', relation: 'leaves from', object: 'Pier Nine', objectIsValue: false };

describe('writing a statement from a passage by hand (F332)', () => {
  it('is confirmed, belongs to the source, and carries its checked quote', () => {
    const [fact] = passageStatements({ ...base, excerpt: 'leaves Pier Nine at dawn' }, source, text);
    expect(fact).toMatchObject({
      status: 'confirmed', confidence: 1, sourceId: 'memo', grounded: true, excerpt: 'leaves Pier Nine at dawn',
      s: { value: 'urn:kbase:concept/harbor-ferry' }, p: { value: 'urn:kbase:predicate/leaves-from' },
      o: { kind: 'iri', value: 'urn:kbase:concept/pier-nine' },
    });
    expect(fact.anchor).toBeTruthy();
  });

  it('keeps the spelling a person typed for a new name', () => {
    const labels = passageStatements(base, source, text).slice(1);
    expect(labels.map((l) => l.o.value).sort()).toEqual(['Harbor Ferry', 'Pier Nine']);
    expect(labels.every((l) => l.excerpt === undefined && l.anchor === undefined)).toBe(true);
  });

  it('reuses what the space already has, by name', () => {
    const out = passageStatements({ ...base, subject: 'harbor ferry' }, source, text, {
      entities: [{ label: 'Harbor Ferry', iri: 'urn:x/ferry' }, { label: 'Pier Nine', iri: 'urn:x/pier' }],
      relations: [{ label: 'leaves from', iri: 'urn:x/departs' }],
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ s: { value: 'urn:x/ferry' }, p: { value: 'urn:x/departs' }, o: { value: 'urn:x/pier' } });
  });

  it('stores a value as a value', () => {
    const [fact] = passageStatements({ ...base, relation: 'carries', object: '40', objectIsValue: true }, source, text);
    expect(fact.o).toMatchObject({ kind: 'literal', value: '40' });
  });

  it('refuses what cannot be named', () => {
    expect(canWritePassageStatement({ ...base, subject: ' … ' })).toBe(false);
    expect(canWritePassageStatement({ ...base, relation: '航行' })).toBe(false);
    expect(passageStatements({ ...base, object: '' }, source, text)).toEqual([]);
  });
});

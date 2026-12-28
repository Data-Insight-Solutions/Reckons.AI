import { describe, it, expect } from 'vitest';
import type { Statement } from '../types';
import { iri, lit } from '../types';
import { DESCRIPTION_PREDICATES, entityDescription, hoverDetail } from '../entity-description';

let n = 0;
const ORCHARD = 'urn:kbase:concept/orchard';
function st(p: string, value: string, extra: Partial<Statement> = {}): Statement {
  return { id: `s${++n}`, s: iri(ORCHARD), p: iri(p), o: lit(value), g: iri('urn:kbase:source/test'), sourceId: 'test',
    confidence: 1, status: 'confirmed', createdAt: n, updatedAt: n, ...extra };
}
const SKOS_DEF = 'http://www.w3.org/2004/02/skos/core#definition';
const KDESC = 'urn:kbase:predicate/description';
const COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';

describe('entityDescription (F322)', () => {
  it('reads kpred:description, which the old hover (skos:definition only) missed', () => {
    expect(entityDescription([st(KDESC, 'A walled garden of pear trees.')], ORCHARD)).toBe('A walled garden of pear trees.');
  });

  it('prefers a definition, then kpred:description, then the common vocabularies', () => {
    const facts = [st(COMMENT, 'a comment'), st(KDESC, 'the description'), st(SKOS_DEF, 'the definition')];
    expect(entityDescription(facts, ORCHARD)).toBe('the definition');
    expect(entityDescription(facts.slice(0, 2), ORCHARD)).toBe('the description');
    expect(entityDescription(facts.slice(0, 1), ORCHARD)).toBe('a comment');
    expect(DESCRIPTION_PREDICATES[0]).toBe(SKOS_DEF);
  });

  it('takes the newest of several facts on one predicate', () => {
    expect(entityDescription([st(KDESC, 'older', { updatedAt: 1 }), st(KDESC, 'newer', { updatedAt: 9 })], ORCHARD)).toBe('newer');
  });

  it('never shows a pending, rejected or superseded fact as the description', () => {
    for (const status of ['pending', 'rejected', 'superseded', 'pending-removal'] as const) {
      expect(entityDescription([st(KDESC, 'not yet', { status })], ORCHARD)).toBeNull();
    }
    expect(entityDescription([st(KDESC, 'refined text', { status: 'refined' })], ORCHARD)).toBe('refined text');
  });

  it('ignores other subjects, IRI objects, blank text and a missing IRI', () => {
    const other: Statement = { ...st(KDESC, 'elsewhere'), s: iri('urn:kbase:concept/barn') };
    const asIri: Statement = { ...st(KDESC, 'x'), o: iri('urn:kbase:concept/x') };
    expect(entityDescription([other, asIri, st(KDESC, '   ')], ORCHARD)).toBeNull();
    expect(entityDescription([st(KDESC, 'text')], null)).toBeNull();
  });

  it('cuts long text at a word boundary and marks the cut', () => {
    const long = 'pear '.repeat(100).trim();
    const out = entityDescription([st(KDESC, long)], ORCHARD, 50)!;
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/pe…$/);
  });
});

describe('hoverDetail (F322): a visual preview wins; otherwise the description', () => {
  it('shows the preview when one exists, even with a description', () => {
    expect(hoverDetail({ hasVisualPreview: true, description: 'text' })).toEqual({ kind: 'preview' });
  });
  it('shows the description when there is no preview', () => {
    expect(hoverDetail({ hasVisualPreview: false, description: 'text' })).toEqual({ kind: 'description', text: 'text' });
  });
  it('shows nothing when there is neither', () => {
    expect(hoverDetail({ hasVisualPreview: false, description: null })).toBeNull();
  });
});

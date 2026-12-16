import { describe, it, expect } from 'vitest';
import type { Statement } from '../types';
import { INTERACTION_PRED, declaredInteractions, interactionFor } from '../interactions';

let n = 0;
const st = (s: string, value: string, extra: Partial<Statement> = {}): Statement => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  s: { kind: 'iri', value: s }, p: { kind: 'iri', value: INTERACTION_PRED }, o: { kind: 'literal', value },
  g: { kind: 'iri', value: 'urn:kbase:source/manual' }, sourceId: 'manual', confidence: 1, status: 'confirmed',
  createdAt: n, updatedAt: n, ...extra,
} as Statement);

describe('declaredInteractions (F285.2)', () => {
  it('reads the declared kind for each entity, ignoring case and surrounding blanks', () => {
    const m = declaredInteractions([st('urn:x/door', ' Leap '), st('urn:x/lamp', 'open')]);
    expect(m.get('urn:x/door')).toBe('leap');
    expect(m.get('urn:x/lamp')).toBe('open');
  });

  it('leaves out an unknown kind, so a typo falls back to opening rather than doing something else', () => {
    expect(declaredInteractions([st('urn:x/door', 'teleport')]).has('urn:x/door')).toBe(false);
  });

  it('ignores rejected and superseded declarations', () => {
    expect(declaredInteractions([st('urn:x/door', 'leap', { status: 'rejected' })]).size).toBe(0);
    expect(declaredInteractions([st('urn:x/door', 'leap', { status: 'superseded' })]).size).toBe(0);
  });

  it('with two declarations the later one wins', () => {
    const m = declaredInteractions([st('urn:x/door', 'open', { updatedAt: 5 }), st('urn:x/door', 'leap', { updatedAt: 9 })]);
    expect(m.get('urn:x/door')).toBe('leap');
  });
});

describe('interactionFor (F285.2)', () => {
  it('opens by default', () => {
    expect(interactionFor(undefined, false)).toBe('open');
    expect(interactionFor(undefined, true)).toBe('open'); // a link alone does not make a click leave
  });

  it('leaps only when it declares leap and has somewhere to go', () => {
    expect(interactionFor('leap', true)).toBe('leap');
    expect(interactionFor('leap', false)).toBe('open');
    expect(interactionFor('open', true)).toBe('open');
  });
});

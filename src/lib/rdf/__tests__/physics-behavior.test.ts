import { describe, expect, it } from 'vitest';
import { declaredBehaviors, HANGS_FROM_PRED, PHYSICS_PRED } from '../physics-behavior';
import type { Statement } from '../types';

let n = 0;
const st = (s: string, p: string, value: string, kind: 'iri' | 'literal' = 'literal', more: Partial<Statement> = {}): Statement => ({
  id: `s${n++}`, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind, value }, g: { kind: 'iri', value: 'urn:g' },
  sourceId: 'x', confidence: 1, status: 'confirmed', createdAt: 1, updatedAt: 1, ...more,
} as Statement);

describe('how a thing moves, as a fact (F285.4)', () => {
  it('reads the behavior and what it hangs from', () => {
    const got = declaredBehaviors([st('lamp', PHYSICS_PRED, ' Swing '), st('lamp', HANGS_FROM_PRED, 'ceiling', 'iri'), st('ball', PHYSICS_PRED, 'bounce')]);
    expect(got.get('lamp')).toEqual({ behavior: 'swing', from: 'ceiling' }); expect(got.get('ball')).toEqual({ behavior: 'bounce', from: null });
  });
  it('leaves out a typo and a rejected fact, and takes the latest of two', () => {
    const got = declaredBehaviors([st('a', PHYSICS_PRED, 'explode'), st('b', PHYSICS_PRED, 'float', 'literal', { status: 'rejected' }), st('c', PHYSICS_PRED, 'fall', 'literal', { updatedAt: 5 }), st('c', PHYSICS_PRED, 'still', 'literal', { updatedAt: 3 })]);
    expect([...got.keys()]).toEqual(['c']); expect(got.get('c')!.behavior).toBe('fall');
  });
});

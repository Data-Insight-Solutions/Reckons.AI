import { describe, expect, it } from 'vitest';
import type { Statement } from '../types';
import { targetReached } from '../proposal';
import { NO_TARGET, readReckoning, reckoningEntity, reckoningStatements, startedReckonings, targetGroups, targetShapeFor } from '../reckoning-entity';
import { ASPECT_MET, REFERENCE_PREDICATES, addReference, aspectEntity, describeReferences, referenceProblem, shares, type TargetReference } from '../reckoning-references';
import { proposalRowPrefix } from '../reckoning-proposal';

const st = (id: string, p: string, o: string, extra: Partial<Statement> = {}): Statement => ({
  id, s: { kind: 'iri', value: 'urn:kbase:concept/game' }, p: { kind: 'iri', value: `urn:kbase:predicate/${p}` }, o: { kind: 'literal', value: o },
  g: { kind: 'iri', value: 'urn:kbase:source/a' }, sourceId: 'a', status: 'confirmed', confidence: 1, createdAt: 1, updatedAt: 1, ...extra,
});
const ref = (key: string, more: Partial<TargetReference> = {}): TargetReference => ({ key, name: `Game ${key}`, shownBy: null, address: '', weight: 50, aspects: ['A way'], notWanted: '', ...more });
// The example in the request: about 40% like one game in some ways, 60% like another in art style.
const plays = ref('1', { name: 'Example Climber', weight: 40, aspects: ['You always see where to go next', 'A missed jump costs a few seconds'], notWanted: 'Lives', address: 'https://example.com/climber' });
const looks = ref('2', { name: 'Example Forest', weight: 60, aspects: ['Light comes from behind the trees'], shownBy: 'urn:kbase:source/forest' });
const held = st('h', 'runs', 'yes'), wanted = st('w', 'tried-on', 'a tablet', { status: 'pending' });
const target = { ...NO_TARGET, statementIds: ['h', 'w'], entity: 'urn:kbase:concept/game', references: [plays, looks] };
const saved = reckoningStatements('r1', ['h'], 'x', 1, target);
const met = (key: string, aspect: string, status: Statement['status'] = 'confirmed'): Statement =>
  ({ ...st(`met-${key}-${aspect}`, 'x', ASPECT_MET, { status }), s: { kind: 'iri', value: aspectEntity('r1', key, aspect) }, p: { kind: 'iri', value: REFERENCE_PREDICATES.result } });

describe('a target with statements and weighted references', () => {
  it('is read back as it was written, in order', () => {
    const back = readReckoning([...saved].reverse(), 'r1')!.target;
    expect({ ...back, statementIds: [...back.statementIds].sort() }).toEqual(target);
    expect(new Set(saved.map((r) => r.id)).size).toBe(saved.length);
    expect(saved.some((r) => r.id.startsWith(proposalRowPrefix('r1')))).toBe(false); // a proposal's rows are replaced by prefix
  });

  it('asks for every statement and every aspect, and is reached only when all of them hold', () => {
    const shape = targetShapeFor(readReckoning(saved, 'r1')!, [held, wanted])!;
    expect(shape.requirements).toHaveLength(5);
    const aspects = [met('1', plays.aspects[0]), met('1', plays.aspects[1]), met('2', looks.aspects[0])];
    expect(targetReached(shape, [held, wanted, ...aspects]).missing).toEqual([{ s: 'urn:kbase:concept/game', p: 'urn:kbase:predicate/tried-on', o: { literal: 'a tablet' } }]);
    const now = { ...wanted, status: 'confirmed' as const };
    // The heavier reference being met does not make up for the lighter one.
    expect(targetReached(shape, [held, now, aspects[0], aspects[2]]).reached).toBe(false);
    expect(targetReached(shape, [held, now, ...aspects.slice(0, 2), met('2', looks.aspects[0], 'pending')]).reached).toBe(false);
    expect(targetReached(shape, [held, now, ...aspects]).reached).toBe(true);
  });

  it('keeps an aspect the same thing when the lines around it change', () => {
    const more = reckoningStatements('r1', ['h'], 'x', 1, { ...target, references: [{ ...plays, aspects: ['A new first line', ...plays.aspects] }, looks] });
    const ids = new Set(more.map((r) => r.id));
    expect(saved.every((r) => ids.has(r.id))).toBe(true);
  });

  it('does not write an example that is not finished', () => {
    const rows = reckoningStatements('r1', [], 'x', 1, { ...NO_TARGET, references: [ref('1', { name: ' ' }), ref('2', { aspects: ['', '  '] })] });
    expect(readReckoning(rows, 'r1')!.target.references).toEqual([]);
    expect(referenceProblem(ref('1', { name: ' ' }))).toBe('Give it a name.');
    expect(referenceProblem(ref('1', { aspects: ['  '] }))).toContain('at least one way');
  });

  it('compares weights with each other, and splits new ones evenly until one is changed by hand', () => {
    expect(shares([plays, looks])).toEqual([40, 60]);
    expect(shares([ref('1', { weight: 40 }), ref('2', { weight: 40 })])).toEqual([50, 50]);
    const three = addReference(addReference(addReference([])));
    expect(three.map((r) => r.weight)).toEqual([34, 33, 33]);
    expect(addReference([{ ...three[0], weight: 70 }]).map((r) => r.weight)).toEqual([70, 30]);
    expect(addReference([three[2]])[1].key).toBe('4'); // a removed one's place is not used again
  });

  it('tells the proposal which counts most, how to be like it and what to leave out', () => {
    expect(describeReferences([plays, looks]).split('\n')).toEqual([
      'Be like "Example Forest" (60%) in these ways: Light comes from behind the trees.',
      'Be like "Example Climber" (40%) in these ways: You always see where to go next; A missed jump costs a few seconds. Not wanted from it: Lives.',
    ]);
  });
});

describe('choosing and coming back', () => {
  it('offers what is still to be reached first', () => {
    const q = st('q', 'price', '?', { status: 'pending', needsObject: true });
    expect(targetGroups([held, wanted, q], '', (x) => x).map((g) => [g.standing, g.rows.map((r) => r.id)])).toEqual([['question', ['q']], ['pending', ['w']], ['held', ['h']]]);
  });
  it('lists a Reckoning with no proposal, and not one that was decided', () => {
    const later = reckoningStatements('r2', [], 'second', 2);
    expect(startedReckonings([...saved, ...later], new Set()).map((r) => r.id)).toEqual(['r2', 'r1']);
    expect(startedReckonings([...saved, ...later], new Set(['r2'])).map((r) => r.id)).toEqual(['r1']);
    expect(startedReckonings(saved.map((r) => (r.s.value === reckoningEntity('r1') ? { ...r, status: 'rejected' as const } : r)), new Set())).toEqual([]);
  });
});

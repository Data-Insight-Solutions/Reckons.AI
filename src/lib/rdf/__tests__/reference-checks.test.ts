import { describe, expect, it } from 'vitest';
import { standingOf, writeChecks, type AspectCheck, type Reading } from '../reference-checks';
import { aspectEntity, REFERENCE_PREDICATES } from '../reckoning-references';

const r = (yes: number, of = 4): Reading => ({ yes, of });
const check = (more: Partial<AspectCheck> = {}): AspectCheck => ({
  reference: '1', aspect: 'Flat facets', instrument: 'a vision model', asks: 'Is it faceted?', onReference: r(4), onDifferent: r(0), onOurs: r(4), ...more,
});
const standing = (more: Partial<AspectCheck>) => standingOf(check(more)).standing;

describe('a check is checked first', () => {
  it('is refused when it says yes to the reference and to something plainly different', () => {
    expect(standingOf(check({ onDifferent: r(3) }))).toEqual({ standing: 'refused', why: 'It also says yes to things that are plainly different.' });
  });
  it('is refused when it does not see it in the reference, however well ours does', () => expect(standing({ onReference: r(2) })).toBe('refused'));
  it('says met or not met only after that', () => {
    expect(standing({})).toBe('met');
    expect(standing({ onOurs: r(2) })).toBe('not met');
  });
  it('never takes "could not look" for a yes', () => {
    expect(standing({ onOurs: null })).toBe('not checked');
    expect(standing({ onOurs: r(0, 0) })).toBe('not checked');
    expect(standing({ onReference: null })).toBe('for a person');
  });
});

it('proposes "met" for a person to review, on the aspect itself, and for no other standing', () => {
  const sure: string[][] = [], proposed: string[][] = [];
  const into = (list: string[][]) => (key: string, s: string, p: string, v: string) => { list.push([key, s, p, v]); };
  writeChecks('fox', [check(), check({ aspect: 'Tall trees', onOurs: r(0) }), check({ aspect: 'Pale shore', onDifferent: r(4) })], '2026-12-29', into(sure), into(proposed));
  expect(proposed).toEqual([['check-1-met', aspectEntity('fox', '1', 'Flat facets'), REFERENCE_PREDICATES.result, 'met']]);
  expect(sure.some((row) => row[2] === REFERENCE_PREDICATES.result)).toBe(false);
  expect(new Set(sure.map((row) => row[0])).size).toBe(sure.length);
});

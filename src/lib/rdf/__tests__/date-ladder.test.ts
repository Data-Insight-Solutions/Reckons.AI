import { describe, it, expect } from 'vitest';
import { dateOfThing } from '../date-ladder';
import type { Statement, ReviewStatus } from '../types';

const SCHED = 'urn:kbase:predicate/scheduled-at';
const ENDS = 'urn:kbase:predicate/ends-at';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

let n = 0;
function fact(
  subject: string,
  predicate: string,
  object: string,
  opts: { createdAt?: number; status?: ReviewStatus } = {},
): Statement {
  return {
    id: `f${++n}`,
    s: { kind: 'iri', value: subject },
    p: { kind: 'iri', value: predicate },
    o: { kind: 'literal', value: object },
    g: { kind: 'iri', value: 'urn:kbase:source/manual' },
    sourceId: 'manual',
    confidence: 1,
    status: opts.status ?? 'confirmed',
    createdAt: opts.createdAt ?? 1_700_000_000_000,
    updatedAt: 0,
  } as Statement;
}

const EVENT = 'urn:kbase:concept/synthetic-event';
const LAUNCH = 'urn:kbase:concept/synthetic-launch';
const PLAIN = 'urn:kbase:concept/plain-thing';

describe('dateOfThing — the F287.3 ladder', () => {
  it('a stated date wins over a found one', () => {
    const r = dateOfThing(
      [
        fact(LAUNCH, LABEL, 'Q3 2026 launch'),
        fact(LAUNCH, SCHED, '2026-07-15'),
      ],
      LAUNCH,
    );
    expect(r.kind).toBe('stated');
    expect(r.date).toBe(new Date(2026, 6, 15).getTime());
  });

  it('a found date is flagged found', () => {
    const r = dateOfThing([fact(LAUNCH, LABEL, 'Q3 2026 launch')], LAUNCH);
    expect(r.kind).toBe('found');
    expect(r.date).toBe(new Date(2026, 0, 1).getTime());
  });

  it('a found ISO date in a label is flagged found', () => {
    const r = dateOfThing([fact(LAUNCH, LABEL, 'Kickoff 2026-03-14, then planning')], LAUNCH);
    expect(r.kind).toBe('found');
    expect(r.date).toBe(new Date(2026, 2, 14).getTime());
  });

  it('a thing with neither is none', () => {
    const r = dateOfThing([fact(PLAIN, LABEL, 'a plain thing, no date anywhere')], PLAIN);
    expect(r).toEqual({ date: null, kind: 'none' });
  });

  it('createdAt alone never gives a date', () => {
    const learnedAt = new Date(2025, 4, 1).getTime();
    const r = dateOfThing([fact(PLAIN, LABEL, 'added long ago', { createdAt: learnedAt })], PLAIN);
    expect(r).toEqual({ date: null, kind: 'none' });
  });

  it('rejected and superseded facts are ignored', () => {
    const r = dateOfThing(
      [
        fact(EVENT, SCHED, '2026-03-14', { status: 'rejected' }),
        fact(EVENT, ENDS, '2026-04-01', { status: 'superseded' }),
        fact(EVENT, LABEL, 'Q3 2026 launch', { status: 'rejected' }),
      ],
      EVENT,
    );
    expect(r).toEqual({ date: null, kind: 'none' });
  });

  it('a live fact still counts when another about the thing was rejected', () => {
    const r = dateOfThing(
      [
        fact(EVENT, ENDS, '2026-04-01', { status: 'rejected' }),
        fact(EVENT, SCHED, '2026-03-14'),
      ],
      EVENT,
    );
    expect(r.kind).toBe('stated');
    expect(r.date).toBe(new Date(2026, 2, 14).getTime());
  });

  it('a stated date on another thing does not count', () => {
    const r = dateOfThing([fact(EVENT, SCHED, '2026-03-14')], PLAIN);
    expect(r).toEqual({ date: null, kind: 'none' });
  });

  it('uses the earliest stated date, like the timeline', () => {
    const r = dateOfThing(
      [fact(EVENT, ENDS, '2026-12-31'), fact(EVENT, SCHED, '2026-01-01')],
      EVENT,
    );
    expect(r.kind).toBe('stated');
    expect(r.date).toBe(new Date(2026, 0, 1).getTime());
  });

  it('does not read a year out of a longer run of digits', () => {
    const r = dateOfThing([fact(PLAIN, LABEL, 'issue #220260314 in the tracker')], PLAIN);
    expect(r).toEqual({ date: null, kind: 'none' });
  });
});

/**
 * F89.4.2 — open rows, computed once (kb:review-one-ledger).
 *
 * Synthetic fixture only: nothing here is a real person, job or path. The rule under test is
 * the one the roadmap names and proposal-tally.ts exists to keep in force: a row is open when
 * no ledger line covers its row id, and an accept covers only the rows whose object was
 * actually accepted.
 */
import { describe, it, expect } from 'vitest';
import { coveredBy, openRows } from '../review-open.js';
import { rowId, type Verdict, type VerdictKind } from '../review-session.js';
import type { PendingRow } from '../review-links.js';
import type { Actor } from '../actor.js';

const S = 'urn:kbase:concept/';
const P = 'urn:kbase:predicate/';

/** A fixture line, filled with the minimum a journal line carries. */
const fixtureActor: Actor = { user: 'tester', host: 'testbox', route: 'cli', agent: false, attestation: 'fixture' };
const line = (verdict: VerdictKind, rows: string[], extra: Partial<Verdict> = {}): Verdict => ({
  decision: 'd0000001',
  verdict,
  rows,
  subject: `${S}thing-a`,
  predicate: `${P}has-status`,
  kb: 'roadmap',
  actor: fixtureActor,
  at: '2026-11-11T00:00:00.000Z',
  ...extra,
});

const rowA: PendingRow = { subject: `${S}thing-a`, predicate: `${P}has-status`, object: 'planned', agent: 'offline:fixture-job' };
const rowB: PendingRow = { subject: `${S}thing-b`, predicate: `${P}principle`, object: 'first value', agent: 'offline:fixture-job' };
const rowC: PendingRow = { subject: `${S}thing-b`, predicate: `${P}principle`, object: 'second value', agent: 'offline:fixture-job' };
const idA = rowId(rowA);
const idB = rowId(rowB);
const idC = rowId(rowC);

describe('open rows (F89.4.2)', () => {
  it('a rejected row is not open', () => {
    const verdicts = [line('reject', [idA])];
    expect(openRows([rowA, rowB], verdicts)).toEqual([idB]);
    expect(coveredBy([rowA, rowB], verdicts)).toEqual({ [idA]: 'reject' });
  });

  it('a deferred row is not open', () => {
    const verdicts = [line('defer', [idA], { note: 'not yet decidable' })];
    expect(openRows([rowA, rowB], verdicts)).toEqual([idB]);
    expect(coveredBy([rowA, rowB], verdicts)).toEqual({ [idA]: 'defer' });
  });

  it('an untouched row is open', () => {
    const verdicts = [line('reject', [idA])];
    const open = openRows([rowA, rowB, rowC], verdicts);
    expect(open).toContain(idB);
    expect(open).toContain(idC);
    expect(open).not.toContain(idA);
    // A line that names no row covers nothing, so every row stays open.
    expect(openRows([rowA, rowB], [line('reject', [])])).toEqual([idA, idB]);
  });

  it('a multi-row accept does not hide siblings it did not accept', () => {
    // One decision, two independent values: the line names both rows (as buildVerdict does —
    // rows is the whole decision) but accepted only the first object.
    const verdicts = [line('accept', [idB, idC], { object: 'first value' })];
    const open = openRows([rowB, rowC], verdicts);
    expect(open).toEqual([idC]);
    expect(coveredBy([rowB, rowC], verdicts)).toEqual({ [idB]: 'accept' });

    // The mirror image: a batch line that accepted both values covers both rows.
    const both = [line('accept', [idB, idC], { objects: ['first value', 'second value'] })];
    expect(openRows([rowB, rowC], both)).toEqual([]);
    // And an accept whose line names no accepted object covers nothing at all.
    expect(openRows([rowB, rowC], [line('accept', [idB, idC])])).toEqual([idB, idC]);
  });

  it('the same result no matter which order the two verdict lists are given in', () => {
    const rejectA = line('reject', [idA]);
    const acceptB = line('accept', [idB], { object: 'first value' });
    const one = { covered: coveredBy([rowA, rowB, rowC], [rejectA, acceptB]), open: openRows([rowA, rowB, rowC], [rejectA, acceptB]) };
    const other = { covered: coveredBy([rowA, rowB, rowC], [acceptB, rejectA]), open: openRows([rowA, rowB, rowC], [acceptB, rejectA]) };
    expect(other).toEqual(one);
    expect(one.open).toEqual([idC]);
    expect(one.covered).toEqual({ [idA]: 'reject', [idB]: 'accept' });
  });
});

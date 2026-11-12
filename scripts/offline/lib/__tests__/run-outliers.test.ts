import { describe, expect, it } from 'vitest';
import { runOutliers, type OutlierRow } from '../run-outliers';

// All data is synthetic — invented subjects, predicates and objects, nothing personal.
// `seq` lets the fixtures and assertions tell individual rows apart.

type Row = OutlierRow & { readonly seq: number };

function make(seq: number, predicate: string, subject = 'urn:kbase:job/row', object = 'a value'): Row {
  return { seq, predicate, subject, object };
}

/** `n` rows, predicate `pred`, all in scope of `urn:kbase:` and all carrying an object. */
function block(n: number, pred: string): Row[] {
  return Array.from({ length: n }, (_, i) => make(i, pred));
}

const seqOf = (rows: OutlierRow[]): number[] =>
  (rows as Row[]).map((r) => r.seq).sort((a, b) => a - b);

describe('runOutliers (F89.4.5 odd rows)', () => {
  it('in 40 rows, the one row with a unique predicate is rare and the rest are not', () => {
    // 13 predicates x 3 rows = 39, plus one lone row. 3 * 20 = 60 >= 40 (not rare);
    // 1 * 20 = 20 < 40 (rare).
    const rows = [...block(3, 'kb:carries-1'), ...block(3, 'kb:carries-2'), ...block(33, 'kb:common')]
      .map((r, i) => ({ ...r, seq: i }));
    rows.push(make(40, 'kb:lone-predicate'));
    expect(rows).toHaveLength(40);

    const odd = runOutliers(rows);
    expect(odd).toHaveLength(1);
    expect(odd[0].row.seq).toBe(40);
    expect(odd[0].reasons).toEqual(['rare-predicate']);
  });

  it('in 10 rows nothing is rare, even a lone predicate', () => {
    const rows = [...block(9, 'kb:common')].map((r, i) => ({ ...r, seq: i }));
    rows.push(make(9, 'kb:lone-predicate'));
    expect(rows).toHaveLength(10);

    const odd = runOutliers(rows);
    expect(odd.filter((o) => o.reasons.includes('rare-predicate'))).toHaveLength(0);
  });

  it('a subject outside the declared scope is flagged, one inside is not', () => {
    const inScope = make(1, 'kb:has', 'urn:kbase:job/alpha');
    const outScope = make(2, 'kb:has', 'urn:kbase:elsewhere/beta');
    const odd = runOutliers([inScope, outScope], ['urn:kbase:job/', 'urn:kbase:term/']);
    expect(odd).toHaveLength(1);
    expect(odd[0].row.seq).toBe(2);
    expect(odd[0].reasons).toEqual(['out-of-scope']);
  });

  it('with no scope given, no row is out of scope', () => {
    const rows = [make(1, 'kb:has', 'urn:kbase:job/alpha'), make(2, 'kb:has', 'urn:kbase:elsewhere/beta')];
    expect(runOutliers(rows)).toHaveLength(0);
  });

  it('a row with no object is flagged as needing an answer', () => {
    const answered = make(1, 'kb:has', 'urn:kbase:job/alpha', 'a value');
    const missing: Row = { seq: 2, predicate: 'kb:has', subject: 'urn:kbase:job/beta' }; // no object field at all
    const nullObject = make(3, 'kb:has', 'urn:kbase:job/gamma', null);
    const odd = runOutliers([answered, missing, nullObject]);
    expect(seqOf(odd.map((o) => o.row))).toEqual([2, 3]);
    for (const o of odd) expect(o.reasons).toEqual(['needs-answer']);
  });

  it('a clean run returns an empty list', () => {
    const rows = [...block(20, 'kb:common')].map((r, i) => ({ ...r, seq: i }));
    expect(runOutliers(rows, ['urn:kbase:'])).toEqual([]);
  });

  it('a row can carry several reasons, listed rare then scope then answer, and rows keep their input order', () => {
    // 20 rows: 19 with a common predicate, 1 with a lone one that also lacks an object;
    // the flagged row sits mid-list and an out-of-scope row sits after it.
    const rows = block(19, 'kb:common').map((r, i) => ({ ...r, seq: i }));
    const orphan: Row = { seq: 19, predicate: 'kb:lone-predicate', subject: 'urn:kbase:elsewhere/orphan' };
    rows.push(orphan); // no object field at all: it also needs an answer
    rows.push(make(20, 'kb:common', 'urn:kbase:elsewhere/stray'));
    expect(rows).toHaveLength(21);

    const odd = runOutliers(rows, ['urn:kbase:job/']);
    expect(seqOf(odd.map((o) => o.row))).toEqual([19, 20]); // input order, stable
    expect(odd[0].reasons).toEqual(['rare-predicate', 'out-of-scope', 'needs-answer']);
    expect(odd[1].reasons).toEqual(['out-of-scope']);
  });

  it('does not mutate its input and returns the same row objects', () => {
    const rows = [make(1, 'kb:has', 'urn:kbase:elsewhere/x', undefined)];
    const before = rows.map((r) => ({ ...r }));
    const odd = runOutliers(rows, ['urn:kbase:job/']);
    expect(rows).toEqual(before);
    expect(odd[0].row).toBe(rows[0]); // the caller can act on the very row it passed in
  });
});

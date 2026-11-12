/**
 * RUN OUTLIERS — first draft of F89.4.5 (kb:review-sample-gate). NO WIRING.
 *
 * A run enters review as a sample (see `run-sample.ts`), and the ODD ROWS must be shown before
 * any group control and skipped by a group accept. This is the pure picker for two of those
 * kinds — the two that only a run can show, per the roadmap entity — plus the kind every row
 * can carry on its own:
 *
 *   - `rare-predicate`  the row's predicate is used by fewer than 1 in 20 of the run's rows,
 *                       and the run has at least 20 rows. Below that size the ratio has no
 *                       weight, so nothing is rare.
 *   - `out-of-scope`    a scope (a list of subject prefixes the job declares) is given, and
 *                       the row's subject starts with none of them.
 *   - `needs-answer`    the row has no object (undefined or null) — a partial fact.
 *
 * A row can carry several reasons; they are listed in the order above, and the rows come back
 * in their input order (stable — no reordering, no dedup, the input is never mutated).
 *
 * OPEN FOR THE OVERSEER (not fixed by the brief):
 *   - `needs-answer` checks for a missing object only. A row that carries the partial-fact
 *     placeholder `?` as its object is NOT flagged, though F32's answer flow-back may treat it
 *     as one. One small change if the brief wants that too.
 *   - an EMPTY scope list flags every row as out-of-scope (the subject starts with none of zero
 *     prefixes). If "no prefixes declared" should mean "no scope at all", the caller should
 *     omit `scope` rather than pass an empty list — or this check should treat `[]` as omitted.
 */

export type OutlierRow = {
  readonly predicate: string;
  readonly subject: string;
  /** Missing when the fact has no object yet; null where the store spells it that way. */
  readonly object?: string | null;
};

export type OutlierReason = 'rare-predicate' | 'out-of-scope' | 'needs-answer';

export type Outlier<T extends OutlierRow = OutlierRow> = {
  readonly row: T;
  /** All the reasons this row is an outlier, in the fixed order rare → scope → answer. */
  readonly reasons: readonly OutlierReason[];
};

/**
 * Pick the odd rows of one run's rows.
 *
 * @param rows   one run's queue rows, in the order they should be shown.
 * @param scope  optional list of subject prefixes the job declared as its scope. Omit for a
 *               job that declares none.
 * @returns the rows that must be shown first and skipped by a group accept, each with its
 *          reasons, in the input order. Empty when no row is an outlier.
 */
export function runOutliers<T extends OutlierRow>(
  rows: readonly T[],
  scope?: readonly string[],
): Outlier<T>[] {
  const total = rows.length;

  // How often each predicate is used in THIS run — the denominator for the 1-in-20 rule.
  const count: Map<string, number> = new Map();
  for (const row of rows) {
    count.set(row.predicate, (count.get(row.predicate) ?? 0) + 1);
  }

  const isRare = (row: T): boolean =>
    total >= 20 && (count.get(row.predicate) ?? 0) * 20 < total;

  const isOut = (row: T): boolean =>
    scope !== undefined && !scope.some((prefix) => row.subject.startsWith(prefix));

  const lacksObject = (row: T): boolean => row.object === undefined || row.object === null;

  const odd: Outlier<T>[] = [];
  for (const row of rows) {
    const reasons: OutlierReason[] = [];
    if (isRare(row)) reasons.push('rare-predicate');
    if (isOut(row)) reasons.push('out-of-scope');
    if (lacksObject(row)) reasons.push('needs-answer');
    if (reasons.length > 0) odd.push({ row, reasons });
  }
  return odd;
}

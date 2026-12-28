/**
 * OPEN ROWS — what is open is computed once (F89.4.2, kb:review-one-ledger).
 *
 * The roadmap names this exactly: "OPEN is defined once: a row is open when no ledger line
 * covers its row id, and the app, the MCP tools and the back-pressure tally import the same pure
 * function." This file is that function. It reads nothing and writes nothing — the app's reader,
 * the MCP reader and the tally each pass in rows they already hold plus the ledger lines they
 * already read, so the three can never disagree about what "open" means.
 *
 * THE COVERING RULE, with the history it exists to keep out of us (scripts/offline/lib/
 * proposal-tally.ts):
 *   - A REJECT names the rows it speaks to (buildVerdict writes its objects so "applying it
 *     cannot spill onto siblings that merely share subject+predicate"), and it covers every row
 *     it names.
 *   - A DEFER rules on the rows it names the same way: they are decided, just not settled.
 *   - An ACCEPT covers ONLY the rows whose object is among the accepted objects (v.object for a
 *     single claim, v.objects for a whole batch). The decision eecf9f37 in the tally file's
 *     comment is the bug this prevents: one accept hid 101 docs-review rows, because the rows
 *     list on a verdict is the whole decision, not the part that was accepted. Accepting one
 *     claim of a group says nothing about its siblings — so the sibling rows stay open.
 *   - An ACCEPT whose line names no accepted object covers nothing. A ledger line that cannot
 *     say WHAT was accepted cannot be trusted to close any row.
 *   - An `ask` line is a request to ask a question, not a ruling on the rows, so it covers
 *     none. (Judgement call, not in the spec — the first draft is for an overseer to rule on.)
 *
 * ORDER-INDIFFERENT. The result does not depend on the order of the ledger lines, because a
 * row that several lines of different kinds rule on is assigned the strongest kind by a fixed
 * order (reject over defer, defer over accept). A ledger is append-only and readers may hand
 * the lines over in any order they found them in, so the answer must not shift with the order.
 */

import type { PendingRow } from './review-links.js';
import { rowId, type Verdict, type VerdictKind } from './review-session.js';

/** Fixed priority for conflicting kinds on one row: the strongest ruling wins. */
const KIND_PRIORITY: Record<VerdictKind, number> = { reject: 3, defer: 2, accept: 1, ask: 0 };

/** The accepted objects on a line: `objects` for a batch, `object` for a single claim, else none. */
function acceptedObjects(v: Verdict): string[] {
  const values = v.objects ?? (v.object !== undefined ? [v.object] : []);
  return values.map((o) => String(o).trim()).filter((o) => o !== '');
}

/**
 * Does this line rule on this row?
 *
 * A row is in scope when its row id (review-session's rowId, the same identity the dedupe path
 * already treats as "the same finding") appears in the line's rows list. For an accept, being in
 * the list is not enough — the row's object must also be one of the accepted objects.
 */
function rulesOn(v: Verdict, row: PendingRow): boolean {
  if (v.verdict === 'ask') return false;
  if (!v.rows.includes(rowId(row))) return false;
  if (v.verdict !== 'accept') return true;
  const object = String(row.object ?? '').trim();
  return object !== '' && acceptedObjects(v).includes(object);
}

/**
 * The kind of ruling each covered row carries: row id → verdict kind.
 *
 * Rows no line rules on are absent. A row covered by lines of more than one kind takes the
 * strongest kind under KIND_PRIORITY, which is what keeps the answer independent of the order
 * the lines are handed in.
 */
export function coveredBy(rows: PendingRow[], verdicts: Verdict[]): Record<string, VerdictKind> {
  const out: Record<string, VerdictKind> = {};
  for (const row of rows) {
    const id = rowId(row);
    let kind: VerdictKind | null = null;
    for (const v of verdicts) {
      if (!rulesOn(v, row)) continue;
      if (kind === null || KIND_PRIORITY[v.verdict] > KIND_PRIORITY[kind]) kind = v.verdict;
    }
    if (kind !== null) out[id] = kind;
  }
  return out;
}

/**
 * The open rows: row ids, input order, each id once, for which no ledger line rules.
 *
 * This is the number the app, the MCP tools and the back-pressure tally all print, from the
 * same call. A row is open until a line says otherwise — which is the direction the tally file
 * chose in 2026-09-10 too (an unexplained line settles nothing).
 */
export function openRows(rows: PendingRow[], verdicts: Verdict[]): string[] {
  const covered = coveredBy(rows, verdicts);
  const seen = new Set<string>();
  const open: string[] = [];
  for (const row of rows) {
    const id = rowId(row);
    if (seen.has(id)) continue;
    seen.add(id);
    if (!(id in covered)) open.push(id);
  }
  return open;
}

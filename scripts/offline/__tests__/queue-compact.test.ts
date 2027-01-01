import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compactQueue, planCompaction, readArchiveEntry, restoreQueue, runQueueCompact } from '../queue-compact';
import { rowId } from '../../../mcp-server/src/review-session.js';

// Synthetic rows, four different facts, so rowId is different for each.
const ROWS = {
  a: { subject: 'urn:kbase:concept/alpha', predicate: 'urn:kbase:predicate/has-status', object: 'planned' },
  b: { subject: 'urn:kbase:concept/beta', predicate: 'urn:kbase:predicate/has-status', object: 'functional' },
  c: { subject: 'urn:kbase:concept/gamma', predicate: 'urn:kbase:predicate/has-priority', object: 'high' },
  d: { subject: 'urn:kbase:concept/delta', predicate: 'urn:kbase:predicate/has-priority', object: 'low' },
};
const LINES = [ROWS.a, ROWS.b, ROWS.c, ROWS.d].map((r) => JSON.stringify(r));
const IDS = { a: rowId(ROWS.a), b: rowId(ROWS.b), c: rowId(ROWS.c), d: rowId(ROWS.d) };
// The ledger: a reject covers a, c and d; an accept covers b; a defer covers d.
// So a reject verdict covers three rows, one of which (d) is held by a defer, and two move.
const VERDICTS = [
  { verdict: 'reject', rows: [IDS.a, IDS.c, IDS.d] },
  { verdict: 'accept', rows: [IDS.b] },
  { verdict: 'defer', rows: [IDS.d] },
];

function fixture(): { dir: string; queue: string; journal: string; original: string } {
  const dir = mkdtempSync(join(tmpdir(), 'qc-'));
  const queue = join(dir, 'knowledge.pending.jsonl');
  const journal = join(dir, 'knowledge.decisions.jsonl');
  const original = LINES.join('\n') + '\n';
  writeFileSync(queue, original);
  writeFileSync(journal, VERDICTS.map((v) => JSON.stringify({ ...v, actor: 'test-fixture', at: '2026-11-11T00:00:00Z' })).join('\n') + '\n');
  return { dir, queue, journal, original };
}

describe('planCompaction', () => {
  it('counts reject coverage and holds back the rows an accept or a defer covers', () => {
    const plan = planCompaction(LINES, VERDICTS);
    expect(plan.total).toBe(4);
    expect(plan.rejectCovered).toBe(3);
    expect(plan.held).toBe(1);
    expect(plan.moving).toBe(2);
    expect(plan.moveIndexes).toEqual([0, 2]);
  });
});

describe('queue-compact (F89.4.2, first draft)', () => {
  it('report mode changes nothing', () => {
    const { dir, queue, journal, original } = fixture();
    const code = runQueueCompact(['--queue=' + queue, '--journal=' + journal]);
    expect(code).toBe(0);
    expect(readFileSync(queue, 'utf8')).toBe(original);
    expect(readdirSync(dir).sort()).toEqual(['knowledge.decisions.jsonl', 'knowledge.pending.jsonl']);
  });

  it('--write moves exactly the rejected rows', () => {
    const { dir, queue } = fixture();
    const r = compactQueue(queue, VERDICTS, new Date('2026-11-11T00:00:00Z'));
    expect(r.moved).toBe(2);
    expect(r.archive).toBe(join(dir, 'knowledge.pending.archive-2026-11-11T00-00-00-000Z.jsonl'));
    expect(readFileSync(queue, 'utf8')).toBe(LINES[1] + '\n' + LINES[3] + '\n');
    const entries = readFileSync(r.archive!, 'utf8').split('\n').filter((l) => l !== '').map(readArchiveEntry);
    expect(entries).toEqual([
      { index: 0, line: LINES[0] },
      { index: 2, line: LINES[2] },
    ]);
  });

  it('--undo restores the original bytes', () => {
    const { dir, queue, journal, original } = fixture();
    const r = compactQueue(queue, VERDICTS, new Date('2026-11-11T00:00:00Z'));
    expect(readFileSync(queue, 'utf8')).not.toBe(original);
    const code = runQueueCompact(['--queue=' + queue, '--journal=' + journal, '--undo=' + r.archive!]);
    expect(code).toBe(0);
    expect(readFileSync(queue, 'utf8')).toBe(original);
    expect(readdirSync(dir).sort()).toEqual([
      'knowledge.decisions.jsonl',
      'knowledge.pending.archive-2026-11-11T00-00-00-000Z.jsonl',
      'knowledge.pending.jsonl',
      'knowledge.pending.jsonl.lock',
    ]);
  });

  it('--write through the command line moves the rows and leaves one archive beside the queue', () => {
    const { dir, queue, journal } = fixture();
    const code = runQueueCompact(['--queue=' + queue, '--journal=' + journal, '--write']);
    expect(code).toBe(0);
    expect(readFileSync(queue, 'utf8')).toBe(LINES[1] + '\n' + LINES[3] + '\n');
    const archives = readdirSync(dir).filter((f) => f.includes('.archive-'));
    expect(archives).toHaveLength(1);
    const archivedLines = readFileSync(join(dir, archives[0]), 'utf8').split('\n').filter((l) => l !== '').map((l) => readArchiveEntry(l)!.line);
    expect(archivedLines).toEqual([LINES[0], LINES[2]]);
  });

  it('an accept-covered row stays in the queue', () => {
    const { dir, queue } = fixture();
    const r = compactQueue(queue, VERDICTS, new Date('2026-11-11T00:00:00Z'));
    const kept = readFileSync(queue, 'utf8').split('\n').filter((l) => l !== '');
    expect(kept).toContain(LINES[1]);
    expect(kept).toContain(LINES[3]);
    const archivedLines = readFileSync(r.archive!, 'utf8').split('\n').filter((l) => l !== '').map((l) => readArchiveEntry(l)!.line);
    expect(archivedLines).not.toContain(LINES[1]);
    expect(archivedLines).not.toContain(LINES[3]);
  });

  it('running without --queue is refused', () => {
    const { queue, journal, original } = fixture();
    expect(runQueueCompact(['--journal=' + journal])).toBe(2);
    expect(runQueueCompact(['--queue=' + queue])).toBe(2);
    expect(readFileSync(queue, 'utf8')).toBe(original);
  });
});

describe('restoreQueue', () => {
  it('refuses when two archive lines claim the same original index', () => {
    const kept = ['one', 'two'];
    const archived = [{ index: 0, line: 'zero' }, { index: 0, line: 'one-third' }];
    expect(restoreQueue(kept, archived)).toBeNull();
  });
  it('refuses when an archived row is already back in the queue', () => {
    const kept = ['zero', 'one', 'two'];
    const archived = [{ index: 0, line: 'zero' }];
    expect(restoreQueue(kept, archived)).toBeNull();
  });
});

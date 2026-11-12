#!/usr/bin/env npx tsx
/**
 * QUEUE COMPACTION (F89.4.2, first draft) — a row a reject verdict already covers no longer needs
 * to occupy the queue; move it into a dated archive beside the queue, and --undo puts it back.
 *
 * WHY (kb:review-one-ledger, static/reckons-roadmap.ttl). "Open" is defined once: a row is open
 * while no ledger line covers its id. A reject verdict is one such line, yet the covered row
 * still takes its place in the queue a person reads, and nothing ever removes it — a reject
 * waits for the app to be opened before the covered row stops counting as open. This script is
 * the compaction half of that definition, at script tier: covered-by-reject rows leave the
 * queue, recoverable by the exact inverse, with a rule that says so instead of a model.
 *
 * SCOPE — a first draft for an overseer to review, wired into nothing else (the brief says so):
 *   - two REQUIRED arguments, no default paths, refused without both:
 *       --queue=<file>    the JSON-lines queue
 *       --journal=<file>  the JSON-lines verdict ledger beside it
 *   - default (no other flag):  REPORT only — how many rows a reject verdict covers
 *   - --write:                  move those rows out of the queue into a dated archive file
 *                               beside it, and print the archive path
 *   - --undo=<archive file>:    put the rows back so the queue file is byte for byte what it was
 *   - a row covered by an accept or a defer is never moved, whatever else covers it
 *
 * IDENTITY. Coverage is matched with rowId (mcp-server/src/review-session.ts), the same
 * identity the app uses to line a verdict up against the rows it settles. A ledger line covers
 * exactly the ids in its `rows` list; a line without a rows list covers nothing here, and an
 * `ask` verdict covers nothing here either — asking is not settling.
 *
 * WHY THE ARCHIVE CARRIES AN INDEX. --undo must restore the queue byte for byte, but the
 * original order is NOT recoverable from "kept rows in order" plus "moved rows in order" alone:
 * kept [A, B] and moved [X, Y] fit six different originals. So each archive line records the
 * row's original 0-based line index next to the row's verbatim text —
 * {"index": 3, "line": "{…}"} — and undo re-inserts at the recorded index, the exact inverse of
 * the move. The row itself is untouched: it is the `line` field, the queue's own bytes.
 *
 * IT SETTLES NOTHING AND FORGETS NOTHING. No ledger line is rewritten, no fact is written, and
 * a refusal leaves every file as it was. The queue rewrite goes through transactPendingFile
 * (mcp-server/src/pending-file.ts), the same locked rewrite every queue writer holds, and the
 * archive is written before the new queue content is returned, so a failure there leaves the
 * queue untouched and nothing is lost.
 *
 * HONEST LIMIT. The undo guard against a double undo (an archived row already back in the
 * queue) is a TEXTUAL comparison. A producer that re-proposed a byte-identical row after the
 * compaction would also make the undo refuse; the safe direction is to refuse and say so,
 * because the other error is duplicating rows in the queue.
 *
 * Usage:
 *   npx tsx scripts/offline/queue-compact.ts --queue=<queue.jsonl> --journal=<ledger.jsonl>
 *   npx tsx scripts/offline/queue-compact.ts --queue=<queue.jsonl> --journal=<ledger.jsonl> --write
 *   npx tsx scripts/offline/queue-compact.ts --queue=<queue.jsonl> --journal=<ledger.jsonl> --undo=<archive.jsonl>
 *
 * Exit: 0 ran (a report is not a failure, however many rows it counts); 2 refused (a required
 * argument missing, a file absent, --write and --undo together, or an archive that cannot be
 * undone into the queue).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rowId } from '../../mcp-server/src/review-session.js';
import type { PendingRow } from '../../mcp-server/src/review-links.js';
import { transactPendingFile } from '../../mcp-server/src/pending-file.js';

/** A ledger line as far as compaction cares: its verdict kind and the row ids it covers. */
export interface VerdictLine {
  verdict?: unknown;
  rows?: unknown;
}

export interface CompactPlan {
  /** Non-empty lines in the queue. */
  total: number;
  /** Queue rows covered by a reject verdict. */
  rejectCovered: number;
  /** Of those, also covered by an accept or a defer — never moved. */
  held: number;
  /** Reject-covered rows that are not held — what --write would move. */
  moving: number;
  /** 0-based line indexes of the rows that would move, in queue order. */
  moveIndexes: number[];
}

const coveredIds = (verdicts: readonly VerdictLine[], kind: string): Set<string> => {
  const ids = new Set<string>();
  for (const v of verdicts) {
    if (v.verdict !== kind || !Array.isArray(v.rows)) continue;
    for (const id of v.rows) if (typeof id === 'string') ids.add(id);
  }
  return ids;
};

/**
 * Pure: which queue lines a reject verdict covers, and which of those an accept or a defer holds
 * back. A line that is not a row (blank, unparseable, or not an object) cannot be matched to a
 * verdict, so it can never move — a damaged queue is queue-integrity's business, not compaction's.
 */
export function planCompaction(lines: readonly string[], verdicts: readonly VerdictLine[]): CompactPlan {
  const rejects = coveredIds(verdicts, 'reject');
  const holds = new Set<string>([...coveredIds(verdicts, 'accept'), ...coveredIds(verdicts, 'defer')]);
  let total = 0;
  let rejectCovered = 0;
  let held = 0;
  const moveIndexes: number[] = [];
  lines.forEach((line, index) => {
    if (line.trim() === '') return;
    total += 1;
    let row: unknown;
    try { row = JSON.parse(line); } catch { return; }
    if (row === null || typeof row !== 'object' || Array.isArray(row)) return;
    const id = rowId(row as PendingRow);
    if (!rejects.has(id)) return;
    rejectCovered += 1;
    if (holds.has(id)) { held += 1; return; }
    moveIndexes.push(index);
  });
  return { total, rejectCovered, held, moving: moveIndexes.length, moveIndexes };
}

/** One archive line: the row's original position in the queue, and its verbatim text. */
export const archiveLine = (index: number, line: string): string => JSON.stringify({ index, line });

export interface ArchiveEntry { index: number; line: string; }

/** Parse one archive line; null when it is not one this tool wrote. */
export function readArchiveEntry(text: string): ArchiveEntry | null {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const entry = value as Record<string, unknown>;
  if (typeof entry.index !== 'number' || !Number.isInteger(entry.index) || entry.index < 0) return null;
  if (typeof entry.line !== 'string') return null;
  return { index: entry.index, line: entry.line };
}

/**
 * The exact inverse of the move: the kept rows in order, with the archived rows re-inserted at
 * their recorded original indexes. Returns the queue's original content — one row per line,
 * trailing newline — or null when the two files cannot be the two halves of one original queue
 * (a duplicate or out-of-range index, or an archived row already sitting in the queue, which is
 * what a second --undo against the same archive looks like).
 */
export function restoreQueue(kept: readonly string[], archived: readonly ArchiveEntry[]): string | null {
  const n = kept.length + archived.length;
  const byIndex = new Map<number, string>();
  const keptTexts = new Set(kept);
  for (const entry of archived) {
    if (entry.index >= n || byIndex.has(entry.index) || keptTexts.has(entry.line)) return null;
    byIndex.set(entry.index, entry.line);
  }
  const out: string[] = [];
  let k = 0;
  for (let i = 0; i < n; i += 1) {
    const line = byIndex.get(i);
    if (line !== undefined) { out.push(line); continue; }
    out.push(kept[k]);
    k += 1;
  }
  return out.join('\n') + '\n';
}

export function isoStamp(d: Date): string {
  return d.toISOString().replace(/[:.]/g, '-');
}

/** A dated archive path beside the queue: the queue's own name, minus its .jsonl, plus the UTC stamp. */
export function archivePathFor(queuePath: string, d: Date): string {
  const base = queuePath.endsWith('.jsonl') ? queuePath.slice(0, -'.jsonl'.length) : queuePath;
  return `${base}.archive-${isoStamp(d)}.jsonl`;
}

/** First free path for the archive, so a same-day re-run never overwrites an earlier one. */
export function freeArchivePath(base: string): string {
  let candidate = base;
  for (let n = 2; existsSync(candidate); n += 1) {
    candidate = base.endsWith('.jsonl') ? `${base.slice(0, -'.jsonl'.length)}-${n}.jsonl` : `${base}-${n}`;
  }
  return candidate;
}

export interface CompactResult { moved: number; archive?: string; }

/**
 * Move the reject-covered, unheld rows out of the queue and into the dated archive beside it.
 * Runs inside transactPendingFile, the queue's own lock; the archive is written before the new
 * queue content is returned, so if that write throws, the queue is unchanged and nothing is lost.
 * A queue with nothing to move is left byte for byte as it was, and no archive is written.
 */
export function compactQueue(queuePath: string, verdicts: readonly VerdictLine[], now = new Date()): CompactResult {
  return transactPendingFile(queuePath, (current) => {
    const lines = current.split('\n');
    const plan = planCompaction(lines, verdicts);
    if (plan.moving === 0) return { result: { moved: 0 } };
    const moving = new Set(plan.moveIndexes);
    const kept = lines.filter((line, i) => line.trim() !== '' && !moving.has(i));
    const archive = freeArchivePath(archivePathFor(queuePath, now));
    // Archive first: if this throws, the queue is unchanged and nothing has been lost.
    writeFileSync(archive, plan.moveIndexes.map((i) => archiveLine(i, lines[i])).join('\n') + '\n');
    return { content: kept.length > 0 ? kept.join('\n') + '\n' : '', result: { moved: plan.moving, archive } };
  });
}

/** Refusal that leaves every file untouched; runQueueCompact reports it and exits 2. */
export class QueueCompactRefusal extends Error {}

export interface UndoResult { restored: number; }

/**
 * Put an archive's rows back into the queue, restoring the original order and bytes. The
 * fit-check happens inside the queue's lock and raises QueueCompactRefusal — leaving the queue
 * untouched — when the archive and the queue cannot be the two halves of one original queue.
 * The journal is not read here on purpose: an undo is the inverse of the move and needs no
 * verdict to justify it.
 */
export function undoCompact(queuePath: string, archivePath: string): UndoResult {
  const entries: ArchiveEntry[] = [];
  for (const line of readFileSync(archivePath, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const entry = readArchiveEntry(line);
    if (entry === null) {
      throw new QueueCompactRefusal(`an archive line is not what compaction wrote: ${line.slice(0, 60)}`);
    }
    entries.push(entry);
  }
  if (entries.length === 0) throw new QueueCompactRefusal('the archive holds no rows');
  return transactPendingFile(queuePath, (current) => {
    const kept = current.split('\n').filter((line) => line.trim() !== '');
    const restored = restoreQueue(kept, entries);
    if (restored === null) {
      throw new QueueCompactRefusal(
        'the archive and the queue do not fit together — the rows may already be back, or the archive belongs to another queue',
      );
    }
    return { content: restored, result: { restored: entries.length } };
  });
}

/** JSONL verdicts, unparseable lines skipped: a line that is not a verdict covers nothing here. */
function readLedger(file: string): VerdictLine[] {
  const out: VerdictLine[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    try {
      const v: unknown = JSON.parse(line);
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) out.push(v as VerdictLine);
    } catch { /* a torn line covers no row; that is the ledger's problem, not compaction's */ }
  }
  return out;
}

/** The whole run, returning the exit code so a test can call it without forking a process. */
export function runQueueCompact(argv: readonly string[]): number {
  const queueArg = flagArg(argv, '--queue');
  const journalArg = flagArg(argv, '--journal');
  const undoArg = flagArg(argv, '--undo');
  const write = argv.includes('--write');

  // No default paths, on purpose: a compaction that picked a queue on its own could pick the
  // wrong one, and the wrong one is a production queue.
  if (!queueArg || !journalArg) {
    console.error('usage: queue-compact --queue=<queue.jsonl> --journal=<ledger.jsonl> [--write | --undo=<archive.jsonl>]');
    return 2;
  }
  if (write && undoArg) {
    console.error('queue-compact: --write and --undo are two different runs; give one or the other');
    return 2;
  }
  const queuePath = path.resolve(queueArg);
  const journalPath = path.resolve(journalArg);
  if (!existsSync(queuePath) || !existsSync(journalPath)) {
    console.error('queue-compact: both the queue and the ledger must exist to run; nothing was read or written');
    return 2;
  }

  if (undoArg) {
    const archivePath = path.resolve(undoArg);
    if (!existsSync(archivePath)) {
      console.error(`queue-compact: the archive ${archivePath} does not exist`);
      return 2;
    }
    try {
      const r = undoCompact(queuePath, archivePath);
      console.log(`queue-compact: ${r.restored} row(s) are back in ${queuePath}; the queue is what it was before --write`);
      return 0;
    } catch (e) {
      if (e instanceof QueueCompactRefusal) {
        console.error(`queue-compact: undo refused — ${e.message}`);
        return 2;
      }
      throw e;
    }
  }

  const verdicts = readLedger(journalPath);

  if (write) {
    const r = compactQueue(queuePath, verdicts);
    if (r.moved === 0) {
      console.log('queue-compact: no row is covered by a reject without also being covered by an accept or a defer; the queue is unchanged');
      return 0;
    }
    console.log(`queue-compact: ${r.moved} row(s) moved out of ${queuePath}`);
    console.log(`archive: ${r.archive}`);
    return 0;
  }

  const plan = planCompaction(readFileSync(queuePath, 'utf8').split('\n'), verdicts);
  console.log(`queue-compact: ${plan.total} row(s) in the queue`);
  console.log(`  a reject verdict covers ${plan.rejectCovered} row(s)`);
  if (plan.held > 0) console.log(`  ${plan.held} of those are also covered by an accept or a defer and would never move`);
  console.log(`  --write would move ${plan.moving} row(s) into a dated archive beside the queue`);
  return 0;
}

function flagArg(argv: readonly string[], flag: string): string | undefined {
  const arg = argv.find((x) => x.startsWith(`${flag}=`));
  return arg ? arg.slice(flag.length + 1) : undefined;
}

function main(): void {
  process.exit(runQueueCompact(process.argv.slice(2)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();

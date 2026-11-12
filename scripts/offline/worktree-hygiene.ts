/**
 * Worktree hygiene report (script tier, read-only).
 *
 * Grounding fact (kb:offline-trust-contract, evidence 2026-11-10): a worktree
 * was removed as merged and clean while the queue worker still ran from it,
 * and each worktree's own dependency folder (about 2.3 GB apiece) pushed the
 * disk to 100 percent, failing one job. This report lists every worktree of
 * the current repository with a verdict — in-use / keep / review / removable —
 * and the total removable bytes, so a person can decide removals on printed
 * evidence.
 *
 * READ-ONLY BY DESIGN. It collects inputs with `git worktree list --porcelain`,
 * `git status --porcelain`, `du -sb`, and each process's cwd link under /proc
 * where readable. It never removes anything, and it has no flag that does.
 *
 * Usage: npx tsx scripts/offline/worktree-hygiene.ts
 * Exit codes: 0 = report printed (removables are a proposal, not a failure);
 *             2 = inputs could not be gathered.
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import {
  classifyWorktrees,
  type DependencyFolder,
  type ProcessInput,
  type WorktreeInput,
} from './lib/worktree-hygiene.js';

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

interface ParsedWorktree {
  path: string;
  branch: string | null;
}

/** Parse `git worktree list --porcelain`. The first block (no `worktree` line) is the main checkout. */
function listWorktrees(repoRoot: string): ParsedWorktree[] {
  const out = git(['-C', repoRoot, 'worktree', 'list', '--porcelain']);
  const blocks: string[][] = [[]];
  for (const line of out.split('\n')) {
    if (line === '') continue;
    if (line.startsWith('worktree ')) blocks.push([line]);
    else blocks[blocks.length - 1].push(line);
  }
  return blocks.map((block) => {
    let workPath = repoRoot;
    let branch: string | null = null;
    for (const line of block) {
      if (line.startsWith('worktree ')) workPath = line.slice('worktree '.length).trim();
      else if (line.startsWith('branch ')) branch = line.slice('branch '.length).replace(/^refs\/heads\//, '');
    }
    return { path: workPath, branch };
  });
}

/** A branch is merged when it is an ancestor of the current HEAD. Detached or missing branches are not. */
function isMerged(repoRoot: string, branch: string | null): boolean {
  if (!branch) return false;
  try {
    git(['-C', repoRoot, 'merge-base', '--is-ancestor', branch, 'HEAD']);
    return true;
  } catch {
    return false;
  }
}

/** Uncommitted change count via `git status --porcelain`, one line per change. */
function countDirty(workPath: string): number {
  try {
    const out = git(['-C', workPath, 'status', '--porcelain']);
    return out.split('\n').filter((l) => l.trim() !== '').length;
  } catch {
    return -1; // unreadable status: treat as not clean so the verdict stays 'keep'
  }
}

function sizeInBytes(workPath: string): number {
  try {
    const out = execFileSync('du', ['-sb', workPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return Number(out.trim().split(/\s+/)[0]) || 0;
  } catch {
    return 0;
  }
}

function dependencyFolder(workPath: string): DependencyFolder {
  try {
    const st = lstatSync(path.join(workPath, 'node_modules'));
    if (st.isSymbolicLink()) return 'symlink';
    if (st.isDirectory()) return 'dir';
    return 'none';
  } catch {
    return 'none';
  }
}

/** Every readable process: cwd via /proc/<pid>/cwd, command via /proc/<pid>/cmdline. Unreadable ones are skipped. */
function listProcesses(): ProcessInput[] {
  const procs: ProcessInput[] = [];
  let pids: string[];
  try {
    pids = readdirSync('/proc').filter((name) => /^\d+$/.test(name));
  } catch {
    return procs;
  }
  for (const pid of pids) {
    let cwd = '';
    let command = '';
    try {
      cwd = readlinkSync(`/proc/${pid}/cwd`);
    } catch {
      continue; // gone or unreadable
    }
    try {
      command = readFileSync(`/proc/${pid}/cmdline`)
        .toString('utf8')
        .split('\0')
        .filter((part) => part !== '')
        .join(' ');
    } catch {
      // keep the process with its cwd; an empty command still matches on cwd
    }
    procs.push({ pid: Number(pid), cwd, command });
  }
  return procs;
}

function humanBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function main(): number {
  let repoRoot: string;
  let worktrees: ParsedWorktree[];
  try {
    repoRoot = path.resolve(git(['rev-parse', '--show-toplevel']).trim());
    worktrees = listWorktrees(repoRoot);
  } catch {
    console.error('worktree-hygiene: could not gather git inputs (not in a repository?)');
    return 2;
  }

  const inputs: WorktreeInput[] = worktrees.map((w) => ({
    path: w.path,
    branch: w.branch,
    merged: isMerged(repoRoot, w.branch),
    dirtyCount: countDirty(w.path),
    sizeBytes: sizeInBytes(w.path),
    nodeModules: dependencyFolder(w.path),
  }));
  const procs = listProcesses();
  const rows = classifyWorktrees(inputs, procs);

  const cols = { verdict: 9, branch: 28, dirty: 6, deps: 8, size: 10, path: 0 };
  for (const r of rows) {
    cols.branch = Math.max(cols.branch, r.branch?.length ?? 4);
    cols.path = Math.max(cols.path, r.path.length);
  }
  const fmt = (label: string, text: string, width: number) => label.padEnd(width);
  const header = [fmt('VERDICT', 'verdict', cols.verdict), fmt('BRANCH', 'branch', cols.branch), fmt('DIRTY', 'dirty', cols.dirty), fmt('DEPS', 'deps', cols.deps), fmt('SIZE', 'size', cols.size), 'PATH'];
  console.log(header.join('  '));
  const order: Record<string, number> = { 'in-use': 0, keep: 1, review: 2, removable: 3 };
  const sorted = [...rows].sort((a, b) => (order[a.verdict] - order[b.verdict]) || a.path.localeCompare(b.path));
  for (const r of sorted) {
    console.log(
      [
        fmt(r.verdict, r.verdict, cols.verdict),
        fmt(r.branch ?? '(detached)', r.branch ?? '(detached)', cols.branch),
        fmt(String(r.dirtyCount), String(r.dirtyCount), cols.dirty),
        fmt(r.nodeModules, r.nodeModules, cols.deps),
        fmt(humanBytes(r.sizeBytes), humanBytes(r.sizeBytes), cols.size),
        r.path,
      ].join('  '),
    );
  }

  const removable = rows.filter((r) => r.verdict === 'removable');
  const removableBytes = removable.reduce((sum, r) => sum + r.sizeBytes, 0);
  console.log('');
  console.log(
    `removable: ${removable.length} of ${rows.length} worktrees, ${removableBytes} bytes (${humanBytes(removableBytes)})`,
  );
  if (removable.length > 0) {
    console.log('removal is a human decision made on this report; this script removes nothing.');
  }
  return 0;
}

process.exit(main());

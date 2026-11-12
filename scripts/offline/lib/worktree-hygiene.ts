/**
 * Pure classification for the worktree hygiene report.
 *
 * Grounding fact (kb:offline-trust-contract, evidence 2026-11-10): a worktree was
 * removed as merged and clean while the queue worker still ran from it, and
 * scheduled jobs failed for about two hours until it was restarted from the main
 * checkout. The same afternoon, each worktree's own dependency folder (about
 * 2.3 GB apiece) pushed the disk to 100 percent and one job failed on it.
 *
 * Verdict rules, in priority order (the first fact that holds wins):
 * 1. 'in-use'    — a process runs from the worktree: its cwd is inside the
 *                  worktree path, or its command line names that path.
 * 2. 'keep'      — the branch is not merged, or the worktree has uncommitted changes.
 * 3. 'review'    — the dependency folder is a symlink, so removal needs a human
 *                  check first (a symlink may point at a shared store).
 * 4. 'removable' — merged, clean, idle, and its dependency folder is a plain folder.
 *
 * This module classifies; it deletes nothing. Removal stays a human call made on
 * the printed report.
 */
export type DependencyFolder = 'dir' | 'symlink' | 'none';

export interface WorktreeInput {
  path: string;
  /** null = detached head (no branch to judge as merged) */
  branch: string | null;
  merged: boolean;
  dirtyCount: number;
  sizeBytes: number;
  nodeModules: DependencyFolder;
}

export interface ProcessInput {
  pid: number;
  cwd: string;
  command: string;
}

export type WorktreeVerdict = 'in-use' | 'keep' | 'review' | 'removable';

export interface ClassifiedWorktree extends WorktreeInput {
  verdict: WorktreeVerdict;
}

/** True when any process has its working directory inside the worktree, or names the worktree path in its command line. */
export function processRunsFrom(processes: ProcessInput[], worktreePath: string): boolean {
  const root = worktreePath.replace(/\/+$/, '');
  return processes.some(
    (p) =>
      (root !== '' && (p.cwd === root || p.cwd.startsWith(root + '/'))) ||
      (worktreePath !== '' && p.command.includes(worktreePath)),
  );
}

export function classifyWorktree(input: WorktreeInput, processes: ProcessInput[]): WorktreeVerdict {
  if (processRunsFrom(processes, input.path)) return 'in-use';
  if (!input.merged || input.dirtyCount > 0) return 'keep';
  if (input.nodeModules === 'symlink') return 'review';
  return 'removable';
}

export function classifyWorktrees(
  worktrees: WorktreeInput[],
  processes: ProcessInput[],
): ClassifiedWorktree[] {
  return worktrees.map((w) => ({ ...w, verdict: classifyWorktree(w, processes) }));
}

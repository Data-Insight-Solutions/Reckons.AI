import { describe, expect, it } from 'vitest';
import {
  classifyWorktree,
  classifyWorktrees,
  type ProcessInput,
  type WorktreeInput,
} from '../lib/worktree-hygiene.js';

/** A merged, clean, idle worktree with a plain dependency folder: the baseline every test bends one fact of. */
function worktree(overrides: Partial<WorktreeInput> = {}): WorktreeInput {
  return {
    path: '/repo/worktrees/agent-job',
    branch: 'agent/local-job',
    merged: true,
    dirtyCount: 0,
    sizeBytes: 2_300_000_000,
    nodeModules: 'dir',
    ...overrides,
  };
}

const processInside: ProcessInput = {
  pid: 1001,
  cwd: '/repo/worktrees/agent-job/src',
  command: 'tsx scripts/agent/worker.ts',
};

describe('worktree hygiene verdicts', () => {
  it('a merged, clean worktree with a process running from it is in-use, not removable', () => {
    const verdict = classifyWorktree(worktree(), [processInside]);
    expect(verdict).toBe('in-use');
    expect(verdict).not.toBe('removable');
  });

  it('a worktree whose branch is not merged is keep', () => {
    const verdict = classifyWorktree(worktree({ merged: false, branch: null }), []);
    expect(verdict).toBe('keep');
  });

  it('a worktree whose dependency folder is a symlink is review', () => {
    const verdict = classifyWorktree(worktree({ nodeModules: 'symlink' }), []);
    expect(verdict).toBe('review');
  });

  it('a merged, clean, idle worktree is removable', () => {
    const verdict = classifyWorktree(worktree(), []);
    expect(verdict).toBe('removable');
  });

  it('uncommitted changes are keep, even when the branch is merged', () => {
    const verdict = classifyWorktree(worktree({ dirtyCount: 3 }), []);
    expect(verdict).toBe('keep');
  });

  it('a process naming the worktree path in its command line counts as in-use', () => {
    const watcher: ProcessInput = {
      pid: 2002,
      cwd: '/repo',
      command: 'agent:watch --root /repo/worktrees/agent-job',
    };
    const verdict = classifyWorktree(worktree(), [watcher]);
    expect(verdict).toBe('in-use');
  });

  it('in-use wins over keep, so a running dirty worktree is reported as in-use', () => {
    const verdict = classifyWorktree(worktree({ merged: false, dirtyCount: 9 }), [processInside]);
    expect(verdict).toBe('in-use');
  });

  it('a process outside the worktree does not hold it', () => {
    const bystander: ProcessInput = { pid: 3003, cwd: '/repo', command: 'vitest run' };
    const verdict = classifyWorktree(worktree(), [bystander]);
    expect(verdict).toBe('removable');
  });

  it('classifyWorktrees labels every worktree and keeps the inputs', () => {
    const rows = classifyWorktrees(
      [worktree(), worktree({ path: '/repo/worktrees/agent-other', nodeModules: 'symlink' })],
      [processInside],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ verdict: 'in-use', path: '/repo/worktrees/agent-job', sizeBytes: 2_300_000_000 });
    expect(rows[1]).toMatchObject({ verdict: 'review', path: '/repo/worktrees/agent-other' });
  });

  it('a sibling path is not inside the worktree: /repo/worktrees/agent-job-x holds no process of /repo/worktrees/agent-job', () => {
    const sibling: ProcessInput = { pid: 4004, cwd: '/repo/worktrees/agent-job-x', command: 'worker' };
    const verdict = classifyWorktree(worktree(), [sibling]);
    expect(verdict).toBe('removable');
  });
});

#!/usr/bin/env npx tsx
/**
 * F80.9 part 2 — deputy-build: one safe job that turns a brief into a deputy branch.
 *
 * Matt, 2026-12-08 (kb:ask-anywhere-build-here): a feature he names on his phone or laptop is
 * developed and tested FIRST by the local deputy (qwen4 via scripts/agent/local-claude.sh) on this
 * desktop. Claude (the council) writes the brief, enqueues this job through the reckons MCP
 * (kb_job_enqueue), and later reviews the branch.
 *
 * THE SECURITY SHAPE (why the parsing lives in lib/deputy-build-plan.ts):
 *   - the brief arrives from a cloud model and is PROMPT TEXT ONLY — it never becomes a command;
 *   - done-tests are an allowlist (check | graph-lint | vitest:<repo-relative *.test.ts>), and
 *     every command executed here comes from doneTestArgv as an argv array spawned WITHOUT a shell;
 *   - this runner creates its own worktree from origin/dev, runs the deputy inside it, runs the
 *     done-tests there, pushes ONLY agent/<slug> and ONLY when every done-test passed, and queues a
 *     review note for the council. It never pushes dev, staging or main, and never opens a PR.
 *
 * USAGE:
 *   npx tsx scripts/agent/deputy-build.ts --slug=<kebab> --brief=<text> [--entity=<kb id>] [--done=<id>]...
 *
 * Env: RECKONS_DEPUTY_BUILD_TIMEOUT_MIN — minutes before the deputy run is killed (default 120; a
 *   non-positive or non-numeric value falls back to the default). The deputy is spawned NOT detached:
 *   it stays in THIS runner's process group, so the queue worker's group kill (stopTree,
 *   process.kill(-pid)) reaches it — the RAM guard cannot be escaped. On timeout the deputy's process
 *   TREE is killed pid-by-pid (SIGTERM to the child and every descendant from a `ps` table, then
 *   SIGKILL after 5 s), and THIS runner survives to run the done-tests and queue the note. A timed-out
 *   run counts as not passed: done-tests still run and are reported, nothing is pushed.
 *
 * Exit: 0 when passed (deputy ran, every done-test passed, branch has commits beyond origin/dev and
 * was pushed), 1 when not, 2 on invalid arguments.
 *
 * WEAKNESS, said here: the runner trusts the deputy's commits to be on the branch it created (it
 * counts origin/dev..agent/<slug>); a deputy that commits to the WRONG branch in this repository
 * would not be caught by the count. The local-claude.sh deny rules (git push refused for the deputy,
 * checkout of dev/main refused) are the boundary, and they are enforced in that script's environment,
 * not here. The review note is queued for a human/council review regardless — nothing here merges.
 */
import { execFileSync, spawn, spawnSync } from 'child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PS_TREE_ARGV, descendantPids, doneTestArgv, parseDeputyBuildArgs, parseTimeoutMin, reviewNote, deputyPrompt, type DeputyBuildArgs } from './lib/deputy-build-plan.js';

const fail = (msg: string, code: number): never => {
  console.error(`deputy-build: ${msg}`);
  process.exit(code);
};

// (a) parse args — the pure module throws with a clear message; exit 2.
// fail() is typed never, but TS does not trust call expressions for flow narrowing here —
// the definite-assignment assertion says what is true at runtime: after the try/catch, args is set.
let args!: DeputyBuildArgs;
try {
  args = parseDeputyBuildArgs(process.argv.slice(2));
} catch (e) {
  fail(e instanceof Error ? e.message : String(e), 2);
}
const { slug, brief, entity, doneTests } = args;
const branch = `agent/${slug}`;

function git(argv: string[], cwd?: string): string {
  return execFileSync('git', argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// (b) Where is the MAIN checkout? The first worktree git lists is the main one, wherever we run from.
const mainRoot = git(['worktree', 'list', '--porcelain'])
  .split('\n')
  .filter((l) => l.startsWith('worktree '))[0]
  ?.slice('worktree '.length);
if (!mainRoot || !existsSync(mainRoot)) fail('cannot find the main checkout (git worktree list is empty)', 1);
const repoParent = path.dirname(mainRoot);
const newWorktree = path.join(repoParent, `tripleNotes-${slug}`);

// (c) fetch origin/dev, then create the worktree + branch. Never reuse or overwrite: an existing
// worktree folder or branch of that name is refused, so a previous run's work is never clobbered.
try {
  git(['fetch', 'origin', 'dev'], mainRoot);
} catch (e) {
  fail(`git fetch origin dev failed: ${e instanceof Error ? e.message : String(e)}`, 1);
}
if (existsSync(newWorktree)) fail(`worktree ${newWorktree} already exists — refusing to reuse or overwrite it; remove it deliberately first`, 1);
try {
  git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], mainRoot);
  fail(`branch ${branch} already exists — refusing to reuse it`, 1);
} catch {
  /* branch does not exist: good */
}
try {
  git(['worktree', 'add', newWorktree, '-b', branch, 'origin/dev'], mainRoot);
} catch (e) {
  fail(`git worktree add failed: ${e instanceof Error ? e.message : String(e)}`, 1);
}

// (c.5) the brief, private: $XDG_STATE_HOME/reckons/briefs/<slug>-<date>.md, mode 0600. Written
// AFTER the worktree/branch refusal checks and the worktree itself: a refused request (a second one
// with the same slug the same day) must never overwrite the first request's brief file. It is still
// written BEFORE the deputy runs, so the record of what was asked survives even if the build fails.
const stateHome = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
const briefDir = path.join(stateHome, 'reckons', 'briefs');
mkdirSync(briefDir, { recursive: true, mode: 0o700 });
const briefFile = path.join(briefDir, `${slug}-${new Date().toISOString().slice(0, 10)}.md`);
writeFileSync(briefFile, brief, { mode: 0o600 });

// (d) node_modules: share the main checkout's ONLY when the lockfile is byte-identical (memory:
// worktree-node-modules, Matt 2026-10-28). Otherwise a real install is needed — the runner does NOT
// run npm ci itself; that is a deliberate, visible act.
const sameLock = (a: string, b: string): boolean => {
  try {
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
};
if (!sameLock(path.join(mainRoot, 'package-lock.json'), path.join(newWorktree, 'package-lock.json'))) {
  fail(`package-lock.json differs between the main checkout and origin/dev — a real npm install is needed in ${newWorktree}; the runner refuses to run it`, 1);
}
if (!existsSync(path.join(mainRoot, 'node_modules'))) fail(`the main checkout has no node_modules — run npm install there first`, 1);
symlinkSync(path.join(mainRoot, 'node_modules'), path.join(newWorktree, 'node_modules'), 'dir');
if (existsSync(path.join(mainRoot, 'mcp-server', 'node_modules'))) {
  symlinkSync(path.join(mainRoot, 'mcp-server', 'node_modules'), path.join(newWorktree, 'mcp-server', 'node_modules'), 'dir');
}

// (e) run the deputy, TIME-LIMITED. cwd = the new worktree; the RELATIVE script path resolves to the
// worktree's own copy of local-claude.sh, so its ROOT (and the deputy's scope) IS the worktree. Argv
// array, no shell. RECKONS_DEPUTY_BUILD_RUNNER replaces the runner executable for tests; the prompt is
// its last argument either way.
//
// The deputy is spawned NOT detached: it stays in THIS runner's process group. That is deliberate
// (council round 2, 2026-12-08): the queue worker stops a timed-out or RAM-guarded job with stopTree,
// i.e. process.kill(-pid) on the job's GROUP. A detached deputy (own group, pgid = child pid) would
// escape that group kill — deputy-build.ts would die while local-claude.sh, claude and the model
// requests kept running, orphaned: exactly the system-RAM spill kb:queue-ram-guard exists to stop.
// In the group, every process the worker can see, the group kill also reaches the deputy.
//
// The trade-off is the timeout path: RECKONS_DEPUTY_BUILD_TIMEOUT_MIN minutes (default 120) before
// the deputy's PROCESS TREE is killed pid-by-pid — a fresh `ps -eo pid=,ppid=` table, every descendant
// of the child SIGTERMed, SIGKILL 5 s later for anything still alive (descendantPids in
// lib/deputy-build-plan.ts is the pure parser). deputy-build.ts itself survives the timeout: it still
// runs the done-tests and queues the review note. A timed-out run counts as NOT passed; nothing is
// pushed.
const prompt = deputyPrompt({ worktree: newWorktree, branch, brief, ...(entity !== undefined ? { entity } : {}) });
const runnerOverride = process.env.RECKONS_DEPUTY_BUILD_RUNNER;
const timeoutMin = parseTimeoutMin(process.env.RECKONS_DEPUTY_BUILD_TIMEOUT_MIN);

// The deputy's tree by pid, from a live process table. `ps` runs with an argv array, no shell; if it
// cannot run (or the pid is already gone) the table is empty and only the pid itself is signalled.
function killDeputyTree(rootPid: number, signal: NodeJS.Signals): void {
  let psOut = '';
  try {
    const r = spawnSync('ps', [...PS_TREE_ARGV], { encoding: 'utf8' });
    psOut = r.status === 0 ? r.stdout ?? '' : '';
    // Never silent: an unreadable table means only the root is signalled and its children may live on.
    if (r.status !== 0) console.error(`deputy-build: ps ${PS_TREE_ARGV.join(' ')} exited ${r.status}; signalling the deputy's top process only`);
  } catch { /* ps unavailable: fall back to signalling the pid alone */ }
  let tree: number[] = [];
  try {
    tree = descendantPids(rootPid, psOut);
  } catch { /* malformed table: fall back to the pid alone */ }
  for (const pid of [rootPid, ...tree]) {
    try { process.kill(pid, signal); } catch { /* already gone */ }
  }
}

const deputy = await new Promise<{ status: number | null; timedOut: boolean; error?: string }>((resolve) => {
  let child;
  try {
    child = spawn(runnerOverride ?? 'bash', runnerOverride ? ['-p', prompt] : ['scripts/agent/local-claude.sh', '-p', prompt], {
      cwd: newWorktree,
      stdio: 'inherit',
      // NOT detached on purpose: the deputy shares this runner's process group, so the queue worker's
      // group kill (stopTree → process.kill(-pid), the RAM guard) reaches it. See the comment above.
    });
  } catch (e) {
    resolve({ status: null, timedOut: false, error: e instanceof Error ? e.message : String(e) });
    return;
  }
  let timedOut = false;
  let settled = false;
  const timer = setTimeout(() => {
    timedOut = true;
    killDeputyTree(child.pid!, 'SIGTERM');
    const killTimer = setTimeout(() => {
      killDeputyTree(child.pid!, 'SIGKILL');
    }, 5000);
    killTimer.unref();
  }, timeoutMin * 60_000);
  timer.unref();
  child.on('error', (err) => {
    clearTimeout(timer);
    if (settled) return;
    settled = true;
    resolve({ status: null, timedOut: false, error: err.message });
  });
  child.on('exit', (code) => {
    clearTimeout(timer);
    if (settled) return;
    settled = true;
    // A killed tree counts as a timeout even if the child exited 0 first.
    resolve({ status: timedOut ? null : code, timedOut });
  });
});
const deputyOk = !deputy.error && !deputy.timedOut && deputy.status === 0;
if (deputy.error) fail(`the deputy runner failed to start: ${deputy.error}`, 1);
if (deputy.timedOut) console.error(`deputy-build: the deputy timed out after ${timeoutMin} min — its process tree was killed; it counts as not passed`);

// (f) done-tests, each as an argv array from doneTestArgv, in the new worktree, no shell.
const results: { name: string; ok: boolean; tail: string }[] = [];
for (const t of doneTests) {
  const argv = doneTestArgv(t);
  const name = t.kind === 'vitest' ? `vitest:${t.path}` : t.kind;
  const r = spawnSync(argv[0]!, argv.slice(1), { cwd: newWorktree, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const tail = out.split('\n').slice(-30).join('\n');
  const ok = r.status === 0 && !r.error;
  results.push({ name, ok, tail });
  console.log(`deputy-build: done-test ${name}: ${ok ? 'PASSED' : `FAILED (exit ${r.status ?? 'n/a'})`}`);
}

// (g) push ONLY when every done-test passed AND the branch has at least one commit beyond origin/dev.
const testsPassed = results.every((r) => r.ok);
const commitsAhead = Number(git(['rev-list', '--count', `origin/dev..${branch}`], newWorktree) || '0');
let pushed = false;
const passed = deputyOk && testsPassed && commitsAhead > 0;
if (passed) {
  try {
    git(['push', '-u', 'origin', branch], newWorktree);
    pushed = true;
  } catch (e) {
    console.error(`deputy-build: git push failed: ${e instanceof Error ? e.message : String(e)} — the branch stays local`);
  }
}

// (h) the review note for the council: one JSON line in the MAIN checkout's pending queue.
const note = reviewNote({
  slug,
  ...(entity !== undefined ? { entity } : {}),
  branch,
  passed,
  results,
  ...(deputy.timedOut ? { timedOutMin: timeoutMin } : {}),
});
const pendingFile = path.join(mainRoot, 'reckons-workspace', 'knowledge.pending.jsonl');
mkdirSync(path.dirname(pendingFile), { recursive: true });
appendFileSync(pendingFile, JSON.stringify(note) + '\n');

// (i) one summary line.
console.log(
  `deputy-build: ${slug} — branch ${branch}: deputy ${deputy.timedOut ? `timed out after ${timeoutMin} min` : deputyOk ? 'exited 0' : `exited ${deputy.status ?? 'n/a'}`}, ` +
    `done-tests ${results.filter((r) => r.ok).length}/${results.length} passed, ${commitsAhead} commit(s) beyond origin/dev, ` +
    `${pushed ? 'pushed' : 'NOT pushed'}, note queued → ${pendingFile}. ${passed ? 'PASSED' : 'FAILED'}`,
);
process.exit(passed ? 0 : 1);
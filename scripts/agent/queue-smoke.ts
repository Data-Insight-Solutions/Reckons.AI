/**
 * F318.1 SMOKE — the local job queue, end to end, on whatever system runs it (CI runs it on Linux,
 * macOS and Windows). It touches nothing of the person's own: the queue state and the job-run record
 * go to a temporary folder (XDG_STATE_HOME, JOB_RUNS_TTL), which is deleted at the end.
 *
 *   1. QUEUE + WORKER  queue two jobs with queue.ts (a plain node job, and `npx tsx --version`, which
 *                      needs the Windows shim resolution), run queue-worker.ts until the queue is empty,
 *                      and require both to be recorded as passed in the done log.
 *   2. STOP A TREE     start a parent that starts a child, stop the parent's tree the way the worker
 *                      does (stopTree), and require that neither process is left.
 *   3. COMMANDS        run a job-style command with a NAME=value prefix through execCommandSync
 *                      (bash on Linux and macOS, parsed on Windows).
 *   4. MEMORY          the RAM guard can read this system's memory (F318.2).
 *
 * Exit 0 when every step passes, 1 otherwise. Usage: npx tsx scripts/agent/queue-smoke.ts
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execCommandSync, resolveCommand, stopTree, treeSpawnOptions } from './lib/platform-process.js';
import { readMemInfo } from './session-ram.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const tmp = mkdtempSync(path.join(tmpdir(), 'reckons-queue-smoke-'));
process.env.XDG_STATE_HOME = tmp;
process.env.JOB_RUNS_TTL = path.join(tmp, 'job-runs.ttl');
const env = { ...process.env };
const ts = (script: string, args: string[], timeout = 60_000) =>
  spawnSync(process.execPath, [...process.execArgv, path.join(here, script), ...args], { cwd: root, env, encoding: 'utf8', timeout, windowsHide: true });

const results: { step: string; ok: boolean; detail: string }[] = [];
const record = (step: string, ok: boolean, detail: string) => { results.push({ step, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${step} — ${detail}`); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

async function queueAndWorker(): Promise<void> {
  const marker = path.join(tmp, 'node-job-ran.txt');
  const add = (name: string, argv: string[]) => ts('queue.ts', ['add', `--name=${name}`, `--cwd=${root}`, '--cpu', '--no-ollama', '--', ...argv]);
  const a = add('smoke-node', ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`]);
  const b = add('smoke-npx', ['npx', 'tsx', '--version']);
  if (a.status !== 0 || b.status !== 0) { record('queue + worker', false, `queue.ts add failed: ${(a.stderr || b.stderr).trim().slice(0, 300)}`); return; }
  const w = ts('queue-worker.ts', ['--no-recurring', '--poll-seconds=1'], 180_000);
  const doneFile = path.join(tmp, 'reckons', 'jobs', 'queue.done.jsonl');
  const done = existsSync(doneFile) ? readFileSync(doneFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as { name: string; outcome: string; exitCode?: number }) : [];
  const outcome = (n: string) => done.find((d) => d.name === n);
  const ok = outcome('smoke-node')?.outcome === 'passed' && outcome('smoke-npx')?.outcome === 'passed' && existsSync(marker);
  record('queue + worker', ok, ok ? 'both jobs ran through the worker and were recorded as passed'
    : `worker exit ${w.status}; done: ${JSON.stringify(done.map((d) => [d.name, d.outcome, d.exitCode]))}; worker output: ${(w.stdout + w.stderr).trim().slice(-600)}`);
}

async function stopATree(): Promise<void> {
  const pids = path.join(tmp, 'tree-pids.txt');
  const parentCode = `const { spawn } = require('child_process'); const fs = require('fs');
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
    fs.writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid); setInterval(() => {}, 1000);`;
  const { file, args } = resolveCommand(['node', '-e', parentCode]);
  const parent = spawn(file, args, { stdio: 'ignore', ...treeSpawnOptions() });
  const exited = new Promise<void>((r) => parent.on('exit', () => r()));
  for (let i = 0; i < 100 && !existsSync(pids); i++) await sleep(100);
  if (!existsSync(pids)) { stopTree(parent.pid!, true); record('stop a tree', false, 'the test parent never started its child'); return; }
  const [p, c] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
  stopTree(p, false);
  const gentle = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
  if (!gentle) { stopTree(p, true); await Promise.race([exited, sleep(5000)]); }
  for (let i = 0; i < 50 && alive(c); i++) await sleep(100);
  const left = [p, c].filter(alive);
  record('stop a tree', left.length === 0, left.length === 0 ? `parent ${p} and child ${c} both gone (${gentle ? 'gentle' : 'forced'} stop)` : `still running: ${left.join(', ')}`);
}

function commands(): void {
  try {
    const out = String(execCommandSync('SMOKE_FLAG=1 npx tsx --version', { cwd: root, encoding: 'utf8', stdio: 'pipe', timeout: 60_000 }));
    record('commands', /tsx/i.test(out), `NAME=value prefix ran: ${out.trim().split('\n')[0]}`);
  } catch (e) { record('commands', false, (e as Error).message.slice(0, 300)); }
}

function memory(): void {
  const m = readMemInfo();
  record('memory', !!m && m.availMiB > 0 && m.totalMiB > 0, m ? `${Math.round(m.availMiB)} of ${Math.round(m.totalMiB)} MiB available` : `unreadable on ${process.platform}`);
}

async function main(): Promise<void> {
  console.log(`queue-smoke on ${process.platform} ${process.arch}, node ${process.version}`);
  try {
    await queueAndWorker();
    await stopATree();
    commands();
    memory();
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `queue-smoke: ${failed.length} of ${results.length} FAILED on ${process.platform}` : `queue-smoke: all ${results.length} passed on ${process.platform}`);
  process.exit(failed.length ? 1 : 0);
}

void main();

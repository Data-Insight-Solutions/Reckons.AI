import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PORTABLE_LOCK_STALE_MS, PORTABLE_LOCK_SUFFIX, acquirePortableLock, isLockContention, usePortableLock, withFileLock } from '../state-file.js';

// F318.1 — macOS and Windows have no flock command; the queue's lock there is an exclusively created
// directory. These run on every CI system (queue-platforms), so on macOS and Windows they test the
// lock the queue actually uses.

const fresh = () => mkdtempSync(path.join(tmpdir(), 'reckons-lock-'));

describe('the portable lock', () => {
  it('is used off Linux, and on Linux only when forced', () => {
    expect(usePortableLock('linux', {})).toBe(false);
    expect(usePortableLock('linux', { RECKONS_PORTABLE_LOCK: '1' })).toBe(true);
    expect(usePortableLock('darwin', {})).toBe(true);
    expect(usePortableLock('win32', {})).toBe(true);
  });
  it('admits one holder; a second waits and times out; release lets the next in', () => {
    const lock = path.join(fresh(), 'queue.lock');
    const release = acquirePortableLock(lock, 1);
    expect(existsSync(lock + PORTABLE_LOCK_SUFFIX)).toBe(true);
    expect(() => acquirePortableLock(lock, 0.2)).toThrow(/could not acquire/);
    release();
    expect(existsSync(lock + PORTABLE_LOCK_SUFFIX)).toBe(false);
    acquirePortableLock(lock, 1)();
  });
  it('takes over a lock its crashed holder left behind, once it is older than the stale limit', () => {
    const lock = path.join(fresh(), 'queue.lock');
    mkdirSync(lock + PORTABLE_LOCK_SUFFIX);
    const old = (Date.now() - PORTABLE_LOCK_STALE_MS - 5000) / 1000;
    utimesSync(lock + PORTABLE_LOCK_SUFFIX, old, old);
    const release = acquirePortableLock(lock, 1);
    release();
  });
  it('treats Windows mkdir EPERM, EACCES and EBUSY as a lock being released, and only on Windows', () => {
    // CI run 48508311550 (2026-12-10): a writer died with EPERM from mkdir of the .excl directory on
    // windows-latest while another writer was releasing it. On Linux these codes are real errors.
    expect(isLockContention('EEXIST', 'linux')).toBe(true);
    expect(isLockContention('EEXIST', 'win32')).toBe(true);
    for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
      expect(isLockContention(code, 'win32')).toBe(true);
      expect(isLockContention(code, 'linux')).toBe(false);
      expect(isLockContention(code, 'darwin')).toBe(false);
    }
    expect(isLockContention('ENOENT', 'win32')).toBe(false);
    expect(isLockContention(undefined, 'win32')).toBe(false);
  });

  it('the MCP server copy has the same Windows contention rule', () => {
    const mcp = readFileSync(path.resolve('mcp-server/src/file-lock.ts'), 'utf8');
    expect(mcp).toContain("platform === 'win32' && (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY')");
  });

  it('keeps the same suffix and staleness rule as the MCP server copy, which must interoperate with it', () => {
    const mcp = readFileSync('mcp-server/src/file-lock.ts', 'utf8');
    expect(mcp).toContain(`PORTABLE_LOCK_SUFFIX = '${PORTABLE_LOCK_SUFFIX}'`);
    expect(mcp).toContain(`PORTABLE_LOCK_STALE_MS = ${PORTABLE_LOCK_STALE_MS.toLocaleString('en-US').replace(/,/g, '_')}`);
  });
  it('excludes real processes from each other: four writers, 25 increments each, no lost update', async () => {
    const dir = fresh();
    const counter = path.join(dir, 'counter.txt');
    writeFileSync(counter, '0');
    const child = path.join(dir, 'writer.mts');
    const stateFile = pathToFileURL(path.resolve('scripts/agent/state-file.ts')).href;
    writeFileSync(child, `
      import { readFileSync, writeFileSync } from 'node:fs';
      const { withFileLock } = await import(${JSON.stringify(stateFile)});
      for (let i = 0; i < 25; i++) withFileLock(${JSON.stringify(counter + '.lock')}, () => {
        const n = Number(readFileSync(${JSON.stringify(counter)}, 'utf8'));
        writeFileSync(${JSON.stringify(counter)}, String(n + 1));
      }, 30);
    `);
    const tsx = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
    // CI run 48443530936 (2026-12-10): one writer process exited 1 on windows-latest and the re-run passed.
    // With stdio: 'ignore' nobody knew why, so stderr is now piped, collected per writer, and quoted in the
    // assertion message — the next failure names the writer that died and prints what it said.
    const writers = await Promise.all([0, 1, 2, 3].map(() => new Promise<{ code: number | null; stderr: string }>((resolve) => {
      const p = spawn(process.execPath, [tsx, child], { env: { ...process.env, RECKONS_PORTABLE_LOCK: '1' }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let stderr = '';
      p.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      // 'close', not 'exit': exit can fire before stderr is drained, which would lose the very text this keeps.
      p.on('close', (code) => resolve({ code, stderr }));
    })));
    const codes = writers.map((w) => w.code);
    const failed = writers.map((w, i) => ({ i, w })).filter(({ w }) => w.code !== 0)
      .map(({ i, w }) => `writer ${i} exited ${w.code}; stderr tail: ${w.stderr.slice(-2000)}`);
    expect(codes, failed.length ? `a writer process failed:\n${failed.join('\n')}` : 'writer exit codes').toEqual([0, 0, 0, 0]);
    expect(readFileSync(counter, 'utf8')).toBe('100');
  }, 120_000);
});

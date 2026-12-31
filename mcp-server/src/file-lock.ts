/**
 * F318.1 — the portable half of the queue/pending lock, for macOS and Windows, where there is no
 * `flock` command. The MCP package cannot import the repository's scripts/agent/state-file.ts, so this
 * is the same protocol re-implemented: a directory `<lock>.excl` created exclusively (mkdir is atomic
 * everywhere), taken over when older than PORTABLE_LOCK_STALE_MS by renaming it aside first. Linux keeps
 * flock (lockWith below), exactly as before. Change the suffix or the staleness rule in BOTH files.
 */
import { mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export const PORTABLE_LOCK_SUFFIX = '.excl';
export const PORTABLE_LOCK_STALE_MS = 30_000;

export function usePortableLock(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RECKONS_PORTABLE_LOCK === '1' || platform !== 'linux';
}

const sleepSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** Take the portable lock, waiting up to `timeoutSeconds`. Returns the release. Throws on timeout. */
/**
 * Is this mkdir failure another process holding (or just releasing) the lock, rather than a real
 * error? EEXIST everywhere. On Windows also EPERM, EACCES and EBUSY: mkdir returns them while a
 * directory of that name is still being deleted by the writer that just released it. Measured
 * 2026-12-10 on windows-latest (CI run 48508311550): a writer died with "EPERM: operation not
 * permitted, mkdir '...counter.txt.lock.excl'". On Linux those codes are real errors and still throw.
 */
export function isLockContention(code: string | undefined, platform: NodeJS.Platform = process.platform): boolean {
  if (code === 'EEXIST') return true;
  return platform === 'win32' && (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY');
}

export function acquirePortableLock(lockPath: string, timeoutSeconds: number, now: () => number = Date.now, platform: NodeJS.Platform = process.platform): () => void {
  const dir = `${lockPath}${PORTABLE_LOCK_SUFFIX}`;
  const deadline = now() + timeoutSeconds * 1000;
  for (let wait = 5; ; wait = Math.min(wait * 2, 100)) {
    try {
      mkdirSync(dir);
      return () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* removed as stale */ } };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!isLockContention(code, platform)) throw e;
      if (code !== 'EEXIST') {
        // Windows, mid-release: there is no directory to age yet, so wait and try again.
        if (now() >= deadline) throw new Error(`could not acquire ${lockPath}: mkdir kept failing with ${code} for ${timeoutSeconds}s`);
        sleepSync(wait);
        continue;
      }
    }
    let age: number;
    try { age = now() - statSync(dir).mtimeMs; } catch { continue; }
    if (age > PORTABLE_LOCK_STALE_MS) {
      const aside = `${dir}.stale-${process.pid}-${randomUUID()}`;
      try { renameSync(dir, aside); rmSync(aside, { recursive: true, force: true }); } catch { /* another waiter took it */ }
      continue;
    }
    if (now() >= deadline) throw new Error(`could not acquire ${lockPath}: another process held it for over ${timeoutSeconds}s`);
    sleepSync(wait);
  }
}

/**
 * Lock `lockPath` (whose file is open as `fd`) for one short transaction: kernel flock on Linux, the
 * portable directory lock elsewhere. Returns the release (a no-op for flock, which closing `fd` ends).
 */
export function lockWith(lockPath: string, fd: number, timeoutSeconds = 10): () => void {
  if (usePortableLock()) return acquirePortableLock(lockPath, timeoutSeconds);
  const r = spawnSync('flock', ['-x', '-w', String(timeoutSeconds), '3'], { stdio: ['ignore', 'ignore', 'pipe', fd], encoding: 'utf8' });
  if (r.error) throw new Error(`could not start flock: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`could not acquire ${lockPath}: ${(r.stderr ?? '').trim() || `flock exited ${r.status}`}`);
  return () => {};
}

import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

/**
 * The `.lock` file is a persistent inode used by Linux `flock`; its existence says nothing about
 * whether the lock is held. Cross-runtime readers that cannot participate in flock instead watch
 * this short-lived marker. A process crash may strand it, so the marker carries a finite lease.
 */
export const FILE_LOCK_ACTIVE_SUFFIX = '.active';
export const FILE_LOCK_ACTIVE_LEASE_MS = 60_000;

export function activeFileLockPath(lockPath: string): string {
  return `${lockPath}${FILE_LOCK_ACTIVE_SUFFIX}`;
}

/**
 * F318.1 — macOS and Windows have no `flock` command (it ships with Linux's util-linux), so there the
 * lock is a DIRECTORY created exclusively beside the `.lock` file (`<lock>.excl`): mkdir is atomic on
 * every system, and exactly one creator succeeds. A holder that crashed leaves it behind, so one older
 * than PORTABLE_LOCK_STALE_MS (transactions take milliseconds) is renamed aside and taken over; the
 * rename means only one waiter can take it. Linux keeps flock, so processes already running across an
 * upgrade still exclude each other. mcp-server/src/file-lock.ts implements the same protocol, because
 * that package cannot import this one; the two must agree on the suffix and the staleness rule.
 * RECKONS_PORTABLE_LOCK=1 forces this path on Linux, for tests only: a forced process and an unforced
 * one on the same Linux machine do not exclude each other.
 */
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
    try { age = now() - statSync(dir).mtimeMs; } catch { continue; } // released between mkdir and stat
    if (age > PORTABLE_LOCK_STALE_MS) {
      const aside = `${dir}.stale-${process.pid}-${randomUUID()}`;
      try { renameSync(dir, aside); rmSync(aside, { recursive: true, force: true }); } catch { /* another waiter took it */ }
      continue;
    }
    if (now() >= deadline) throw new Error(`could not acquire ${lockPath}: another process held it for over ${timeoutSeconds}s`);
    sleepSync(wait);
  }
}

/** Hold a kernel flock for one short synchronous state transaction (a portable lock off Linux, above).
 *
 * The flock child locks inherited fd 3. Linux associates the lock with the shared open-file
 * description, so it remains held by the parent until `closeSync(fd)`. Process death releases it
 * automatically. The persistent `.lock` pathname remains for reuse; `.lock.active` exists only
 * while the transaction runs, and its expiry lets browser readers recover after a process crash. */
export function withFileLock<T>(lockPath: string, action: () => T, timeoutSeconds = 10): T {
  mkdirSync(path.dirname(lockPath), { recursive: true });
  const fd = openSync(lockPath, 'a', 0o600);
  const activePath = activeFileLockPath(lockPath);
  let activeMarkerWritten = false;
  let release: (() => void) | undefined;
  try {
    if (usePortableLock()) release = acquirePortableLock(lockPath, timeoutSeconds);
    else {
      const locked = spawnSync('flock', ['-x', '-w', String(timeoutSeconds), '3'], {
        stdio: ['ignore', 'ignore', 'pipe', fd],
        encoding: 'utf8',
      });
      if (locked.error) throw new Error(`could not start flock: ${locked.error.message}`);
      if (locked.status !== 0) {
        throw new Error(`could not acquire ${lockPath}: ${(locked.stderr ?? '').trim() || `flock exited ${locked.status}`}`);
      }
    }

    const acquiredAt = Date.now();
    atomicWriteFile(activePath, JSON.stringify({
      version: 1,
      pid: process.pid,
      acquiredAt,
      expiresAt: acquiredAt + FILE_LOCK_ACTIVE_LEASE_MS,
    }) + '\n');
    activeMarkerWritten = true;
    return action();
  } finally {
    // Remove the browser-visible marker before releasing flock so a following host transaction
    // cannot create its marker and then have this process remove it. Cleanup is best-effort: the
    // finite lease is the crash/error recovery path, and a cleanup error must not make a committed
    // state transaction look failed to its caller.
    if (activeMarkerWritten) {
      try { rmSync(activePath, { force: true }); } catch { /* expires shortly */ }
    }
    release?.();
    closeSync(fd);
  }
}

/** Crash-safe replacement in the destination directory: write + fsync + atomic rename. */
export function atomicWriteFile(file: string, content: string): void {
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${randomUUID()}.tmp`);
  let fd: number | undefined;
  try {
    fd = openSync(temp, 'wx', 0o600);
    writeFileSync(fd, content, 'utf8');
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(temp, file);
    // Best effort directory fsync: the rename is already atomic; this additionally asks Linux to
    // persist the directory entry before a sudden power loss.
    try {
      const dirFd = openSync(dir, 'r');
      try { fsyncSync(dirFd); } finally { closeSync(dirFd); }
    } catch {
      /* Some filesystems do not permit directory fsync. */
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (existsSync(temp)) rmSync(temp, { force: true });
  }
}

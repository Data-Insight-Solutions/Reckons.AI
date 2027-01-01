/**
 * Local Workspace — a user-selected directory on their filesystem.
 *
 * When a workspace is set it serves as:
 *  - Persistent home for all KBs with human-readable TTL and structured binary assets
 *  - Default export location for MCP server (knowledge.ttl — backward compat)
 *  - Profile sync location (settings_profile.json)
 *  - Future: model storage, cross-device sync
 *
 * KB folder layout:
 *
 *   kbs/my-kb/
 *     my-kb.ttl            human-readable Turtle (no base64 blobs), named
 *                           after the folder. Legacy `kb.ttl` is still read
 *                           on import for backward compatibility, but is
 *                           no longer written.
 *     assets/              only created when the KB has binary assets
 *       icons/             2D node icons (SVG, PNG) — only if populated
 *       previews/          hover preview images (GIF, PNG, JPG) — only if populated
 *       models/            3D node models (GLB) — only if populated
 *
 * The FileSystemDirectoryHandle is stored in IndexedDB (structured-clone safe),
 * but PERMISSION must be re-granted each browser session.  We store the folder
 * name separately in SettingsRecord so the UI can show "reconnect <name>" even
 * before permission is granted.
 *
 * Requires the File System Access API — Chrome/Edge only (not Firefox/Safari).
 */
import { db, KBaseDB, DEFAULT_SETTINGS } from '../storage/db';
import { updateSettings } from './settings.svelte';
import { getRegistry, getCurrentKbName, getCurrentKbId, registerStableId, type KbEntry } from '../storage/kb-registry';
import { getOrCreateStableId } from '../storage/kb-fingerprint';
import { collectAssets, assetTriples, type CollectedAsset, type AssetCategory } from '../storage/kb-assets';
import { dedupeCompletePending } from '../rdf/pending-dedup';
import {
  classifyChange,
  hashSourceText,
  makeBaseline,
  type CacheDecision,
  type SourceBaseline
} from '../rdf/source-cache';
import { classifyText } from '../safety/content-policy';
import { captureRows } from '../rdf/personal-notes';
import {
  getWorkspaceRow,
  putWorkspaceRow,
  clearWorkspaceRow,
  defaultGraphWorkspaceStore,
} from '../storage/app-db';
import {
  acknowledgePendingJsonl,
  normalizePendingGraphName,
  partitionPendingJsonl,
  type PendingEntry,
} from '../rdf/pending-entry';
import { pushNotification } from './notifications.svelte';
import { conflictNotice, separateConflictCopies } from '../storage/sync-conflicts';
import { CORPUS_DIR } from '../ingest/source-corpus';
import { SPLAT_PREDICATE } from '../3d/splat';

/**
 * Where a handle from BEFORE the app-level store might still be sitting: this graph's own
 * database first, then the default graph — which is where a long-standing setup keeps it, and
 * therefore what saves a re-pick the first time a freshly created graph is opened.
 */
function legacyWorkspaceStores() {
  const stores = [db.workspace as never];
  if (db.name !== 'kbase') stores.push(defaultGraphWorkspaceStore() as never);
  return stores;
}

/** Filename written to the workspace dir on every KB mutation (read by the MCP server). */
export const WORKSPACE_KNOWLEDGE_BASE_FILE = 'knowledge.ttl';

let _handle = $state<FileSystemDirectoryHandle | null>(null);
let name   = $state<string | null>(null);
let state  = $state<'none' | 'disconnected' | 'connected'>('none');
let _lastSyncTime = $state<number | null>(null);
let _syncedKnowledgeBaseCount = $state(0);

// ── Two-way sync state ───────────────────────────────────────────────────────
//
// Sync used to be one-way (app → disk). We now also PULL: poll the linked folder
// and import new `.ttl` files / update KBs whose file changed on disk. To avoid a
// write→read feedback loop, every file the app writes has its content hash
// recorded in `_seenHashes`; a poll skips any file whose hash already matches.

const AUTOSYNC_KEY = 'reckons:ws-autosync';

/**
 * Seen-hashes are PER GRAPH, because what they guard is per graph.
 *
 * The key used to be one origin-wide `reckons:ws-seen-hashes`, but the data it protects lives in
 * a per-graph Dexie database. Pull the same folder into graph A, then open graph B via `?kb=` and
 * link that same folder: every file hash already matches, so the loop guard skips every folder and
 * B imports NOTHING while staying empty. The folder looks linked and does nothing — and picking a
 * DIFFERENT folder appears to "work" only because its paths were never seen before.
 *
 * Scoping by graph id makes the guard mean what its comment always claimed: this graph has already
 * seen this file at this revision.
 */
export function seenHashesKey(): string {
  if (typeof window === 'undefined') return 'reckons:ws-seen-hashes';
  try {
    // `?kb=` may be a human-facing graph NAME. getCurrentKbId() resolves that alias to the
    // registry's opaque id, so `/?kb=roadmap` and `/?kb=kbase_123` share one loop guard instead
    // of importing the same folder twice under two storage keys.
    return `reckons:ws-seen-hashes:${getCurrentKbId()}`;
  } catch {
    return 'reckons:ws-seen-hashes';
  }
}
const POLL_INTERVAL_MS = 10_000;

/** path-key ("kbs/foo/foo.ttl") → last-seen content hash of that file. */
const _seenHashes = new Map<string, string>();
let _autoSyncEnabled = $state<boolean>(readAutoSyncPref());
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pulling = false;

export function workspaceHandle(): FileSystemDirectoryHandle | null { return _handle; }
export function workspaceName(): string | null { return name; }
export function workspaceState(): 'none' | 'disconnected' | 'connected' { return state; }
/**
 * True from the moment a linked folder becomes connected until its first pull AND its queue drain
 * have both finished. A page that counts proposals before this is false is counting a queue that
 * has not been read yet, and "0 proposals" would be a lie (review links landing, 2026-10-28).
 * Remains false when auto-sync is off, because nothing is then loading on its own.
 */
let _initialLoading = $state(false);
/** False until loadWorkspace has looked for a stored handle; before that 'none' means "not asked yet". */
let _checked = $state(false);
export function workspaceChecked(): boolean { return _checked; }
export function workspaceInitialLoading(): boolean { return _initialLoading; }
export function lastSyncTime(): number | null { return _lastSyncTime; }
export function syncedKbCount(): number { return _syncedKnowledgeBaseCount; }
export function autoSyncEnabled(): boolean { return _autoSyncEnabled; }

export function supportsWorkspace(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** FNV-1a 32-bit hash of a string → hex. Cheap change-detection for file text. */
function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** Record the hash of content the app itself wrote, so a poll never re-pulls it. */
function markWritten(pathKey: string, content: string): void {
  _seenHashes.set(pathKey, hashString(content));
  persistSeenHashes();
}

// ── Durable last-seen revisions (F107.4 Stage 2) ─────────────────────────────
//
// _seenHashes is the loop guard AND the reconnect baseline. Kept only in memory it was lost on
// reload, so a reconnect saw every file as "changed" and re-imported every existing KB — a
// needless (now snapshot-churning) destructive replace. Persisting it makes reconnect a no-op
// when nothing changed on disk, and only genuinely-diverged files reconcile.

function persistSeenHashes(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(seenHashesKey(), JSON.stringify([..._seenHashes]));
  } catch { /* quota / private mode — best-effort */ }
}

function loadSeenHashes(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(seenHashesKey());
    if (!raw) return;
    const entries = JSON.parse(raw) as [string, string][];
    if (Array.isArray(entries)) {
      _seenHashes.clear();
      for (const [k, v] of entries) if (typeof k === 'string' && typeof v === 'string') _seenHashes.set(k, v);
    }
  } catch { /* corrupt entry — ignore, treat as no baseline */ }
}

function readAutoSyncPref(): boolean {
  if (typeof localStorage === 'undefined') return true; // default on
  return localStorage.getItem(AUTOSYNC_KEY) !== 'false';
}

/** Called on app startup — loads the stored handle and checks current permission. */
export async function loadWorkspace(): Promise<void> {
  try { await loadWorkspaceInner(); } finally { _checked = true; }
}

async function loadWorkspaceInner(): Promise<void> {
  // App-level, with a one-time adoption of any handle an older version left in this graph's
  // own database. See app-db.ts: the handle describes the browser, not the graph.
  const before = _handle;
  const row = await getWorkspaceRow(legacyWorkspaceStores());
  // A folder linked while startup was still looking stays linked: this late answer must not undo it.
  if (_handle && _handle !== before) return;
  if (!row) { if (!_handle) state = 'none'; return; }
  name = row.name;
  // Restore the last-seen revision baseline BEFORE the initial pull, so a reconnect skips files
  // that have not changed on disk instead of re-importing every KB.
  loadSeenHashes();
  try {
    const perm = await (row.handle as any).queryPermission({ mode: 'readwrite' });
    if (_handle && _handle !== before) return;
    if (perm === 'granted') {
      _handle = row.handle;
      state = 'connected';
      onWorkspaceConnected();
    } else {
      state = 'disconnected';
    }
  } catch {
    state = 'disconnected';
  }
}

/** Kick off auto-sync after a handle becomes connected (load/pick/reconnect).
 *  Pulls once to catch changes made on disk while the app was closed, then
 *  starts polling if auto-sync is enabled. Best-effort; never throws. */
function onWorkspaceConnected(): void {
  if (!_autoSyncEnabled) return;
  // Fire-and-forget: an initial pull followed by the polling loop.
  //
  // The pending queue is drained here as well as on page load. Linking a folder mid-session used
  // to sync graph TTLs but leave queued proposals sitting in knowledge.pending.jsonl until the
  // next reload or a manual refresh — so a note dictated into a ring arrived on disk, and then
  // appeared to have vanished. Connecting a folder is exactly when the user expects what is in
  // it to show up.
  _initialLoading = true;
  void pullFromWorkspace()
    .then(() => drainAndImportPending())
    .then(() => backfillOpenSplats())
    .catch(() => { /* both paths report their own failures; never break connection on this */ })
    .finally(() => { _initialLoading = false; startWorkspacePolling(); });
}

/** Ask the user to pick a directory. Returns true on success. */
export async function pickWorkspace(): Promise<boolean> {
  if (!supportsWorkspace()) return false;
  try {
    const handle = await (window as unknown as { showDirectoryPicker(o?: { mode?: string }): Promise<FileSystemDirectoryHandle> })
      .showDirectoryPicker({ mode: 'readwrite' });
    await putWorkspaceRow(handle, handle.name, db.workspace);
    _handle = handle;
    name = handle.name;
    state = 'connected';
    await updateSettings({ workspaceName: handle.name });
    // Polling starts via handlePickWorkspace after its initial import/sync so we
    // don't race that flow; enable it here for the reconnect-less first link.
    if (_autoSyncEnabled) startWorkspacePolling();
    return true;
  } catch (e) {
    // AbortError = user cancelled, or the OS directory picker was unavailable — e.g.
    // Snap-confined Chromium without a working xdg-desktop-portal, where the picker
    // aborts instantly. Stay quiet on that; surface any other failure rather than
    // swallowing it silently (a folder link that fails with no feedback is confusing).
    if ((e as Error)?.name !== 'AbortError') console.error('[workspace] link folder failed:', e);
    return false;
  }
}

/** Re-request permission for the stored handle (call once per session if state === 'disconnected'). */
export async function reconnectWorkspace(): Promise<boolean> {
  const row = await getWorkspaceRow(legacyWorkspaceStores());
  if (!row) return false;
  try {
    const perm = await (row.handle as any).requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') {
      _handle = row.handle;
      name = row.name;
      state = 'connected';
      onWorkspaceConnected();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Remove the workspace from storage and memory. */
export async function clearWorkspace(): Promise<void> {
  stopWorkspacePolling();
  _seenHashes.clear();
  if (typeof localStorage !== 'undefined') localStorage.removeItem(seenHashesKey());
  await clearWorkspaceRow(legacyWorkspaceStores());
  _handle = null;
  name = null;
  state = 'none';
  _lastSyncTime = null;
  _syncedKnowledgeBaseCount = 0;
  await updateSettings({ workspaceName: undefined });
}

// ── Low-level file helpers ───────────────────────────────────────────────────

/** Get or create a subdirectory. */
async function getOrCreateDir(parent: FileSystemDirectoryHandle, name: string): Promise<FileSystemDirectoryHandle> {
  return parent.getDirectoryHandle(name, { create: true });
}

/**
 * Read a file from the workspace directory.
 * Returns null if no workspace is connected or the file doesn't exist.
 */
/**
 * Directories to look in for a workspace file, relative to the linked folder.
 *
 * The linked folder is whatever the user picked, and there is no reason to force it to be the
 * one shape the app expects. Pointing at a project ROOT is at least as natural as pointing at
 * `reckons-workspace/` — the graph walker already recurses, so it finds graphs either way, and
 * only the queue was pinned to the top level. That mismatch is what made linking the repo root
 * "work" for graphs while the drain silently found nothing.
 *
 * Adapting the lookup is the right fix. The alternative — symlinking or copying files into the
 * shape the app wanted — forces filesystem structure to satisfy a hardcoded path, and symlinks in
 * particular are INVISIBLE to the File System Access API, so that approach cannot work at all in
 * a browser even when it looks correct on disk.
 */
const WORKSPACE_SEARCH_DIRS: readonly string[][] = [[], ['reckons-workspace']];

/** Resolve `filename` against the linked folder, trying each known layout. */
async function findWorkspaceFile(
  filename: string,
  opts: { create?: boolean } = {},
): Promise<FileSystemFileHandle | null> {
  if (!_handle) return null;
  for (const segs of WORKSPACE_SEARCH_DIRS) {
    try {
      let dir: FileSystemDirectoryHandle = _handle;
      for (const seg of segs) dir = await dir.getDirectoryHandle(seg);
      return await dir.getFileHandle(filename);
    } catch { /* not in this layout — try the next */ }
  }
  // Creating falls back to the linked folder itself, never inventing a subdirectory.
  if (opts.create) {
    try { return await _handle.getFileHandle(filename, { create: true }); } catch { return null; }
  }
  return null;
}

/**
 * Read a file from the workspace directory.
 * Returns null if no workspace is connected or the file doesn't exist.
 */
export async function readFromWorkspace(filename: string): Promise<string | null> {
  const fh = await findWorkspaceFile(filename);
  if (!fh) return null;
  try {
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

/**
 * Write a text file to the workspace directory.
 * Silently no-ops if no workspace is connected.
 */
export async function writeToWorkspace(filename: string, content: string): Promise<void> {
  if (!_handle) return;
  try {
    // Write back to WHERE THE FILE WAS FOUND. Resolving reads through the search path but writing
    // to the linked root would drain a queue from one location and rewrite the remainder to
    // another — the retained rows would look deleted, and the original file would never shrink.
    const fh = await findWorkspaceFile(filename, { create: true });
    if (!fh) return;
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
  } catch (e) {
    console.warn('workspace write failed:', e);
  }
}

/**
 * Queue acknowledgement is the commit marker for a pending import, so it cannot use the
 * best-effort helpers above. A missing handle, failed re-read, failed write, or failed close must
 * reject the drain: reporting success would leave the row queued and import it again on retry.
 */
async function readWorkspaceFileStrict(filename: string): Promise<string> {
  const fh = await findWorkspaceFile(filename);
  if (!fh) throw new Error(`Workspace file is unavailable: ${filename}`);
  return (await fh.getFile()).text();
}

async function writeWorkspaceFileStrict(
  filename: string,
  content: string,
  expectedCurrent?: string,
): Promise<void> {
  if (!_handle) throw new Error('Workspace is not connected');
  const fh = await findWorkspaceFile(filename, { create: true });
  if (!fh) throw new Error(`Workspace file is unavailable: ${filename}`);
  // Use an empty staging file. keepExistingData leaves the old suffix behind when a queue shrinks;
  // real FileSystemWritableFileStream.write(string) does not truncate (unlike our old unit fake).
  // The committed file remains readable for this comparison until the stream closes.
  const writable = await fh.createWritable();
  try {
    if (expectedCurrent !== undefined) {
      const current = await (await fh.getFile()).text();
      if (current !== expectedCurrent) {
        throw new Error(`Workspace file changed before acknowledgement: ${filename}`);
      }
    }
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort(error).catch(() => {});
    throw error;
  }
}

const HOST_LOCK_ACTIVE_SUFFIX = '.lock.active';

/**
 * Host writers use a persistent `.lock` pathname as the inode behind Linux flock. Existence of
 * that file is therefore not activity. While the kernel lock is actually held they publish a
 * leased `.lock.active` JSON marker for browser clients, which cannot participate in flock. The
 * expiry is the crash-recovery path when a process dies before removing its marker.
 */
async function activeHostLockMarker(marker: FileSystemFileHandle): Promise<boolean> {
  let text: string;
  try {
    text = await (await marker.getFile()).text();
  } catch {
    // If a marker was found but cannot be inspected, fail closed for this short operation. A valid
    // expired marker is handled below; unreadable workspace permissions will fail the write too.
    return true;
  }
  try {
    const value = JSON.parse(text) as { expiresAt?: unknown };
    return typeof value.expiresAt === 'number'
      && Number.isFinite(value.expiresAt)
      && value.expiresAt > Date.now();
  } catch {
    // Compatible writers replace marker JSON atomically. Invalid content cannot prove activity and
    // must not become a new permanent sentinel with the same failure mode as `.lock` existence.
    return false;
  }
}

async function workspaceFileHasActiveHostLock(filename: string): Promise<boolean> {
  const marker = await findWorkspaceFile(`${filename}${HOST_LOCK_ACTIVE_SUFFIX}`);
  return marker ? activeHostLockMarker(marker) : false;
}

/** Write a text file into a subdirectory handle. */
async function writeToDir(dir: FileSystemDirectoryHandle, filename: string, content: string): Promise<void> {
  const fh = await dir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
}

/** A write this graph is not allowed to make yet, and why. */
export type WriteHold =
  | { held: false }
  | { held: true; reason: 'locked'; detail: string }
  | { held: true; reason: 'diverged'; detail: string };

let lastHold = $state<WriteHold>({ held: false });
/** The most recent reason a graph write was withheld, for the UI to surface. */
export function lastWriteHold(): WriteHold { return lastHold; }

/**
 * Decide whether it is safe to overwrite `filename` with our version of it.
 *
 * The write used to be unconditional: read nothing, write, and only THEN record the hash. That made
 * `_seenHashes` a loop guard and never a precondition, so whoever wrote last won and the loser was
 * never told. That is how a graph containing only freshly-drained pending facts replaced a canonical
 * roadmap: nothing asked whether the file on disk was still the file we had read.
 *
 * Two independent checks, because the two writers fail differently:
 *
 *   locked    a host process (scripts/offline/pending-queue.ts and friends) holds `<file>.lock`
 *             through Linux flock and publishes a leased `<file>.lock.active` marker. The browser
 *             cannot take flock, but it CAN inspect that transient marker.
 *   diverged  the bytes on disk no longer hash to what we last read. Catches every other writer —
 *             Claude Code, a script, `git checkout` — including those that take no lock at all.
 *
 * This is optimistic concurrency, NOT mutual exclusion: a writer can still land between our read and
 * our write. From the File System Access sandbox that race cannot be closed, only narrowed from
 * "always silently" to "a few milliseconds". Say so rather than implying the file is safe.
 */
async function holdWrite(
  dir: FileSystemDirectoryHandle,
  filename: string,
  pathKey: string,
): Promise<WriteHold> {
  // 1. A host transaction is in flight.
  try {
    const marker = await dir.getFileHandle(`${filename}${HOST_LOCK_ACTIVE_SUFFIX}`);
    if (await activeHostLockMarker(marker)) {
      return { held: true, reason: 'locked', detail: `${filename} is locked by a local process` };
    }
  } catch { /* absent — nothing holds it */ }

  // 2. Compare-and-swap against what we last read.
  const onDisk = await readFromDir(dir, filename);
  if (onDisk === null) return { held: false };           // new file — nothing to clobber
  const seen = _seenHashes.get(pathKey);
  if (seen === undefined) {
    // We have never read this file but it exists. That is exactly the case that overwrote the
    // canonical graphs, so treat an unknown file as somebody else's until a pull establishes a
    // baseline for it.
    return { held: true, reason: 'diverged', detail: `${filename} exists but this graph has no baseline for it` };
  }
  if (hashString(onDisk) !== seen) {
    return { held: true, reason: 'diverged', detail: `${filename} changed on disk since this graph last read it` };
  }
  return { held: false };
}

/** Read a text file from a subdirectory handle. Returns null if not found. */
async function readFromDir(dir: FileSystemDirectoryHandle, filename: string): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(filename);
    const file = await fh.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

/**
 * Read a KB's TTL from a folder, preferring `{folderName}.ttl` and falling
 * back to the legacy `kb.ttl` filename when the named file isn't present.
 */
async function readKnowledgeBaseTtl(dir: FileSystemDirectoryHandle, folderName: string): Promise<string | null> {
  const named = await readFromDir(dir, `${folderName}.ttl`);
  if (named !== null) return named;
  return readFromDir(dir, 'kb.ttl');
}

// ── Multi-KB folder sync ─────────────────────────────────────────────────────

/** Sanitize a KB name into a safe folder name. */
function knowledgeBaseFolderName(name: string, id: string): string {
  const sanitized = name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return sanitized || id;
}

export type KnowledgeBaseMeta = {
  stableId?: string;
  name: string;
};

/**
 * Write one KB's data to the workspace folder: kbs/{folderName}/{folderName}.ttl
 * Binary assets written to assets/{icons,previews,models}/ — directories only created when populated.
 */
export async function writeKnowledgeBaseToFolder(
  entry: KbEntry,
  ttl: string,
  stableId?: string,
  assets?: CollectedAsset[]
): Promise<boolean> {
  if (!_handle) return false;
  try {
    const kbsDir = await getOrCreateDir(_handle, 'kbs');
    const folderName = knowledgeBaseFolderName(entry.name, entry.id);
    const kbDir = await getOrCreateDir(kbsDir, folderName);
    const pathKey = `kbs/${folderName}/${folderName}.ttl`;

    // HOLD, don't clobber. An unsafe write is deferred, not dropped: the file on disk stays as it
    // is, this graph keeps its state in IndexedDB, and the next pull reconciles the two properly.
    const hold = await holdWrite(kbDir, `${folderName}.ttl`, pathKey);
    lastHold = hold;
    if (hold.held) {
      console.warn(`[workspace] write held for "${entry.name}": ${hold.detail} (${hold.reason})`);
      return false;
    }

    await writeToDir(kbDir, `${folderName}.ttl`, ttl);
    // Remember what we wrote so the poll loop doesn't treat our own write as an
    // external change and re-import it (write→read feedback loop).
    markWritten(pathKey, ttl);

    // Write binary assets to structured directories (only populated categories)
    if (assets && assets.length > 0) {
      await writeAssetsToFolder(kbDir, assets);
    }
    return true;
  } catch (e) {
    console.warn(`[workspace] KB folder write failed for "${entry.name}":`, e);
    return false;
  }
}

/** Export a graph changed by inbox capture/transfer even when another graph is active. */
export async function syncNotesGraphToWorkspace(id: string): Promise<boolean> {
  if (!_handle) return false;
  const entry = getRegistry().find((graph) => graph.id === id);
  if (!entry) return false;
  const graph = new KBaseDB(id);
  try {
    const { toTurtleFull } = await import('../rdf/serialize');
    const statements = await graph.statements.toArray();
    const sources = await graph.sources.toArray();
    const settings = await graph.settings.get('main');
    const stableId = await getOrCreateStableId(settings?.kbStableId, async (id) => {
      await graph.settings.put({ ...DEFAULT_SETTINGS, ...settings, kbStableId: id });
    });
    registerStableId(id, stableId, statements.length);
    const assets = await collectAssets(graph);
    const { passagesForSave } = await import('./source-corpus');
    const ttl = toTurtleFull(statements, sources, { kbStableId: stableId, chunks: await passagesForSave(sources) }) + await assetTriples(graph, assets);
    return await writeKnowledgeBaseToFolder(entry, ttl, stableId, assets);
  } finally { graph.close(); }
}

/** Write binary assets to assets/{category}/ subdirectories. */
async function writeAssetsToFolder(
  kbDir: FileSystemDirectoryHandle,
  assets: CollectedAsset[]
): Promise<void> {
  // Group by category — only create directories that have content
  const byCategory = new Map<AssetCategory, CollectedAsset[]>();
  for (const a of assets) {
    const list = byCategory.get(a.category) ?? [];
    list.push(a);
    byCategory.set(a.category, list);
  }

  const assetsDir = await getOrCreateDir(kbDir, 'assets');

  for (const [category, entries] of byCategory) {
    const catDir = await getOrCreateDir(assetsDir, category);
    for (const entry of entries) {
      const fh = await catDir.getFileHandle(entry.filename, { create: true });
      const w = await fh.createWritable();
      await w.write(entry.data.buffer as ArrayBuffer);
      await w.close();
    }
  }
}

/** Directories the recursive `.ttl` walk never descends into. `assets/` holds
 *  binary asset stores (not KBs); the rest are dependency/VCS/build dirs that
 *  would otherwise flood discovery with stray `.ttl` fixtures when the linked
 *  folder is a real project root (e.g. a git repo). Hidden dirs (dot-prefixed:
 *  `.git`, `.svelte-kit`, `.cache`, …) are skipped separately below. */
const WALK_SKIP_DIRS = new Set([CORPUS_DIR /* F221: chunks.ttl is a source corpus, never a graph */, 'assets', 'node_modules', 'build', 'dist', 'coverage', 'vendor']);

/**
 * Workspace files that are AGENT INFRASTRUCTURE, not the user's knowledge.
 *
 * `knowledge.ttl` was excluded here; nothing else was. So linking a real Reckons workspace imported
 * the task queue, its derived run state, the digest, the idea list, the schedules and the task
 * drafts as six knowledge graphs — each then re-exported back to disk as a `# N statements` file,
 * and each one more graph to pick through at review time. Machinery about the work is not the work.
 *
 * Matched on filename anywhere in the tree, because these live at the workspace root while user
 * graphs live under kbs/ — and a user is still free to keep a real graph in a nested folder.
 */
const WALK_SKIP_FILES = new Set([
  'tasks.ttl',
  'tasks.state.ttl',
  'tasksstate.ttl',   // the app-written folder renames it, so the original name alone missed it
  'schedules.ttl',
  'schedules.state.ttl',
  'task-drafts.ttl',
  'digest.ttl',
  'ideas.ttl',
]);

/** Recursively yield the path segments of every `.ttl` file under `dir`.
 *  Skips asset stores, dependency/build/VCS directories, and hidden folders, so
 *  linking a real project folder discovers the user's KBs without pulling in
 *  node_modules/.git/build `.ttl` files. */
async function* walkTtls(dir: any, prefix: string[] = []): AsyncGenerator<string[]> {
  for await (const entry of dir.values()) {
    if (entry.kind === 'directory') {
      if (WALK_SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      yield* walkTtls(entry, [...prefix, entry.name]);
    } else if (
      entry.kind === 'file' &&
      entry.name.endsWith('.ttl') &&
      entry.name !== WORKSPACE_KNOWLEDGE_BASE_FILE &&
      !WALK_SKIP_FILES.has(entry.name)
    ) {
      // Skip the MCP combined export (knowledge.ttl) so it isn't imported as a
      // duplicate KB alongside the real per-graph files, and the agent-infrastructure
      // files above, which describe the work rather than being it.
      yield [...prefix, entry.name];
    }
  }
}

/** Read a `.ttl` by its path segments relative to the workspace root. */
export async function readTtlByPath(segs: string[]): Promise<string | null> {
  if (!_handle) return null;
  try {
    let dir: any = _handle;
    for (const seg of segs.slice(0, -1)) dir = await dir.getDirectoryHandle(seg);
    return await readFromDir(dir, segs[segs.length - 1]);
  } catch {
    return null;
  }
}

/**
 * Discover every KB in the workspace: ANY `.ttl` file anywhere under the linked
 * folder (recursive) — not just the `kbs/{name}/{name}.ttl` convention. A loose
 * file is named after its filename; a conventional `kbs/{name}/{name}.ttl` (or
 * legacy `kb.ttl`) is named after its folder. Legacy `kb.ttl` is dropped when a
 * named sibling exists so a KB isn't listed twice. Each entry carries the file
 * `path` so it can be read regardless of location.
 */
export async function listKbFolders(): Promise<Array<{ folderName: string; path: string[]; meta: KnowledgeBaseMeta }>> {
  if (!_handle) return [];
  try {
    const paths: string[][] = [];
    for await (const p of walkTtls(_handle)) paths.push(p);

    // Track filenames per directory to drop legacy kb.ttl duplicates.
    const dirFiles = new Map<string, Set<string>>();
    for (const p of paths) {
      const d = p.slice(0, -1).join('/');
      (dirFiles.get(d) ?? dirFiles.set(d, new Set()).get(d)!).add(p[p.length - 1]);
    }

    const results: Array<{ folderName: string; path: string[]; meta: KnowledgeBaseMeta }> = [];
    for (const p of paths) {
      const file = p[p.length - 1];
      const dirSegs = p.slice(0, -1);
      const dirName = dirSegs[dirSegs.length - 1] ?? '';
      if (file === 'kb.ttl' && dirFiles.get(dirSegs.join('/'))?.has(`${dirName}.ttl`)) continue;
      const conventional = dirSegs[0] === 'kbs' && (file === `${dirName}.ttl` || file === 'kb.ttl');
      const folderName = conventional ? dirName : file.replace(/\.ttl$/, '');

      const ttl = await readTtlByPath(p);
      const stableIdMatch = ttl?.match(/kbStableId[>"]\s+"([^"]+)"/);
      results.push({ folderName, path: p, meta: { name: folderName, stableId: stableIdMatch?.[1] } });
    }
    // A sync service's conflict copy carries the original's stable id; never let it replace or
    // duplicate the space silently (F56.2). Every caller of discovery gets this.
    const { kept, conflicts } = separateConflictCopies(results);
    for (const c of conflicts) {
      pushNotification({ id: `sync-conflict-${c.stableId}`, type: 'warn', title: 'Two versions of one space', body: conflictNotice(c), important: true });
    }
    return kept;
  } catch {
    return [];
  }
}

/**
 * Read a KB's full data from its folder.
 * Returns null if the folder or its TTL file (`{folderName}.ttl`, or legacy
 * `kb.ttl`) don't exist.
 * Also reads any binary assets from assets/{icons,previews,models}/ subdirectories.
 */
export async function readKnowledgeBaseFromFolder(folderName: string): Promise<{
  ttl: string;
  meta: KnowledgeBaseMeta;
  assets: Map<string, Uint8Array>; // relative path ("assets/icons/foo.svg") → bytes
} | null> {
  if (!_handle) return null;
  try {
    const kbsDir = await _handle.getDirectoryHandle('kbs');
    const kbDir = await kbsDir.getDirectoryHandle(folderName);

    const ttl = await readKnowledgeBaseTtl(kbDir, folderName);
    if (!ttl) return null;

    const stableIdMatch = ttl.match(/kbStableId[>"]\s+"([^"]+)"/);
    const meta: KnowledgeBaseMeta = {
      name: folderName,
      stableId: stableIdMatch?.[1],
    };

    // Read binary assets from structured directories
    const assets = new Map<string, Uint8Array>();
    try {
      const assetsDir = await kbDir.getDirectoryHandle('assets');
      for (const category of ['icons', 'previews', 'models', 'splats'] as const) {
        try {
          const catDir = await assetsDir.getDirectoryHandle(category);
          for await (const entry of (catDir as any).values()) {
            if (entry.kind !== 'file') continue;
            const file = await entry.getFile();
            const ab = await file.arrayBuffer();
            assets.set(`assets/${category}/${entry.name}`, new Uint8Array(ab));
          }
        } catch { /* category dir doesn't exist — fine */ }
      }
    } catch { /* no assets/ dir — fine */ }

    return { ttl, meta, assets };
  } catch {
    return null;
  }
}

/**
 * Sync all registered KBs to the workspace folder.
 * Exports each KB's TTL + meta + assets to kbs/{name}/.
 */
export async function syncAllKbs(): Promise<number> {
  if (!_handle) return 0;
  const { toTurtle, toTurtleFull } = await import('../rdf/serialize');
  const registry = getRegistry();
  let synced = 0;

  for (const entry of registry) {
    try {
      // Open a temporary DB connection for this KB
      const kbDb = new KBaseDB(entry.id);
      const statements = await kbDb.statements.toArray();
      const sources = await kbDb.sources.toArray();
      const settings = await kbDb.settings.get('main');

      // EVERY EXPORTED COPY MUST CARRY AN IDENTITY, and minting one here is what stops the
      // same graph splitting into rival files (Matt, 2026-08-13: "the export procedure should
      // work different to avoid getting multiple copies of the same kb out of sync").
      //
      // This line used to read `settings?.kbStableId` and pass it straight through, so a graph
      // that had never been given a stable id exported a file with NO identity in it. On
      // re-import there was then nothing to match on but the NAME, which is why five graph
      // names each ended up covering more than one independent copy. Identity is what makes
      // duplicate FILES harmless: several copies of one graph resolve to one entry and update
      // it in place (resolveImportTarget), whereas several anonymous copies can only ever
      // become several graphs.
      //
      // Minting is safe and idempotent — an existing id is returned untouched, and a new one is
      // persisted to this graph's settings AND the registry before it is written to any file,
      // so the id in the file always matches the id in the app.
      let stableId = settings?.kbStableId;
      if (!stableId) {
        stableId = await getOrCreateStableId(undefined, async (id) => {
          if (settings) await kbDb.settings.update('main', { kbStableId: id });
          else await kbDb.settings.put({ ...DEFAULT_SETTINGS, kbStableId: id });
        });
        registerStableId(entry.id, stableId, statements.length);
      }

      if (statements.length === 0 && entry.id !== 'kbase') {
        // Skip empty non-default KBs
        if (kbDb !== db) kbDb.close();
        continue;
      }

      // Collect binary assets and generate LOSSLESS TTL (all statuses + provenance) so the
      // per-KB folder file round-trips without dropping review state on a later re-pull.
      const assets = await collectAssets(kbDb);
      const assetTtl = await assetTriples(kbDb, assets);
      const { passagesForSave } = await import('./source-corpus');
      const ttl = toTurtleFull(statements, sources, { kbStableId: stableId, chunks: await passagesForSave(sources) }) + assetTtl;

      await writeKnowledgeBaseToFolder(entry, ttl, stableId, assets);
      synced++;

      // Close if it's not the active DB
      if (kbDb !== db) kbDb.close();
    } catch (e) {
      console.warn(`[workspace] Failed to sync KB "${entry.name}":`, e);
    }
  }

  // Also write legacy knowledge.ttl for the MCP server — kept LOSSY on purpose (see export note).
  try {
    const statements = await db.statements.toArray();
    const ttl = toTurtle(statements);
    await writeToWorkspace(WORKSPACE_KNOWLEDGE_BASE_FILE, ttl);
  } catch { /* best-effort */ }

  _syncedKnowledgeBaseCount = synced;
  _lastSyncTime = Date.now();
  return synced;
}

// ── Workspace TTL auto-export ─────────────────────────────────────────────────
//
// After each KB mutation, schedule a debounced export to:
//  1. kbs/{name}/ folder (multi-KB sync)
//  2. knowledge.ttl (legacy MCP compat)

let wsExportTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Schedule a workspace export after a KB mutation.
 * Debounced 2 s so rapid bulk operations produce one write.
 * No-ops when no workspace is connected.
 */
export function scheduleWorkspaceTtlExport(): void {
  if (!_handle) return;
  if (wsExportTimer) clearTimeout(wsExportTimer);
  wsExportTimer = setTimeout(() => {
    wsExportTimer = null;
    _triggerWorkspaceTtlExport();
  }, 2000);
}

async function _triggerWorkspaceTtlExport(): Promise<void> {
  if (!_handle) return;
  try {
    const { toTurtle, toTurtleFull } = await import('../rdf/serialize');
    const statements = await db.statements.toArray();
    const sources = await db.sources.toArray();
    const settings = await db.settings.get('main');

    // Legacy flat file for the MCP server stays a LOSSY confirmed/refined projection —
    // reification `stmt:` nodes would otherwise surface as spurious entities in the reader.
    await writeToWorkspace(WORKSPACE_KNOWLEDGE_BASE_FILE, toTurtle(statements));

    // The per-KB folder file is the one that gets re-imported, so it must be LOSSLESS
    // (all statuses + provenance) or a re-pull silently drops review state (F107.4).
    const { getCurrentKbId } = await import('../storage/kb-registry');
    const currentId = getCurrentKbId();
    const registry = getRegistry();
    const entry = registry.find(e => e.id === currentId);
    if (entry) {
      const assets = await collectAssets(db);
      const assetTtl = await assetTriples(db, assets);
      const { passagesForSave } = await import('./source-corpus');
      const fullTtl = toTurtleFull(statements, sources, { kbStableId: settings?.kbStableId, chunks: await passagesForSave(sources) });
      await writeKnowledgeBaseToFolder(entry, fullTtl + assetTtl, settings?.kbStableId, assets);
      _lastSyncTime = Date.now();
    }
  } catch (err) {
    console.warn('[workspace] TTL export failed:', err);
  }
}

// ── Pending triples from MCP server ──────────────────────────────────────────
//
// The MCP server's kb_add_note tool writes entries to knowledge.pending.jsonl
// next to knowledge.ttl. On app load (or manual trigger) we read this file,
// add the triples as pending statements for human review, then clear the file.

export const WORKSPACE_PENDING_FILE = 'knowledge.pending.jsonl';

/**
 * Verdicts reached OUTSIDE the app — `reckons review` and the kb_review_* MCP tools (F199).
 *
 * A sibling of the queue, deliberately not the queue itself. The queue carries proposals INTO
 * review from many writers; this carries decisions back out of a terminal claiming to settle them.
 * One file for both would mean the drain that consumes proposals also has to avoid consuming
 * verdicts, and the first bug in that scheme silently eats somebody's decision.
 */
export const WORKSPACE_DECISIONS_FILE = 'knowledge.decisions.jsonl';

/**
 * Read knowledge.pending.jsonl, take the entries meant for the ACTIVE graph, and PUT THE
 * REST BACK. Returns an empty array if the file doesn't exist or no workspace is connected.
 *
 * Draining is destructive — it consumes the file — so it must only consume what it can
 * actually deliver. An entry addressed to another graph (`kb`) is left in the file for
 * that graph to claim. An unscoped or invalid row is also retained verbatim: guessing a
 * destination from the active tab is how a roadmap finding lands in a user's personal notes.
 */
/**
 * What is waiting in the queue for OTHER graphs — without draining anything.
 *
 * Matt, 2026-09-09, opening a review link: "0 pending changes." The queue held 1,036 rows. Every
 * one was either addressed to a different graph or carried no address at all, so the drain
 * correctly took none of them and the screen correctly reported none — and the reader is left
 * with a dead end that looks like completion.
 *
 * "Nothing for you" and "nothing at all" are different answers and the screen was giving the
 * second when the first was true. This computes the difference so it can be shown: which graphs
 * have work waiting, and how much is addressed to nobody.
 *
 * READ-ONLY. It parses the same file the drain reads and writes nothing back, so calling it can
 * never consume a row.
 */
export async function pendingWaitingElsewhere(): Promise<{ byGraph: Array<{ kb: string; count: number }>; unaddressed: number }> {
  const text = await readFromWorkspace(WORKSPACE_PENDING_FILE);
  if (!text?.trim()) return { byGraph: [], unaddressed: 0 };

  const active = new Set(
    [getCurrentKbName(), getCurrentKbId()].filter(Boolean).map(normalizePendingGraphName),
  );
  const counts = new Map<string, number>();
  let unaddressed = 0;

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let kb: unknown;
    try { kb = (JSON.parse(trimmed) as { kb?: unknown }).kb; } catch { continue; }
    if (typeof kb !== 'string' || kb.trim() === '') { unaddressed++; continue; }
    const slug = normalizePendingGraphName(kb);
    if (active.has(slug)) continue;                 // this one WILL drain; not "elsewhere"
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }

  return {
    byGraph: [...counts].map(([kb, count]) => ({ kb, count })).sort((a, b) => b.count - a.count),
    unaddressed,
  };
}

/**
 * Read `kbs/<kb>/assets/splats/<id>` from the linked folder (F58.9.20). Both names are checked
 * against a strict pattern first: `kb` comes from a queue row any local process can write, and must
 * not walk out of `kbs/`.
 */
export async function readSplatFromSpaceFolder(kb: string, id: string): Promise<Uint8Array | null> {
  if (!_handle || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(kb) || kb.includes('..') || !/^[A-Za-z0-9_-]+\.(ply|spz|sog)$/.test(id)) return null;
  try {
    let dir = await _handle.getDirectoryHandle('kbs');
    for (const seg of [kb, 'assets', 'splats']) dir = await dir.getDirectoryHandle(seg);
    return new Uint8Array(await (await (await dir.getFileHandle(id)).getFile()).arrayBuffer());
  } catch {
    return null;
  }
}

/** A pending row that names a splat brings its file: store it from the folder when this browser lacks it. */
async function bringRowSplats(entries: readonly PendingEntry[]): Promise<void> {
  if (!entries.some((e) => e.predicate === SPLAT_PREDICATE)) return;
  try {
    const { bringSplatFiles } = await import('../storage/splat-folder');
    const r = await bringSplatFiles(entries, readSplatFromSpaceFolder);
    if (r.missing.length) console.warn(`[workspace] splat file(s) named by a pending row are not in the folder: ${r.missing.join(', ')}`);
  } catch (e) {
    console.warn('[workspace] could not store a splat from the folder:', e);
  }
}

/**
 * Store the folder's splat files for the open folder's splat facts that lack bytes (F58.9.20).
 * Runs on connect and on every poll; a no-op (key lookups only) when nothing is missing. A splat whose
 * load had failed retries by itself (splatArrivals), so no reload is needed.
 */
export async function backfillOpenSplats(): Promise<string[]> {
  if (!_handle) return [];
  try {
    const { statements } = await import('./kb.svelte');
    const facts = statements();
    if (!facts.some((s) => s.p.value === SPLAT_PREDICATE)) return [];
    const entry = getRegistry().find((k) => k.id === getCurrentKbId());
    const folders = [...new Set([
      entry?.folderPath?.split('/').filter(Boolean).pop(),
      getCurrentKbId(), getCurrentKbName(), normalizePendingGraphName(getCurrentKbName()),
    ].filter((f): f is string => !!f))];
    const { backfillSplatFiles } = await import('../storage/splat-folder');
    const stored = await backfillSplatFiles(facts, folders, readSplatFromSpaceFolder);
    if (stored.length) {
      const { splatArrivals } = await import('./splat-demand.svelte');
      splatArrivals.n++;
    }
    return stored;
  } catch (e) {
    console.warn('[workspace] splat backfill failed:', e);
    return [];
  }
}

export async function drainWorkspacePending(): Promise<PendingEntry[]> {
  const text = await readFromWorkspace(WORKSPACE_PENDING_FILE);
  if (!text?.trim()) return [];

  // Both aliases: the display name AND the graph id. A `?kb=<id>` link sets the id, but an id
  // absent from the registry resolves to the 'Default Graph' NAME, so matching on name alone made
  // a correctly targeted row import nowhere while still reporting a successful drain.
  const active = [getCurrentKbName(), getCurrentKbId()];
  const { entries, retainedLines, issues, heldForOtherTargets } = partitionPendingJsonl(text, active);

  if (issues.length > 0) {
    const counts = new Map<string, number>();
    for (const issue of issues) counts.set(issue.code, (counts.get(issue.code) ?? 0) + 1);
    console.warn(
      `[workspace] retained ${issues.length} pending row(s) that are not safe to import: ` +
      [...counts].map(([code, count]) => `${code}=${count}`).join(', '),
    );
  }

  // SAY how many rows are kept back and why (F89.4.1): a row that names no destination is never
  // guessed into this one, and a row for another destination waits for it. Silence here once read as "drained".
  if (heldForOtherTargets > 0) {
    console.info(`[workspace] holding ${heldForOtherTargets} pending row(s) addressed to other destinations until one of them is open`);
  }

  // Consume ONLY what we took. Other-target, unscoped, malformed, and invalid rows are written
  // back byte-for-line so a drain can never erase evidence it could not safely deliver.
  if (entries.length > 0) {
    await bringRowSplats(entries);
    await writeToWorkspace(
      WORKSPACE_PENDING_FILE,
      retainedLines.length ? retainedLines.join('\n') + '\n' : '',
    );
  }

  return entries;
}

/**
 * Drain pending.jsonl and import entries as pending statements into IndexedDB.
 * Returns the number of statements imported (0 if none or workspace not connected).
 */
/**
 * The object term for a drained proposal.
 *
 * Every drained object used to be forced to `kind: 'literal'`, so a fact RELATING two entities
 * imported as a leaf holding the other entity's IRI as text. No drained fact could ever produce an
 * edge — which is why draining hundreds of proposals yields a graph with no structure, and why the
 * hierarchy layout finds nothing to lay out. `PendingEntry` has always declared `objectKind`; only
 * this funnel ignored it.
 *
 * `urn:` is inferred as an IRI when nothing is declared: a literal VALUE that begins with `urn:`
 * is vanishingly rare, while a `urn:kbase:concept/...` object is always an entity reference. HTTP
 * URLs are deliberately NOT inferred — those are routinely literal values (source links, image
 * URLs), so they need `objectKind: 'iri'` stated explicitly.
 */
function objectTerm(value: string, declared?: 'literal' | 'iri'): { kind: 'literal' | 'iri'; value: string } {
  if (declared) return { kind: declared, value };
  return value.startsWith('urn:') ? { kind: 'iri', value } : { kind: 'literal', value };
}

/**
 * Apply verdicts journalled by the CLI or the MCP review tools, and return how many landed.
 *
 * ORDERING MATTERS AND IT IS THE OPPOSITE OF WHAT LOOKS NATURAL: proposals drain FIRST, then
 * verdicts. A verdict names a statement by its triple, and a statement only exists once its row
 * has been imported — so applying verdicts before the drain would match nothing on the very run
 * that queued the work. `drainAndImportPending` calls this at the end for that reason.
 *
 * A verdict that matches nothing is KEPT, not discarded. Recording a decision against a row that
 * has not been drained yet is early, not wrong; deleting it would silently lose a judgment
 * somebody actually made. Refusals are kept too, so the refusal stays visible rather than
 * disappearing into a log nobody reads.
 */
export async function drainWorkspaceDecisions(): Promise<number> {
  if (await workspaceFileHasActiveHostLock(WORKSPACE_DECISIONS_FILE)) return 0;
  const text = await readFromWorkspace(WORKSPACE_DECISIONS_FILE);
  if (!text?.trim()) return 0;

  const { parseDecisionJsonl, applyVerdicts } = await import('../rdf/decision-journal');
  const { verdicts, issues } = parseDecisionJsonl(text);
  if (issues.length > 0) {
    console.warn(
      `[workspace] ${issues.length} decision line(s) could not be applied: `
      + issues.map((i) => `line ${i.line} ${i.code}`).join(', '),
    );
  }
  if (verdicts.length === 0) return 0;

  const { statements, setStatuses } = await import('./kb.svelte');
  const outcome = applyVerdicts(verdicts, statements());

  for (const { verdict, reason } of outcome.refused) {
    // Loud, not silent: a refused settlement is the boundary doing its job, and the only way a
    // person learns the agent tried is if this says so.
    console.warn(`[workspace] REFUSED decision ${verdict.decision}: ${reason}`);
  }

  if (outcome.changes.length > 0) {
    await setStatuses(outcome.changes.map((c) => ({
      id: c.id, status: c.status, settledBy: c.settledBy, settledByDecision: c.settledByDecision,
    })));
  }

  /*
   * Consume only what was applied. An unmatched or refused verdict is written back byte-for-line,
   * so the journal can never erase a decision it could not act on — the same rule the pending
   * drain follows, for the same reason.
   */
  const applied = new Set(outcome.applied);
  const retained = text.split('\n').filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    try {
      const id = (JSON.parse(trimmed) as { decision?: string }).decision;
      return !(typeof id === 'string' && applied.has(id));
    } catch {
      return true; // an unparseable line is evidence, not rubbish
    }
  });
  await writeToWorkspace(
    WORKSPACE_DECISIONS_FILE,
    retained.length ? retained.join('\n') + '\n' : '',
  );

  return outcome.changes.length;
}

let pendingImport: Promise<number> | null = null;

/**
 * Coalesce the startup and manual review triggers in this page. Without this guard both callers
 * can import the same snapshot before either reaches acknowledgement.
 */
export function drainAndImportPending(): Promise<number> {
  if (pendingImport) return pendingImport;
  const run = drainAndImportPendingOnce();
  pendingImport = run;
  run.then(
    () => { if (pendingImport === run) pendingImport = null; },
    () => { if (pendingImport === run) pendingImport = null; },
  );
  return run;
}

async function drainAndImportPendingOnce(): Promise<number> {
  const { importPersonalCaptureRows, deliverApprovedNoteTransfers } = await import('../storage/personal-notes');
  for (const id of await deliverApprovedNoteTransfers()) {
    await syncNotesGraphToWorkspace(id).catch((error) => console.warn('[notes] workspace export deferred:', error));
  }
  // Host-side queue writers advertise their flock with a leased active marker the browser can
  // observe. The `.lock` pathname itself persists between transactions and is not an activity bit.
  if (await workspaceFileHasActiveHostLock(WORKSPACE_PENDING_FILE)) return 0;

  // Snapshot first, but do not mutate the queue yet. Filesystem and IndexedDB cannot share a
  // transaction, so the safe ordering is at-least-once: commit locally, then acknowledge exactly
  // the rows from this snapshot. Stable row ids make a crash retry idempotent in IndexedDB; the
  // final strict re-read preserves appends that arrived while the transaction was running.
  let snapshot = await readFromWorkspace(WORKSPACE_PENDING_FILE);
  if (!snapshot?.trim()) return 0;
  const captures = await importPersonalCaptureRows(snapshot);
  if (captures.held) console.warn(`[notes] ${captures.held} captured row(s) held in the inbox queue`);
  if (captures.acknowledgedLines.length) {
    // Save captures to their graph file before acknowledging when a workspace is linked. A held
    // export leaves both the durable browser copy and the queue available for the next attempt.
    const exported = captures.inboxId && await syncNotesGraphToWorkspace(captures.inboxId);
    if (exported) {
      const latest = await readWorkspaceFileStrict(WORKSPACE_PENDING_FILE);
      if (await workspaceFileHasActiveHostLock(WORKSPACE_PENDING_FILE)) return captures.written;
      await writeWorkspaceFileStrict(WORKSPACE_PENDING_FILE,
        acknowledgePendingJsonl(latest, captures.acknowledgedLines), latest);
    }
  }
  // Even held captures belong to Personal Notes. Never fall through to the active graph importer.
  snapshot = acknowledgePendingJsonl(snapshot, captureRows(snapshot).map((row) => row.line));
  const currentKbId = getCurrentKbId();
  if (captures.inboxId === currentKbId && captures.written > 0) {
    // Enrichment is independent of capture and cannot authorize dissemination.
    void import('./note-extraction.svelte').then((m) => m.extractCapturedNotes())
      .catch((error) => console.warn('[notes] extraction deferred:', error));
  }
  const active = [getCurrentKbName(), currentKbId];
  const partition = partitionPendingJsonl(snapshot, active);
  const pending = partition.entries;
  if (pending.length === 0) return captures.written;
  await bringRowSplats(pending);

  const { prepareStatementsForWrite, persistSourceBatch } = await import('./kb.svelte');
  const { v5: uuidv5 } = await import('uuid');

  const queueNamespace = uuidv5('https://reckons.ai/workspace-pending', uuidv5.URL);
  const sourceId = `mcp-pending-${uuidv5(
    JSON.stringify([currentKbId, ...partition.consumedLines]),
    queueNamespace,
  )}`;
  const now = Date.now();

  const agents = [...new Set(pending.map(e => e.agent).filter(Boolean))];
  const agentSuffix = agents.length > 0 ? ` (${agents.join(', ')})` : '';
  const source = {
    id: sourceId,
    title: `MCP${agentSuffix} — ${pending.length} queued note${pending.length > 1 ? 's' : ''}`,
    uri: `urn:mcp:pending:${sourceId}`,
    kind: 'analysis',
    trustLevel: 'review',
    ingestedAt: now,
  } as const;

  const priorityToConfidence: Record<string, number> = { high: 0.9, normal: 0.7, low: 0.5 };
  const typePrefix: Record<string, string> = {
    'drift-warning': '[DRIFT WARNING] ',
    'question': '[QUESTION] ',
    'suggestion': '[SUGGESTION] ',
    'status-update': '[STATUS] ',
  };

  const rowOccurrences = new Map<string, number>();
  const sts = pending.map((e, index) => {
    const rawLine = partition.consumedLines[index];
    const occurrence = rowOccurrences.get(rawLine) ?? 0;
    rowOccurrences.set(rawLine, occurrence + 1);
    const confidence = priorityToConfidence[e.priority ?? 'normal'] ?? 0.7;
    // Partial fact (F32): no object supplied — the reviewer fills it in.
    const partial = e.object == null || e.object === '';
    const question = e.question ?? (partial ? e.note : undefined);
    const prefix = e.type ? (typePrefix[e.type] ?? '') : (partial ? typePrefix.question : '');
    const gloss = prefix + (question ?? e.note ?? '');
    const excerpt = e.commitSha ? `commit: ${e.commitSha}` : undefined;

    return {
      // Raw bytes plus duplicate occurrence make retries stable without collapsing two deliberate,
      // identical partial questions. Graph scope prevents the same producer row in two KBs from
      // sharing an id if their databases are later combined.
      id: uuidv5(JSON.stringify([currentKbId, rawLine, occurrence]), queueNamespace),
      sourceId,
      // The queue is a proposal transport, not an authentication channel. `verifiedBy` is a
      // legacy self-attested string and `verificationClaim` is intentionally advisory; either can
      // be forged by the same writer that supplied the triple. A separately authenticated future
      // verifier may use a trusted write path, but no JSONL row can settle itself.
      status: 'pending' as const,
      confidence,
      s: { kind: 'iri' as const, value: e.subject },
      p: { kind: 'iri' as const, value: e.predicate },
      o: partial
        ? { kind: 'literal' as const, value: '?' }
        : objectTerm(e.object!, e.objectKind),
      g: { kind: 'iri' as const, value: `urn:mcp:pending:${sourceId}` },
      // Carry BOTH through to the graph. Dropping `blocks` was the bug that made a partial
      // fact merely a gap instead of a priority — the graph knew it had a hole but not what
      // the hole cost. Dropping `agent` meant an answer could not be routed back to the
      // agent that asked, which breaks the moment more than one is running.
      // Attribution on EVERY proposal, not only on questions. askedBy routes an answer back
      // to whoever is waiting; proposedBy answers "was running that agent worth it", which is
      // the number the work-tiering doctrine actually turns on. Attaching it only to partials
      // lost the agent for 55% of the real queue.
      ...(e.agent ? { proposedBy: e.agent } : {}),
      ...(e.findingClass ? { findingClass: e.findingClass } : {}),
      ...(partial
        ? {
            needsObject: true,
            question,
            ...(e.blocks ? { blocks: Array.isArray(e.blocks) ? e.blocks : [e.blocks] } : {}),
            ...(e.agent ? { askedBy: e.agent } : {}),
          }
        : {}),
      ...(gloss ? { gloss } : {}),
      ...(excerpt ? { excerpt } : {}),
      createdAt: e.addedAt ? new Date(e.addedAt).getTime() : now,
      updatedAt: now,
    };
  });
  // F80.1 (kb:auto-merge): fold exact-identical notes in THIS batch so the user never triages
  // the same finding twice — the same COMPLETE fact said twice by different agents becomes one
  // review item. Only EXACT triple duplicates are dropped (the dedupe is unit-verified never to
  // touch distinct facts) and the highest-confidence copy is kept, so the blast radius is bounded
  // to removing noise. PARTIAL facts (F32 questions, object '?') are deliberately NOT deduped:
  // two questions on the same subject+predicate can carry different `blocks`/`question` metadata,
  // and folding them would silently drop what the hole costs — a destructive action must never be
  // silent. Cross-batch dedupe (against already-imported pending) also remains — that needs a
  // graph read, not just this batch.
  const { kept: deduped, folded, groups } = dedupeCompletePending(sts);
  if (folded) console.info(`[F80.1] folded ${folded} duplicate pending note(s) before review`);

  // A previous attempt may have committed IndexedDB and then failed to acknowledge the file.
  // Stable ids are durable receipts: do not write or audit those statements a second time.
  const durable = await db.statements.bulkGet(deduped.map((statement) => statement.id));
  const unpersisted = deduped.filter((_, index) => !durable[index]);

  // Origin 'agent' engages the F52 boundary: these are agent-queued notes, so
  // any settled status is downgraded to a proposal — agents propose, the human settles.
  let written: typeof deduped = [];
  if (unpersisted.length > 0) {
    const plan = await prepareStatementsForWrite(unpersisted, sourceId, { origin: 'agent' });
    written = await persistSourceBatch(source, plan);
  }

  // Admission can intentionally hold rows (content policy or an archived-entity
  // decision). A queue row is acknowledged only when its statement id is now
  // durable. Exact duplicates point at their durable canonical representative.
  const durableAfter = await db.statements.bulkGet(deduped.map((statement) => statement.id));
  const delivered = new Set(
    deduped.filter((_, index) => durableAfter[index]).map((statement) => statement.id),
  );
  const representative = new Map<string, string>();
  for (const group of groups) {
    for (const duplicate of group.duplicates) representative.set(duplicate.id, group.keep.id);
  }
  const acknowledgedLines = sts.flatMap((statement, index) => {
    const receiptId = representative.get(statement.id) ?? statement.id;
    return delivered.has(receiptId) ? [partition.consumedLines[index]] : [];
  });

  // Re-read before acknowledging so rows appended during the IndexedDB transaction survive. Do
  // not fall back to the old snapshot: a transient read error followed by a successful stale
  // rewrite would erase those appends.
  if (acknowledgedLines.length > 0) {
    const latest = await readWorkspaceFileStrict(WORKSPACE_PENDING_FILE);
    // A host writer may have started after the initial marker check. Once its marker disappears,
    // the idempotent retry will subtract our rows from the host's committed version.
    if (await workspaceFileHasActiveHostLock(WORKSPACE_PENDING_FILE)) {
      throw new Error(`Workspace file is locked by a local process: ${WORKSPACE_PENDING_FILE}`);
    }
    await writeWorkspaceFileStrict(
      WORKSPACE_PENDING_FILE,
      acknowledgePendingJsonl(latest, acknowledgedLines),
      latest,
    );
  }

  // A dictated note lands here as ONE log-level fact carrying a whole sentence. Reading it into
  // triples is not an optional extra step the user should have to remember: the note is the
  // TRANSPORT, and the facts inside it are the point. Extraction is therefore automatic, and
  // everything it reads out still arrives pending for review.
  //
  // Dynamically imported to keep the extraction pipeline (and the model backends behind it) out
  // of this module's static dependency graph — the workspace store is loaded on every page.
  void import('./note-extraction.svelte')
    .then((m) => m.extractCapturedNotes())
    .catch((err) => console.warn('[notes] automatic extraction failed:', err));

  /*
   * Verdicts LAST, and the order is the opposite of what looks natural (F199). A verdict names its
   * statement by triple, and the statement only exists once the row above has been imported — so
   * applying verdicts before the drain would match nothing on the very run that queued the work.
   * Failure here must not fail the drain: the proposals are already durable, and an unapplied
   * verdict stays in its journal for the next pass.
   */
  await drainWorkspaceDecisions().catch(
    (err) => { console.warn('[workspace] applying journalled decisions failed:', err); return 0; },
  );

  return written.length + captures.written;
}

/**
 * Flow a resolved partial-fact answer BACK to the waiting sub-agent (F32).
 * Appends one JSON line to knowledge.answers.jsonl in the workspace so an agent
 * polling that file can resume. No-op if no workspace is connected.
 */
export async function recordAnswer(answer: {
  subject: string; predicate: string; object: string;
  objectKind: 'iri' | 'literal'; agent?: string; question?: string;
}): Promise<void> {
  const existing = (await readFromWorkspace('knowledge.answers.jsonl')) ?? '';
  const line = JSON.stringify({ ...answer, answeredAt: new Date().toISOString() });
  await writeToWorkspace('knowledge.answers.jsonl', existing + line + '\n');
}

// ── Import KBs from workspace ────────────────────────────────────────────────

/** A `.ttl` discovered under the workspace, with its parsed metadata. */
type FolderEntry = { folderName: string; path: string[]; meta: KnowledgeBaseMeta };

/** Read a folder entry's TTL + assets (conventional folders carry binary assets;
 *  loose `.ttl` files anywhere are inline-only). */
async function readFolderData(
  folder: FolderEntry
): Promise<{ ttl: string; assets: Map<string, Uint8Array> } | null> {
  const conventional = folder.path.length === 3 && folder.path[0] === 'kbs';
  if (conventional) {
    const d = await readKnowledgeBaseFromFolder(folder.folderName);
    return d ? { ttl: d.ttl, assets: d.assets } : null;
  }
  const ttl = await readTtlByPath(folder.path);
  return ttl ? { ttl, assets: new Map<string, Uint8Array>() } : null;
}

/** Import ONE freshly-discovered folder as a new KB. Returns statements written,
 *  or 0 if empty/unreadable. */
async function importNewKnowledgeBase(folder: FolderEntry): Promise<number> {
  const data = await readFolderData(folder);
  if (!data?.ttl) return 0;
  const { ingestNewKb } = await import('./kb-import');
  const uri = `workspace://${folder.folderName}/${folder.folderName}.ttl`;
  const res = await ingestNewKb(data, folder.meta, uri);
  return res?.count ?? 0;
}

/** Re-import a changed folder into the EXISTING KB `kbId` (in place). */
async function updateExistingKnowledgeBase(kbId: string, folder: FolderEntry): Promise<number> {
  const data = await readFolderData(folder);
  if (!data?.ttl) return 0;
  const { ingestExistingKnowledgeBase: ingestExistingKb } = await import('./kb-import');
  const uri = `workspace://${folder.folderName}/${folder.folderName}.ttl`;
  return ingestExistingKb(kbId, data, folder.meta, uri);
}

/**
 * Import KBs found in the workspace folder that don't exist in IndexedDB.
 * Reads each kbs/{name}/{name}.ttl (or legacy kbs/{name}/kb.ttl), parses it,
 * creates a Dexie DB, and registers the KB. Returns names imported/skipped.
 */
export async function importKbsFromWorkspace(): Promise<{ imported: string[]; skipped: string[] }> {
  const folders = await listKbFolders();
  if (folders.length === 0) return { imported: [], skipped: [] };

  const { getRegistry, findKbByStableId } = await import('../storage/kb-registry');
  const registry = getRegistry();
  const existing = new Set(registry.map(e => e.name.toLowerCase()));
  const existingStableIds = new Set<string>();
  for (const e of registry) if (e.stableId) existingStableIds.add(e.stableId);

  const imported: string[] = [];
  const skipped: string[] = [];

  for (const folder of folders) {
    const { folderName, meta } = folder;
    if (existing.has(meta.name.toLowerCase()) || existing.has(folderName.toLowerCase())) {
      skipped.push(meta.name);
      continue;
    }
    if (meta.stableId && (existingStableIds.has(meta.stableId) || findKbByStableId(meta.stableId))) {
      skipped.push(meta.name);
      continue;
    }
    try {
      const count = await importNewKnowledgeBase(folder);
      if (count === 0) { skipped.push(`${meta.name} (empty)`); continue; }
      // Baseline the hash so the poll loop won't immediately re-import it.
      markWritten(folder.path.join('/'), (await readTtlByPath(folder.path)) ?? '');
      imported.push(`${meta.name} (${count} statements)`);
    } catch (err) {
      console.warn(`[workspace] Failed to import ${meta.name}:`, err);
      skipped.push(`${meta.name} (parse error)`);
    }
  }

  // A graph imported and then not grouped would appear under "Ungrouped" until the next scan.
  await syncFolderPaths();

  return { imported, skipped };
}

/**
 * Record WHERE each synced graph lives, so the graph list can be grouped by the folders the user
 * actually made (kb:graph-sets, F113 — the `folder` membership basis).
 *
 * The path is a CACHE, not a claim: a folder can be moved or the workspace unlinked without the
 * app noticing, so this is refreshed from discovery every time and nothing reads a file through it.
 * Matching is by stableId first — a graph that was renamed is still the same graph — and falls back
 * to name, which is all a graph written by hand may have.
 *
 * Returns how many registry rows were updated, so a caller can tell "nothing to do" from "did not
 * run" rather than reporting a silent success.
 */
export async function syncFolderPaths(): Promise<number> {
  if (!_handle) return 0;
  const folders = await listKbFolders();
  if (!folders.length) return 0;

  const { getRegistry, updateKbEntry } = await import('../storage/kb-registry');
  const registry = getRegistry();
  const byStableId = new Map(registry.filter((e) => e.stableId).map((e) => [e.stableId!, e]));
  const byName = new Map(registry.map((e) => [e.name.toLowerCase(), e]));

  let updated = 0;
  for (const folder of folders) {
    const entry =
      (folder.meta.stableId ? byStableId.get(folder.meta.stableId) : undefined) ??
      byName.get(folder.meta.name.toLowerCase()) ??
      byName.get(folder.folderName.toLowerCase());
    if (!entry) continue;
    // Directory only — the filename is not part of the grouping.
    const folderPath = folder.path.slice(0, -1).join('/');
    if (entry.folderPath === folderPath) continue;
    updateKbEntry(entry.id, { folderPath });
    updated++;
  }
  return updated;
}

// ── Pull: import new / update changed .ttl from disk ─────────────────────────

/**
 * Scan the linked folder for `.ttl` changes and reconcile them into IndexedDB:
 *  - a file with no matching KB → imported as a new KB;
 *  - a file whose content changed since we last saw it → re-imported into the
 *    existing KB (matched by stableId, else by name);
 *  - a file we ourselves just wrote (hash already seen) → skipped.
 * If the active KB is updated, its in-memory store is reloaded so the graph
 * reflects the change without a page reload.
 */
export async function pullFromWorkspace(): Promise<{ imported: string[]; updated: string[] }> {
  if (!_handle || pulling) return { imported: [], updated: [] };
  pulling = true;
  const imported: string[] = [];
  const updated: string[] = [];
  try {
    const folders = await listKbFolders();
    const { getRegistry, findKbByStableId, getCurrentKbId } = await import('../storage/kb-registry');
    const registry = getRegistry();
    const currentId = getCurrentKbId();
    let activeChanged = false;

    for (const folder of folders) {
      const key = folder.path.join('/');
      const ttl = await readTtlByPath(folder.path);
      if (!ttl) continue;
      const h = hashString(ttl);
      if (_seenHashes.get(key) === h) continue; // unchanged or our own write

      const match =
        (folder.meta.stableId
          ? (findKbByStableId(folder.meta.stableId) ?? registry.find(e => e.stableId === folder.meta.stableId))
          : undefined) ??
        registry.find(
          e =>
            e.name.toLowerCase() === folder.meta.name.toLowerCase() ||
            e.name.toLowerCase() === folder.folderName.toLowerCase()
        );

      try {
        if (match) {
          const count = await updateExistingKnowledgeBase(match.id, folder);
          if (count > 0) {
            updated.push(folder.meta.name);
            if (match.id === currentId) activeChanged = true;
          }
        } else {
          const count = await importNewKnowledgeBase(folder);
          if (count > 0) imported.push(folder.meta.name);
        }
        _seenHashes.set(key, h);
      } catch (err) {
        console.warn(`[workspace] pull failed for ${folder.meta.name}:`, err);
      }
    }
    persistSeenHashes();

    if (imported.length || updated.length) {
      _lastSyncTime = Date.now();
      _syncedKnowledgeBaseCount = folders.length;
      if (activeChanged) {
        const { loadAll } = await import('./kb.svelte');
        await loadAll();
      }
    }
  } finally {
    pulling = false;
  }
  return { imported, updated };
}

/** Manual "resync now": pull disk→app, then push app→disk. */
export async function resyncNow(): Promise<{ imported: string[]; updated: string[]; pushed: number }> {
  const pulled = await pullFromWorkspace();
  const pushed = await syncAllKbs();
  return { ...pulled, pushed };
}

// ── Polling ──────────────────────────────────────────────────────────────────

/**
 * Start the background poll loop (idempotent). No-op without a handle.
 *
 * THE TICK DRAINS PENDING TOO, and until 2026-08-26 it did not. pullFromWorkspace only reads
 * kbs/*.ttl, so a row appended to knowledge.pending.jsonl by anything OUTSIDE the browser — an
 * agent, a scheduled job, an n8n workflow relaying a note dictated into a phone — arrived only
 * when the app was reloaded or /review was opened by hand. Leave the app open on the graph and
 * a captured note simply never showed up, which reads exactly like the capture having failed.
 *
 * Sequenced rather than fired in parallel: the TTL pull can replace a graph wholesale, and
 * importing notes into a graph that is about to be overwritten wastes the import. Errors are
 * caught here because an unhandled rejection inside setInterval is invisible AND leaves the
 * user with a silently dead sync.
 */
export function startWorkspacePolling(ms: number = POLL_INTERVAL_MS): void {
  if (pollTimer || !_handle || typeof setInterval === 'undefined') return;
  // Pull graph TTLs AND drain the proposal queue. The poll used to do only the first, so a note
  // dictated into a ring reached knowledge.pending.jsonl on disk and then sat there until the
  // next page load or a manual refresh — the app was polling a folder while ignoring the one file
  // in it that changes most. Two of three dictated notes were lost this way on 2026-08-27; they
  // were never lost, just never picked up.
  // AND A FAILED CYCLE MUST SAY SO. Neither half is infallible — the drain rejects on a database
  // error or an acknowledgement write that did not land — and without a catch that rejection is
  // unhandled, so the one signal that capture is broken is a console message nobody wrote. The
  // timer itself survives either way; what is lost is the diagnostic, which on this path is the
  // difference between a note that failed loudly and a note that appears never to have arrived.
  pollTimer = setInterval(() => {
    void pullFromWorkspace()
      .then(() => drainAndImportPending())
      .then(() => backfillOpenSplats())
      .catch((e) => console.warn('[workspace] poll cycle failed:', e));
  }, ms);
}

export function stopWorkspacePolling(): void {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

/** Toggle auto-sync (persisted). Starts/stops polling to match. */
export function setAutoSync(on: boolean): void {
  _autoSyncEnabled = on;
  if (typeof localStorage !== 'undefined') localStorage.setItem(AUTOSYNC_KEY, on ? 'true' : 'false');
  if (on) { if (_handle) { void pullFromWorkspace().finally(() => startWorkspacePolling()); } }
  else stopWorkspacePolling();
}

/** TEST ONLY: link an already-obtained handle (e.g. an OPFS dir) without the
 *  native picker, so folder sync can be exercised in Playwright/headless. */
export function __linkHandleForTest(handle: FileSystemDirectoryHandle): void {
  _handle = handle;
  name = handle.name;
  state = 'connected';
}

// DEV/test-only: expose the sync internals on window so Playwright can exercise
// the two-way folder sync against a real (OPFS) directory handle — the native
// showDirectoryPicker can't be driven headless. Never attached in production.
if (typeof window !== 'undefined' && import.meta.env?.DEV) {
  (window as unknown as { __reckonsWorkspace?: unknown }).__reckonsWorkspace = {
    __linkHandleForTest, pullFromWorkspace, resyncNow,
    workspaceState, workspaceName, syncedKbCount, autoSyncEnabled, setAutoSync,
    // The pending drain is the review pipeline's entry point and its failure mode is SILENT —
    // a graph-target mismatch returns 0 and still looks like a successful drain. Exposed so a
    // browser test can assert rows actually arrive, per graph, rather than trusting unit tests
    // over a path whose real inputs are a directory handle and a `?kb=` id.
    drainWorkspacePending, drainAndImportPending, drainWorkspaceDecisions, backfillOpenSplats,
  };
}

// ── Model folder persistence ────────────────────────────────────────────────
//
// Models downloaded to the browser Cache API can also be saved to
// models/{repo-folder}/ in the workspace. When the cache is cleared,
// the app can restore from the workspace folder instead of re-downloading.

/**
 * Sanitize a HuggingFace repo ID into a safe folder name.
 * e.g. "onnx-community/Qwen2.5-0.5B-Instruct" → "onnx-community--Qwen2.5-0.5B-Instruct"
 */
function modelFolderName(repo: string): string {
  return repo.replace(/\//g, '--');
}

/**
 * Write a single model file to the workspace models/ directory.
 * Path is relative to the model repo (e.g. "onnx/model_q4.onnx").
 */
export async function writeModelFile(
  repo: string,
  filePath: string,
  data: ArrayBuffer
): Promise<void> {
  if (!_handle) return;
  try {
    const modelsDir = await getOrCreateDir(_handle, 'models');
    const repoDir = await getOrCreateDir(modelsDir, modelFolderName(repo));

    // Handle nested paths like "onnx/model_q4.onnx" or "voices/af_heart.bin"
    const segments = filePath.split('/');
    let dir = repoDir;
    for (let i = 0; i < segments.length - 1; i++) {
      dir = await getOrCreateDir(dir, segments[i]);
    }

    const fileName = segments[segments.length - 1];
    const fh = await dir.getFileHandle(fileName, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  } catch (e) {
    console.warn(`[workspace] Model file write failed for "${repo}/${filePath}":`, e);
  }
}

/**
 * Read a single model file from the workspace models/ directory.
 * Returns null if not found or no workspace connected.
 */
export async function readModelFile(
  repo: string,
  filePath: string
): Promise<ArrayBuffer | null> {
  if (!_handle) return null;
  try {
    const modelsDir = await _handle.getDirectoryHandle('models');
    const repoDir = await modelsDir.getDirectoryHandle(modelFolderName(repo));

    const segments = filePath.split('/');
    let dir: FileSystemDirectoryHandle = repoDir;
    for (let i = 0; i < segments.length - 1; i++) {
      dir = await dir.getDirectoryHandle(segments[i]);
    }

    const fileName = segments[segments.length - 1];
    const fh = await dir.getFileHandle(fileName);
    const file = await fh.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

/**
 * Check which model files exist in the workspace models/ directory.
 * Returns an array of file paths that are present.
 */
export async function listModelFiles(repo: string, filePaths: string[]): Promise<string[]> {
  if (!_handle) return [];
  try {
    const modelsDir = await _handle.getDirectoryHandle('models');
    const repoDir = await modelsDir.getDirectoryHandle(modelFolderName(repo));

    const found: string[] = [];
    for (const fp of filePaths) {
      try {
        const segments = fp.split('/');
        let dir: FileSystemDirectoryHandle = repoDir;
        for (let i = 0; i < segments.length - 1; i++) {
          dir = await dir.getDirectoryHandle(segments[i]);
        }
        await dir.getFileHandle(segments[segments.length - 1]);
        found.push(fp);
      } catch {
        // file doesn't exist
      }
    }
    return found;
  } catch {
    return []; // models/ or repo dir doesn't exist
  }
}

// ── Source reference copies (F122) ──────────────────────────────────────────
// The LAST REVIEWED text of each watched source, so a refresh can ask "did this actually
// change?" before paying an extractor to find out. One slot per source, overwritten — no
// history, because a source copy is a re-fetchable diff baseline and the graph already carries
// full revertable history far more compactly (see rdf/source-cache.ts for the reasoning).
//
// Callers pass the NORMALIZED extraction, never raw HTML: nav, ads, analytics tags and
// relative timestamps differ between two fetches of an identical article, so an HTML baseline
// would report a change on nearly every poll.
//
// These files sync (they live in the workspace) but must NEVER be published — copying retained
// third-party documents to your own cloud is personal use; shipping them inside a shared graph
// package is redistribution of someone else's content.

/** Directory name under the workspace root. Excluded from graph packages by construction. */
export const SOURCES_DIR = CORPUS_DIR;

/**
 * One file per source id. Ids are app-generated, but this builds a path in the user's own
 * folder, so sanitize regardless. Dots are dropped along with separators so no id can produce
 * a '..' segment. Sanitizing can in principle collapse two distinct ids onto one name — which
 * would silently cross-contaminate baselines — so an id that was actually altered gets a short
 * deterministic suffix. Well-formed ids are the common case and stay readable, because this
 * folder is meant to be inspectable by a human.
 */
function sourceFileName(sourceId: string): string {
  const safe = sourceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (safe === sourceId) return `${safe}.json`;
  let h = 5381;
  for (let i = 0; i < sourceId.length; i++) h = ((h << 5) + h + sourceId.charCodeAt(i)) >>> 0;
  return `${safe}-${h.toString(36)}.json`;
}

/**
 * Retain a reviewed copy. Call this when a review is SETTLED, never when a fetch completes —
 * a baseline that advanced on fetch would silently swallow changes the user never saw.
 *
 * Returns the baseline actually stored (its `text` is null when the body exceeded the cap),
 * or null when there is no workspace or the content must not be retained.
 */
export async function writeSourceBaseline(
  sourceId: string,
  normalizedText: string,
  reviewedAt: number = Date.now()
): Promise<SourceBaseline | null> {
  if (!_handle) return null;

  // A document the classifier blocks must not be quietly persisted to the user's folder.
  // This is a NEW retention path that the addStatements filter does not cover, and it would
  // write exactly the material that filter exists to keep out. Refusing is a valid outcome.
  if (classifyText(normalizedText).rating === 'blocked') {
    console.warn(`[workspace] Source baseline not retained for "${sourceId}": content policy.`);
    return null;
  }

  try {
    const baseline = await makeBaseline(sourceId, normalizedText, reviewedAt);
    const dir = await getOrCreateDir(_handle, SOURCES_DIR);
    const fh = await dir.getFileHandle(sourceFileName(sourceId), { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(baseline));
    await w.close();
    return baseline;
  } catch (e) {
    console.warn(`[workspace] Source baseline write failed for "${sourceId}":`, e);
    return null;
  }
}

/** Read the retained baseline for a source, or null if there isn't one. */
export async function readSourceBaseline(sourceId: string): Promise<SourceBaseline | null> {
  if (!_handle) return null;
  try {
    const dir = await _handle.getDirectoryHandle(SOURCES_DIR);
    const fh = await dir.getFileHandle(sourceFileName(sourceId));
    const raw = await (await fh.getFile()).text();
    let parsed: Partial<SourceBaseline>;
    try {
      parsed = JSON.parse(raw) as Partial<SourceBaseline>;
    } catch {
      // A file that EXISTS but cannot be read is not the same as no baseline, even though both
      // degrade to a full re-extract. Staying silent would let a source re-extract on every poll
      // forever with nothing to explain why, so say it happened.
      console.warn(`[workspace] Source baseline for "${sourceId}" is unreadable — treating as absent.`);
      return null;
    }
    // Hand-editable file in a user's folder — validate rather than trusting the shape.
    if (typeof parsed?.hash !== 'string' || typeof parsed?.sourceId !== 'string') {
      console.warn(`[workspace] Source baseline for "${sourceId}" has an unexpected shape — treating as absent.`);
      return null;
    }
    return {
      sourceId: parsed.sourceId,
      hash: parsed.hash,
      bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
      text: typeof parsed.text === 'string' ? parsed.text : null,
      reviewedAt: typeof parsed.reviewedAt === 'number' ? parsed.reviewedAt : 0
    };
  } catch {
    return null; // no sources/ dir, no file, or unreadable — all mean "no baseline"
  }
}

/**
 * The gate a refresh runs before extracting. Fetch, normalize, then ask this.
 * With no workspace connected there is nowhere to retain a baseline, so every refresh reports
 * 'no-baseline' and behaves exactly as it does today — degraded, but never wrong.
 */
export async function classifySourceChange(
  sourceId: string,
  normalizedText: string
): Promise<CacheDecision> {
  const baseline = await readSourceBaseline(sourceId);
  return classifyChange(baseline, await hashSourceText(normalizedText), normalizedText);
}

/** Drop a source's retained copy — on unsubscribe, or when the user clears cached content. */
export async function removeSourceBaseline(sourceId: string): Promise<void> {
  if (!_handle) return;
  try {
    const dir = await _handle.getDirectoryHandle(SOURCES_DIR);
    await dir.removeEntry(sourceFileName(sourceId));
  } catch {
    // Already absent is the desired end state.
  }
}

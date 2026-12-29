/**
 * Backend-agnostic KB import/reconcile.
 *
 * Turns a graph's TTL (+ binary sidecar assets) into a KB in IndexedDB, either
 * as a fresh KB or by replacing an existing one in place. Shared by every sync
 * backend — the local File System Access folder (workspace.svelte.ts) and the
 * Google Drive folder (drive-sync.svelte.ts) — so they reconcile identically
 * and only differ in how they read/write files.
 */
import { db, KBaseDB, DEFAULT_SETTINGS } from '../storage/db';
import type { Statement, Source } from '../rdf/types';

/**
 * Base64 of a byte array, in slices. `String.fromCharCode(...bytes)` passes every byte as an argument and throws
 * RangeError once a file is a few hundred KB, so an icon of 100 KB+ could not be imported (found 2026-11-26 by F312,
 * whose candidate pictures are 0.5 MB PNGs).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export type KnowledgeBaseImportMeta = { name: string; stableId?: string };
export type KnowledgeBaseImportData = { ttl: string; assets: Map<string, Uint8Array> };

/** A per-entity asset override decoded from the sidecar bytes, ready to write. */
type DecodedAsset =
  | { kind: 'gif'; id: string; blob: Blob; filename: string }
  | { kind: 'glb'; id: string; url: string }
  | { kind: 'icon'; id: string; url: string }
  | { kind: 'splat'; id: string; bytes: Uint8Array };

/**
 * Parse TTL + assets into `target`, REPLACING its statements/sources.
 *
 * LOSSLESS + NON-DESTRUCTIVE (F107.4): a full annotated export (`toTurtleFull`) round-trips
 * with every status (pending, rejected, superseded, …) and its provenance intact; a plain
 * external/legacy TTL still imports as confirmed knowledge. Before the replace, the KB's
 * current state is captured as a recovery snapshot, and the clear+repopulate runs in one Dexie
 * transaction so a mid-write failure rolls back instead of leaving a half-cleared KB.
 *
 * Used for a fresh KB (empty target) and to update one whose file changed. Returns the number
 * of statements written (0 for an empty/unparseable graph).
 */
export async function populateKbFromTtl(
  target: KBaseDB,
  name: string,
  sourceUri: string,
  ttl: string,
  assets: Map<string, Uint8Array>,
  opts: {
    /**
     * Import a plain TTL as REVIEW WORK rather than as settled knowledge.
     *
     * A plain file carries no review state, so the default treats it as confirmed — correct for a
     * legacy or external graph you are adopting wholesale. It is wrong for a graph you want to
     * READ THROUGH: a demo, a draft, or anything arriving from someone else that you intend to
     * judge fact by fact. Measured 2026-08-21: the F139 demo graphs import 87 plain triples, so
     * arriving via workspace sync they landed confirmed and the review tree correctly showed
     * nothing — the fixtures only ever worked through /ingest, which keeps them pending.
     *
     * Ignored for an ANNOTATED file: that one already states each statement's real status, and
     * overriding it would destroy the review state the annotation exists to carry.
     */
    asPending?: boolean;
  } = {},
): Promise<number> {
  const { importTurtleFull } = await import('../rdf/import-ttl');
  const { v4: uuid } = await import('uuid');

  const { statements: rawStmts, sources: rawSources, cleanImportCount, chunks: rawChunks = [], chunkVersions } = await importTurtleFull(ttl, { name });
  if (rawStmts.length === 0) return 0;

  const now = Date.now();

  // Decide what to write. An annotated file (no plain-triple fallback ran) carries real review
  // state and provenance — preserve them verbatim. A plain/legacy/external file has none, so
  // keep the historical behavior of treating it as confirmed knowledge under one synthetic
  // source; trusting the fallback's `pending` default would wrongly flip legacy files to pending.
  const isAnnotated = cleanImportCount === 0;

  let outStatements: Statement[];
  let outSources: Source[];

  if (isAnnotated) {
    outSources = rawSources;
    outStatements = rawStmts;
  } else {
    const sourceId = uuid();
    outSources = [{
      id: sourceId,
      title: name,
      uri: sourceUri,
      kind: 'document',
      trustLevel: 'trusted',
      ingestedAt: now,
    }];
    outStatements = rawStmts.map((s) => ({
      ...s,
      id: uuid(),
      sourceId,
      g: { kind: 'iri' as const, value: `urn:kbase:source/${sourceId}` },
      status: (opts.asPending ? 'pending' : 'confirmed') as 'pending' | 'confirmed',
      createdAt: now,
      updatedAt: now,
    }));
  }

  // F58.9.20: a splat file in the folder that no live fact names is proposed, never confirmed.
  if (assets.size > 0 && outSources.length > 0) {
    const { synthesizeSplatFacts } = await import('../storage/splat-folder');
    outStatements = [...outStatements, ...synthesizeSplatFacts(outStatements, assets.keys(), outSources[0].id, uuid, now)];
  }

  // Decode binary assets OUTSIDE the transaction (btoa/Blob work is not a Dexie op).
  const decoded: DecodedAsset[] = [];
  if (assets.size > 0) {
    const { parseAssetRefs, isAssetPath, extToMime } = await import('../storage/kb-assets');
    for (const ref of parseAssetRefs(ttl)) {
      if (!isAssetPath(ref.value)) continue;
      const bytes = assets.get(ref.value);
      if (!bytes) continue;
      if (ref.category === 'previews') {
        const filename = ref.value.split('/').pop() ?? 'preview';
        decoded.push({ kind: 'gif', id: ref.entityIri, filename, blob: new Blob([bytes.buffer as ArrayBuffer], { type: extToMime(ref.value) }) });
      } else if (ref.category === 'models') {
        const b64 = bytesToBase64(bytes);
        decoded.push({ kind: 'glb', id: ref.entityIri, url: `data:model/gltf-binary;base64,${b64}` });
      } else if (ref.category === 'icons') {
        const b64 = bytesToBase64(bytes);
        decoded.push({ kind: 'icon', id: ref.entityIri, url: `data:${extToMime(ref.value)};base64,${b64}` });
      }
    }
  }

  // Imported splat files (F58.9.7): assets/splats/<id> goes back to IndexedDB under the name the
  // space's statements already use (asset:splat/<id>).
  for (const [path, bytes] of assets) {
    const m = /^assets\/splats\/([A-Za-z0-9_-]+\.(?:ply|spz|sog|glb))$/.exec(path);
    if (m) decoded.push({ kind: 'splat', id: m[1], bytes });
  }

  // Build the pre-replace recovery snapshot BEFORE the transaction (serialization awaits would
  // otherwise commit the transaction early), then persist it inside the same atomic replace.
  const { buildKbSnapshot, pruneSnapshots } = await import('../storage/kb-snapshots');
  const snapshot = await buildKbSnapshot(target, `reconcile: ${sourceUri}`);

  await target.transaction(
    'rw',
    [target.statements, target.sources, target.entityGifs, target.glbOverrides, target.icon2dOverrides, target.kbSnapshots, target.splatFiles],
    async () => {
      if (snapshot) await target.kbSnapshots.put(snapshot);
      await target.statements.clear();
      await target.sources.clear();
      await target.sources.bulkPut(outSources);
      await target.statements.bulkPut(outStatements);
      for (const a of decoded) {
        if (a.kind === 'gif') await target.entityGifs.put({ id: a.id, blob: a.blob, filename: a.filename });
        else if (a.kind === 'splat') await target.splatFiles.put({ id: a.id, blob: new Blob([a.bytes.buffer as ArrayBuffer]), filename: a.id, size: a.bytes.length, importedAt: now });
        else if (a.kind === 'glb') await target.glbOverrides.put({ id: a.id, url: a.url });
        else await target.icon2dOverrides.put({ id: a.id, url: a.url });
      }
    }
  );

  // Prune old snapshots after the atomic replace has committed (housekeeping, not safety-critical).
  if (snapshot) await pruneSnapshots(target, target.name).catch(() => {});

  // F107.10.3: passages that travel in the saved file are kept where the Source View looks. A failure
  // here never fails the import: the claims are already in.
  if (rawChunks.length > 0) {
    try {
      const { adoptSpacePassages } = await import('./source-corpus');
      const report = await adoptSpacePassages(rawChunks, chunkVersions, outSources);
      if (report && report.skipped.length > 0) console.warn('[import] passages not kept:', report.skipped);
    } catch (e) {
      console.warn('[import] passages not kept:', e);
    }
  }

  return outStatements.length;
}

/** Create a brand-new KB from graph data. Returns the new KB id + statement count. */
export async function ingestNewKb(
  data: KnowledgeBaseImportData,
  meta: KnowledgeBaseImportMeta,
  sourceUri: string,
  opts: { asPending?: boolean } = {},
): Promise<{ kbId: string; count: number } | null> {
  if (!data.ttl) return null;
  const { createKb, registerStableId, getRegistry } = await import('../storage/kb-registry');
  // Adopt the file's stable id only if no other space already holds it: importing the same graph
  // twice, or a copy of one, would otherwise give two spaces one id, and a jump to it could land on
  // either. (Seen in the code, not in anyone's data: a suspected case on 2026-09-29 turned out to be
  // two different ids sharing a 24-character prefix.) A space created here always gets an id.
  const taken = !!meta.stableId && getRegistry().some((k) => k.stableId === meta.stableId);
  const { v4: uuid } = await import('uuid');
  const stableId = meta.stableId && !taken ? meta.stableId : uuid();
  if (taken) console.warn(`[import] "${meta.name}" carries the stable id of a space already here; it was given a new one.`);
  const newKb = createKb(meta.name);
  const tempDb = new KBaseDB(newKb.id);
  try {
    await tempDb.open();
    await tempDb.settings.put({ ...DEFAULT_SETTINGS, kbTitle: meta.name });
    const count = await populateKbFromTtl(tempDb, meta.name, sourceUri, data.ttl, data.assets, opts);
    await tempDb.settings.update('main', { kbStableId: stableId });
    registerStableId(newKb.id, stableId, count);
    return { kbId: newKb.id, count };
  } finally {
    if (tempDb !== db) tempDb.close();
  }
}

/** Replace an existing KB's data in place. Returns the statement count. */
export async function ingestExistingKnowledgeBase(
  kbId: string,
  data: KnowledgeBaseImportData,
  meta: KnowledgeBaseImportMeta,
  sourceUri: string,
  opts: { asPending?: boolean } = {},
): Promise<number> {
  if (!data.ttl) return 0;
  const target = kbId === db.name ? db : new KBaseDB(kbId);
  try {
    if (target !== db) await target.open();
    return await populateKbFromTtl(target, meta.name, sourceUri, data.ttl, data.assets, opts);
  } finally {
    if (target !== db) target.close();
  }
}

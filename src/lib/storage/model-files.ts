/**
 * 3D models kept as files (F321.3). A generated GLB is 16 to 21 MB; as a data: address inside a statement it
 * would be a 28 MB text held in memory for every place that names it. So, like an imported scan (splat-files.ts),
 * the file sits in this browser's `splatFiles` table and a statement refers to it as `asset:model/<id>.glb`.
 * It travels with a saved copy under `assets/splats/`, the folder that table already has.
 */
import { db as defaultDb, type KBaseDB } from './db';
import { sha256Hex } from '$lib/generation/protocol';

export const LOCAL_MODEL_PREFIX = 'asset:model/';
const ID = /^[0-9a-f]{32}\.glb$/;
export const localModelId = (url: string): string | null => {
  const id = url.startsWith(LOCAL_MODEL_PREFIX) ? url.slice(LOCAL_MODEL_PREFIX.length) : '';
  return ID.test(id) ? id : null;
};

/** Check that the bytes are a complete GLB 2.0 file, keep them, and return the reference to write down. */
export async function storeModelFile(file: Blob & { name?: string }, database: KBaseDB = defaultDb): Promise<string> {
  const bytes = await file.arrayBuffer();
  const head = new DataView(bytes);
  if (bytes.byteLength < 20 || head.getUint32(0, true) !== 0x46546c67 || head.getUint32(4, true) !== 2 || head.getUint32(8, true) !== bytes.byteLength) {
    throw new Error('The file is not a complete GLB model.');
  }
  const id = `${(await sha256Hex(bytes)).slice(0, 32)}.glb`;
  if (!(await database.splatFiles.get(id))) {
    await database.splatFiles.put({ id, blob: new Blob([bytes], { type: 'model/gltf-binary' }), filename: file.name ?? id, size: bytes.byteLength, importedAt: Date.now() });
  }
  return LOCAL_MODEL_PREFIX + id;
}

/** An address the 3D loader can open. The caller releases it once the model is read. */
export async function openModelUrl(url: string, database: KBaseDB = defaultDb): Promise<{ url: string; release: () => void }> {
  if (!url.startsWith(LOCAL_MODEL_PREFIX)) return { url, release: () => {} };
  const id = localModelId(url);
  const row = id ? await database.splatFiles.get(id) : undefined;
  if (!row) throw new Error('This model file is not in this browser.');
  const opened = URL.createObjectURL(row.blob);
  return { url: opened, release: () => URL.revokeObjectURL(opened) };
}

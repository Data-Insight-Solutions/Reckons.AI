/** One file for one 3D object (F307.1): puts the parts of a glTF into a GLB, and says whether a file from elsewhere is a whole GLB. */
const MAGIC = 0x46546c67, JSON_PART = 0x4e4f534a, BIN_PART = 0x004e4942;
export const MOST_BYTES = 40_000_000;
interface Gltf { asset?: { version?: string }; buffers?: { byteLength: number; uri?: string }[]; bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[]; images?: { uri?: string; bufferView?: number; mimeType?: string }[] }
const up4 = (n: number) => (n + 3) & ~3;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** `files` are the parts by the name that the glTF calls them; the glTF itself is ''. */
export function packGlb(files: ReadonlyMap<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const g = JSON.parse(new TextDecoder().decode(files.get('') ?? new Uint8Array())) as Gltf, chunks: { at: number; data: Uint8Array }[] = []; let size = 0;
  const part = (uri: string) => { const f = files.get(uri) ?? files.get(decodeURIComponent(uri)); if (!f) throw new Error('A part of this object is missing.'); return f; };
  const add = (data: Uint8Array) => { const at = size; chunks.push({ at, data }); size = up4(size + data.length); return at; };
  const starts = (g.buffers ?? []).map((b) => add(part(b.uri ?? '')));
  g.bufferViews = (g.bufferViews ?? []).map((v) => ({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + starts[v.buffer] }));
  g.images = g.images?.map(({ uri, ...rest }) => {
    if (!uri) return rest; const data = part(uri), mimeType = rest.mimeType ?? TYPES[uri.split('.').pop()!.toLowerCase()]; if (!mimeType) throw new Error('A picture of this object has a type that is not known here.');
    return { ...rest, mimeType, bufferView: g.bufferViews!.push({ buffer: 0, byteOffset: add(data), byteLength: data.length }) - 1 };
  });
  g.buffers = [{ byteLength: size }];
  const words = new TextEncoder().encode(JSON.stringify(g)), head = up4(words.length), out = new Uint8Array(28 + head + size), v = new DataView(out.buffer);
  [MAGIC, 2, out.length, head, JSON_PART].forEach((n, i) => v.setUint32(i * 4, n, true)); out.fill(0x20, 20, 20 + head); out.set(words, 20);
  v.setUint32(20 + head, size, true); v.setUint32(24 + head, BIN_PART, true); for (const c of chunks) out.set(c.data, 28 + head + c.at);
  return out;
}

/** The reason why this file cannot be used, or ''. */
export function wrongWith(file: Uint8Array): string {
  if (file.length > MOST_BYTES) return `This file is ${Math.round(file.length / 1e6)} MB. The most that fits here is ${MOST_BYTES / 1e6} MB, so pick a smaller version of it.`;
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 20 || v.getUint32(0, true) !== MAGIC) return 'This is not a GLB file. Most libraries offer GLB beside the other types. A ZIP has to be opened first.';
  if (v.getUint32(4, true) !== 2 || v.getUint32(8, true) !== file.length || 20 + v.getUint32(12, true) > file.length) return 'This GLB file is damaged or not complete. Download it once more.';
  try {
    const g = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + v.getUint32(12, true)))) as Gltf;
    if ([...(g.buffers ?? []), ...(g.images ?? [])].some((x) => x.uri && !x.uri.startsWith('data:'))) return 'This file needs other files beside it. Pick the version that has everything in one GLB.';
  } catch { return 'This GLB file is damaged or not complete. Download it once more.'; }
  return '';
}
export function asDataUrl(file: Uint8Array<ArrayBuffer>): Promise<string> {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(new Error('The file could not be read.')); r.readAsDataURL(new Blob([file], { type: 'model/gltf-binary' })); });
}

/** How wide the largest side of an object is on the canvas, about as large as the other things there. */
export const ON_CANVAS = 2.2;
/** The same GLB, moved to the middle and scaled. Libraries keep real sizes, so a lantern would be a speck and a tree would cover everything. */
export function resized(file: Uint8Array, center: readonly [number, number, number], scale: number): Uint8Array<ArrayBuffer> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), n = v.getUint32(12, true), rest = file.subarray(20 + n);
  const g = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + n))) as { nodes?: unknown[]; scenes?: { nodes?: number[] }[] };
  for (const s of g.scenes ?? []) if (s.nodes?.length) s.nodes = [(g.nodes ??= []).push({ name: 'size', children: s.nodes, scale: [scale, scale, scale], translation: center.map((c) => -c * scale) }) - 1];
  const words = new TextEncoder().encode(JSON.stringify(g)), head = up4(words.length), out = new Uint8Array(20 + head + rest.length), w = new DataView(out.buffer);
  [MAGIC, 2, out.length, head, JSON_PART].forEach((x, i) => w.setUint32(i * 4, x, true)); out.fill(0x20, 20, 20 + head); out.set(words, 20); out.set(rest, 20 + head);
  return out;
}

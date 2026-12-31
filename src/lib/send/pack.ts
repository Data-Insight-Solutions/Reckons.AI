/**
 * A book, a game or a meme that goes from one person to another, without an account, a registry or a server in between (F294.14).
 * MATT, 2026-12-30: "no public registry, skip the paperwork … family and friends through a messenging tool".
 *
 * As a link, everything is after the #. A browser never sends that part to a website, so only the people who have the
 * link can open it. As a file, the same letters sit in the head of a plain web page.
 */
export type Made = 'book' | 'game' | 'meme';
/** Letters in a link. Longer ones get cut off by some messengers. */
export const LINK = 6000;
const MOST = 24_000_000;

async function through(bytes: Uint8Array, by: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = []; let size = 0; const r = new Response(bytes as BodyInit).body!.pipeThrough(by as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  for (;;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > most) { void r.cancel(); throw new Error('That is too large to open.'); } parts.push(value); }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all;
}
export async function pack(what: unknown): Promise<string> {
  const b = await through(new TextEncoder().encode(JSON.stringify(what)), new CompressionStream('deflate-raw'), MOST); let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** What was packed, as it came. The caller checks every part of it, because anybody can write a link. */
export async function unpack(letters: string): Promise<unknown> {
  try { const b = Uint8Array.from(atob(letters.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)); return JSON.parse(new TextDecoder().decode(await through(b, new DecompressionStream('deflate-raw'), MOST))); }
  catch { throw new Error('This link or file is not complete. Ask for it once more.'); }
}
export const PAGE: Record<Made, string> = { book: '/book', game: '/interact', meme: '/meme' };
export const linkFor = (kind: Made, letters: string, origin: string) => { const l = `${origin}${PAGE[kind]}#${kind}=${letters}`; return l.length <= LINK ? l : null; };
export const inHash = (kind: Made, hash: string) => new RegExp(`^#${kind}=([\\w-]+)$`).exec(hash)?.[1] ?? '';
export const tag = (kind: Made, letters: string) => `<meta name="reckons-${kind}" content="${letters}">`;
export const inFile = (kind: Made, html: string) => new RegExp(`<meta name="reckons-${kind}" content="([\\w-]+)">`).exec(html)?.[1] ?? '';
export async function openFile(kind: Made, f: File): Promise<unknown> { if (f.size > 40_000_000) throw new Error('That file is too large.'); const l = inFile(kind, await f.text()); if (!l) throw new Error(`There is no ${kind} from Reckons.AI in that file.`); return unpack(l); }

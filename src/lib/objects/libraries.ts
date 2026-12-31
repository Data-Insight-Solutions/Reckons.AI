/**
 * The libraries of ready-made 3D objects (F307.1), free and paid. MATT, 2026-12-31: "Within the plugin library we need free and
 * paid object library services as options to connect."
 *
 * What each one allows was read on 2026-12-31. Poly Haven: an open API with no account, business use allowed, CC0 objects; an app
 * that shows its content names it. Sketchfab: anybody may search, but a download is for a person who is signed in there, so the
 * file is fetched on their own site and added here. The shops and the other free libraries have no open API that we could find,
 * so those work by file too. Nothing here signs in to a shop or buys anything.
 */
import type { PluginId } from '$lib/plugins/library';

export interface License { name: string; url: string; /** The maker has to be named wherever it is shown. */ credit: boolean }
export const CC0: License = { name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', credit: false };
export interface Found {
  id: string; name: string; maker: string; license: License;
  /** Its page at the library. */ page: string; picture: string; triangles: number; bytes?: number;
}
export type LibraryId = Extract<PluginId, 'poly-haven' | 'sketchfab' | 'free-objects' | '3d-shops'>;
export interface Shop { name: string; url: string; /** Known for sure, and otherwise the person says it. */ license?: License }
export const LIBRARIES: Record<LibraryId, { name: string; how: 'here' | 'there' | 'file'; shops?: Shop[] }> = {
  'poly-haven': { name: 'Poly Haven', how: 'here' },
  sketchfab: { name: 'Sketchfab', how: 'there' },
  'free-objects': { name: 'Free libraries', how: 'file', shops: [
    { name: 'Free Tree', url: 'https://freetreemodels.com', license: { name: 'Free Tree Output License 1.0', url: 'https://freetreemodels.com/?legal=terms', credit: false } },
    { name: 'Poly Pizza', url: 'https://poly.pizza' }, { name: 'Kenney', url: 'https://kenney.nl/assets' }, { name: 'Quaternius', url: 'https://quaternius.com' },
  ] },
  '3d-shops': { name: 'Shops', how: 'file', shops: [{ name: 'Fab', url: 'https://www.fab.com' }, { name: 'CGTrader', url: 'https://www.cgtrader.com' }, { name: 'TurboSquid', url: 'https://www.turbosquid.com' }] },
};
export const LIBRARY_IDS = Object.keys(LIBRARIES) as LibraryId[];

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const at = (v: unknown, hosts: RegExp): string => { try { const u = new URL(text(v)); return u.protocol === 'https:' && hosts.test(u.hostname) ? u.href : ''; } catch { return ''; } };
type Row = Record<string, unknown>;
const row = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});

async function json(url: string, who: string): Promise<unknown> {
  let r: Response;
  try { r = await fetch(url, { credentials: 'omit' }); } catch { throw new Error(`${who} did not answer. Check the connection and try again.`); }
  if (!r.ok) throw new Error(r.status === 429 ? `${who} asks us to slow down. Try again in a minute.` : `${who} answered with an error (${r.status}). Try again later.`);
  return r.json();
}

/** The whole list of Poly Haven, as things that can be searched here. The search words never leave this device. */
export function polyHavenList(raw: unknown): (Found & { words: string })[] {
  return Object.entries(row(raw)).filter(([id]) => /^[\w-]+$/.test(id)).map(([id, v]) => {
    const a = row(v), name = text(a.name) || id;
    return { id, name, maker: Object.keys(row(a.authors)).join(', ') || 'Poly Haven', license: CC0, page: `https://polyhaven.com/a/${id}`, picture: at(a.thumbnail_url, /(^|\.)polyhaven\.(com|org)$/), triangles: count(a.polycount),
      words: [name, ...list(a.tags), ...list(a.categories), text(a.category), text(a.description)].join(' ').toLowerCase() };
  });
}
/** Every word has to be found. A word in the name counts most. */
export function match<T extends { name: string; words: string }>(all: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), score = (x: T) => words.filter((w) => x.name.toLowerCase().includes(w)).length;
  return all.filter((x) => words.every((w) => x.words.includes(w))).map((x, i) => ({ x, i, n: score(x) })).sort((a, b) => b.n - a.n || a.i - b.i).map((r) => r.x);
}
let haven: Promise<(Found & { words: string })[]> | undefined;
export async function searchPolyHaven(query: string): Promise<Found[]> {
  haven ??= json('https://api.polyhaven.com/assets?t=models', 'Poly Haven').then(polyHavenList);
  try { return match(await haven, query); } catch (e) { haven = undefined; throw e; }
}

/** Only licenses that also allow business use and changes. The others would be a trap for somebody who publishes later. */
const OPEN: Record<string, License> = {
  'CC0 Public Domain': CC0,
  'CC Attribution': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: true },
  'CC Attribution-ShareAlike': { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', credit: true },
};
export function sketchfabList(raw: unknown): Found[] {
  const results = row(raw).results;
  return (Array.isArray(results) ? results : []).flatMap((v): Found[] => {
    const m = row(v), license = OPEN[text(row(m.license).label)], user = row(m.user), page = at(m.viewerUrl, /(^|\.)sketchfab\.com$/), name = text(m.name);
    if (!license || !page || !name || m.isAgeRestricted === true || m.isDownloadable !== true) return [];
    const images = row(m.thumbnails).images, pics = (Array.isArray(images) ? images : []).map(row).sort((a, b) => count(a.width) - count(b.width));
    return [{ id: text(m.uid), name, maker: text(user.displayName) || text(user.username), license, page, picture: at((pics.find((p) => count(p.width) >= 200) ?? pics.at(-1))?.url, /(^|\.)sketchfab\.com$/), triangles: count(m.faceCount), bytes: count(row(row(m.archives).glb).size) || undefined }];
  });
}
/** Beyond this many triangles, one object can slow a phone down. */
export const HEAVY = 100_000;
export async function searchSketchfab(query: string): Promise<Found[]> {
  const q = new URLSearchParams({ type: 'models', downloadable: 'true', licenses: 'cc0,by,by-sa', max_face_count: String(HEAVY), count: '24', q: query });
  return sketchfabList(await json(`https://api.sketchfab.com/v3/search?${q}`, 'Sketchfab'));
}

export interface Part { path: string; url: string; bytes: number }
/** The files of one Poly Haven object, with its small pictures (1K): enough for a thing on the canvas. */
export function polyHavenFiles(raw: unknown): Part[] {
  const g = row(row(row(row(raw).gltf)['1k']).gltf), ours = /(^|\.)polyhaven\.(com|org)$/;
  const parts = [{ path: '', url: at(g.url, ours), bytes: count(g.size) }, ...Object.entries(row(g.include)).map(([path, v]) => ({ path, url: at(row(v).url, ours), bytes: count(row(v).size) }))];
  if (!parts[0].url || parts.some((p) => !p.url)) throw new Error('Poly Haven has no file of this object that works here.');
  return parts;
}
export const filesOf = async (id: string): Promise<Part[]> => polyHavenFiles(await json(`https://api.polyhaven.com/files/${encodeURIComponent(id)}`, 'Poly Haven'));
export async function fetchParts(parts: readonly Part[]): Promise<Map<string, Uint8Array>> {
  return new Map(await Promise.all(parts.map(async (p): Promise<[string, Uint8Array]> => {
    let r: Response | undefined; try { r = await fetch(p.url, { credentials: 'omit' }); } catch { /* said below */ }
    if (!r?.ok) throw new Error('The object could not be fetched. Check the connection and try again.');
    return [p.path, new Uint8Array(await r.arrayBuffer())];
  })));
}

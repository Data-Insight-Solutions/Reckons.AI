/**
 * A meme as statements (F161): the picture, the words on it, and what it is about: the news it answers and what the
 * person means by it. MATT, 2026-12-30: "select from popular image or provide one, and then add current news or other
 * context about the intended communication with that meme, the text on it is an edit after initial creation."
 *
 * THERE IS NO PUBLIC LIST OF MEMES. A well-known one often works only with the face of one real person, so they go from
 * person to person (src/lib/send) and nowhere else.
 */
import type { Statement } from '$lib/rdf/types';
import { isSituation, situationFile, situationOf } from './kit';

export interface Words { text: string; /** The middle, and the width, as parts of the picture. */ x: number; y: number; w: number; /** 1 is the usual size. */ size: number }
export interface Meme { /** One of our situations, or a picture of their own as data. */ picture: string; words: Words[]; look: 'outline' | 'strip'; /** What happened. */ news: string; /** Where to read about it. */ link: string; /** What the person wants to say with it. */ means: string; /** Where the picture came from. */ from: 'ours' | 'drawn' | 'own' }
export const LIMITS = { words: 6, text: 160, news: 600, means: 300, link: 500, picture: 620_000 } as const;
export const P = 'urn:kbase:predicate/', MEME = 'urn:kbase:type/Meme';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

const flat = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const within = (v: unknown, low: number, high: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : or);
export const okOwn = (v: unknown): v is string => typeof v === 'string' && v.length <= LIMITS.picture && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);
export function okLink(v: unknown): string { try { const u = new URL(flat(v, LIMITS.link)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch { return ''; } }
export const pictureUrl = (m: Pick<Meme, 'picture'>) => (isSituation(m.picture) ? situationFile(m.picture) : m.picture);
/** The words in the places that this picture has for them. */
export const place = (picture: string, texts: readonly string[]): Words[] => situationOf(picture).slots.map((s, i) => ({ text: flat(texts[i], LIMITS.text), x: s.x, y: s.y, w: s.w, size: 1 }));
/** Whatever came in from a link, a file or the database, made complete and safe. Null when there is no picture in it. */
export function safeMeme(v: unknown): Meme | null {
  if (!v || typeof v !== 'object') return null; const m = v as Partial<Record<keyof Meme, unknown>>; if (typeof m.picture !== 'string' || !(isSituation(m.picture) || okOwn(m.picture))) return null;
  const words = (Array.isArray(m.words) ? m.words : []).slice(0, LIMITS.words).map((w): Words => ({ text: flat(w?.text, LIMITS.text), x: within(w?.x, 0, 1, 0.5), y: within(w?.y, 0, 1, 0.5), w: within(w?.w, 0.15, 1, 0.94), size: within(w?.size, 0.4, 2.5, 1) }));
  return { picture: m.picture, words, look: m.look === 'strip' ? 'strip' : 'outline', news: flat(m.news, LIMITS.news), link: okLink(m.link), means: flat(m.means, LIMITS.means), from: isSituation(m.picture) ? 'ours' : m.from === 'drawn' ? 'drawn' : 'own' };
}
export const said = (m: Pick<Meme, 'words'>) => m.words.map((w) => w.text).filter(Boolean).join(' / ');
export const nameOf = (m: Meme) => (said(m) || situationOf(m.picture).name).slice(0, 80);

export interface Row { p: string; o: string; iri: boolean }
/** `shown` is the finished picture, small, so that the canvas shows the meme itself. */
export function memeRows(meme: Meme, shown: string, about: string): Row[] {
  const m = safeMeme(meme)!, rows: Row[] = [], add = (p: string, o: string, iri = false) => { if (o) rows.push({ p, o, iri }); };
  add(TYPE, MEME, true); add(LABEL, nameOf(m)); add(`${P}photo`, shown); add(`${P}meme-picture`, m.picture); add(`${P}meme-layout`, JSON.stringify({ look: m.look, words: m.words }));
  add(`${P}meme-news`, m.news); add(`${P}meme-news-link`, m.link); add(`${P}meme-means`, m.means); add(`${P}meme-picture-from`, m.from); add(`${P}about`, about, true); return rows;
}
const live = (s: Statement) => s.status === 'confirmed' || s.status === 'refined';
export function readMeme(all: readonly Statement[], iri: string): Meme | null {
  const mine = all.filter((s) => s.s.value === iri && live(s)).sort((a, b) => b.updatedAt - a.updatedAt), one = (p: string) => mine.find((s) => s.p.value === P + p)?.o.value ?? '';
  let layout: Partial<Meme> = {}; try { layout = JSON.parse(one('meme-layout')) ?? {}; } catch { /* then the words start empty */ }
  return safeMeme({ picture: one('meme-picture'), words: layout.words, look: layout.look, news: one('meme-news'), link: one('meme-news-link'), means: one('meme-means'), from: one('meme-picture-from') });
}
export const memesIn = (all: readonly Statement[]) => [...new Set(all.filter((s) => s.p.value === TYPE && s.o.value === MEME && live(s)).sort((a, b) => b.createdAt - a.createdAt).map((s) => s.s.value))];

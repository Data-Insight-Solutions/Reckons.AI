/**
 * A picture book as statements (F294.11): the book, and one entity for each page with its words, its place and its pose.
 * MATT, 2026-12-30: "Reckons facilitates the tracking of the appearance of each character, and the environmental
 * attributes for those renders." So a page names its place and its pose, and the picture is made from them.
 */
import type { Statement } from '$lib/rdf/types';
import { PLACES, POSES, STORIES, placeFile, poseFile, type Light, type Place, type Pose, type StoryStart } from './kit';

export type OwnId = `own-${'a' | 'b' | 'c' | 'd'}`;
/** A place made for this book. It is lit like one of ours. */
export interface OwnPlace { id: OwnId; name: string; looks: string; like: Place; picture: string }
export interface BookPage { text: string; place: Place | OwnId; pose: Pose | 'nobody'; flip: boolean; /** A picture of the person's own, in place of all that. */ own: string }
export interface Book { title: string; by: string; hero: string; pages: BookPage[]; /** A character of its own, in place of the badger: its looks in words, and a drawing for each pose. */ looks?: string; wears?: string; cast?: Partial<Record<Pose, string>>; places?: OwnPlace[] }
const OWN = /^own-[abcd]$/;
/** What a page needs to know about its place, wherever that comes from. */
export function placeOf(b: Pick<Book, 'places'>, id: string): { name: string; feet: number; tall: number; light: Light; picture: string } { const own = b.places?.find((p) => p.id === id), k = own?.like ?? (Object.hasOwn(PLACES, id) ? (id as Place) : 'hill'); return { ...PLACES[k], ...(own ? { name: own.name, picture: own.picture } : { picture: placeFile(k) }) }; }
export const poseOf = (b: Pick<Book, 'cast'>, p: Pose) => (b.cast?.front ? (b.cast[p] ?? b.cast.front) : poseFile(p));
export const LIMITS = { title: 60, by: 60, hero: 24, text: 320, pages: 24, /** Letters in one picture of their own, about 450 kB. */ picture: 620_000 } as const;

const P = 'urn:kbase:predicate/', C = 'urn:kbase:concept/', T = 'urn:kbase:type/', ORDER = 'urn:reckons:nav/order';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
export const BOOK = `${C}my-book`, HERO = `${C}my-book-hero`;
export const pageIri = (i: number) => `${C}my-book-page-${i + 1}`;
export const isOurs = (iri: string) => iri === BOOK || iri === HERO || /^my-book-(page|place|pose)-/.test(iri.startsWith(C) ? iri.slice(C.length) : '');
const placeIri = (id: string) => `${C}my-book-place-${id.slice(4)}`, poseIri = (p: string) => `${C}my-book-pose-${p}`;

const line = (v: string, most: number) => v.replace(/\s+/g, ' ').trim().slice(0, most);
/** Only a picture kept with the book. Never an address on the web, which would tell somebody that it is being read. */
export const okPicture = (v: string) => v.length <= LIMITS.picture && /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);
export const sentences = (text: string): string[] => text.match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];

export function startBook(id: string, hero = '', by = '', title = ''): Book {
  const s: StoryStart = STORIES.find((x) => x.id === id) ?? STORIES[0], name = line(hero, LIMITS.hero) || 'Bramble', put = (t: string) => t.replaceAll('{hero}', name);
  return { hero: name, by: line(by, LIMITS.by), title: line(title, LIMITS.title) || put(s.title), pages: s.pages.map((p) => ({ text: put(p.text), place: p.place, pose: p.pose, flip: !!p.flip, own: '' })) };
}
export const emptyPage = (like?: BookPage): BookPage => ({ text: '', place: like?.place ?? 'hill', pose: like?.pose === 'nobody' ? 'nobody' : 'front', flip: false, own: '' });
/** Nothing missing and nothing unsafe. */
export function finished(b: Book): Book {
  const places = (b.places ?? []).filter((p, i, all) => OWN.test(p.id) && okPicture(p.picture) && all.findIndex((x) => x.id === p.id) === i).map((p): OwnPlace => ({ id: p.id, name: line(p.name, 30) || 'A place', looks: line(p.looks, 200), like: Object.hasOwn(PLACES, p.like) ? p.like : 'hill', picture: p.picture }));
  const cast = Object.fromEntries((Object.keys(POSES) as Pose[]).flatMap((k) => (okPicture(b.cast?.[k] ?? '') ? [[k, b.cast![k]!]] : []))) as Partial<Record<Pose, string>>, mine = cast.front ? { cast, looks: line(b.looks ?? '', 200), wears: line(b.wears ?? '', 140) } : {};
  const pages = b.pages.slice(0, LIMITS.pages).map((p): BookPage => ({ text: line(p.text, LIMITS.text), place: Object.hasOwn(PLACES, p.place) || places.some((x) => x.id === p.place) ? p.place : 'hill', pose: p.pose === 'nobody' || Object.hasOwn(POSES, p.pose) ? p.pose : 'front', flip: !!p.flip, own: okPicture(p.own) ? p.own : '' }));
  return { title: line(b.title, LIMITS.title) || 'My book', by: line(b.by, LIMITS.by), hero: line(b.hero, LIMITS.hero) || 'Bramble', pages: pages.length ? pages : [emptyPage()], ...mine, ...(places.length ? { places } : {}) };
}

export interface Row { s: string; p: string; o: string; iri: boolean }
export function bookRows(book: Book): Row[] {
  const b = finished(book), rows: Row[] = [], add = (s: string, p: string, o: string, iri = false) => { if (o) rows.push({ s, p, o, iri }); };
  add(BOOK, TYPE, `${T}PictureBook`, true); add(BOOK, LABEL, b.title); add(BOOK, `${P}made-by`, b.by); add(BOOK, `${P}book-hero`, HERO, true); add(BOOK, 'urn:reckons:leap', '/book');
  add(HERO, TYPE, `${T}Character`, true); add(HERO, LABEL, b.hero); add(HERO, `${P}character-looks`, b.looks ?? ''); add(HERO, `${P}character-wears`, b.wears ?? '');
  for (const [k, v] of Object.entries(b.cast ?? {})) { const s = poseIri(k); add(HERO, `${P}character-pose`, s, true); add(s, TYPE, `${T}CharacterPose`, true); add(s, LABEL, `${b.hero}: ${POSES[k as Pose].toLowerCase()}`); add(s, `${P}photo`, v); }
  for (const p of b.places ?? []) { const s = placeIri(p.id); add(BOOK, `${P}book-place`, s, true); add(s, TYPE, `${T}BookPlace`, true); add(s, LABEL, p.name); add(s, `${P}place-looks`, p.looks); add(s, `${P}place-light`, p.like); add(s, `${P}photo`, p.picture); }
  b.pages.forEach((p, i) => {
    const s = pageIri(i); add(BOOK, `${P}book-page`, s, true); add(s, TYPE, `${T}BookPage`, true); add(s, LABEL, `Page ${i + 1}`); add(s, ORDER, String(i + 1)); add(s, `${P}page-text`, p.text);
    if (p.own) add(s, `${P}photo`, p.own); else { add(s, `${P}page-place`, p.place); add(s, `${P}page-pose`, p.pose); if (p.flip) add(s, `${P}page-faces`, 'the other way'); }
  });
  return rows;
}
/** The book in these statements, or null. A page somebody took out of the book in the graph is not read. */
export function readBook(all: readonly Statement[]): Book | null {
  const live = all.filter((s) => (s.status === 'confirmed' || s.status === 'refined') && isOurs(s.s.value)).sort((a, b) => b.updatedAt - a.updatedAt);
  const one = (s: string, p: string) => live.find((x) => x.s.value === s && x.p.value === p)?.o.value ?? '';
  if (one(BOOK, TYPE) !== `${T}PictureBook`) return null;
  const pages = [...new Set(live.filter((s) => s.s.value === BOOK && s.p.value === `${P}book-page`).map((s) => s.o.value))].filter(isOurs).map((s) => ({ s, n: Number(one(s, ORDER)) || 999 })).sort((a, b) => a.n - b.n);
  return finished({ title: one(BOOK, LABEL), by: one(BOOK, `${P}made-by`), hero: one(HERO, LABEL), looks: one(HERO, `${P}character-looks`), wears: one(HERO, `${P}character-wears`), cast: Object.fromEntries((Object.keys(POSES) as Pose[]).map((k) => [k, one(poseIri(k), `${P}photo`)])),
    places: (['a', 'b', 'c', 'd'] as const).map((k) => ({ id: `own-${k}` as OwnId, name: one(placeIri(`own-${k}`), LABEL), looks: one(placeIri(`own-${k}`), `${P}place-looks`), like: one(placeIri(`own-${k}`), `${P}place-light`) as Place, picture: one(placeIri(`own-${k}`), `${P}photo`) })), pages: pages.map(({ s }) => ({ text: one(s, `${P}page-text`), place: one(s, `${P}page-place`) as Place, pose: one(s, `${P}page-pose`) as Pose, flip: !!one(s, `${P}page-faces`), own: one(s, `${P}photo`) })) });
}
const lit = (v: string) => JSON.stringify(v).replace(/[\u007f-\u009f]/g, '');
export const bookTurtle = (b: Book) => bookRows(b).map((r) => `<${r.s}> <${r.p}> ${r.iri ? `<${r.o}>` : lit(r.o)} .`).join('\n');

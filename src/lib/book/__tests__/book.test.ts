import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { importTurtleFull } from '$lib/rdf/import-ttl';
import type { Statement } from '$lib/rdf/types';
import { bookFile, fileName } from '../file';
import { NUDGES, PLACES, POSES, STORIES, placeFile, poseFile, type Place, type Pose } from '../kit';
import { relight } from '../light';
import { BOOK, LIMITS, bookTurtle, emptyPage, finished, okPicture, pageIri, readBook, sentences, startBook, type Book } from '../plan';

const DOT = 'data:image/png;base64,iVBORw0KGgo=';
const back = async (b: Book): Promise<Statement[]> => (await importTurtleFull(bookTurtle(b), { name: 'my-book.ttl' })).statements.map((s, i) => ({ ...s, status: 'confirmed' as const, updatedAt: i }));

describe('a book as statements', () => {
  it('comes back as it was, with odd letters, an own picture and an empty page', async () => {
    const b = startBook('puddles', 'Tom "T" \\ Ünal', 'Ana & Bo'); b.pages[1] = { ...b.pages[1], own: DOT }; b.pages[2].flip = true; b.pages[3] = emptyPage(); b.pages[4].pose = 'nobody'; b.pages.push(emptyPage(b.pages[4]));
    const got = readBook(await back(b))!; expect(got.pages[1].own).toBe(DOT); got.pages[1].place = b.pages[1].place; got.pages[1].pose = b.pages[1].pose; expect(got).toEqual(finished(b));
  });
  it('keeps ten pages and more in order', async () => { const b = startBook('own'); b.pages = Array.from({ length: 13 }, (_, i) => ({ ...emptyPage(), text: `p${i}` })); expect(readBook(await back(b))!.pages.map((p) => p.text)).toEqual(b.pages.map((p) => p.text)); });
  it('follows a statement changed by hand, and ignores what is refused or unsafe', async () => {
    const rows = await back(startBook('lost')), say = (s: string, p: string, o: string, status: Statement['status'] = 'refined') => rows.push({ ...rows[0], id: `x${rows.length}`, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: `urn:kbase:predicate/${p}` }, o: { kind: 'literal', value: o }, status, updatedAt: 1e9 });
    say(pageIri(0), 'page-text', 'Another beginning.'); say(pageIri(1), 'page-place', 'nowhere'); say(pageIri(2), 'photo', 'https://example.com/spy.png'); say(pageIri(3), 'page-text', 'no', 'rejected');
    const b = readBook(rows)!; expect(b.pages[0].text).toBe('Another beginning.'); expect(b.pages[1].place).toBe('hill'); expect(b.pages[2].own).toBe(''); expect(b.pages[3].text).not.toBe('no');
  });
  it('is not a book when nothing says so, and never has no pages', () => { expect(readBook([])).toBeNull(); expect(finished({ title: ' ', by: '', hero: '', pages: [] })).toMatchObject({ title: 'My book', hero: 'Bramble', pages: [{ text: '' }] }); expect(BOOK).toContain('my-book'); });
  it('takes only pictures that are kept with it', () => { expect(okPicture(DOT)).toBe(true); for (const v of ['', 'https://a.b/c.png', 'data:image/svg+xml;base64,AAAA', `${DOT}"><script>`, `data:image/png;base64,${'A'.repeat(LIMITS.picture)}`]) expect(okPicture(v)).toBe(false); });
});
describe('what comes with it', () => {
  it('has every picture, and a story for each choice in which every name was put in', () => {
    for (const p of Object.keys(POSES) as Pose[]) expect(existsSync(`static${poseFile(p)}`), p).toBe(true); for (const p of Object.keys(PLACES) as Place[]) expect(existsSync(`static${placeFile(p)}`), p).toBe(true);
    for (const s of STORIES) { const b = startBook(s.id, 'Mo'); expect(b.pages).toHaveLength(NUDGES.length); expect(JSON.stringify(b)).not.toMatch(/[{}]hero/); for (const p of b.pages) expect(p.text.length).toBeLessThanOrEqual(LIMITS.text); }
  });
  it('splits a page into what a voice says in one breath', () => { expect(sentences('Pit, pat. "Oh!" said Mo… Was it? Yes')).toEqual(['Pit, pat.', '"Oh!"', 'said Mo…', 'Was it?', 'Yes']); expect(sentences('')).toEqual([]); });
});
describe('light', () => {
  const w = 80, h = 80, ball = () => { const px = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 40, y - 40) < 30) px.set([150, 150, 150, 255], (y * w + x) * 4); return px; };
  it('falls on the side it comes from, keeps the outline, and leaves the drawing it was given alone', () => {
    const from = ball(), was = from.slice(), lit = relight(from, w, h, PLACES.hearth.light), red = (x: number) => lit[(40 * w + x) * 4]; expect(red(65)).toBeGreaterThan(red(15) + 20); expect(from).toEqual(was);
    for (let i = 3; i < was.length; i += 4) if (lit[i] !== was[i]) throw new Error('the outline moved');
    const other = relight(ball(), w, h, { ...PLACES.hearth.light, from: [-0.9, -0.1] }); expect(other[(40 * w + 15) * 4]).toBeGreaterThan(other[(40 * w + 65) * 4] + 20);
  });
  it('is darker and bluer by moonlight', () => { const mid = (l: typeof PLACES.lake.light) => { const o = relight(ball(), w, h, l), i = (45 * w + 40) * 4; return [o[i], o[i + 2]]; }; const [r, b] = mid(PLACES.lake.light), [r2] = mid(PLACES.hill.light); expect(b).toBeGreaterThan(r); expect(r).toBeLessThan(r2); });
});
describe('the book as one file', () => {
  it('has every page, no script and no address, whatever was typed', () => {
    const b = startBook('puddles', 'Bo', '<img src=x onerror=alert(1)>', '</title><script>alert(1)</script>'); b.pages[0].text = '"<b>" & co'; const html = bookFile(b, b.pages.map(() => DOT));
    expect(html.match(/<section>/g)).toHaveLength(8); expect(html).not.toMatch(/<script|<b>|onerror=alert\(1\)>|https?:/); expect(html).toContain('&#34;&#60;b&#62;&#34; &#38; co');
  });
  it('has a name a computer can keep', () => { expect(fileName('Tom & the "Big" Puddle!')).toBe('tom-the-big-puddle.html'); expect(fileName('🙂')).toBe('book.html'); });
});

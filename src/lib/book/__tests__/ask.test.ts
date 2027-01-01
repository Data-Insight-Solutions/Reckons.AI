import { describe, expect, it } from 'vitest';
import { fromModel, modelRules, rename, safeBook, understand } from '../ask';
import { LIMITS, startBook } from '../plan';
import { bookFile } from '../file';
import { gameFile, picturesOf } from '$lib/game/maker/file';
import { finished as finishedPlan, safePlan, startPlan } from '$lib/game/maker/plan';
import { LINK, inFile, inHash, linkFor, openFile, pack, tag, unpack } from '$lib/send/pack';

const b = startBook('puddles', 'Mo'), ask = (w: string, at = 0) => understand(w, b, at);
describe('changing a book by saying so', () => {
  it('sets the place and the pose of the page that was named, and of no other', () => {
    const c = ask('Put page 3 at the lake and have Mo running')!; expect(c.at).toBe(2); expect(c.book.pages[2]).toMatchObject({ place: 'lake', pose: 'run', text: b.pages[2].text });
    expect(c.book.pages.filter((p, i) => JSON.stringify(p) !== JSON.stringify(b.pages[i]))).toHaveLength(1); expect(c.say).toBe('Page 3 has the picture “Moonlit lake” and Mo runs.');
  });
  it('means the page that is open when none is named, and tells the two forests apart', () => { expect(ask('make him sleep by the fire', 4)!.book.pages[4]).toMatchObject({ place: 'hearth', pose: 'asleep' }); expect(ask('in the dark forest', 1)!.book.pages[1].place).toBe('dark-forest'); expect(ask('in the forest', 1)!.book.pages[1].place).toBe('forest-floor'); });
  it('takes the words, with and without quotes, and does not read a place in them', () => {
    expect(ask('page 2 says "He ran to the lake!"')!.book.pages[1]).toMatchObject({ text: 'He ran to the lake!', place: b.pages[1].place, pose: b.pages[1].pose });
    expect(ask('The last page should say good night, moon')!.book.pages[7]).toMatchObject({ text: 'good night, moon', place: 'hearth' }); expect(ask('second page at the oak, it says "Hm."')!.book.pages[1]).toMatchObject({ text: 'Hm.', place: 'oak' });
  });
  it('renames on every page and on the cover', () => { for (const w of ['call him Otto', 'Rename Mo to Otto', 'change Mo to Otto', 'his name is Otto.']) { const c = ask(w)!; expect(c.book.title, w).toBe('Otto and the biggest puddle'); expect(JSON.stringify(c.book), w).not.toContain('Mo '); } expect(rename({ ...b, title: 'Mo and Moritz' }, '$&').title).toBe('$& and Moritz'); });
  it('changes the cover', () => { expect(ask('change the title to The Big Splash')!.book.title).toBe('The Big Splash'); expect(ask('call the book "Rain"')).toMatchObject({ at: -1, book: { title: 'Rain' } }); expect(ask('made by Ana and Bo')!.book.by).toBe('Ana and Bo'); });
  it('swaps a word everywhere and keeps its capital', () => { const c = ask('change puddle to pond')!; expect(c.book.title).toBe('Mo and the biggest pond'); expect(c.book.pages[2].text).toBe('The first pond was small. Splash!'); });
  it('adds, moves and takes out pages', () => {
    expect(ask('add a page after page 2 at the oak')!).toMatchObject({ at: 2, book: { pages: { length: 9, 2: { place: 'oak', text: '' } } } }); expect(ask('add a page at the end')!.at).toBe(8); expect(ask('take out page 5')!.book.pages.map((p) => p.text)).not.toContain(b.pages[4].text);
    const m = ask('move page 2 earlier')!; expect(m.at).toBe(0); expect(m.book.pages[0].text).toBe(b.pages[1].text);
  });
  it('says so when there is no such page, and changes nothing it does not understand', () => { const c = ask('page 40 at the lake')!; expect(c.book).toBe(b); expect(c.say).toContain('8'); for (const w of ['', 'hello', 'make it funnier', 'what do you think?']) expect(ask(w), w).toBeNull(); });
  it('never makes a book that is too long', () => { const full = { ...b, pages: Array.from({ length: LIMITS.pages }, () => b.pages[0]) }; expect(understand('add a page', full, 0)!.book.pages).toHaveLength(LIMITS.pages); expect(ask(`page 1 says ${'a'.repeat(900)}`)!.book.pages[0].text).toHaveLength(LIMITS.text); });
});
describe('a model', () => {
  it('gives back a whole book, which is checked', () => {
    const c = fromModel('Sure!\n{"say":"Done","title":"New","hero":"Mo","pages":[{"text":"Hi.","place":"mars","pose":"fly"},{"text":"Bye.","place":"lake","pose":"run","flip":true,"own":"https://a.b/c.png"}]}', b, 3)!;
    expect(c.book.pages).toEqual([{ text: 'Hi.', place: 'hill', pose: 'front', flip: false, own: '' }, { text: 'Bye.', place: 'lake', pose: 'run', flip: true, own: '' }]); expect(c.at).toBe(0);
    for (const r of ['', 'no', '{"pages":[]}', '{"pages":[null]}', '[1]']) expect(fromModel(r, b, 0), r).toBeNull();
  });
  it('is not shown a picture of theirs', () => { const own = 'data:image/png;base64,SECRET'; expect(modelRules({ ...b, pages: [{ ...b.pages[0], own }] })).not.toContain('SECRET'); });
});
describe('sending', () => {
  const DOT = 'data:image/png;base64,iVBORw0KGgo=';
  it('fits a book in a link that never reaches a website', async () => {
    const l = await pack(b), link = linkFor('book', l, 'https://example.org')!; expect(link.length).toBeLessThan(2000); expect(new URL(link).pathname + new URL(link).search).toBe('/book'); expect(safeBook(await unpack(inHash('book', new URL(link).hash)))).toEqual(b);
    expect(linkFor('book', 'a'.repeat(LINK), 'https://example.org')).toBeNull();
  });
  it('comes back out of the file, with a drawing of their own, and the file still has no script', async () => {
    const mine = { ...b, pages: [{ ...b.pages[0], own: DOT }, ...b.pages.slice(1)] }, l = await pack(mine), html = bookFile(mine, mine.pages.map(() => DOT), tag('book', l)); expect(html).not.toMatch(/<script/); expect(inFile('book', html)).toBe(l); expect(safeBook(await openFile('book', new File([html], 'b.html')))).toEqual(mine);
    await expect(openFile('book', new File(['<p>hi'], 'x.html'))).rejects.toThrow('no book');
  });
  it('says so when a link was cut off, and takes nothing unsafe from one', async () => {
    const l = await pack(b); await expect(unpack(l.slice(0, 200))).rejects.toThrow('not complete'); expect(inHash('book', '#book=<b>')).toBe('');
    for (const x of [null, 1, 'a', [], {}, { pages: 3 }]) expect(safeBook(x)).toBeNull(); expect(safeBook({ title: 5, pages: [null, { own: 'https://a.b/c.png', text: {} }] })!.pages[1].own).toBe('');
  });
  it('sends a game, without the notes about what it should feel like, and checks one that arrives', async () => {
    const p = finishedPlan({ ...startPlan('claw', 'sea'), name: 'Pearl <b>', likes: [{ kind: 'game', title: 'secret' } as never] }), l = await pack({ ...p, likes: [] }); expect(linkFor('game', l, 'https://example.org')!.length).toBeLessThan(1500);
    const page = '<title>x</title><meta name="reckons-plays" content="claw"><!--game-head--><!--game-more-->', f = gameFile(page, p, tag('game', l), 'https://example.org/interact', { '/assets/a.webp': 'data:</script><b>' }); expect(f).not.toMatch(/<b>|secret|a.webp":"data:</); expect(f.match(/<\/script>/g)).toHaveLength(1);
    expect(() => gameFile('<html>Not found', p, '', '', {})).toThrow('did not load'); expect(picturesOf(p)).toHaveLength(8); expect(picturesOf({ ...p, view: 'data:image/png;base64,AA', win: { name: 'x', picture: '🐚' } })).toHaveLength(6);
    expect(safePlan(await openFile('game', new File([f], 'g.html')))).toEqual({ ...p, likes: [] });
    for (const x of [null, {}, { kind: 'toString', look: 'sea' }, { kind: 'claw', look: '__proto__' }]) expect(safePlan(x)).toBeNull(); expect(safePlan({ kind: 'claw', look: 'sea', things: [null, { picture: 'https://a.b/c' }], view: 'https://a.b/c', win: 3 })).toMatchObject({ view: '', things: { length: 5 } });
  });
});

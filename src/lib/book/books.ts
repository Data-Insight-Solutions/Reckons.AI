/** Where a person's books are kept: each on its own, in this browser, found again by its stable id. */
import { KBaseDB } from '$lib/storage/db';
import { storeSpaceFromTurtle } from '$lib/storage/example-space';
import { getRegistry, registerStableId, type KbEntry } from '$lib/storage/kb-registry';
import { bookRows, bookTurtle, finished, isOurs, readBook, type Book } from './plan';

const MARK = 'b0294011-';
export const isMadeBook = (stableId?: string) => !!stableId?.startsWith(MARK);
export async function bookIn(id: string): Promise<Book | null> { const db = new KBaseDB(id); try { return readBook(await db.statements.toArray()); } finally { db.close(); } }
export async function myBooks(): Promise<{ entry: KbEntry; book: Book }[]> {
  const all = await Promise.all(getRegistry().filter((k) => isMadeBook(k.stableId)).map(async (entry) => { const book = await bookIn(entry.id).catch(() => null); return book && { entry, book }; }));
  return all.filter((b) => !!b).sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}
export async function makeBook(book: Book): Promise<string> {
  const b = finished(book), own = crypto.randomUUID(), stable = MARK + own.slice(9), id = await storeSpaceFromTurtle(bookTurtle(b), `Book · ${b.title}`, `book://${own}`, 'my-book.ttl');
  const db = new KBaseDB(id); try { await db.settings.update('main', { kbStableId: stable }); registerStableId(id, stable, await db.statements.count()); } finally { db.close(); }
  return id;
}
/** Writes the book as it is now. What it said before stays in the history, as superseded. */
export async function keepBook(id: string, book: Book): Promise<void> {
  const db = new KBaseDB(id);
  try {
    await db.transaction('rw', db.statements, db.sources, async () => {
      const from = (await db.sources.toArray())[0]; if (!from) throw new Error('This book is missing its import record.');
      const now = Date.now(), key = (s: string, p: string, o: string) => `${s}\n${p}\n${o}`, rows = bookRows(book), wanted = new Map(rows.map((r) => [key(r.s, r.p, r.o), r])), known = new Set([...rows.map((r) => r.p), 'urn:kbase:predicate/photo', 'urn:kbase:predicate/made-by', 'urn:kbase:predicate/page-text', 'urn:kbase:predicate/page-place', 'urn:kbase:predicate/page-pose', 'urn:kbase:predicate/page-faces', 'urn:kbase:predicate/character-looks', 'urn:kbase:predicate/character-wears', 'urn:kbase:predicate/character-pose', 'urn:kbase:predicate/book-place', 'urn:kbase:predicate/place-looks', 'urn:kbase:predicate/place-light']);
      for (const s of await db.statements.toArray()) {
        if ((s.status !== 'confirmed' && s.status !== 'refined') || !isOurs(s.s.value)) continue;
        // A statement the person added themselves, with a predicate of their own, stays.
        if (!wanted.delete(key(s.s.value, s.p.value, s.o.value)) && known.has(s.p.value)) await db.statements.update(s.id, { status: 'superseded', updatedAt: now });
      }
      await db.statements.bulkPut([...wanted.values()].map((r) => ({ id: crypto.randomUUID(), s: { kind: 'iri' as const, value: r.s }, p: { kind: 'iri' as const, value: r.p }, o: { kind: r.iri ? ('iri' as const) : ('literal' as const), value: r.o }, g: { kind: 'iri' as const, value: `urn:kbase:source/${from.id}` }, sourceId: from.id, confidence: 1, status: 'refined' as const, createdAt: now, updatedAt: now })));
    });
  } finally { db.close(); }
}

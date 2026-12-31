/** Keeps a meme where the person is working, as statements that the person made themselves. What it said before stays in the history. */
import { iri, lit, type Statement } from '$lib/rdf/types';
import { addStatements, persistSourceBatch, prepareStatementsForWrite, setStatuses, statements } from '$lib/stores/kb.svelte';
import { officialKbActive } from '$lib/stores/official-kb.svelte';
import { classifyText } from '$lib/safety/content-policy';
import { small } from './draw';
import { memeRows, nameOf, said, type Meme } from './plan';

/** The reason why these words are not drawn, or ''. */
export function refused(m: Meme): string { const r = classifyText([said(m), m.news, m.means].join('\n')); return r.rating === 'blocked' ? 'These words are against the content rules of Reckons.AI, so this meme is not made.' : ''; }
export async function keepMeme(m: Meme, had: string, about: string): Promise<string> {
  const no = refused(m); if (no) throw new Error(no); if (officialKbActive()) throw new Error('What is open can only be read. Open one of your own first.');
  const id = had ? had.slice(had.lastIndexOf('/') + 1) : `meme-${crypto.randomUUID()}`, me = `urn:kbase:concept/${id}`, source = `src-${id}`, now = Date.now(), rows = memeRows(m, await small(m), about);
  const mine = statements().filter((s) => s.s.value === me && s.sourceId === source && (s.status === 'confirmed' || s.status === 'refined')), key = (p: string, o: string) => `${p}\n${o}`, wanted = new Set(rows.map((r) => key(r.p, r.o))), there = new Set(mine.map((s) => key(s.p.value, s.o.value)));
  const fresh = rows.filter((r) => !there.has(key(r.p, r.o))).map((r): Statement => ({ id: crypto.randomUUID(), s: iri(me), p: iri(r.p), o: r.iri ? iri(r.o) : lit(r.o), g: iri(`urn:kbase:source/${source}`), sourceId: source, confidence: 1, status: 'refined', createdAt: now, updatedAt: now }));
  if (had) await addStatements(fresh); else await persistSourceBatch({ id: source, title: `Meme: ${nameOf(m)}`, uri: `meme://${id}`, kind: 'note', ingestedAt: now, trustLevel: 'trusted' }, await prepareStatementsForWrite(fresh, source, { origin: 'manual' }));
  await setStatuses(mine.filter((s) => !wanted.has(key(s.p.value, s.o.value))).map((s) => ({ id: s.id, status: 'superseded' as const }))); return me;
}

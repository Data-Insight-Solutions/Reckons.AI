/**
 * Where a person's games are kept (F294.9): each in a space of its own, made here and read back by the page that plays
 * it. The space is found again by its stable id, which begins the same for every game, also after export and import.
 */
import { KBaseDB } from '$lib/storage/db';
import { storeSpaceFromTurtle } from '$lib/storage/example-space';
import { getRegistry, registerStableId, type KbEntry } from '$lib/storage/kb-registry';
import { GAME, PLACE, WIN, planRows, planTurtle, readPlan, finished, thingIri, type GamePlan, type Kind } from './plan';

const MARK = 'b0294000-';
export const isMadeGame = (stableId?: string) => !!stableId?.startsWith(MARK);
export interface MadeGame { entry: KbEntry; plan: GamePlan }

async function planIn(id: string): Promise<GamePlan | null> { const db = new KBaseDB(id); try { return readPlan(await db.statements.toArray()); } finally { db.close(); } }

export async function myGames(): Promise<MadeGame[]> {
  const all = await Promise.all(getRegistry().filter((k) => isMadeGame(k.stableId)).map(async (entry) => ({ entry, plan: await planIn(entry.id).catch(() => null) })));
  return all.filter((g): g is MadeGame => !!g.plan).sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

export async function makeGame(plan: GamePlan): Promise<string> {
  const p = finished(plan), own = crypto.randomUUID(), stable = MARK + own.slice(9), id = await storeSpaceFromTurtle(planTurtle(p), `Game · ${p.name}`, `game://${own}`, 'my-game.ttl');
  const db = new KBaseDB(id); try { await db.settings.update('main', { kbStableId: stable }); registerStableId(id, stable, await db.statements.count()); } finally { db.close(); }
  return id;
}

/** Writes changed answers over the old ones. What was said before stays in the space as superseded. */
export async function changeGame(id: string, plan: GamePlan): Promise<void> {
  const db = new KBaseDB(id);
  try {
    await db.transaction('rw', db.statements, db.sources, async () => {
      const rows = planRows(plan), all = await db.statements.toArray(), from = (await db.sources.toArray())[0]; if (!from) throw new Error('This space is missing its import record.');
      const now = Date.now(), about = new Set(rows.map((r) => r.s)), key = (s: string, p: string, o: string) => `${s}\n${p}\n${o}`, wanted = new Map(rows.map((r) => [key(r.s, r.p, r.o), r]));
      // Only what the questions are about: a statement the person added themselves stays.
      const pairs = new Set(rows.map((r) => `${r.s}\n${r.p}`)), ours = (s: string, p: string) => pairs.has(`${s}\n${p}`) || (s === GAME && p.endsWith('/target-reference'));
      for (const s of all) {
        if (s.status === 'superseded' || s.status === 'rejected') continue; const k = key(s.s.value, s.p.value, s.o.value);
        if (wanted.has(k)) { if (s.status !== 'confirmed' && s.status !== 'refined') await db.statements.update(s.id, { status: 'refined', updatedAt: now }); wanted.delete(k); }
        else if (about.has(s.s.value) && ours(s.s.value, s.p.value)) await db.statements.update(s.id, { status: 'superseded', updatedAt: now });
      }
      await db.statements.bulkPut([...wanted.values()].map((r) => ({ id: crypto.randomUUID(), s: { kind: 'iri' as const, value: r.s }, p: { kind: 'iri' as const, value: r.p }, o: { kind: r.iri ? 'iri' as const : 'literal' as const, value: r.o },
        g: { kind: 'iri' as const, value: `urn:kbase:source/${from.id}` }, sourceId: from.id, confidence: 1, status: 'refined' as const, createdAt: now, updatedAt: now })));
    });
  } finally { db.close(); }
}

/** For the page that plays: the game its address names, if it is one of this kind. */
export async function gameToPlay(kind: Kind, search = location.search): Promise<{ plan: GamePlan | null; missing: boolean; id: string | null }> {
  const want = new URLSearchParams(search).get('kb'); if (!want) return { plan: null, missing: false, id: null };
  const id = getRegistry().find((k) => k.id === want)?.id; if (!id) return { plan: null, missing: true, id: null };
  const plan = await planIn(id).catch(() => null); return plan?.kind === kind ? { plan, missing: false, id } : { plan: null, missing: true, id: null };
}
export { GAME, PLACE, WIN, thingIri };

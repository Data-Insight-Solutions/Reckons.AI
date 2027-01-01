/**
 * Where a person's games are kept (F294.9): each on its own, made here and read back by the page that plays
 * it. It is found again by its stable id, which begins the same for every game, also on another computer.
 */
import { KBaseDB } from '$lib/storage/db';
import type { Statement } from '$lib/rdf/types';
import { storeSpaceFromTurtle } from '$lib/storage/example-space';
import { getRegistry, registerStableId, type KbEntry } from '$lib/storage/kb-registry';
import { NONE, type Progress } from '../progress';
import { GAME, PLACE, WIN, planRows, planTurtle, readPlan, finished, thingIri, type GamePlan, type Kind } from './plan';

const MARK = 'b0294000-';
export const isMadeGame = (stableId?: string) => !!stableId?.startsWith(MARK);
export interface MadeGame { entry: KbEntry; plan: GamePlan; progress: Progress }
const LEVEL = 'urn:kbase:predicate/game-next-level', BEST = 'urn:kbase:predicate/game-levels-won', KIND = 'urn:kbase:predicate/game-kind';
const said = (s: Statement) => s.status === 'confirmed' || s.status === 'refined';

/** How far the player is, from the game's own statements; levels are written as people count them, from 1. */
export function progressIn(rows: readonly Statement[]): { level: number; best: number } {
  const of = (p: string) => Number(rows.filter((s) => s.s.value === GAME && s.p.value === p && said(s)).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.o.value ?? 0);
  return { level: Math.max(0, of(LEVEL) - 1) || 0, best: of(BEST) || 0 };
}
/** Writes how far the player is. One statement for each number, changed in place: a score is not worth a history. */
export async function keepProgress(id: string, p: Progress): Promise<void> {
  const db = new KBaseDB(id);
  try {
    await db.transaction('rw', db.statements, db.sources, async () => {
      const from = (await db.sources.toArray())[0]; if (!from) throw new Error('This game is missing its import record.');
      const now = Date.now(), mine = (await db.statements.toArray()).filter((s) => s.s.value === GAME && said(s));
      for (const [key, value] of [[LEVEL, p.level + 1], [BEST, p.best]] as const) {
        const o = { kind: 'literal' as const, value: String(value) }, [had, ...more] = mine.filter((s) => s.p.value === key).sort((a, b) => b.updatedAt - a.updatedAt);
        if (had) await db.statements.update(had.id, { o, updatedAt: now });
        else await db.statements.put({ id: crypto.randomUUID(), s: { kind: 'iri', value: GAME }, p: { kind: 'iri', value: key }, o, g: { kind: 'iri', value: `urn:kbase:source/${from.id}` }, sourceId: from.id, confidence: 1, status: 'refined', createdAt: now, updatedAt: now });
        for (const m of more) await db.statements.update(m.id, { status: 'superseded', updatedAt: now });
      }
    });
  } finally { db.close(); }
}

async function gameIn(id: string): Promise<{ plan: GamePlan; progress: Progress } | null> { const db = new KBaseDB(id); try { const rows = await db.statements.toArray(), plan = readPlan(rows); return plan && { plan, progress: progressIn(rows) }; } finally { db.close(); } }

export async function myGames(): Promise<MadeGame[]> {
  const all = await Promise.all(getRegistry().filter((k) => isMadeGame(k.stableId)).map(async (entry) => { const g = await gameIn(entry.id).catch(() => null); return g && { entry, ...g }; }));
  return all.filter((g): g is MadeGame => !!g).sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

export async function makeGame(plan: GamePlan): Promise<string> {
  const p = finished(plan), own = crypto.randomUUID(), stable = MARK + own.slice(9), id = await storeSpaceFromTurtle(planTurtle(p), `Game · ${p.name}`, `game://${own}`, 'my-game.ttl');
  const db = new KBaseDB(id); try { await db.settings.update('main', { kbStableId: stable }); registerStableId(id, stable, await db.statements.count()); } finally { db.close(); }
  return id;
}

/** Writes changed answers over the old ones. What was said before stays, as superseded. */
export async function changeGame(id: string, plan: GamePlan): Promise<void> {
  const db = new KBaseDB(id);
  try {
    await db.transaction('rw', db.statements, db.sources, async () => {
      const rows = planRows(plan), all = await db.statements.toArray(), from = (await db.sources.toArray())[0]; if (!from) throw new Error('This space is missing its import record.');
      const now = Date.now(), about = new Set(rows.map((r) => r.s)), key = (s: string, p: string, o: string) => `${s}\n${p}\n${o}`, wanted = new Map(rows.map((r) => [key(r.s, r.p, r.o), r]));
      // Only what the questions are about: a statement the person added themselves stays.
      const pairs = new Set(rows.map((r) => `${r.s}\n${r.p}`)), ours = (s: string, p: string) => pairs.has(`${s}\n${p}`) || (s === GAME && p.endsWith('/target-reference'));
      // Another kind of game has other levels, so it begins at its first.
      const other = all.some((s) => s.s.value === GAME && s.p.value === KIND && said(s) && s.o.value !== plan.kind);
      for (const s of all) {
        if (other && s.s.value === GAME && (s.p.value === LEVEL || s.p.value === BEST) && said(s)) { await db.statements.update(s.id, { status: 'superseded', updatedAt: now }); continue; }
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
export async function gameToPlay(kind: Kind, search = location.search): Promise<{ plan: GamePlan | null; missing: boolean; id: string | null; progress: Progress }> {
  const want = new URLSearchParams(search).get('kb'); if (!want) return { plan: null, missing: false, id: null, progress: NONE };
  const id = getRegistry().find((k) => k.id === want)?.id; if (!id) return { plan: null, missing: true, id: null, progress: NONE };
  const g = await gameIn(id).catch(() => null); return g?.plan.kind === kind ? { ...g, missing: false, id } : { plan: null, missing: true, id: null, progress: NONE };
}
export { GAME, PLACE, WIN, thingIri };

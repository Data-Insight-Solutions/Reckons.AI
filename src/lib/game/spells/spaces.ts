import { liveQuery } from 'dexie';
import roomTurtle from '../../../../static/starter-spell-room.ttl?raw';
import bookTurtle from '../../../../static/starter-spellbook.ttl?raw';
import workshopTurtle from '../../../../static/starter-spell-workshop.ttl?raw';
import groveTurtle from '../../../../static/starter-spell-grove.ttl?raw';
import { KBaseDB } from '$lib/storage/db';
import { storeSpaceFromTurtle } from '$lib/storage/example-space';
import { findKbByStableId, getCurrentKbId, getRegistry, kbUrl, registerStableId, switchToKb } from '$lib/storage/kb-registry';
import type { Statement } from '$lib/rdf/types';
import { importTurtleFull } from '$lib/rdf/import-ttl';
import { presetChanges } from './presets';
import { readSpells, type Spell } from './registry';
import { loadSettings, saveSettings, settingsFacts, settingsFromFacts, validateSettings, type Fact, type SpellSettings } from './settings';
import { readScene, sceneEditFacts, type SceneName, type SceneSpec } from './scenes';
import { MODEL_DATA } from './bundled-assets';
import { turtleFacts } from './registry';

export const GAME_SPACES = {
  room: { stableId: 'b0314000-0000-4000-8000-000000000001', name: 'Spell Canvas · The Moon Study', ttl: roomTurtle },
  book: { stableId: 'b0314000-0000-4000-8000-000000000002', name: 'Spell Canvas · The Spellbook', ttl: bookTurtle },
  workshop: { stableId: 'b0314000-0000-4000-8000-000000000003', name: 'Spell Canvas · The Ember Workshop', ttl: workshopTurtle },
  grove: { stableId: 'b0314000-0000-4000-8000-000000000004', name: 'Spell Canvas · The Glass Grove', ttl: groveTurtle },
} as const;
export type GameSpaceName = keyof typeof GAME_SPACES;
export interface SpaceSnapshot { settings: SpellSettings; spells: Spell[]; warnings: string[] }

export function activeFacts(statements: readonly Statement[]): Fact[] {
  return statements.filter(s => s.status === 'confirmed' || s.status === 'refined')
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .map(s => ({ subject: s.s.value, predicate: s.p.value, object: s.o.value, objectType: s.o.kind }));
}

/** Uses the app's own databases and stable-id leaps. No parallel scene-navigation or settings store. */
export async function openGameSpaces(onChange: (snapshot: SpaceSnapshot) => void, onError: (message: string) => void) {
  const fallback = loadSettings(localStorage);
  const ids = {} as Record<GameSpaceName, string>;
  let freshBook = false;
  for (const name of ['room', 'book', 'workshop', 'grove'] as const) {
    const spec = GAME_SPACES[name];
    const found = findKbByStableId(spec.stableId);
    if (found) {
      ids[name] = found.id;
      const existing = new KBaseDB(found.id);
      try {
        const source = (await existing.sources.toArray()).find(s => s.uri === `example://spell-canvas/${name}`);
        if (source) {
          const imported = await importTurtleFull(spec.ttl, { name: spec.name });
          await existing.transaction('rw', existing.statements, async () => {
            const changes = presetChanges(await existing.statements.toArray(), imported.statements, source.id), now = Date.now();
            for (const id of changes.supersede) await existing.statements.update(id, { status: 'superseded', updatedAt: now });
            await existing.statements.bulkPut(changes.add.map(s => ({ ...s, id: crypto.randomUUID(), sourceId: source.id,
              g: { kind: 'iri' as const, value: `urn:kbase:source/${source.id}` }, status: 'confirmed' as const, createdAt: now, updatedAt: now })));
          });
        }
      } finally { existing.close(); }
      continue;
    }
    const alreadyNamed = getRegistry().some(entry => entry.name === spec.name);
    ids[name] = await storeSpaceFromTurtle(spec.ttl, spec.name, `example://spell-canvas/${name}`, `starter-spell-${name}.ttl`);
    const db = new KBaseDB(ids[name]);
    try { await db.settings.update('main', { kbStableId: spec.stableId }); } finally { db.close(); }
    registerStableId(ids[name], spec.stableId);
    if (name === 'book') freshBook = !alreadyNamed;
  }
  const db = new KBaseDB(ids.book);
  let disposed = false;
  // Embedded GLBs also populate entity model slots and downloaded archives.
  // An authored override wins; opening the game never replaces it.
  for (const name of ['room', 'book', 'workshop', 'grove'] as const) {
    const assetDb = new KBaseDB(ids[name]);
    try {
      for (const fact of turtleFacts(GAME_SPACES[name].ttl).filter(f => f.predicate === 'urn:kbase:asset/model')) {
        const data = MODEL_DATA[fact.object];
        if (data && !await assetDb.glbOverrides.get(fact.subject)) await assetDb.glbOverrides.put({ id: fact.subject, url: data });
      }
    } finally { assetDb.close(); }
  }

  async function scene(name: SceneName): Promise<SceneSpec> {
    const sceneDb = new KBaseDB(ids[name]);
    try { return readScene(name, activeFacts(await sceneDb.statements.toArray())); } finally { sceneDb.close(); }
  }
  async function writeScene(next: SceneSpec) {
    const sceneDb = new KBaseDB(ids[next.name]);
    try {
      await sceneDb.transaction('rw', sceneDb.statements, sceneDb.sources, async () => {
        const rows = await sceneDb.statements.toArray(), edited = sceneEditFacts(next);
        const pairs = new Set(edited.map(f => `${f.subject}\n${f.predicate}`));
        readScene(next.name, [...activeFacts(rows).filter(f => !pairs.has(`${f.subject}\n${f.predicate}`)), ...edited]);
        const source = (await sceneDb.sources.toArray())[0];
        if (!source) throw new Error('This space is missing its import record.');
        const now = Date.now();
        for (const fact of edited) {
          const current = rows.filter(s => s.s.value === fact.subject && s.p.value === fact.predicate && !['superseded', 'rejected'].includes(s.status));
          if (current.length === 1 && current[0].o.value === fact.object) continue;
          for (const row of current) await sceneDb.statements.update(row.id, { status: 'superseded', updatedAt: now });
          await sceneDb.statements.put({ id: crypto.randomUUID(), s: { kind: 'iri', value: fact.subject }, p: { kind: 'iri', value: fact.predicate }, o: { kind: 'literal', value: fact.object },
            g: { kind: 'iri', value: `urn:kbase:source/${source.id}` }, sourceId: source.id, confidence: 1, status: 'refined', createdAt: now, updatedAt: now });
        }
      });
    } finally { sceneDb.close(); }
  }

  async function writeSettings(next: SpellSettings): Promise<void> {
    if (disposed) throw new Error('The spellbook is closed.');
    const checked = validateSettings(next);
    await db.transaction('rw', db.statements, db.sources, async () => {
      const now = Date.now();
      const source = await db.sources.toCollection().first();
      if (!source) throw new Error('The spellbook is missing its import record.');
      for (const fact of settingsFacts(checked)) {
        const current = (await db.statements.where('[s.value+p.value]').equals([fact.subject, fact.predicate]).toArray())
          .filter(s => s.status !== 'rejected' && s.status !== 'superseded');
        if (current.length === 1 && current[0].o.value === fact.object) continue;
        for (const prior of current) await db.statements.update(prior.id, { status: 'superseded', updatedAt: now });
        await db.statements.put({ id: crypto.randomUUID(), s: { kind: 'iri', value: fact.subject },
          p: { kind: 'iri', value: fact.predicate }, o: { kind: 'literal', value: fact.object },
          g: { kind: 'iri', value: `urn:kbase:source/${source.id}` }, confidence: 1,
          sourceId: source.id, status: 'confirmed', createdAt: now, updatedAt: now });
      }
    });
    // The space write has succeeded even if the optional localStorage rail is unavailable.
    try { saveSettings(localStorage, checked); } catch { onError('Saved in the spellbook; this browser could not save the local fallback.'); }
  }

  if (freshBook) await writeSettings(fallback);
  const subscription = liveQuery(() => db.statements.toArray()).subscribe({
    next(statements) {
      if (disposed) return;
      try {
        const facts = activeFacts(statements);
        const result = settingsFromFacts(facts, loadSettings(localStorage));
        const spells = readSpells(facts);
        onChange({ ...result, spells });
        try { saveSettings(localStorage, result.settings); } catch { /* Space remains authoritative. */ }
      } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
    },
    error(error) { onError(`Cannot read the spellbook: ${String(error)}`); },
  });
  return {
    ids, activeId: getCurrentKbId(), writeSettings, scene, writeScene,
    play(name: SceneName) {
      const target = findKbByStableId(GAME_SPACES[name].stableId);
      if (!target) throw new Error('That destination is no longer registered.');
      switchToKb(target.id, { to: kbUrl(target.id, '/interact') });
    },
    visit(name: GameSpaceName) {
      // Scene = space. Future diorama exits carry urn:reckons:leap stable ids and use this same switch.
      const target = findKbByStableId(GAME_SPACES[name].stableId);
      if (!target) throw new Error('That destination is no longer registered.');
      switchToKb(target.id, { to: kbUrl(target.id) });
    },
    dispose() { disposed = true; subscription.unsubscribe(); db.close(); },
  };
}
export type GameSpaces = Awaited<ReturnType<typeof openGameSpaces>>;

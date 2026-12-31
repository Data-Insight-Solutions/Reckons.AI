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
import { SCENES, readScene, sceneEditFacts, type SceneName, type SceneSpec } from './scenes';
import { MODEL_DATA, bundledBytes } from './bundled-assets';
import { turtleFacts } from './registry';
import { readCurriculum, readProgress, type Curriculum, type Progress, type CastingMode } from './progression';
import { PREDICATE } from './settings';
import { GAME_SPACE_IDS } from './navigation';
import { readTreasures, type Treasure } from './treasures';

export const GAME_SPACES = {
  room: { stableId: GAME_SPACE_IDS.room, name: 'Spell Canvas · The Moon Study', ttl: roomTurtle },
  book: { stableId: GAME_SPACE_IDS.book, name: 'Spell Canvas · The Spellbook', ttl: bookTurtle },
  workshop: { stableId: GAME_SPACE_IDS.workshop, name: 'Spell Canvas · The Ember Workshop', ttl: workshopTurtle },
  grove: { stableId: GAME_SPACE_IDS.grove, name: 'Spell Canvas · The Glass Grove', ttl: groveTurtle },
} as const;
export type GameSpaceName = keyof typeof GAME_SPACES;
export interface SpaceSnapshot {
  settings: SpellSettings; spells: Spell[]; warnings: string[]; curriculum: Curriculum; progress: Progress;
  scenes: Partial<Record<SceneName, SceneSpec>>; treasures: Treasure[];
}

/** The simple models this game shipped until 2026-12-30, by checksum. Where a saved room still holds one, nobody chose it, so the scanned one takes its place; a model a person uploaded is never touched. */
const RETIRED = new Set(['f708eb10f6f64d5a', '51e0ab1f48954381', '65754449fe514774', '9e37b8131d7e42a1', 'b8dc56e5d29f6fc1', 'f8daea9124a542a0', '53f4933ec547179c', '55b9903e9646dc40', '5b760eda2766f75f', '0c6ac729729acdf9', 'f6fc34c96a03420a']);
export async function isRetired(url: string): Promise<boolean> {
  if (!url.startsWith('data:') || url.length > 60_000) return false;
  const sum = await crypto.subtle.digest('SHA-256', bundledBytes(url));
  return RETIRED.has([...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16));
}

export function activeFacts(statements: readonly Statement[]): Fact[] {
  return statements.filter(s => s.status === 'confirmed' || s.status === 'refined')
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .map(s => ({ subject: s.s.value, predicate: s.p.value, object: s.o.value, objectType: s.o.kind }));
}

/** Uses the app's own databases and stable-id leaps. No parallel scene-navigation or settings store. */
export async function openGameSpaces(onChange: (snapshot: SpaceSnapshot) => void, onError: (message: string) => void) {
  const fallback = loadSettings(localStorage);
  const activeId = getCurrentKbId();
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
  const sceneDbs = { room: new KBaseDB(ids.room), workshop: new KBaseDB(ids.workshop), grove: new KBaseDB(ids.grove) };
  let disposed = false;
  // Embedded GLBs also populate entity model slots and downloaded archives.
  // An authored override wins; opening the game never replaces it.
  for (const name of ['room', 'book', 'workshop', 'grove'] as const) {
    const assetDb = new KBaseDB(ids[name]);
    try {
      for (const fact of turtleFacts(GAME_SPACES[name].ttl).filter(f => f.predicate === 'urn:kbase:asset/model')) {
        const data = MODEL_DATA[fact.object];
        const kept = await assetDb.glbOverrides.get(fact.subject);
        if (data && data !== kept?.url && (!kept || await isRetired(kept.url))) await assetDb.glbOverrides.put({ id: fact.subject, url: data });
      }
    } finally { assetDb.close(); }
  }

  async function scene(name: SceneName): Promise<SceneSpec> {
    return readScene(name, activeFacts(await sceneDbs[name].statements.toArray()));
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
          sourceId: source.id, status: 'refined', createdAt: now, updatedAt: now });
      }
    });
    // The space write has succeeded even if the optional localStorage rail is unavailable.
    try { saveSettings(localStorage, checked); } catch { onError('Saved in the spellbook; this browser could not save the local fallback.'); }
  }

  async function earn(achievement: string, mode: CastingMode) {
    if (disposed) throw new Error('The spellbook is closed.');
    await db.transaction('rw', db.statements, db.sources, async () => {
      const rows = await db.statements.toArray(), facts = activeFacts(rows), curriculum = readCurriculum(facts);
      const item = curriculum.achievements.find(a => a.id === achievement);
      if (!item || !['tap', 'manual'].includes(mode)) throw new Error('Unknown achievement.');
      if (readProgress(facts, curriculum)[achievement]?.includes(mode)) return;
      const source = await db.sources.toCollection().first(); if (!source) throw new Error('The spellbook is missing its import record.');
      const now = Date.now();
      await db.statements.put({ id: crypto.randomUUID(), s: { kind: 'iri', value: item.iri }, p: { kind: 'iri', value: PREDICATE + 'earned-mode' }, o: { kind: 'literal', value: mode },
        g: { kind: 'iri', value: `urn:kbase:source/${source.id}` }, sourceId: source.id, confidence: 1, status: 'refined', createdAt: now, updatedAt: now });
    });
  }
  async function readSnapshot() {
    // Dexie tracks every table read here, including changes committed in another tab.
    const [book, room, workshop, grove, roomModels, workshopModels, groveModels] = await Promise.all([
      db.statements.toArray(), sceneDbs.room.statements.toArray(), sceneDbs.workshop.statements.toArray(), sceneDbs.grove.statements.toArray(),
      sceneDbs.room.glbOverrides.toArray(), sceneDbs.workshop.glbOverrides.toArray(), sceneDbs.grove.glbOverrides.toArray(),
    ]);
    return { book, room, workshop, grove, models: { room: roomModels, workshop: workshopModels, grove: groveModels } };
  }
  function emitSnapshot(rows: Awaited<ReturnType<typeof readSnapshot>>) {
      if (disposed) return;
      try {
        const facts = activeFacts(rows.book);
        const result = settingsFromFacts(facts, loadSettings(localStorage));
        const spells = readSpells(facts);
        if (!spells.some(s => s.status === 'supported' || s.status === 'demo-recorded')) throw new Error('The spellbook has no playable spells.');
        const curriculum = readCurriculum(facts);
        const treasures = readTreasures(facts);
        const scenes: SpaceSnapshot['scenes'] = {};
        for (const name of ['room', 'workshop', 'grove'] as const) {
          try {
            const next = readScene(name, activeFacts(rows[name]));
            for (const object of next.environment) {
              const override = rows.models[name].find(row => row.id === object.iri)?.url;
              const seed = SCENES[name].environment.find(item => item.iri === object.iri)?.model;
              if (!override || override === MODEL_DATA[seed ?? '']) continue;
              const bundled = Object.entries(MODEL_DATA).find(([path, data]) => override === path || override === data);
              if (bundled) object.model = bundled[0];
              else if (/^data:[^,]*;base64,/.test(override) && override.length <= 22_369_700) object.model = override;
              else result.warnings.push(`${object.label ?? object.id}: upload a self-contained GLB of at most 16 MB for the game. Remote model URLs are not loaded.`);
            }
            scenes[name] = next;
          }
          catch (error) { result.warnings.push(`${GAME_SPACES[name].name}: ${String(error)}. Keeping the last valid room.`); }
        }
        onChange({ ...result, spells, curriculum, treasures, scenes, progress: readProgress(facts, curriculum) });
        try { saveSettings(localStorage, result.settings); } catch { /* Space remains authoritative. */ }
      } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  }
  if (freshBook) await writeSettings(fallback);
  emitSnapshot(await readSnapshot());
  const subscription = liveQuery(readSnapshot).subscribe({
    next: emitSnapshot,
    error(error) { onError(`Cannot read the game spaces: ${String(error)}`); },
  });
  return {
    ids, activeId, writeSettings, scene, writeScene, earn,
    editorUrl(name: GameSpaceName) { return kbUrl(ids[name]); },
    play(name: SceneName, lesson?: string) {
      const target = findKbByStableId(GAME_SPACES[name].stableId);
      if (!target) throw new Error('That destination is no longer registered.');
      switchToKb(target.id, { to: kbUrl(target.id, '/spells') + (lesson ? `&lesson=${encodeURIComponent(lesson)}` : '') });
    },
    visit(name: GameSpaceName) {
      // Scene = space. Future diorama exits carry urn:reckons:leap stable ids and use this same switch.
      const target = findKbByStableId(GAME_SPACES[name].stableId);
      if (!target) throw new Error('That destination is no longer registered.');
      switchToKb(target.id, { to: kbUrl(target.id) });
    },
    dispose() { disposed = true; subscription.unsubscribe(); db.close(); Object.values(sceneDbs).forEach(sceneDb => sceneDb.close()); },
  };
}
export type GameSpaces = Awaited<ReturnType<typeof openGameSpaces>>;

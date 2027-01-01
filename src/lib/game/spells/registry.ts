import { Parser } from 'n3';
import spellbook from '../../../../static/starter-spellbook.ttl?raw';
import room from '../../../../static/starter-spell-room.ttl?raw';
import { PREDICATE, type Fact } from './settings';

export const EFFECTS = ['levitate', 'summon', 'fling', 'blast', 'repel', 'freeze', 'unlock', 'disintegrate',
  'shield', 'spirit', 'sink', 'light', 'freeze-all', 'reset', 'transfigure:rabbit', 'transfigure:bird',
  'transfigure:star', 'transfigure:bubble', 'release', 'ascend', 'bombard', 'lower', 'inflate', 'nudge'] as const;
export type Effect = typeof EFFECTS[number];
export type SpellStatus = 'inspired' | '3d-crafted' | 'supported' | 'demo-recorded';
export interface Spell {
  id: string; incantation: string; aliases: string[]; effect: Effect; description: string;
  canonical: boolean; status: SpellStatus; color: string; representation: string; demo?: string;
  glyph: string;
  unlockLevel: number; unlockAchievement?: string;
}
export function turtleFacts(text: string): Fact[] {
  return new Parser().parse(text).map((q: { subject: { value: string }; predicate: { value: string }; object: { value: string; termType: string } }) =>
    ({ subject: q.subject.value, predicate: q.predicate.value, object: q.object.value, objectType: q.object.termType === 'NamedNode' ? 'iri' : q.object.termType === 'BlankNode' ? 'bnode' : 'literal' }));
}
export const SPELLBOOK_FACTS = turtleFacts(spellbook);

/** The bundled space is the table. An edited space may enable only effects the engine actually crafts. */
export function readSpells(facts: readonly Fact[]): Spell[] {
  const order = (subject: string) => Number(facts.find(f => f.subject === subject && f.predicate === PREDICATE + 'order')?.object ?? 999);
  const ids = facts.filter(f => f.predicate === PREDICATE + 'spell-id').sort((a, b) => order(a.subject) - order(b.subject));
  return ids.map(f => {
    const values = (key: string) => facts.filter(v => v.subject === f.subject && v.predicate === PREDICATE + key).map(v => v.object);
    const value = (key: string) => values(key).at(-1) ?? '';
    const status = value('spell-status') as SpellStatus, effect = value('effect') as Effect;
    if (!['inspired', '3d-crafted', 'supported', 'demo-recorded'].includes(status)) throw new Error(`Unknown spell status: ${f.object}`);
    if (['supported', 'demo-recorded'].includes(status) && (!EFFECTS.includes(effect) || value('representation') !== `procedural:${effect}`)) {
      throw new Error(`Spell has no crafted effect: ${f.object}`);
    }
    if (!['true', 'false'].includes(value('canonical'))) throw new Error(`Missing spell origin: ${f.object}`);
    const demo = value('demo-video');
    const unlockLevel = Number(value('unlock-level') || 1);
    if (!Number.isInteger(unlockLevel) || unlockLevel < 1 || unlockLevel > 100) throw new Error(`Invalid unlock level: ${f.object}`);
    return { id: f.object, incantation: value('incantation'), aliases: values('alias'), effect, status, unlockLevel, unlockAchievement: value('unlock-achievement') || undefined,
      description: value('description'), canonical: value('canonical') === 'true', representation: value('representation'), glyph: value('glyph') || effect,
      color: /^#[\da-f]{6}$/i.test(value('color')) ? value('color') : '#8de6dc',
      // Only reviewed, bundled demo files. No remote media or invented URL from edited data.
      demo: status === 'demo-recorded' && /^\/generated\/spells\/[a-z-]+\.webm$/.test(demo) ? demo : undefined };
  });
}
export const SPELLS: readonly Spell[] = readSpells(SPELLBOOK_FACTS);
export const supportedSpells = (spells: readonly Spell[] = SPELLS) => spells.filter(s => s.status === 'supported' || s.status === 'demo-recorded');
export const normalizeSpoken = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Exact → alias → unambiguous prefix → distance <= 2. Silence/short fragments never fuzzy-cast. */
export function matchSpoken(text: string, spells: readonly Spell[] = SPELLS): Spell | null {
  const input = normalizeSpoken(text);
  if (!input || input.length > 64) return null;
  const candidates = supportedSpells(spells).map(spell => ({ spell, names: [spell.incantation, ...spell.aliases].map(normalizeSpoken) }));
  const exact = candidates.filter(c => c.names.includes(input));
  if (exact.length) return exact.length === 1 ? exact[0].spell : null;
  if (input.length < 4) return null;
  const prefixes = candidates.filter(c => c.names.some(n => n.startsWith(input)));
  if (prefixes.length) return prefixes.length === 1 ? prefixes[0].spell : null;
  const scored = candidates.map(c => ({ spell: c.spell, score: Math.min(...c.names.map(n => editDistance(input, n))) })).sort((a, b) => a.score - b.score);
  return scored[0]?.score <= 2 && scored[0].score !== scored[1]?.score ? scored[0].spell : null;
}

/** Content describes bodies; the renderer supplies their representations. Other games add entries here. */
export const OBJECTS = {
  balloon: { radius: 0.32, mass: 0.25, role: 'balloon', color: '#dd8ab7' },
  box: { radius: 0.38, mass: 1, role: 'hazard', color: '#bc8a54' },
  rabbit: { radius: 0.3, mass: 0.3, role: 'prop', color: '#f6d6df' },
  bird: { radius: 0.28, mass: 0.2, role: 'prop', color: '#8fd7fd' },
  star: { radius: 0.3, mass: 0.2, role: 'prop', color: '#ffdf7b' },
  bubble: { radius: 0.38, mass: 0.1, role: 'prop', color: '#b5e5f5' },
  potion: { radius: 0.23, mass: 0.5, role: 'prop', color: '#7bdbb6' },
  book: { radius: 0.3, mass: 0.7, role: 'prop', color: '#9567a6' },
  lantern: { radius: 0.26, mass: 0.6, role: 'prop', color: '#d9b66e' },
  door: { radius: 0.7, mass: 5, role: 'prop', color: '#725784' },
  chest: { radius: 0.42, mass: 2, role: 'prop', color: '#9a744e' },
  barrel: { radius: 0.38, mass: 1.5, role: 'prop', color: '#8c6848' },
  plant: { radius: 0.38, mass: 0.6, role: 'prop', color: '#72a078' },
  chair: { radius: 0.45, mass: 1.5, role: 'prop', color: '#ad8b62' },
  rock: { radius: 0.4, mass: 3, role: 'prop', color: '#91968f' },
  flowers: { radius: 0.3, mass: 0.3, role: 'prop', color: '#ba85be' },
} as const;
export type ObjectKind = keyof typeof OBJECTS;
export const isUnlockTarget = (kind?: ObjectKind | 'window' | null) => kind === 'door' || kind === 'chest';
/**
 * A fixture is part of the room, not a thing in it: no drag, push, lift, release or transfiguration
 * moves it, and it is a fixed body from the moment it appears. Doors only, for now.
 * Matt, 2026-12-03, after testing on an iPad: "the doors are move-able and should not be".
 */
export const isFixture = (kind?: ObjectKind | 'window' | null) => kind === 'door';
/** The level at which a spell unlocks, read from the spellbook so the words on screen follow its data. */
export const unlockLevelOf = (id: string, spells: readonly Spell[] = SPELLS) => spells.find(s => s.id === id)?.unlockLevel ?? 1;

export interface EnvironmentObject {
  id: string; iri: string; kind: ObjectKind; position: [number, number, number]; model?: string; scale: number;
  destination?: string; label?: string; yaw?: number; contents?: { iri: string; kind: ObjectKind };
}
/** Addressable solid props come from the scene space, ready for Accio and future object-conjuring games. */
/** Where things stood before the rooms were furnished (2026-12-30). A room saved earlier, and never rearranged, follows its furniture. */
const FURNISHED: Record<string, [before: string, now: string]> = { 'room-potion': ['-2.65 2.95 -2.7', '-3.3 1.14 -3.1'], 'room-book': ['-1.9 2.95 -2.7', '-2.5 1.2 -3.15'], 'room-lantern': ['2.5 2.95 -2.7', '2.75 1.29 -3.3'], 'room-chest': ['-2.7 0.5 1', '-6.3 0.27 -2.5'], 'room-plant': ['3 0.7 -1', '5.3 0.38 -3.1'], 'workshop-potion': ['-2.65 2.95 -2.7', '-2.5 1.27 -3.8'], 'workshop-book': ['-1.9 2.95 -2.7', '-1.6 1.33 -3.8'], 'workshop-lantern': ['2.5 2.95 -2.7', '0.5 1.29 -3.8'], 'workshop-barrel': ['-2.8 0.5 0', '5 0.38 -2'], 'workshop-chest': ['2.8 0.5 1', '-6.2 0.27 -1.8'], 'grove-potion': ['-2.65 2.95 -2.7', '-3.1 1.22 -3'], 'grove-book': ['-1.9 2.95 -2.7', '-2.3 1.28 -3'], 'grove-lantern': ['2.5 2.95 -2.7', '2.4 1.41 -3'], 'grove-chest': ['-2.7 0.5 1', '-4.6 0.23 -1.6'], 'grove-rock': ['2.8 0.5 1', '4 0.15 0'], 'grove-flowers': ['-2.8 0.5 1', '-4 0.24 0.8'], 'grove-plant': ['3 0.7 -1', '3.6 0.34 -2.6'] };
export function readEnvironment(facts: readonly Fact[]): EnvironmentObject[] {
  const latest = [...facts].reverse();
  const subjects = new Set<string>(), ids = new Set<string>();
  const objects = facts.filter(f => {
    if (f.predicate !== PREDICATE + 'object-id' || subjects.has(f.subject)) return false;
    subjects.add(f.subject); return true;
  }).map(f => latest.find(v => v.subject === f.subject && v.predicate === f.predicate)!);
  return objects.map(f => {
    if (!f.object.trim() || ids.has(f.object)) throw new Error(`Duplicate or empty object id: ${f.object}`);
    ids.add(f.object);
    const value = (predicate: string) => latest.find(v => v.subject === f.subject && v.predicate === PREDICATE + predicate)?.object ?? '';
    const kind = value('object-kind');
    const said = value('position').trim(), position = (FURNISHED[f.object]?.[0] === said ? FURNISHED[f.object][1] : said).split(/\s+/).map(Number);
    if (!Object.hasOwn(OBJECTS, kind) || position.length !== 3 || position.some(n => !Number.isFinite(n) || Math.abs(n) > 10)) {
      throw new Error(`Invalid space object: ${f.object}`);
    }
    const model = latest.find(v => v.subject === f.subject && v.predicate === 'urn:kbase:asset/model')?.object;
    const scale = Number(value('object-scale') || 1);
    if (!Number.isFinite(scale) || scale < 0.3 || scale > 2) throw new Error(`Invalid object scale: ${f.object}`);
    const yaw = Number(value('rotation-y') || 0);
    if (!Number.isFinite(yaw) || Math.abs(yaw) > 180) throw new Error(`Invalid object rotation: ${f.object}`);
    const destination = latest.find(v => v.subject === f.subject && v.predicate === 'urn:reckons:leap')?.object;
    const contentsIri = latest.find(v => v.subject === f.subject && v.predicate === PREDICATE + 'contains' && v.objectType === 'iri')?.object;
    const contentsKind = latest.find(v => v.subject === contentsIri && v.predicate === PREDICATE + 'object-kind')?.object;
    return { id: f.object, iri: f.subject, kind: kind as ObjectKind, position: position as [number, number, number], scale, yaw,
      label: latest.find(v => v.subject === f.subject && v.predicate.endsWith('#label'))?.object,
      destination: destination && /^[a-f0-9-]{36}$/i.test(destination) ? destination : undefined,
      contents: contentsIri && contentsKind && Object.hasOwn(OBJECTS, contentsKind) ? { iri: contentsIri, kind: contentsKind as ObjectKind } : undefined,
      model: model && /^assets\/models\/spell-[a-z]+\.glb$/.test(model) ? model : undefined };
  });
}
export const ENVIRONMENT_OBJECTS = readEnvironment(turtleFacts(room));

export const OBJECT_MODELS = Object.fromEntries(SPELLBOOK_FACTS.filter(f => f.predicate === PREDICATE + 'model-kind').map(f =>
  [f.object, SPELLBOOK_FACTS.find(v => v.subject === f.subject && v.predicate === 'urn:kbase:asset/model')?.object]));

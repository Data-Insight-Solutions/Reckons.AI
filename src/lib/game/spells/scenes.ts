import room from '../../../../static/starter-spell-room.ttl?raw';
import workshop from '../../../../static/starter-spell-workshop.ttl?raw';
import grove from '../../../../static/starter-spell-grove.ttl?raw';
import { turtleFacts, readEnvironment, type EnvironmentObject } from './registry';
import { PREDICATE, type Fact } from './settings';
import type { ObjectiveKind } from './objectives';
import { readStoryQuads } from '$lib/rdf/story-steps';
import { POWERS, type Power } from './treasures';
import { OBJECTS, type ObjectKind } from './registry';

export type SceneName = 'room' | 'workshop' | 'grove';
export interface SceneSpec {
  name: SceneName; title: string; stableId: string; mood: 'moonlit' | 'ember' | 'forest';
  objective: ObjectiveKind; wall: string; floor: string; sky: string; light: string;
  environment: EnvironmentObject[];
  background?: string;
  iri: string; width: number; depth: number; gravity: number; lightIntensity: number; intro: string; introIri: string;
  treasures: Power[]; custom: boolean; customObjects: { kind: ObjectKind; count: number }[];
  nearMissHeight: number; nearMissText: string; successText: string; customGuide: string;
  moonDiscovery?: { achievement: string; hint: string; message: string };
}
export function readScene(name: SceneName, facts: readonly Fact[]): SceneSpec {
  // Active statements arrive oldest first. Single-valued fields use the latest accepted edit.
  const latest = [...facts].reverse();
  const subject = latest.find(f => f.predicate === PREDICATE + 'scene-id')?.subject;
  const value = (key: string) => latest.find(f => f.subject === subject && f.predicate === PREDICATE + key)?.object ?? '';
  const color = (key: string) => { const v = value(key); if (!/^#[\da-f]{6}$/i.test(v)) throw new Error(`Invalid scene colour: ${name}/${key}`); return v; };
  const number = (key: string, fallback: number, min: number, max: number) => {
    const v = value(key) ? Number(value(key)) : fallback;
    if (!Number.isFinite(v) || v < min || v > max) throw new Error(`Invalid scene value: ${name}/${key}`);
    return v;
  };
  const story = readStoryQuads(facts.map(f => ({ subject: { termType: 'NamedNode', value: f.subject }, predicate: { value: f.predicate }, object: { termType: f.objectType === 'iri' ? 'NamedNode' : f.objectType === 'bnode' ? 'BlankNode' : 'Literal', value: f.object } })))[0];
  const mood = value('scene-mood'), objective = value('objective');
  if (!['moonlit', 'ember', 'forest'].includes(mood) || !['keepy-uppy', 'box-drop'].includes(objective)) throw new Error(`Invalid scene: ${name}`);
  const treasures = value('treasure-pool').split(' ').filter(Boolean);
  if (treasures.some(id => !POWERS.includes(id as Power))) throw new Error('Unknown treasure in this room.');
  const customObjects = Object.keys(OBJECTS).filter(kind => !['door', 'chest', 'star'].includes(kind)).map(kind => ({ kind: kind as ObjectKind, count: number(`custom-${kind}-count`, 0, 0, 12) }));
  if (customObjects.some(o => !Number.isInteger(o.count)) || customObjects.reduce((sum, o) => sum + o.count, 0) > 24) throw new Error('Custom mode supports at most 24 objects.');
  return { name, iri: subject!, title: latest.find(f => f.subject === subject && f.predicate.endsWith('#label'))?.object ?? name,
    stableId: latest.find(f => f.predicate === 'urn:reckons:meta/kbStableId')?.object ?? '',
    mood: mood as SceneSpec['mood'], objective: objective as ObjectiveKind,
    background: /^assets\/environments\/spell-[a-z-]+\.webp$/.test(value('background-image')) ? value('background-image') : undefined,
    wall: color('wall-color'), floor: color('floor-color'), sky: color('sky-color'), light: color('light-color'), environment: readEnvironment(facts),
    width: number('scene-width', 14, 10, 20), depth: number('scene-depth', 16, 10, 24), gravity: number('gravity', 4.5, 1, 12), lightIntensity: number('light-intensity', 12, 1, 30),
    intro: story?.steps[0]?.content ?? '', introIri: story?.steps[0]?.iri ?? '', treasures: treasures as Power[], custom: value('custom-mode') === 'true', customObjects,
    nearMissHeight: number('near-miss-height', 0.9, 0.4, 2), nearMissText: value('near-miss-text') || 'Close one!', successText: value('success-text') || 'Beautifully done. Stay and explore.', customGuide: value('custom-guide'),
    moonDiscovery: value('moon-achievement') ? { achievement: value('moon-achievement'), hint: value('moon-hint'), message: value('moon-message') } : undefined };
}
// "room" is the original persistent lookup key. Titles and UI use spaces; existing stable ids stay valid.
export const SCENES: Record<SceneName, SceneSpec> = { room: readScene('room', turtleFacts(room)), workshop: readScene('workshop', turtleFacts(workshop)), grove: readScene('grove', turtleFacts(grove)) };
export const sceneForLesson = (level: number): SceneName => level === 2 ? 'workshop' : level === 3 ? 'grove' : 'room';

/** Both editors write the same stored attributes. */
export function sceneEditFacts(scene: SceneSpec): Fact[] {
  const facts: Fact[] = [['wall-color', scene.wall], ['floor-color', scene.floor], ['sky-color', scene.sky], ['light-color', scene.light],
    ['scene-width', scene.width], ['scene-depth', scene.depth], ['gravity', scene.gravity], ['light-intensity', scene.lightIntensity]]
    .map(([key, value]) => ({ subject: scene.iri, predicate: PREDICATE + key, object: String(value) }));
  for (const object of scene.environment) {
    facts.push({ subject: object.iri, predicate: PREDICATE + 'position', object: object.position.join(' ') },
      { subject: object.iri, predicate: PREDICATE + 'object-scale', object: String(object.scale) },
      { subject: object.iri, predicate: PREDICATE + 'rotation-y', object: String(object.yaw ?? 0) });
  }
  if (scene.introIri) facts.push({ subject: scene.introIri, predicate: 'urn:reckons:story/content', object: scene.intro.slice(0, 1000) });
  facts.push({ subject: scene.iri, predicate: PREDICATE + 'custom-mode', object: String(scene.custom) },
    { subject: scene.iri, predicate: PREDICATE + 'treasure-pool', object: scene.treasures.join(' ') });
  for (const item of scene.customObjects) facts.push({ subject: scene.iri, predicate: PREDICATE + `custom-${item.kind}-count`, object: String(item.count) });
  return facts;
}

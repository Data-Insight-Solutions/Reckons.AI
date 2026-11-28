import room from '../../../../static/starter-spell-room.ttl?raw';
import workshop from '../../../../static/starter-spell-workshop.ttl?raw';
import grove from '../../../../static/starter-spell-grove.ttl?raw';
import { turtleFacts, readEnvironment, type EnvironmentObject } from './registry';
import { PREDICATE } from './settings';
import type { ObjectiveKind } from './objectives';

export type SceneName = 'room' | 'workshop' | 'grove';
export interface SceneSpec {
  name: SceneName; title: string; stableId: string; mood: 'moonlit' | 'ember' | 'forest';
  objective: ObjectiveKind; wall: string; floor: string; sky: string; light: string;
  environment: EnvironmentObject[];
}
function readScene(name: SceneName, ttl: string): SceneSpec {
  const facts = turtleFacts(ttl);
  const subject = facts.find(f => f.predicate === PREDICATE + 'scene-id')?.subject;
  const value = (key: string) => facts.find(f => f.subject === subject && f.predicate === PREDICATE + key)?.object ?? '';
  const color = (key: string) => { const v = value(key); if (!/^#[\da-f]{6}$/i.test(v)) throw new Error(`Invalid scene colour: ${name}/${key}`); return v; };
  const mood = value('scene-mood'), objective = value('objective');
  if (!['moonlit', 'ember', 'forest'].includes(mood) || !['keepy-uppy', 'box-drop'].includes(objective)) throw new Error(`Invalid scene: ${name}`);
  return { name, title: facts.find(f => f.subject === subject && f.predicate.endsWith('#label'))?.object ?? name,
    stableId: facts.find(f => f.predicate === 'urn:reckons:meta/kbStableId')?.object ?? '',
    mood: mood as SceneSpec['mood'], objective: objective as ObjectiveKind,
    wall: color('wall-color'), floor: color('floor-color'), sky: color('sky-color'), light: color('light-color'), environment: readEnvironment(facts) };
}
export const SCENES: Record<SceneName, SceneSpec> = { room: readScene('room', room), workshop: readScene('workshop', workshop), grove: readScene('grove', grove) };
export const sceneForLesson = (level: number): SceneName => level === 2 ? 'workshop' : level === 3 ? 'grove' : 'room';

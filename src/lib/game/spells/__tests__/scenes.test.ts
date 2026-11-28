import { expect, it } from 'vitest';
import { SCENES, readScene, sceneEditFacts, sceneForLesson } from '../scenes';
import study from '../../../../../static/starter-spell-room.ttl?raw';
import { turtleFacts } from '../registry';

it('gives the three lessons distinct persistent identities, backgrounds and objectives', () => {
  expect([1, 2, 3].map(sceneForLesson)).toEqual(['room', 'workshop', 'grove']);
  expect(new Set(Object.values(SCENES).map(s => s.stableId)).size).toBe(3);
  expect(new Set(Object.values(SCENES).map(s => s.mood)).size).toBe(3);
  expect(SCENES.room.objective).toBe('keepy-uppy');
  expect(SCENES.workshop.objective).toBe('box-drop');
  expect(SCENES.grove.mood).toBe('forest');
  for (const scene of Object.values(SCENES)) expect(scene.stableId).toMatch(/^[a-f\d-]{36}$/);
});
it('links the physical doors around the three rooms and gives chests addressable contents', () => {
  for (const [from, to] of [['room', 'workshop'], ['workshop', 'grove'], ['grove', 'room']] as const) {
    expect(SCENES[from].environment.find(o => o.kind === 'door')?.destination).toBe(SCENES[to].stableId);
  }
  for (const name of ['room', 'workshop'] as const) {
    const chest = SCENES[name].environment.find(o => o.kind === 'chest')!;
    expect(chest.contents?.kind).toBe('star');
    expect(chest.contents?.iri).toMatch(/^urn:kbase:concept\/spell-/);
    expect(SCENES[name].environment.some(o => o.iri === chest.contents?.iri)).toBe(false);
  }
});

it('reads the shared story vocabulary and round-trips authored space details', () => {
  const facts = turtleFacts(study), scene = readScene('room', facts);
  expect(scene.intro).toContain('Wingardium Leviosa');
  expect(scene.introIri).toBe('urn:reckons:story/spell-study-welcome');
  scene.intro = 'A different opening.'; scene.depth = 22; scene.gravity = 3;
  scene.environment[0].position = [-1, 2, 1]; scene.environment[0].scale = 1.5;
  const edited = sceneEditFacts(scene), pairs = new Set(edited.map(f => `${f.subject}\n${f.predicate}`));
  const merged = [...facts.filter(f => !pairs.has(`${f.subject}\n${f.predicate}`)), ...edited];
  expect(readScene('room', merged)).toEqual(scene);
  expect(() => readScene('room', merged.map(f => f.predicate.endsWith('/gravity') ? { ...f, object: 'NaN' } : f))).toThrow('Invalid scene value');
  expect(() => readScene('room', merged.map(f => f.predicate.endsWith('/object-scale') ? { ...f, object: '100' } : f))).toThrow();
});

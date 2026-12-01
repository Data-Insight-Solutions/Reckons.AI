import { expect, it } from 'vitest';
import { SCENES, readScene, sceneEditFacts, sceneForLesson } from '../scenes';
import study from '../../../../../static/starter-spell-room.ttl?raw';
import { turtleFacts } from '../registry';
import { PREDICATE } from '../settings';

it('gives the three lessons distinct persistent identities, backgrounds and objectives', () => {
  expect([1, 2, 3].map(sceneForLesson)).toEqual(['room', 'workshop', 'grove']);
  expect(new Set(Object.values(SCENES).map(s => s.stableId)).size).toBe(3);
  expect(new Set(Object.values(SCENES).map(s => s.mood)).size).toBe(3);
  expect(SCENES.room.objective).toBe('keepy-uppy');
  expect(SCENES.workshop.objective).toBe('box-drop');
  expect(SCENES.grove.mood).toBe('forest');
  for (const scene of Object.values(SCENES)) expect(scene.stableId).toMatch(/^[a-f\d-]{36}$/);
});
it('gives the study distinct exits, other rooms a way home, and each chest its own treasure pool', () => {
  for (const [from, to] of [['room', 'workshop'], ['workshop', 'room'], ['grove', 'room']] as const) {
    expect(SCENES[from].environment.find(o => o.kind === 'door')?.destination).toBe(SCENES[to].stableId);
  }
  expect(SCENES.room.environment.filter(o => o.kind === 'door').map(o => o.destination)).toEqual([SCENES.workshop.stableId, SCENES.grove.stableId]);
  expect(new Set(Object.values(SCENES).map(s => s.environment.find(o => o.kind === 'door')!.position.join(' '))).size).toBe(3);
  for (const scene of Object.values(SCENES)) expect(scene.environment.some(o => o.kind === 'chest')).toBe(true);
  expect(Object.values(SCENES).map(s => s.treasures)).toEqual([['ward', 'keep-aloft'], ['slow-fall', 'freeze-guard'], ['bonus-cast', 'ward']]);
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

it('uses the latest accepted values for room and object attributes without duplicating objects', () => {
  const facts = turtleFacts(study);
  const changed = readScene('room', [...facts,
    { subject: SCENES.room.iri, predicate: PREDICATE + 'gravity', object: '6' },
    { subject: 'urn:kbase:concept/spell-room-potion', predicate: PREDICATE + 'object-kind', object: 'rabbit' },
    { subject: 'urn:kbase:concept/spell-room-potion', predicate: PREDICATE + 'position', object: '1 2 3' },
    facts.find(f => f.object === 'room-potion')!,
  ]);
  expect(changed.gravity).toBe(6);
  expect(changed.environment.filter(o => o.id === 'room-potion')).toHaveLength(1);
  expect(changed.environment.find(o => o.id === 'room-potion')).toMatchObject({ kind: 'rabbit', position: [1, 2, 3] });
});

it('rejects conflicting object identities before the renderer can overwrite a body', () => {
  const facts = turtleFacts(study).map(f => f.object === 'room-book' ? { ...f, object: 'room-potion' } : f);
  expect(() => readScene('room', facts)).toThrow('Duplicate or empty object id');
});

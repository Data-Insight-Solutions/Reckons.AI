import { expect, it } from 'vitest';
import { SCENES, sceneForLesson } from '../scenes';

it('gives the three lessons distinct graph identities, backgrounds and objectives', () => {
  expect([1, 2, 3].map(sceneForLesson)).toEqual(['room', 'workshop', 'grove']);
  expect(new Set(Object.values(SCENES).map(s => s.stableId)).size).toBe(3);
  expect(new Set(Object.values(SCENES).map(s => s.mood)).size).toBe(3);
  expect(SCENES.room.objective).toBe('keepy-uppy');
  expect(SCENES.workshop.objective).toBe('box-drop');
  expect(SCENES.grove.mood).toBe('forest');
  for (const scene of Object.values(SCENES)) expect(scene.stableId).toMatch(/^[a-f\d-]{36}$/);
});

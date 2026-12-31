import { expect, it } from 'vitest';
import { Object3D, Mesh } from 'three';
import { buildMoonEncounter } from '../spell-moon';

it('keeps both the creature and willow hidden until illuminated, and hides them again on restart', () => {
  const encounter = buildMoonEncounter();
  const visible = (object: Object3D): boolean => object.visible && (!object.parent || visible(object.parent));
  const figures = ['werewolf', 'weeping-willow'].map(name => encounter.root.getObjectByName(name)!);
  try {
    expect(figures.every(figure => !visible(figure))).toBe(true);
    encounter.tick(60); expect(figures.every(figure => !visible(figure))).toBe(true);
    expect(encounter.reveal()).toBe(true);
    expect(figures.every(visible)).toBe(true);
    expect(encounter.reveal()).toBe(false);
    encounter.reset(); expect(figures.every(figure => !visible(figure))).toBe(true);
    expect(encounter.seen).toBe(false);
  } finally {
    encounter.root.traverse(object => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
      }
    });
  }
});

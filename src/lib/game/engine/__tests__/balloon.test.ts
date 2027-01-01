import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { OBJECTS } from '../../spells/registry';
import { balloonString } from '../balloon';

const R = OBJECTS.balloon.radius;
/** Three balloons as a lesson hangs them, 0.9 apart. */
function row() {
  return [-0.9, 0, 0.9].map((x, i) => {
    const g = new THREE.Group(); g.name = `balloon ${i}`; g.position.set(x, 2.8 + (i % 2) * 0.5, 0.4);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28), new THREE.MeshBasicMaterial()), balloonString()); g.updateMatrixWorld(true); return g;
  });
}
const at = (all: THREE.Group[], x: number, y: number) => new THREE.Raycaster(new THREE.Vector3(x, y, 6), new THREE.Vector3(0, 0, -1)).intersectObjects(all, true)[0]?.object.parent?.name;

describe('pointing at a balloon', () => {
  it('takes the balloon under the pointer, right up to its edge', () => {
    const all = row(); for (const [i, g] of all.entries()) for (const dx of [-0.9, 0, 0.9]) expect(at(all, g.position.x + dx * R, g.position.y), `${i} ${dx}`).toBe(`balloon ${i}`);
  });
  it('takes none just beside one, between two, or on a string', () => {
    const all = row(); for (const g of all) expect(at(all, g.position.x, g.position.y + R * 1.1)).toBeUndefined();
    expect(at(all, -0.45, 2.55)).toBeUndefined(); expect(at(all, 0, 3.3 - 0.65)).toBeUndefined(); expect(at(all, -1.6, 2.4)).toBeUndefined();
  });
});

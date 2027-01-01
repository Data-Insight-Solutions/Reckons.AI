import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { normalizePrototype, instanceOf } from '../nature';

describe('normalizePrototype', () => {
  it('scales an object to exactly unit height with its base at y=0', () => {
    // A box that is 2 tall, offset from the origin in all three axes.
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5));
    mesh.position.set(3, 5, -2);
    normalizePrototype(mesh);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    expect(box.max.y - box.min.y).toBeCloseTo(1, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 5);
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 5);
  });

  it('honours an explicit height', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1));
    normalizePrototype(mesh, 3);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    expect(box.max.y - box.min.y).toBeCloseTo(3, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
  });

  it('preserves aspect ratio (x/z scale follows y scale)', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1));
    normalizePrototype(mesh, 2);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x / size.y).toBeCloseTo(2, 5);
    expect(size.z / size.y).toBeCloseTo(1, 5);
  });
});

describe('instanceOf', () => {
  it('replaces every mesh material and leaves the prototype untouched', () => {
    const original = new THREE.MeshStandardMaterial({ color: '#ff0000' });
    const proto = new THREE.Group();
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), original);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), original);
    proto.add(a, b);

    const tint = new THREE.MeshLambertMaterial({ color: '#00ff00' });
    const clone = instanceOf(proto, tint);

    const meshes: THREE.Mesh[] = [];
    clone.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) meshes.push(mesh);
    });
    expect(meshes).toHaveLength(2);
    for (const mesh of meshes) expect(mesh.material).toBe(tint);
    // Prototype materials are not mutated by instancing.
    expect(a.material).toBe(original);
    expect(b.material).toBe(original);
  });
});
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { denser } from '../growth.js';

/** Edges used by only one triangle, matching points by place, so a texture seam does not count. */
function openEdges(pos: Float32Array, index: Uint32Array): number {
  const key = (i: number) => [0, 1, 2].map((k) => Math.round(pos[i * 3 + k] * 1e4)).join(), edges = new Map<string, number>();
  for (let i = 0; i < index.length; i += 3) for (let k = 0; k < 3; k++) {
    const [a, b] = [key(index[i + k]), key(index[i + ((k + 1) % 3)])].sort();
    if (a !== b) edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
  }
  return [...edges.values()].filter((n) => n === 1).length;
}

describe('denser', () => {
  const box = new THREE.BoxGeometry(1, 0.3, 0.07); // long and thin sides, doubled corner points

  it('splits until no edge is too long, and opens no crack', () => {
    const { pos, index, uv } = denser(box, 0.05);
    expect(index.length / 3).toBeGreaterThan(1000);
    expect(uv!.length / 2).toBe(pos.length / 3);
    expect(openEdges(pos, index)).toBe(0);
    let longest = 0, area = 0;
    const v = (i: number) => new THREE.Vector3().fromArray(pos, index[i] * 3);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [v(i), v(i + 1), v(i + 2)];
      longest = Math.max(longest, a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
    expect(longest).toBeLessThanOrEqual(0.0501);
    expect(area).toBeCloseTo(2 * (0.3 + 0.07 + 0.021), 4);
  });

  it('leaves a mesh that is already fine alone, and stops at the limit', () => {
    expect(denser(box, 5).index.length).toBe(box.index!.count);
    expect(denser(box, 0.001, 5000).index.length / 3).toBeLessThan(5000 * 4 + 1);
  });

  it('takes a mesh without an index', () => {
    expect(openEdges(...(({ pos, index }) => [pos, index] as const)(denser(box.toNonIndexed(), 0.1)))).toBe(0);
  });
});

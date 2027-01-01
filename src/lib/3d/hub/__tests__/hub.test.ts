import { describe, expect, it } from 'vitest';
import type { Statement } from '$lib/rdf/types';
import { HUB_LOOKS, HUB_LOOK_PRED, hubLooksFrom, hubParts, spread } from '../names';
import { makeHub } from '../looks';
import { Mesh } from 'three';

let n = 0;
const st = (s: string, p: string, o: string, kind: 'iri' | 'literal' = 'iri', status = 'confirmed') =>
  ({ id: String(n++), s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind, value: o }, status }) as unknown as Statement;
const leap = (s: string) => st(s, 'urn:reckons:leap', '00000000-0000-4000-8000-000000000001', 'literal');

describe('which entities have a hub look', () => {
  it('reads the look, and ignores words it does not know and refused statements', () => {
    const got = hubLooksFrom([st('a', HUB_LOOK_PRED, 'Tree', 'literal'), st('b', HUB_LOOK_PRED, 'castle', 'literal'), st('c', HUB_LOOK_PRED, 'reef', 'literal', 'rejected')]);
    expect([...got]).toEqual([['i:a', 'tree']]);
  });
  const isHub = (s: string) => st(s, HUB_LOOK_PRED, 'tree', 'literal');
  it('shows every leap on the only hub, and never says zero', () => {
    expect(hubParts([isHub('hub'), leap('x'), leap('y'), leap('hub'), st('hub', 'p', 'x')], 'i:hub')).toBe(2);
    expect(hubParts([isHub('hub')], 'i:hub')).toBe(1);
  });
  it('shows the ones a step away, once each, where there are several hubs', () => {
    const s = [isHub('hub'), isHub('other'), leap('x'), leap('y'), leap('z'), st('hub', 'p', 'x'), st('x', 'q', 'hub'), st('y', 'q', 'hub'), st('hub', 'p', 'plain')];
    expect(hubParts(s, 'i:hub')).toBe(2);
    expect(hubParts(s, 'i:other')).toBe(1);
  });
});

describe('the objects', () => {
  it.each(HUB_LOOKS)('%s is about one unit in size for 1, 7 and 24 leaps, and changes with them', (look) => {
    const sizes = [1, 7, 24].map((of) => {
      const hub = makeHub(look, of);
      let r = 0;
      hub.object.traverse((o) => { if (o instanceof Mesh) { const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) r = Math.max(r, Math.hypot(a.getX(i), a.getY(i), a.getZ(i))); } });
      expect(r).toBeGreaterThan(0.6);
      expect(r).toBeLessThan(1.45);
      let points = 0;
      hub.object.traverse((o) => { if (o instanceof Mesh) { points += o.geometry.attributes.position.count; expect(Array.from(o.geometry.attributes.position.array as Float32Array).every(Number.isFinite)).toBe(true); } });
      hub.update(3); hub.dim(1); hub.dispose();
      return points;
    });
    expect(sizes[0]).toBeLessThan(sizes[1]);
    expect(sizes[1]).toBeLessThan(sizes[2]);
  });
  it('spreads parts without two in one place', () => {
    const at = Array.from({ length: 24 }, (_, i) => spread(i, 24)).map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`);
    expect(new Set(at).size).toBe(24);
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { isSoftware, plainSurfaces, watchDetail } from '../scene-detail';

const run = (w: ReturnType<typeof watchDetail>, seconds: number, frames: number) => { let steps = 0; for (let i = 0; i < frames; i++) if (w.frame(seconds)) steps++; return steps; };

describe('how much detail a scene is drawn with', () => {
  it('stays full on a device that keeps up', () => { const w = watchDetail(); expect(run(w, 1 / 60, 600)).toBe(0); expect(w.level).toBe('full'); });
  it('steps down twice on a slow device, and then stays', () => { const w = watchDetail(); expect(run(w, 0.2, 600)).toBe(2); expect(w.level).toBe('plain'); });
  it('stops at the first step when that is enough', () => { const w = watchDetail(); run(w, 0.06, 30); expect(w.level).toBe('lighter'); run(w, 1 / 60, 600); expect(w.level).toBe('lighter'); });
  it('does not take one long pause, or a hidden tab, for a slow device', () => {
    const w = watchDetail(); for (let i = 0; i < 300; i++) { w.frame(i % 12 ? 1 / 60 : 0.4); w.frame(30); } expect(w.level).toBe('full');
  });
  it('knows the names of software drawing', () => {
    expect(isSoftware('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe(true);
    expect(isSoftware('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true); expect(isSoftware('ANGLE (NVIDIA, NVIDIA GeForce RTX 3090)')).toBe(false); expect(isSoftware('Adreno (TM) 740')).toBe(false);
  });
  it('keeps the color picture and does not turn metal-mapped stone into metal', () => {
    const t = new THREE.Texture(), m = new THREE.MeshStandardMaterial({ map: t, normalMap: t, metalnessMap: t, roughnessMap: t, aoMap: t, metalness: 1 });
    const brass = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.28 }), g = new THREE.Group(); g.add(new THREE.Mesh(undefined, m), new THREE.Mesh(undefined, brass));
    const glaze = new THREE.MeshPhysicalMaterial({ map: t, bumpMap: t, clearcoat: 1 }); g.add(new THREE.Mesh(undefined, glaze));
    plainSurfaces(g); expect(glaze.map).toBe(t); expect(glaze.bumpMap).toBeNull(); expect(glaze.clearcoat).toBe(0); expect(m.map).toBe(t); expect([m.normalMap, m.metalnessMap, m.roughnessMap, m.aoMap]).toEqual([null, null, null, null]); expect(m.metalness).toBeLessThan(0.2); expect(brass.metalness).toBe(1);
  });
});

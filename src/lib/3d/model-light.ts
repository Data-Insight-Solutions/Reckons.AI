/**
 * Soft light from all sides for a 3D model (F307.1). Metal shows only what is around it, and around the canvas there is nothing,
 * so a brass lantern was black. This gives the model a plain room to reflect. The shapes of things without a model stay as they are.
 */
import * as THREE from 'three';
const rooms = new WeakMap<THREE.WebGLRenderer, Promise<THREE.Texture>>();
function roomOf(renderer: THREE.WebGLRenderer): Promise<THREE.Texture> {
  let r = rooms.get(renderer);
  if (!r) rooms.set(renderer, (r = import('three/examples/jsm/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => { const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(new RoomEnvironment(), 0.04).texture; p.dispose(); return t; })));
  return r;
}
/** `model` is a copy. Its materials are copied too, because the same file may be drawn on another canvas. */
export async function lightModel(renderer: THREE.WebGLRenderer, model: THREE.Object3D, strength = 0.6): Promise<void> {
  const room = await roomOf(renderer);
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const lit = (m: THREE.Material) => { if (!(m instanceof THREE.MeshStandardMaterial) || m.envMap) return m; const c = m.clone(); c.envMap = room; c.envMapIntensity = strength; return c; };
    o.material = Array.isArray(o.material) ? o.material.map(lit) : lit(o.material);
  });
}

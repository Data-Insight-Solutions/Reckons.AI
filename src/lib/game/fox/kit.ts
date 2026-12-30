/** Trees, rocks, grass and light for both views of the fox game, so they are the same world. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise } from './island';

export function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const ease = (from: number, to: number, dt: number, speed: number) => from + (to - from) * (1 - Math.exp(-dt * speed));
export const flat = (color: string | number, more: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...more });

/** Push the corners of a shape about, the same way for corners that touch, so it stays closed. */
export function crumple(g: THREE.BufferGeometry, by: number, seed: number): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = (a: number) => noise(x * 3.1 + seed + a, z * 3.1 + y * 5.3 - a) * by;
    p.setXYZ(i, x + k(0), y + k(17), z + k(41));
  }
  g.computeVertexNormals();
  return g;
}

/** Give every face its own color, from where it is and which way it looks. */
export function paint(shape: THREE.BufferGeometry, color: (at: THREE.Vector3, up: number, c: THREE.Color, face: number) => void): THREE.BufferGeometry {
  const g = shape.index ? shape.toNonIndexed() : shape, p = g.getAttribute('position') as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
  const [a, b, d, mid, n] = Array.from({ length: 5 }, () => new THREE.Vector3()), c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); d.fromBufferAttribute(p, i + 2);
    mid.copy(a).add(b).add(d).divideScalar(3); n.subVectors(b, a).cross(d.sub(a)).normalize();
    color(mid, n.y, c, i / 3);
    for (let k = 0; k < 3; k++) c.toArray(col, (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}
const solid = (g: THREE.BufferGeometry, color: string) => paint(g, (_a, _u, c) => c.set(color));

/** Leaves are painted dark below and warm on top, which is most of what makes a tree look round. */
function leaves(g: THREE.BufferGeometry, low: number, high: number, dark: string, light: string, seed: number) {
  const d = new THREE.Color(dark), l = new THREE.Color(light), rnd = dice(seed);
  return paint(g, (at, up, c) => c.lerpColors(d, l, Math.min(1, Math.max(0, ((at.y - low) / (high - low)) * 0.75 + up * 0.25 + (rnd() - 0.5) * 0.22))));
}
/** Every shape stands on 0 and is about 2.4 tall. White instance color leaves it as painted. */
export function roundTree(seed: number): THREE.BufferGeometry {
  const rnd = dice(seed), parts = [solid(new THREE.CylinderGeometry(0.08, 0.17, 1.1, 6).translate(0, 0.5, 0), '#7b5338')];
  parts.push(solid(new THREE.CylinderGeometry(0.035, 0.07, 0.6, 5).translate(0, 0.3, 0).rotateZ(0.8).translate(0.02, 0.75, 0), '#6d4830'));
  const n = 4 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + rnd(), far = i ? 0.36 + rnd() * 0.14 : 0, r = i ? 0.44 + rnd() * 0.14 : 0.68;
    parts.push(leaves(crumple(new THREE.IcosahedronGeometry(r, 1), 0.09, seed + i).scale(1, 0.88, 1).translate(Math.cos(a) * far, i ? 1.28 + rnd() * 0.4 : 1.72, Math.sin(a) * far), 0.9, 2.4, '#2f7a30', '#97cc4a', seed + i));
  }
  return mergeGeometries(parts)!;
}
export function pineTree(seed: number): THREE.BufferGeometry {
  const rnd = dice(seed), parts = [solid(new THREE.CylinderGeometry(0.07, 0.13, 0.7, 6).translate(0, 0.3, 0), '#6b4631')], tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1), r = 0.74 * (1 - k * 0.74), h = 0.78 - k * 0.16, cone = new THREE.ConeGeometry(r, h, 9, 1), p = cone.getAttribute('position') as THREE.BufferAttribute;
    // Every other corner of the hem hangs lower, as branches do.
    for (let v = 0; v < p.count; v++) if (p.getY(v) < 0) { const t = Math.round((Math.atan2(p.getZ(v), p.getX(v)) / 6.283) * 9 + 9), out = Math.hypot(p.getX(v), p.getZ(v)); if (out > 0.01) { p.setY(v, p.getY(v) - (t % 2) * 0.1); p.setX(v, p.getX(v) * (1 - (t % 2) * 0.12)); } }
    parts.push(leaves(cone.rotateY(rnd() * 6).rotateZ((rnd() - 0.5) * 0.07).translate(0, 0.72 + i * 0.4, 0), 0.4, 2.7, '#145240', '#4fae68', seed + i));
  }
  return mergeGeometries(parts)!;
}
/** Dead and leaning, for the dark places. */
export function bareTree(seed: number): THREE.BufferGeometry {
  const rnd = dice(seed), parts = [solid(crumple(new THREE.CylinderGeometry(0.05, 0.19, 2, 6, 4), 0.06, seed).translate(0, 1, 0), '#5b4a45')];
  for (let i = 0; i < 5; i++) parts.push(solid(new THREE.CylinderGeometry(0.015, 0.05, 0.8, 4).translate(0, 0.4, 0).rotateZ(0.7 + rnd() * 0.5).rotateY(rnd() * 6.28).translate(0, 0.8 + i * 0.25, 0), '#66534c'));
  return mergeGeometries(parts)!;
}
export function rock(seed: number, body = '#9d958c', moss = '#7fae4a'): THREE.BufferGeometry {
  const rnd = dice(seed), base = new THREE.Color(body), green = new THREE.Color(moss);
  return paint(crumple(new THREE.IcosahedronGeometry(0.5, 1), 0.2, seed).scale(1, 0.72, 0.86).translate(0, 0.22, 0), (at, up, c) => {
    c.copy(base).offsetHSL(0, 0, (rnd() - 0.5) * 0.07 + (at.y - 0.25) * 0.12);
    if (up > 0.72 && rnd() < 0.6) c.lerp(green, 0.7);
  });
}
export function tuft(seed: number, blades = 6): THREE.BufferGeometry {
  const rnd = dice(seed), pos: number[] = [], col: number[] = [], low = new THREE.Color('#4c9a35'), top = new THREE.Color('#bfe35f');
  for (let i = 0; i < blades; i++) {
    const a = rnd() * 6.28, r = rnd() * 0.11, h = 0.22 + rnd() * 0.22, w = 0.028, x = Math.cos(a) * r, z = Math.sin(a) * r, t = rnd() * 3.14, lean = 0.05 + rnd() * 0.1;
    const l = [x - Math.cos(t) * w, 0, z - Math.sin(t) * w], e = [x + Math.cos(t) * w, 0, z + Math.sin(t) * w], tip = [x + Math.cos(a) * lean, h, z + Math.sin(a) * lean];
    // Both sides are drawn as fronts lit from above: a back face would be lit from below, and be black.
    pos.push(...l, ...e, ...tip, ...e, ...l, ...tip);
    for (const c of [low, low, top, low, low, top]) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}
export function fern(seed: number): THREE.BufferGeometry {
  const rnd = dice(seed), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) parts.push(leaves(new THREE.ConeGeometry(0.09, 0.62, 3).translate(0, 0.31, 0).scale(1, 1, 0.35).rotateX(0.75 + rnd() * 0.35).rotateY((i / 7) * 6.28 + rnd() * 0.4), 0, 0.5, '#2c7a3c', '#8ccf55', seed + i));
  return mergeGeometries(parts)!;
}
export function flower(): THREE.BufferGeometry {
  const parts = [solid(new THREE.CylinderGeometry(0.012, 0.016, 0.26, 4).translate(0, 0.13, 0), '#4c9a35')];
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; parts.push(solid(new THREE.OctahedronGeometry(0.05, 0).scale(1, 0.5, 1).translate(Math.cos(a) * 0.06, 0.27, Math.sin(a) * 0.06), '#ffffff')); }
  parts.push(solid(new THREE.OctahedronGeometry(0.035, 0).translate(0, 0.29, 0), '#ffc93c'));
  return mergeGeometries(parts)!;
}
export function mushroom(): THREE.BufferGeometry {
  return mergeGeometries([solid(new THREE.CylinderGeometry(0.03, 0.045, 0.16, 5).translate(0, 0.08, 0), '#f3e6d2'), solid(new THREE.ConeGeometry(0.12, 0.12, 7).translate(0, 0.2, 0), '#d8523a')])!;
}

/** One breeze for everything that has leaves. Turned off for a person who asked for less motion. */
export const breeze = { value: 0 };
export function leafy(sway: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: sway < 0.2 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = breeze;
    shader.vertexShader = `uniform float breeze;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float gust = sin(breeze * 1.3 + instanceMatrix[3].x * 0.45 + instanceMatrix[3].z * 0.3) + 0.4 * sin(breeze * 3.1 + instanceMatrix[3].x * 1.7);
        transformed.x += gust * ${sway.toFixed(3)} * position.y * position.y;
      #endif`);
  };
  m.customProgramCacheKey = () => `leafy-${sway}`;
  return m;
}
export type Planted = { x: number; y: number; z: number; size: number; turn: number; tint?: string };
export function scatter(shape: THREE.BufferGeometry, material: THREE.Material, list: readonly Planted[], shadow = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(shape, material, Math.max(1, list.length)), o = new THREE.Object3D(), c = new THREE.Color(), rnd = dice(list.length + 5);
  mesh.count = list.length;
  list.forEach((t, i) => {
    o.position.set(t.x, t.y, t.z); o.rotation.set(0, t.turn, 0); o.scale.setScalar(t.size); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    c.set(t.tint ?? '#ffffff').multiplyScalar(0.92 + rnd() * 0.16); mesh.setColorAt(i, c);
  });
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}
/** The same list dealt out over a few shapes, so no two neighbors are twins. */
export function grove(shapes: THREE.BufferGeometry[], material: THREE.Material, list: readonly Planted[]): THREE.InstancedMesh[] {
  return shapes.map((s, k) => scatter(s, material, list.filter((_, i) => i % shapes.length === k)));
}

/** A star of light. MATT, 2026-12-29: "Smaller sparkles are smaller clues." */
export const SPARKLE = { 1: 0.17, 2: 0.32, 3: 0.52 } as const;
export function sparkle(size: 1 | 2 | 3): THREE.Group {
  const g = new THREE.Group(), star = new THREE.Shape(), n = 8;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, r = i % 2 ? 0.23 : 1; star[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r); }
  const shape = new THREE.ShapeGeometry(star), color = size === 1 ? '#fffbe6' : size === 2 ? '#ffe38a' : '#ffd23e';
  g.add(new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide })));
  const halo = new THREE.Mesh(new THREE.CircleGeometry(0.75, 18), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.position.z = -0.01; g.add(halo);
  g.userData.size = SPARKLE[size]; g.scale.setScalar(SPARKLE[size]); g.renderOrder = 6;
  return g;
}
export function twinkle(g: THREE.Group, t: number, turn: number) {
  const k = 0.72 + 0.28 * Math.sin(t * 3.1 + turn * 2);
  g.scale.setScalar(g.userData.size * k); g.children[0].rotation.z = Math.sin(t * 0.8 + turn) * 0.35;
}

/** The thing that drove the fox off the cliff: a pterodactyl, seen as a shape. Wings 2 across. */
export function flyer(material: THREE.Material): { group: THREE.Group; flap(t: number): void } {
  const group = new THREE.Group(), tri = (...p: number[][]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3)); g.computeVertexNormals(); return new THREE.Mesh(g, material); };
  group.add(tri([0.62, 0.02, 0], [0.1, 0, 0.09], [0.1, 0, -0.09], [0.1, 0, 0.09], [-0.45, 0, 0], [0.1, 0, -0.09], [0.3, 0.02, 0], [0.02, 0.12, 0], [0.1, 0, 0]));
  const wings = [1, -1].map((s) => { const w = new THREE.Group(); w.add(tri([0.16, 0, 0], [0.28, 0, s * 0.45], [-0.22, 0, 0], [0.28, 0, s * 0.45], [-0.06, 0, s * 1.05], [-0.16, 0, s * 0.36], [0.28, 0, s * 0.45], [-0.16, 0, s * 0.36], [-0.22, 0, 0])); group.add(w); return { w, s }; });
  group.traverse((o) => { o.castShadow = true; });
  return { group, flap(t) { for (const { w, s } of wings) w.rotation.x = -s * (0.12 + Math.sin(t * 3.4) * 0.38); } };
}

export function disposeAll(scene: THREE.Object3D) {
  scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if (m.material) for (const x of [m.material].flat()) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); } });
}

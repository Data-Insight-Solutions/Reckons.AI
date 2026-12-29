/**
 * TSL surfaces for a finished mesh, such as one an image-to-3D model made (F305.2). The mesh keeps
 * its shape and its painted texture; TSL adds what a baked texture cannot hold: detail finer than
 * its pixels, light that reacts, growth that knows which way is up, and movement.
 */
import * as THREE from 'three/webgpu';
import { GROWTHS, growOn } from './growth.js';
import { STYLES, createKit, finish } from './kit.js';
import { mover } from './motion.js';

export const SURFACES = {
  original: { label: 'Original' },
  detailed: { label: 'Realistic' },
  underwater: { label: 'Underwater' },
  mossy: { label: 'Overgrown' },
  frozen: { label: 'Frozen' },
  molten: { label: 'Molten' },
  crystal: { label: 'Crystal' },
  bronze: { label: 'Old bronze' },
  lowpoly: STYLES.lowpoly,
  anime: STYLES.anime,
  manga: STYLES.manga,
};

function material(TSL, name, old) {
  const { mx_noise_vec3, mx_noise_float, mx_fractal_noise_float, mx_worley_noise_float, positionLocal: p, positionWorld, time } = TSL;
  const map = old.map ? TSL.texture(old.map).rgb : TSL.color(old.color ?? '#999999');
  if (name in STYLES) return createKit(TSL, name).kit.mat({ color: map, roughness: 0.8 });

  const m = new THREE.MeshPhysicalNodeMaterial({ side: old.side });
  const base = old.normalMap ? TSL.normalMap(TSL.texture(old.normalMap), TSL.vec2(old.normalScale)) : TSL.normalView;
  const bump = (scale, amount) => mx_noise_vec3(p.mul(scale)).mul(amount);
  const tone = TSL.luminance(map), facing = TSL.saturate(TSL.dot(TSL.normalView, TSL.positionViewDirection));
  const rim = TSL.float(1).sub(facing).pow(3);
  // The mesh is baked upright, so its own normal already says which way is up (in either shader stage).
  const up = TSL.normalLocal.y;
  const wear = mx_fractal_noise_float(p.mul(9), 4).mul(0.5).add(0.5);
  // Pores and scales: cells finer than the texture, sunk along their edges.
  const cells = mx_worley_noise_float(p.mul(26).add(bump(9, 0.5))), pit = TSL.smoothstep(0.42, 0.8, cells);

  if (name === 'underwater') {
    const flow = positionWorld.xz.mul(3.2);
    const web = (o, s) => mx_worley_noise_float(TSL.vec3(flow.mul(s).add(o), time.mul(0.45))).pow(3).mul(2.4);
    const caustic = web(TSL.vec2(time.mul(0.12), 0), 1).add(web(TSL.vec2(3.7, time.mul(-0.1)), 1.4)).mul(TSL.saturate(up.mul(0.8).add(0.35)));
    m.colorNode = TSL.mix(TSL.saturation(map.pow(1.25), 1.2).mul(TSL.mix(1.1, 0.75, pit)), TSL.color('#0e5f74'), rim.mul(0.55));
    m.emissiveNode = TSL.vec3(0.55, 1, 0.95).mul(caustic).mul(map.add(0.15)).mul(1.5).add(TSL.color('#1c7f92').mul(rim).mul(0.35));
    m.normalNode = TSL.normalize(base.add(bump(30, 0.1)));
    m.roughnessNode = TSL.float(0.22);
    m.clearcoat = 1;
    m.clearcoatRoughness = 0.08;
  } else if (name === 'bronze') {
    const patina = TSL.smoothstep(0.42, 0.68, wear.add(TSL.float(0.4).sub(tone).mul(0.7)).add(pit.mul(0.12)));
    m.colorNode = TSL.mix(TSL.mix(TSL.color('#6b3a17'), TSL.color('#d99a4e'), TSL.saturate(tone.mul(1.7))), TSL.color('#4f9a86').mul(wear.mul(0.5).add(0.6)), patina);
    m.metalnessNode = TSL.mix(1, 0.05, patina);
    m.roughnessNode = TSL.mix(TSL.mix(0.2, 0.42, wear), 0.95, patina);
    m.normalNode = TSL.normalize(base.add(bump(45, TSL.mix(0.05, 0.22, patina))));
  }
  return m;
}

/** Merge vertices onto a coarse grid: fast, and the uneven facets suit a low poly look. */
function coarse(g, cell) {
  const p = g.attributes.position, uv = g.attributes.uv, ix = g.index, n = (ix ?? p).count;
  const sums = new Map(), key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((x) => Math.round(x / cell)).join();
  for (let i = 0; i < p.count; i++) {
    const k = key(i), s = sums.get(k) ?? [0, 0, 0, 0];
    s[0] += p.getX(i); s[1] += p.getY(i); s[2] += p.getZ(i); s[3]++;
    sums.set(k, s);
  }
  const pos = [], uvs = [];
  for (let i = 0; i < n; i += 3) {
    const v = [0, 1, 2].map((k) => (ix ? ix.getX(i + k) : i + k)), ks = v.map(key);
    if (ks[0] === ks[1] || ks[1] === ks[2] || ks[0] === ks[2]) continue;
    for (const k of ks) { const s = sums.get(k); pos.push(s[0] / s[3], s[1] / s[3], s[2] / s[3]); }
    if (uv) for (let k = 0; k < 3; k++) uvs.push(uv.getX(v[0]), uv.getY(v[0]));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.computeVertexNormals();
  return out;
}

/** The same mesh with another surface, 2 units long, standing on the ground. Shape: as buildObject. */
export function dressModel(scene, TSL, name = 'original', detail = 1) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const s = 2 / Math.max(size.x, size.y, size.z);
  const fit = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
  const root = new THREE.Group(), parts = [], grows = [];
  let triangles = 0, biggest = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(fit, o.matrixWorld));
    if (!biggest || g.attributes.position.count > biggest.count) biggest = g.attributes.position;
    if (name === 'lowpoly') g = coarse(g, 0.085);
    const old = Array.isArray(o.material) ? o.material[0] : o.material;
    if (GROWTHS.includes(name)) {
      const made = growOn(g, old, TSL, name, detail);
      made.body.name = 'model';
      parts.push(made.body);
      grows.push(made.grow);
      root.add(made.body, ...made.parts);
      for (const x of [made.body, ...made.parts]) triangles += ((x.geometry.index ?? x.geometry.attributes.position).count / 3) * (x.count ?? 1);
      return;
    }
    const mesh = new THREE.Mesh(g, name === 'original' ? old.clone() : material(TSL, name, old));
    mesh.name = 'model';
    // three 0.187 reuses the last object's shadow shader when a material has no position of its own.
    mesh.material.positionNode ??= TSL.positionLocal;
    parts.push(mesh);
    root.add(mesh);
    triangles += (g.index ?? g.attributes.position).count / 3;
  });
  finish(parts, root, TSL, name, 2, true);
  // One bend for all: the body, its outline, and whatever grows on it.
  const move = mover(TSL, Float32Array.from({ length: biggest.count * 3 }, (_, i) => biggest.getComponent(Math.floor(i / 3), i % 3)), size.y * s), bent = new Set();
  root.traverse(({ material: m }) => { if (m && !bent.has(m)) { bent.add(m); m.positionNode = move.bend(m.positionNode); } });
  return { object: root, move: move.set, grow: (v) => { for (const g of grows) g.value = v; }, parts: parts.length, materials: parts.length, triangles, size: size.multiplyScalar(s).toArray(), problems: [], floating: [] };
}

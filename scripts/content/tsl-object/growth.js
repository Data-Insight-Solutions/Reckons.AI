/**
 * Real geometry on a finished mesh (F305.2). A painted texture only looks deep; here the relief it
 * shows is cut into a denser mesh, a layer (moss, snow, crust) is built up on top of that, and plants,
 * icicles or crystals grow out of it. The shapes are made once in JavaScript; TSL then grows them,
 * moves them in the wind and lights them, on the graphics card.
 */
import * as THREE from 'three/webgpu';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';

export const GROWTHS = ['detailed', 'mossy', 'frozen', 'molten', 'crystal'];

const noise = new ImprovedNoise();
const fbm = (x, y, z, n = 3) => { let s = 0, a = 0.5; for (; n--; a /= 2, x *= 2, y *= 2, z *= 2) s += a * noise.noise(x, y, z); return s; };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The same object must grow the same way each time. */
function dice(seed = 1) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * One id per place in space and side: vertices are doubled along texture seams and must move
 * together, but the two skins of a thin wing can share a place and must stay apart.
 */
function weld(pos, normal) {
  const places = new Map(), id = new Uint32Array(pos.length / 3);
  let count = 0;
  for (let i = 0; i < id.length; i++) {
    const j = i * 3, k = `${Math.round(pos[j] * 2e4)},${Math.round(pos[j + 1] * 2e4)},${Math.round(pos[j + 2] * 2e4)}`;
    let sides = places.get(k);
    if (!sides) places.set(k, sides = []);
    let side = sides.find((s) => !normal || normal[j] * s.n[0] + normal[j + 1] * s.n[1] + normal[j + 2] * s.n[2] > -0.3);
    if (!side) sides.push(side = { id: count++, n: normal ? [normal[j], normal[j + 1], normal[j + 2]] : [0, 0, 0] });
    id[i] = side.id;
  }
  return { id, count };
}

/** Smooth normals across texture seams. */
function normalsOf(pos, index, { id, count }) {
  const sum = new Float32Array(count * 3), out = new Float32Array(pos.length);
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) sum[id[index[i + k]] * 3 + d] += n[d];
  }
  for (let i = 0; i < id.length; i++) {
    const j = id[i] * 3, l = Math.hypot(sum[j], sum[j + 1], sum[j + 2]) || 1;
    for (let d = 0; d < 3; d++) out[i * 3 + d] = sum[j + d] / l;
  }
  return out;
}

/** Split every edge longer than `longest`. Both sides of an edge agree, so no cracks open. */
export function denser(g, longest, most = 420_000) {
  const pos = [...g.attributes.position.array], nor = g.attributes.normal ? [...g.attributes.normal.array] : null, uv = g.attributes.uv ? [...g.attributes.uv.array] : null, max = longest * longest;
  let index = g.index ? [...g.index.array] : [...pos.keys()].slice(0, pos.length / 3);
  for (let pass = 0; pass < 7; pass++) {
    const mids = new Map(), next = [];
    let split = false;
    const mid = (a, b) => {
      const dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2];
      if (dx * dx + dy * dy + dz * dz <= max) return -1;
      const k = a < b ? a * 4194304 + b : b * 4194304 + a;
      let m = mids.get(k);
      if (m === undefined) {
        m = pos.length / 3;
        for (let d = 0; d < 3; d++) pos.push((pos[a * 3 + d] + pos[b * 3 + d]) / 2);
        if (nor) for (let d = 0; d < 3; d++) nor.push((nor[a * 3 + d] + nor[b * 3 + d]) / 2);
        if (uv) uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2);
        mids.set(k, m);
      }
      return m;
    };
    for (let i = 0; i < index.length; i += 3) {
      let [a, b, c] = [index[i], index[i + 1], index[i + 2]], [x, y, z] = [mid(a, b), mid(b, c), mid(c, a)];
      const n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) { next.push(a, b, c); continue; }
      split = true;
      if (n === 3) { next.push(a, x, z, x, b, y, z, y, c, x, y, z); continue; }
      // Turn the triangle so that a-b is split (one split) or b-c is not (two splits).
      while (n === 1 ? x < 0 : y >= 0) [a, b, c, x, y, z] = [b, c, a, y, z, x];
      if (n === 1) next.push(a, x, c, x, b, c);
      else next.push(a, x, z, x, b, c, x, c, z);
    }
    index = next;
    if (!split || index.length / 3 > most) break;
  }
  return { pos: new Float32Array(pos), nor: nor && new Float32Array(nor), uv: uv && new Float32Array(uv), index: new Uint32Array(index) };
}

/** Read the painted texture: its colour, and how much lighter each place is than its surroundings. */
function paint(map) {
  const N = 1024, img = map?.image;
  if (!img || typeof document === 'undefined') return null;
  const c = Object.assign(document.createElement('canvas'), { width: N, height: N }), ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, N, N);
  const px = ctx.getImageData(0, 0, N, N).data, sum = new Float64Array((N + 1) * (N + 1)), lum = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0, row = 0; x < N; x++) {
    const i = y * N + x;
    row += lum[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
    sum[(y + 1) * (N + 1) + x + 1] = sum[y * (N + 1) + x + 1] + row;
  }
  const mean = (x, y, r) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(N, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(N, y + r + 1);
    return (sum[y1 * (N + 1) + x1] - sum[y0 * (N + 1) + x1] - sum[y1 * (N + 1) + x0] + sum[y0 * (N + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const at = (u, v) => [((Math.floor(u * N) % N) + N) % N, ((Math.floor((map.flipY ? 1 - v : v) * N) % N) + N) % N];
  return {
    relief(u, v) { const [x, y] = at(u, v), wide = mean(x, y, 16); return Math.max(-1, Math.min(1, (mean(x, y, 1) - wide) / (wide + 0.12) * 1.6)); },
    color(u, v) { const [x, y] = at(u, v), i = (y * N + x) * 4; return [px[i], px[i + 1], px[i + 2]].map((k) => (k / 255) ** 2.2); },
  };
}

/**
 * How deep the relief may be cut at each point, 0 to 1. A wing is two surfaces close together: cutting
 * into one pushes it through the other, so look a short way inwards for a surface facing away.
 */
export function roomInside(pos, normal, reach = 0.04) {
  const cell = 0.01, key = (x, y, z) => (Math.floor(x / cell) + 512) * 1048576 + (Math.floor(y / cell) + 512) * 1024 + Math.floor(z / cell) + 512, near = new Map(), n = pos.length / 3, out = new Float32Array(n).fill(1);
  for (let i = 0; i < n; i++) near.set(key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), i);
  for (let i = 0; i < n; i++) for (let d = 0; d < reach; d += cell * 0.8) {
    const [x, y, z] = [0, 1, 2].map((k) => pos[i * 3 + k] - normal[i * 3 + k] * d), j = near.get(key(x, y, z));
    if (j === undefined || normal[i * 3] * normal[j * 3] + normal[i * 3 + 1] * normal[j * 3 + 1] + normal[i * 3 + 2] * normal[j * 3 + 2] > -0.3) continue;
    out[i] = Math.max(0, d - cell) / reach;
    break;
  }
  return out;
}

/** How thick the layer is at a point, 0 to 1, before its own lumps. */
const COVER = {
  detailed: () => 0,
  mossy: (p, n, r) => smooth(0.12, 0.62, n[1] + fbm(p[0] * 3.4, p[1] * 3.4, p[2] * 3.4) * 1.5 - r * 0.25),
  frozen: (p, n) => smooth(0.28, 0.7, n[1] + fbm(p[0] * 4, p[1] * 4, p[2] * 4) * 0.5),
  molten: (p) => plates(p).edge,
  crystal: (p) => smooth(0.12, 0.3, fbm(p[0] * 2.6 + 3, p[1] * 2.6 + 5, p[2] * 2.6)),
};
const THICK = {
  mossy: (p, c) => c * (0.014 + 0.02 * Math.abs(fbm(p[0] * 26, p[1] * 26, p[2] * 26)) * 2),
  frozen: (p, c) => c * (0.034 + 0.02 * fbm(p[0] * 6, p[1] * 6, p[2] * 6)),
  molten: (p, c) => c * (0.007 + 0.01 * plates(p).id + 0.006 * fbm(p[0] * 24, p[1] * 24, p[2] * 24)),
  crystal: () => 0,
  detailed: () => 0,
};
/** Cooled plates of rock: cells, with a gap where two of them meet. */
function plates(p, scale = 8.5) {
  const q = p.map((x, k) => x * scale + 0.45 * noise.noise(p[k] * 9, p[(k + 1) % 3] * 9, k * 7)), f = q.map(Math.floor);
  let near = 9, second = 9, id = 0;
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
    const c = [f[0] + i, f[1] + j, f[2] + k], h = (s) => { const v = Math.sin(c[0] * 127.1 + c[1] * 311.7 + c[2] * 74.7 + s) * 43758.5453; return v - Math.floor(v); };
    const d = Math.hypot(c[0] + h(1) - q[0], c[1] + h(2) - q[1], c[2] + h(3) - q[2]);
    if (d < near) { second = near; near = d; id = h(4); } else if (d < second) second = d;
  }
  return { edge: smooth(0.05, 0.2, second - near), id };
}

/** Points spread over the surface, more of them where `want` is high. */
function scatter(geo, count, want, rnd) {
  const { position: P, normal: NN, uv: U } = geo.attributes, ix = geo.index.array, sums = new Float32Array(ix.length / 3), out = [];
  const v = [0, 1, 2].map(() => new THREE.Vector3()), at = (k, i) => v[k].fromBufferAttribute(P, ix[i + k]);
  let total = 0;
  for (let i = 0; i < ix.length; i += 3) {
    const area = new THREE.Vector3().crossVectors(at(1, i).clone().sub(at(0, i)), at(2, i).clone().sub(v[0])).length();
    sums[i / 3] = total += area;
  }
  for (let tries = 0; tries < count * 14 && out.length < count; tries++) {
    const t = rnd() * total;
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (sums[m] < t) lo = m + 1; else hi = m; }
    const i = lo * 3, a = ix[i];
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    let [x, y] = [rnd(), rnd()];
    if (x + y > 1) [x, y] = [1 - x, 1 - y];
    [1 - x - y, x, y].forEach((w, k) => { p.addScaledVector(at(k, i), w); n.addScaledVector(new THREE.Vector3().fromBufferAttribute(NN, ix[i + k]), w); });
    n.normalize();
    if (rnd() < want(p, n)) out.push({ p, n, uv: U ? [U.getX(a), U.getY(a)] : [0, 0] });
  }
  return out;
}

const shapes = {
  leaf() { // a pointed leaf folded along its middle, lying along +y
    const g = new THREE.BufferGeometry(), rows = [[0, 0], [0.34, 0.2], [0.42, 0.42], [0.26, 0.72], [0, 1]], pos = [], ix = [];
    for (const [w, y] of rows) pos.push(-w, y, w * 0.35 + y * y * 0.25, 0, y, y * y * 0.25, w, y, w * 0.35 + y * y * 0.25);
    for (let r = 0; r < 4; r++) for (const o of [0, 1]) { const a = r * 3 + o; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  },
  blade() { const g = new THREE.PlaneGeometry(0.09, 1, 1, 4).translate(0, 0.5, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setXYZ(i, p.getX(i) * (1 - y * 0.92), y, y * y * 0.35); } g.computeVertexNormals(); return g; },
  flower() { const g = new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 1; i < p.count; i++) { const k = i % 2 ? 1 : 0.45; p.setXYZ(i, p.getX(i) * k, 0.16 * k + 0.3, p.getZ(i) * k); } p.setY(0, 0.3); g.computeVertexNormals(); return g; },
  icicle() { const g = new THREE.CylinderGeometry(0.5, 0.02, 1, 7, 6).translate(0, -0.5, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.22 * Math.sin(p.getY(i) * 19); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals(); return g; },
  prism() { const g = new THREE.CylinderGeometry(0.42, 0.5, 0.78, 6, 1).translate(0, 0.39, 0).toNonIndexed(), t = new THREE.ConeGeometry(0.42, 0.24, 6).translate(0, 0.9, 0).toNonIndexed(), out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute([...g.attributes.position.array, ...t.attributes.position.array], 3)); out.computeVertexNormals(); return out; },
  ember() { return new THREE.OctahedronGeometry(0.5, 0); },
};

/**
 * One kind of thing, many times. `place` turns a surface point into a direction, a size and a colour.
 * The instance is already placed when TSL sees it, so `anchor` tells the shader where it is rooted.
 */
function many(TSL, name, points, grow, mat, place) {
  const g = shapes[name](), mesh = new THREE.InstancedMesh(g, mat, points.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), anchor = new Float32Array(points.length * 4), col = new THREE.Color();
  points.forEach(({ p, n, uv }, i) => {
    const { dir, size, color, turn = 0, late = 0 } = place(p, n, uv, i);
    q.setFromUnitVectors(up, dir.normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(up, turn));
    mesh.setMatrixAt(i, m.compose(p, q, size));
    mesh.setColorAt(i, col.setRGB(...color));
    anchor.set([p.x, p.y, p.z, late], i * 4);
  });
  g.setAttribute('anchor', new THREE.InstancedBufferAttribute(anchor, 4));
  const a = TSL.attribute('anchor', 'vec4'), open = TSL.smoothstep(a.w.mul(0.7), a.w.mul(0.7).add(0.3), grow);
  const extra = mat.userData.sway ? mat.userData.sway(a) : TSL.vec3(0);
  mat.positionNode = TSL.mix(a.xyz, TSL.positionLocal, open).add(extra);
  mesh.name = `${name}s`;
  mesh.frustumCulled = false;
  mesh.castShadow = name !== 'ember';
  mesh.receiveShadow = true;
  return mesh;
}

/** Wind: tips move, roots do not. Neighbours move together because the gust depends on the place. */
const wind = (TSL, amount) => (a) => {
  const tip = TSL.distance(TSL.positionLocal, a.xyz), gust = TSL.sin(TSL.time.mul(1.7).add(a.x.mul(3)).add(a.z.mul(2))).add(TSL.sin(TSL.time.mul(4.3).add(a.x.mul(17)).add(a.y.mul(13))).mul(0.35));
  return TSL.vec3(gust, gust.mul(-0.12), gust.mul(0.5)).mul(tip).mul(amount);
};

/**
 * @param g      the mesh's geometry, already 2 units long and standing on the ground
 * @param old    its own material, for the painted texture
 * @returns the new body plus whatever grows on it. `grow` runs from 0 to 1.
 */
export function growOn(g, old, TSL, name, detail = 1) {
  const { mx_noise_float, mx_noise_vec3, mx_fractal_noise_float, positionLocal: at } = TSL;
  const grow = TSL.uniform(1), rnd = dice(name.length * 97), tex = paint(old.map);
  const { pos, uv, nor, index } = denser(g, 0.0115 / detail), welded = weld(pos, nor), first = normalsOf(pos, index, welded), n = pos.length / 3;

  // Relief: average over the copies of each point, so that a texture seam does not tear open.
  const lift = new Float32Array(welded.count), hits = new Uint16Array(welded.count), rise = new Float32Array(n);
  if (tex && uv) for (let i = 0; i < n; i++) { lift[welded.id[i]] += tex.relief(uv[i * 2], uv[i * 2 + 1]); hits[welded.id[i]]++; }
  const room = roomInside(pos, first), made = (g.index ?? g.attributes.position).count / 3, deep = made > 60_000 ? 0.0035 : 0.0085; // a fine mesh already holds most of its relief
  const body = new Float32Array(pos), layer = new Float32Array(pos.length), cover = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rise[i] = lift[welded.id[i]] / (hits[welded.id[i]] || 1), j = i * 3, P = [pos[j], pos[j + 1], pos[j + 2]], N = [first[j], first[j + 1], first[j + 2]];
    const c = cover[i] = COVER[name](P, N, r), t = THICK[name](P, c);
    for (let k = 0; k < 3; k++) {
      body[j + k] = P[k] + N[k] * (r * deep * room[i] + (1 - room[i]) * 0.0012); // and hold thin skins a little apart
      // Snow and moss pile up; crust and scales push straight out.
      layer[j + k] = body[j + k] + (name === 'frozen' ? (k === 1 ? 0.75 : 0) + N[k] * 0.4 : N[k]) * t;
    }
  }
  const geo = new THREE.BufferGeometry(), set = (k, v, s) => geo.setAttribute(k, new THREE.BufferAttribute(v, s));
  set('position', body, 3); set('normal', normalsOf(body, index, welded), 3); if (uv) set('uv', uv, 2);
  set('grown', layer, 3); set('grownNormal', normalsOf(layer, index, welded), 3);
  const facts = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { facts[i * 2] = cover[i]; facts[i * 2 + 1] = rise[i]; }
  set('facts', facts, 2);
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  const top = geo.clone();
  top.setAttribute('position', geo.attributes.grown); top.setAttribute('normal', geo.attributes.grownNormal);

  const map = old.map ? TSL.texture(old.map).rgb : TSL.color(old.color ?? '#999999'), f = TSL.varying(TSL.attribute('facts', 'vec2')), on = f.x.mul(grow);
  const m = new THREE.MeshPhysicalNodeMaterial({ side: old.side });
  m.positionNode = TSL.mix(at, TSL.attribute('grown', 'vec3'), grow);
  const shape = TSL.transformNormalToView(TSL.varying(TSL.mix(TSL.normalLocal, TSL.attribute('grownNormal', 'vec3'), grow))).normalize().mul(TSL.faceDirection); // a single skin seen from behind still faces the viewer
  const rough = (s, a) => mx_noise_vec3(TSL.positionGeometry.mul(s)).mul(a), own = TSL.positionGeometry;
  // Dirt sits in what is low; edges that stick out are rubbed lighter.
  const aged = map.mul(TSL.smoothstep(-0.55, 0.3, f.y).mul(0.75).add(0.35)).mul(TSL.smoothstep(0.35, 1, f.y).mul(0.35).add(1));
  const parts = [], add = (kind, count, want, mat, place) => { const pts = scatter(top, Math.round(count * detail), want, rnd); if (pts.length) parts.push(many(TSL, kind, pts, grow, mat, place)); };
  const vec = (x, y, z) => new THREE.Vector3(x, y, z), jitter = (k) => vec(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(k);
  m.colorNode = aged;
  m.normalNode = shape.add(rough(120, 0.12)).normalize();
  const own4 = old.roughnessMap ? TSL.texture(old.roughnessMap) : null, painted = own4 ? own4.g : TSL.float(0.62);
  m.roughnessNode = TSL.clamp(painted.sub(f.y.mul(0.15)), 0.12, 1);

  if (name === 'detailed') {
    m.colorNode = aged.mul(1.15);
    if (own4) m.metalnessNode = own4.b.mul(0.8);
    m.clearcoat = 0.3;
    m.clearcoatRoughness = 0.35;
  } else if (name === 'mossy') {
    const tuft = mx_noise_float(own.mul(95)).mul(0.5).add(0.5), green = TSL.mix(TSL.color('#1d3312'), TSL.color('#7f9c35'), tuft.mul(0.7).add(mx_fractal_noise_float(own.mul(6), 2).mul(0.4)));
    m.colorNode = TSL.mix(aged.mul(0.85), green, TSL.smoothstep(0.1, 0.45, on));
    m.normalNode = shape.add(rough(110, 0.45).mul(on)).normalize();
    m.roughnessNode = TSL.mix(0.7, 1, on);
    const leafy = (sway, shine) => { const l = new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, roughness: shine }); l.userData.sway = wind(TSL, sway); return l; };
    const field = (p) => fbm(p.x * 2.6 + 3, p.y * 2.6, p.z * 2.6 + 9);
    add('leaf', 5200, (p, k) => (k.y > -0.35 ? smooth(0, 0.16, field(p)) : 0), leafy(0.1, 0.42), (p, k) => {
      const s = 0.026 + rnd() * 0.03, g = 0.55 + rnd() * 0.6, old = rnd() < 0.05;
      return { dir: k.clone().multiplyScalar(0.55).add(vec(0, -0.55, 0)).add(jitter(1.1)), size: vec(s, s * 1.15, s), turn: rnd() * 6.3, late: rnd(), color: old ? [0.42, 0.2, 0.03] : [0.05 * g, 0.19 * g, 0.028 * g] };
    });
    add('blade', 5200, (p, k) => smooth(0.62, 0.9, k.y) * smooth(-0.12, 0.12, fbm(p.x * 5, p.y * 5, p.z * 5)), leafy(0.24, 0.7), () => { const g = 0.6 + rnd() * 0.7; return { dir: vec(0, 1, 0).add(jitter(0.7)), size: vec(0.05, 0.03 + rnd() * 0.055, 0.05), turn: rnd() * 6.3, late: rnd(), color: [0.12 * g, 0.24 * g, 0.03 * g] }; });
    add('flower', 90, (p, k) => smooth(0.6, 0.9, k.y), leafy(0.05, 0.8), () => { const s = 0.026 + rnd() * 0.018; return { dir: vec(0, 1, 0).add(jitter(0.6)), size: vec(s, s, s), late: 0.7 + rnd() * 0.3, color: rnd() < 0.6 ? [0.9, 0.85, 0.75] : [0.75, 0.3, 0.55] }; });
  } else if (name === 'frozen') {
    const glint = TSL.smoothstep(0.72, 0.8, mx_noise_float(own.mul(210))).mul(TSL.saturate(TSL.sin(TSL.time.mul(1.4).add(own.x.mul(40)).add(own.y.mul(31))))), snow = TSL.smoothstep(0.08, 0.3, on), rime = TSL.smoothstep(0.3, 0.75, mx_fractal_noise_float(own.mul(5), 3).add(0.4)).mul(grow).mul(0.5);
    m.colorNode = TSL.mix(TSL.mix(aged.mul(TSL.mix(TSL.vec3(1), TSL.vec3(0.62, 0.8, 1), grow)), TSL.color('#c6e2f2'), rime), TSL.color('#eef4fb'), snow);
    m.normalNode = shape.add(rough(150, 0.1)).normalize();
    m.roughnessNode = TSL.mix(TSL.mix(0.45, 0.16, grow), 0.85, snow);
    m.emissiveNode = TSL.vec3(0.7, 0.85, 1).mul(glint).mul(snow).mul(0.9);
    m.clearcoatNode = TSL.oneMinus(snow).mul(grow);
    m.clearcoatRoughness = 0.12;
    const ice = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.06, transparent: true, clearcoat: 1 }), edge = TSL.oneMinus(TSL.saturate(TSL.dot(TSL.normalView, TSL.positionViewDirection)));
    ice.colorNode = TSL.color('#d6efff');
    ice.opacityNode = edge.pow(1.5).mul(0.6).add(0.42);
    ice.emissiveNode = TSL.color('#5fb4e6').mul(edge.pow(2)).mul(0.5);
    add('icicle', 620, (p, k) => (p.y > 0.16 ? smooth(0.35, 0.8, -k.y) : 0), ice, (p) => { const l = Math.min(p.y * 0.7, 0.05 + rnd() ** 3 * 0.24), w = 0.012 + l * 0.085; return { dir: vec(0, 1, 0), size: vec(w, l, w), turn: rnd() * 6.3, late: rnd(), color: [1, 1, 1] }; });
  } else if (name === 'molten') {
    const crack = TSL.oneMinus(TSL.smoothstep(0.02, 0.55, f.x)).mul(grow), pulse = mx_noise_float(TSL.vec3(own.x.mul(3), own.y.mul(3).sub(TSL.time.mul(0.5)), own.z.mul(3))).mul(0.45).add(0.75);
    m.colorNode = TSL.mix(aged, TSL.mix(TSL.color('#17110f'), TSL.color('#453b38'), mx_fractal_noise_float(own.mul(13), 4).mul(0.6).add(0.4)), grow);
    m.normalNode = shape.add(rough(55, 0.35)).normalize();
    m.roughnessNode = TSL.float(0.9);
    m.emissiveNode = TSL.mix(TSL.color('#c21a02'), TSL.color('#ffc14a'), TSL.smoothstep(0.35, 1.1, crack.mul(pulse))).mul(crack).mul(pulse).mul(5);
    const spark = new THREE.MeshBasicNodeMaterial();
    spark.colorNode = TSL.vec3(6, 1.9, 0.35);
    spark.userData.sway = (a) => { const t = TSL.fract(TSL.time.mul(0.16).add(a.w.mul(7.31))); return TSL.vec3(TSL.sin(t.mul(9).add(a.w.mul(40))).mul(0.07), t.mul(0.95), TSL.cos(t.mul(8).add(a.w.mul(23))).mul(0.07)); };
    add('ember', 300, (p) => 1 - plates([p.x, p.y, p.z]).edge, spark, () => { const s = 0.005 + rnd() * 0.008; return { dir: vec(0, 1, 0), size: vec(s, s, s), late: rnd(), color: [1, 1, 1] }; });
  } else if (name === 'crystal') {
    const gem = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.08, metalness: 0.1, clearcoat: 1, iridescence: 0.8, iridescenceIOR: 1.7 }), edge = TSL.oneMinus(TSL.saturate(TSL.dot(TSL.normalView, TSL.positionViewDirection)));
    gem.emissiveNode = TSL.instanceColor?.mul(edge.pow(2).mul(1.4).add(TSL.sin(TSL.time.mul(1.1).add(TSL.positionWorld.y.mul(5))).mul(0.12)).add(0.25)) ?? TSL.color('#6a2fd0').mul(edge.pow(2).mul(1.2).add(0.2));
    m.colorNode = TSL.mix(aged.mul(TSL.mix(1, 0.6, grow)), TSL.color('#3a2366'), on.mul(0.75));
    m.emissiveNode = TSL.color('#6f35e0').mul(on.pow(2)).mul(0.25);
    add('prism', 1500, (p, k) => COVER.crystal([p.x, p.y, p.z]) * smooth(-0.3, 0.5, k.y), gem, (p, k) => {
      const c = COVER.crystal([p.x, p.y, p.z]), l = (0.03 + rnd() ** 2.5 * 0.16) * c, w = l * (0.2 + rnd() * 0.14) + 0.004, h = rnd();
      return { dir: k.clone().add(jitter(0.8)), size: vec(w, l, w), turn: rnd() * 6.3, late: rnd(), color: h < 0.6 ? [0.3, 0.1, 0.75] : h < 0.85 ? [0.12, 0.3, 0.9] : [0.75, 0.18, 0.6] };
    });
  }
  return { body: new THREE.Mesh(geo, m), parts, grow };
}

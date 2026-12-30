/**
 * The candy of the claw machine, and the carts that drive it round (F326). Everything here is our own and made by rule:
 * no shape, name or character is taken from a film or another game. Each sweet stands on y = 0 and is as tall as
 * `CANDY` in machine.ts says.
 */
import * as THREE from 'three';
import { CANDY, type Candy } from './machine';

export interface Sweets { make(candy: Candy, color?: number): THREE.Object3D; /** A thick round token with somebody's own picture on both sides. */ badge(candy: Candy, face: THREE.Texture): THREE.Object3D; cart(color: number): { body: THREE.Group; wheels: THREE.Object3D[]; seat: THREE.Object3D }; dispose(): void }
/** Bright, and told apart by how light they are as well as by hue. */
export const COLORS = ['#ff4f7b', '#2fc7b5', '#ffb52e', '#8d5bff', '#57c84d', '#ff7a3c', '#3d9bff'];

/** A picture drawn once on a canvas. */
export function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
/** Stripes that wind round, as on a candy cane. */
export const stripes = (a: string, b: string) => drawn(64, 64, (g) => { g.fillStyle = a; g.fillRect(0, 0, 64, 64); g.fillStyle = b; for (const x of [-64, 0]) { g.beginPath(); g.moveTo(x, 64); g.lineTo(x + 32, 64); g.lineTo(x + 96, 0); g.lineTo(x + 64, 0); g.fill(); } });

/**
 * A soft shape from rounded blobs run into each other: the surface where their distances, blended, are zero. Each cell the
 * surface passes gets one point, and neighbors are joined (surface nets), so there is not a seam anywhere.
 */
type Blob = [x: number, y: number, z: number, rx: number, ry: number, rz: number];
export function molded(blobs: readonly Blob[], soft: number, cells = 44): THREE.BufferGeometry {
  const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const b of blobs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b[k] - b[k + 3] - 0.06); hi[k] = Math.max(hi[k], b[k] + b[k + 3] + 0.06); }
  const h = Math.max(...hi.map((v, k) => v - lo[k])) / cells, n = hi.map((v, k) => Math.ceil((v - lo[k]) / h) + 1), id = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const field = (x: number, y: number, z: number) => { let d = 9; for (const [bx, by, bz, rx, ry, rz] of blobs) { const px = (x - bx) / rx, py = (y - by) / ry, pz = (z - bz) / rz, e = (Math.hypot(px, py, pz) - 1) * Math.min(rx, ry, rz), m = Math.max(soft - Math.abs(d - e), 0) / soft; d = Math.min(d, e) - m * m * soft * 0.25; } return d; };
  const f = new Float32Array(n[0] * n[1] * n[2]); for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) f[id(i, j, k)] = field(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const at = new Int32Array(f.length).fill(-1), pos: number[] = [], index: number[] = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let x = 0, y = 0, z = 0, c = 0;
    for (let a = 0; a < 8; a++) for (const s of [1, 2, 4]) if (!(a & s)) {
      const b = a | s, p = [a & 1, (a >> 1) & 1, a >> 2], q = [b & 1, (b >> 1) & 1, b >> 2], u = f[id(i + p[0], j + p[1], k + p[2])], v = f[id(i + q[0], j + q[1], k + q[2])];
      if (u < 0 !== v < 0) { const t = u / (u - v); x += p[0] + (q[0] - p[0]) * t; y += p[1] + (q[1] - p[1]) * t; z += p[2] + (q[2] - p[2]) * t; c++; }
    }
    if (c) { at[id(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / c) * h, lo[1] + (j + y / c) * h, lo[2] + (k + z / c) * h); }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (Math.min(a, b, c, d) >= 0) index.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d])); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const inside = f[id(i, j, k)] < 0;
    if (inside !== f[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], !inside);
    if (inside !== f[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], !inside);
    if (inside !== f[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], !inside);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals(); return g;
}

/** A box with every edge rounded: a biscuit, a cushion. */
export function rounded(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 8, 4, 8), p = g.attributes.position as THREE.BufferAttribute, m = g.attributes.normal as THREE.BufferAttribute, v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, v.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, v.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, v.z))); v.sub(c).normalize(); m.setXYZ(i, v.x, v.y, v.z); p.setXYZ(i, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r); }
  return g;
}

const BEAR: Blob[] = [[0, 0.36, 0, 0.25, 0.27, 0.2], [0, 0.72, 0.02, 0.2, 0.18, 0.18], [-0.15, 0.88, 0, 0.07, 0.07, 0.05], [0.15, 0.88, 0, 0.07, 0.07, 0.05], [0, 0.68, 0.17, 0.09, 0.07, 0.07], [-0.22, 0.48, 0.13, 0.08, 0.09, 0.13], [0.22, 0.48, 0.13, 0.08, 0.09, 0.13], [-0.15, 0.12, 0.13, 0.11, 0.11, 0.17], [0.15, 0.12, 0.13, 0.11, 0.11, 0.17]];

export function buildSweets(waffle: THREE.Texture): Sweets {
  const owned: { dispose(): void }[] = [], own = <T extends { dispose(): void }>(x: T): T => { owned.push(x); return x; };
  const geo = new Map<string, THREE.BufferGeometry>(), shape = (name: string, make: () => THREE.BufferGeometry) => { let g = geo.get(name); if (!g) { g = own(make()); geo.set(name, g); } return g; };
  const mats = new Map<string, THREE.Material>(), mat = (name: string, make: () => THREE.Material) => { let m = mats.get(name); if (!m) { m = own(make()); mats.set(name, m); } return m; };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; };

  /** Light goes into jelly and comes out again at its edges: a glow where the surface turns away. */
  const jelly = (color: string, rough = 0.12) => mat(`jelly${color}${rough}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: rough < 0.3 ? 1 : 0.15, clearcoatRoughness: 0.12, envMapIntensity: 0.8 }), glow = new THREE.Color(color);
    m.onBeforeCompile = (s) => { s.uniforms.glow = { value: glow }; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 glow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))); totalEmissiveRadiance += glow * (0.05 + 0.4 * edge * edge);'); };
    return m;
  });
  const glaze = (color: string) => mat(`glaze${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.18 }));
  const flat = (t: () => THREE.Texture) => new THREE.MeshPhysicalMaterial({ map: own(t()), roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 });
  const gold = () => mat('gold', () => new THREE.MeshPhysicalMaterial({ color: '#ffc933', metalness: 0.85, roughness: 0.24, clearcoat: 0.7, envMapIntensity: 2.2, emissive: '#c97800', emissiveIntensity: 0.38 }));
  const sugar = () => mat('sugar', () => new THREE.MeshStandardMaterial({ color: '#fffaf2', roughness: 0.55, emissive: '#fff4e4', emissiveIntensity: 0.12 }));
  const sprinkle = (seed: number) => { const o = new THREE.InstancedMesh(shape('grain', () => new THREE.CapsuleGeometry(0.011, 0.04, 2, 6)), mat('grain', () => new THREE.MeshStandardMaterial({ roughness: 0.4 })), 46), d = new THREE.Object3D(), c = new THREE.Color(); let r = seed * 7919 + 13; const next = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) { const a = next() * 6.283, b = (next() - 0.5) * 2.1; d.position.set((0.235 + 0.117 * Math.sin(b)) * Math.cos(a), (0.235 + 0.117 * Math.sin(b)) * Math.sin(a), 0.028 + 0.117 * Math.cos(b)); d.rotation.set(next() * 0.8, next() * 0.8, next() * 6.3); d.updateMatrix(); o.setMatrixAt(i, d.matrix); o.setColorAt(i, c.set(['#fff', '#ffe14d', '#45d6ff', '#7cf07a', '#ff5fa0'][i % 5])); } return o; };

  /** A disc that stands on its edge, with a picture on its face. */
  const disc = (r: number, thick: number) => shape(`disc${r}`, () => {
    const pts = [[0, thick / 2], [r * 0.86, thick / 2], [r * 0.95, thick * 0.4], [r, thick * 0.18], [r, -thick * 0.18], [r * 0.95, -thick * 0.4], [r * 0.86, -thick / 2], [0, -thick / 2]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), g = new THREE.LatheGeometry(pts, 48); g.rotateX(Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2.02 * r), 0.5 + p.getY(i) / (2.02 * r)); return g;
  });
  const swirl = (turns: number, arms: number, a: string, b: string) => drawn(256, 256, (g) => { const d = g.createImageData(256, 256), ca = new THREE.Color(a).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace), cb = new THREE.Color(b).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const px = x - 127.5, py = y - 127.5, w = Math.sin(arms * Math.atan2(py, px) + (Math.hypot(px, py) / 128) * turns), t = Math.min(1, Math.max(0, w * 6 + 0.5)), i = (y * 256 + x) * 4; (['r', 'g', 'b'] as const).forEach((k, n) => { d.data[i + n] = 255 * (ca[k] * t + cb[k] * (1 - t)); }); d.data[i + 3] = 255; } g.putImageData(d, 0, 0); });

  const made: Record<Candy, (color: string, n: number) => THREE.Object3D> = {
    gumdrop: (color) => mesh(shape('gumdrop', () => new THREE.LatheGeometry([[0, 0], [0.27, 0], [0.31, 0.03], [0.315, 0.09], [0.28, 0.2], [0.235, 0.32], [0.18, 0.42], [0.1, 0.485], [0, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)), 32)), jelly(color, 0.62)),
    mint: () => { const g = new THREE.Group(), face = mat('mint', () => flat(() => swirl(2.6, 6, '#e3123f', '#fffaf5'))), wrap = mat('wrap', () => new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, roughness: 0.1, clearcoat: 1, side: THREE.DoubleSide })); g.add(mesh(disc(0.31, 0.2), face, 0, 0.31));
      for (const s of [-1, 1]) { const w = mesh(shape('wrap', () => { const c = new THREE.ConeGeometry(0.17, 0.2, 14, 3, true), p = c.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.18 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 7); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k * 0.6); } c.computeVertexNormals(); return c; }), wrap, s * 0.38, 0.31); w.rotation.z = s * Math.PI / 2; w.castShadow = false; g.add(w); } return g; },
    bear: (color) => { const o = mesh(shape('bear', () => { const g = molded(BEAR, 0.09); g.computeBoundingBox(); const b = g.boundingBox!; g.translate(0, -b.min.y, -0.05); g.scale(...(new Array(3).fill(CANDY.bear.tall / (b.max.y - b.min.y)) as [number, number, number])); return g; }), jelly(color)); return o; },
    donut: (color, n) => { const g = new THREE.Group(), ring = new THREE.Group(); ring.add(mesh(shape('dough', () => { const t = new THREE.TorusGeometry(0.235, 0.112, 18, 40); t.scale(1, 1, 0.95); return t; }), mat('dough', () => new THREE.MeshStandardMaterial({ color: '#d99a4e', roughness: 0.75 }))));
      ring.add(mesh(shape('icing', () => { const t = new THREE.TorusGeometry(0.235, 0.117, 18, 72), p = t.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)), z = p.getZ(i), lip = -0.012 + 0.022 * Math.sin(a * 7) + 0.014 * Math.sin(a * 11 + 1); if (z < lip) p.setZ(i, lip - (lip - z) * 0.05); p.setZ(i, p.getZ(i) + 0.012); } t.computeVertexNormals(); return t; }), glaze(color)), sprinkle(n + 1)); ring.position.y = 0.345; g.add(ring); return g; },
    lolly: (color, n) => { const g = new THREE.Group(); g.add(mesh(disc(0.29, 0.13), mat(`lolly${n % 3}`, () => flat(() => swirl(21, 1, color, '#fff6e6'))), 0, 0.66), mesh(shape('stick', () => new THREE.CylinderGeometry(0.026, 0.026, 0.5, 10)), sugar(), 0, 0.25)); return g; },
    coin: () => { const g = new THREE.Group(), r = 0.37; g.add(mesh(shape('coin', () => { const c = new THREE.LatheGeometry([[0, -0.035], [0.29, -0.035], [0.305, -0.055], [0.355, -0.055], [r, -0.035], [r, 0.035], [0.355, 0.055], [0.305, 0.055], [0.29, 0.035], [0, 0.035]].map(([x, y]) => new THREE.Vector2(x, y)), 56); c.rotateX(Math.PI / 2); return c; }), gold(), 0, r));
      // A wrapped sweet is stamped on both sides.
      const stamp = shape('stamp', () => { const s = new THREE.Shape(); s.absarc(0, 0, 0.115, 0, Math.PI * 2, false); return new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelSize: 0.014, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 28 }); }), wing = shape('wing', () => { const s = new THREE.Shape(); s.moveTo(0.1, 0); s.lineTo(0.215, 0.09); s.quadraticCurveTo(0.185, 0, 0.215, -0.09); s.lineTo(0.1, 0); return new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 }); });
      for (const back of [0, Math.PI]) { const side = new THREE.Group(); side.add(mesh(stamp, gold()), mesh(wing, gold())); const w = mesh(wing, gold()); w.rotation.z = Math.PI; side.add(w); side.children.forEach((c) => { c.position.z = 0.03; }); side.position.y = r; side.rotation.set(0, back, 0); g.add(side); } return g; },
  };

  return {
    badge(candy, face) {
      const win = candy === 'coin', r = win ? 0.37 : 0.33, g = new THREE.Group(), rim = COLORS[Object.keys(CANDY).indexOf(candy) % COLORS.length];
      const front = mesh(disc(r, 0.12), mat(`badge${candy}`, () => new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.1 })), 0, r);
      g.add(front, mesh(shape(`rim${r}`, () => new THREE.TorusGeometry(r * 0.97, 0.05, 12, 56)), win ? gold() : glaze(rim), 0, r)); return g;
    },
    make(candy, n = 0) { return made[candy](COLORS[n % COLORS.length], n); },
    cart(n) {
      const body = new THREE.Group(), wheels: THREE.Object3D[] = [], color = COLORS[n % COLORS.length], wafer = mat('wafer', () => new THREE.MeshStandardMaterial({ map: waffle, bumpMap: waffle, bumpScale: 2, roughness: 0.7 }));
      body.add(mesh(shape('floor', () => rounded(0.62, 0.13, 0.98, 0.05)), wafer, 0, 0.2), mesh(shape('nose', () => rounded(0.5, 0.2, 0.3, 0.095)), glaze(color), 0, 0.28, 0.42), mesh(shape('side', () => rounded(0.09, 0.15, 0.62, 0.044)), glaze(color), -0.33, 0.3, -0.12), mesh(shape('side', () => rounded(0.09, 0.15, 0.62, 0.044)), glaze(color), 0.33, 0.3, -0.12));
      const seat = mesh(shape('seat', () => molded([[0, 0, 0, 0.27, 0.08, 0.27], [0, 0.03, -0.1, 0.2, 0.08, 0.14], [-0.12, 0.03, 0.08, 0.13, 0.07, 0.13], [0.12, 0.03, 0.08, 0.13, 0.07, 0.13]], 0.08, 26)), sugar(), 0, 0.31, -0.13); body.add(seat);
      // The driver: a marshmallow with a candy shell for a helmet.
      const head = mesh(shape('head', () => new THREE.SphereGeometry(0.115, 22, 16)), sugar(), 0, 0.47, 0.3); head.scale.set(1, 0.95, 1); body.add(head, mesh(shape('shell', () => new THREE.SphereGeometry(0.128, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.46)), glaze(COLORS[(n + 2) % COLORS.length]), 0, 0.49, 0.29));
      for (const s of [-1, 1]) body.add(mesh(shape('eye', () => new THREE.SphereGeometry(0.018, 10, 8)), mat('eye', () => new THREE.MeshPhysicalMaterial({ color: '#2a1410', roughness: 0.1, clearcoat: 1 })), s * 0.042, 0.47, 0.41), mesh(shape('lamp', () => new THREE.SphereGeometry(0.045, 12, 10)), mat('lamp', () => new THREE.MeshStandardMaterial({ color: '#fff3c0', emissive: '#ffd76a', emissiveIntensity: 1.6 })), s * 0.16, 0.3, 0.56));
      for (const x of [-0.36, 0.36]) for (const z of [-0.33, 0.33]) { const w = new THREE.Group(); const t = mesh(disc(0.155, 0.12), mat('wheel', () => flat(() => swirl(2.2, 5, '#5a2a18', '#f6dfc0')))); t.rotation.y = Math.PI / 2; w.add(t); w.position.set(x, 0.155, z); body.add(w); wheels.push(w); }
      return { body, wheels, seat };
    },
    dispose() { for (const o of owned) o.dispose(); },
  };
}

/**
 * What the fox island looks like. The rules live in island.ts; this only draws them. The look follows the
 * fox Reckoning's reference: land in flat facets, a crowd of round and pointed trees, strong daylight
 * color, and water that turns pale at the shore. Everything is made here, no picture or model is loaded.
 */
import * as THREE from 'three';
import {
  BOUNDS, BRIDGE, DOOR, LONE_TREE, PAGES, SHADOW_TIP, STONES, STONE_ORDER, SUN, TALL_STONE, doorOpen, footing, heightAt, noise, roundsMade,
  type IslandState, type Mark, type PageId, type Spot,
} from './island';

/** Climb of the line of sight for each step away: the rules' hidden page is tested against it. */
export const VIEW_PITCH = 0.8;
const VIEW_ACROSS = 17.5;

function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const flat = (color: string | number, more: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...more });

/** Push the corners of a shape about, the same way for corners that touch, so it stays closed. */
function crumple(g: THREE.BufferGeometry, by: number, seed: number): THREE.BufferGeometry {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = (a: number) => noise(x * 3.1 + seed + a, z * 3.1 + y * 5.3 - a) * by;
    p.setXYZ(i, x + k(0), y + k(17), z + k(41));
  }
  g.computeVertexNormals();
  return g;
}

/** The land as loose triangles, one color each: the facets are the point. */
function land(): THREE.Mesh {
  const step = 0.62, nx = Math.ceil((BOUNDS.x * 2) / step), nz = Math.ceil((BOUNDS.z * 2) / step), rnd = dice(11);
  const at: THREE.Vector3[][] = [];
  for (let j = 0; j <= nz; j++) {
    at.push([]);
    for (let i = 0; i <= nx; i++) {
      const x = -BOUNDS.x + i * step + (rnd() - 0.5) * step * 0.62, z = -BOUNDS.z + j * step + (rnd() - 0.5) * step * 0.62;
      at[j].push(new THREE.Vector3(x, heightAt(x, z), z));
    }
  }
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const face = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    const y = (a.y + b.y + d.y) / 3, x = (a.x + b.x + d.x) / 3, z = (a.z + b.z + d.z) / 3;
    if (y < -1.9) return;
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(d, a)).normalize();
    const drift = noise(x * 0.3 + 90, z * 0.3);
    if (y < 0.42 + drift * 0.12) c.set('#f3d489');
    else if (y > 4.6 + drift * 0.9 && n.y > 0.3) c.set('#f7fbff');
    else if (n.y < 0.62) c.set('#8f8579');
    else if (n.y < 0.76) c.set(y > 2.6 ? '#9b9186' : '#b3a273');
    else if (drift > 0.42) c.set('#b5cf4b');
    else if (drift < -0.35) c.set('#4fa53a');
    else c.set('#74bf3f');
    c.offsetHSL((rnd() - 0.5) * 0.012, 0, (rnd() - 0.5) * 0.05);
    for (const v of [a, b, d]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = at[j][i], b = at[j][i + 1], d = at[j + 1][i], e = at[j + 1][i + 1];
    if ((i + j) % 2) { face(a, d, b); face(b, d, e); } else { face(a, d, e); face(a, e, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** The sea, colored by how deep it is: pale at the shore, then turquoise, then deep blue. */
function sea(): { mesh: THREE.Mesh; time: { value: number } } {
  const size = 90, cells = 150, g = new THREE.PlaneGeometry(size, size, cells, cells);
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute, depth = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) depth[i] = Math.max(0, -heightAt(p.getX(i), p.getZ(i)));
  g.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
  const time = { value: 0 };
  const material = new THREE.ShaderMaterial({
    transparent: true, uniforms: { time },
    vertexShader: `attribute float depth; varying float d; varying vec2 at;
      void main() { d = depth; at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float time; varying float d; varying vec2 at;
      void main() {
        float wash = 0.5 + 0.5 * sin(time * 0.9 + at.x * 0.55 + sin(at.y * 0.7) * 1.4);
        vec3 pale = vec3(0.66, 0.96, 0.86), shallow = vec3(0.07, 0.56, 0.60), deep = vec3(0.012, 0.135, 0.27);
        vec3 c = mix(pale, shallow, smoothstep(0.1, 0.75, d));
        c = mix(c, deep, smoothstep(0.7, 1.95, d));
        float foam = 1.0 - smoothstep(0.0, 0.10 + wash * 0.13, d);
        float glint = smoothstep(0.965, 1.0, sin(at.x * 2.1 + time * 0.7 + sin(at.y * 3.3 - time * 0.5) * 1.7) * sin(at.y * 4.3 + time * 0.4));
        c = mix(c, vec3(1.0), max(foam * 0.85, glint * 0.28));
        gl_FragColor = vec4(c, mix(0.72, 1.0, smoothstep(0.1, 1.2, d)));
        #include <colorspace_fragment>
      }`,
  });
  return { mesh: new THREE.Mesh(g, material), time };
}

type Planted = { at: Spot; size: number; turn: number };
/** Where trees may stand: on level grass, off the ways, and never in front of something to find. */
function plant(): { round: Planted[]; pine: Planted[]; rock: Planted[]; tuft: Planted[]; flower: Planted[] } {
  const rnd = dice(77), out = { round: [] as Planted[], pine: [] as Planted[], rock: [] as Planted[], tuft: [] as Planted[], flower: [] as Planted[] };
  const keep: { at: Spot; r: number }[] = [
    { at: SHADOW_TIP, r: 1.9 }, { at: TALL_STONE, r: 1.8 }, { at: LONE_TREE, r: 3.3 }, { at: DOOR, r: 2.2 }, { at: PAGES.shadow, r: 1.5 },
    { at: PAGES.stones, r: 1.5 }, { at: PAGES.round, r: 1.3 }, ...Object.values(STONES).map((at) => ({ at, r: 1.7 })), { at: { x: BRIDGE.x, z: 7 }, r: 1.8 }, { at: { x: BRIDGE.x, z: -2 }, r: 1.8 },
  ];
  // A tree this side of a place would stand in front of it.
  const free = (p: Spot, tall: number) => keep.every((k) => Math.hypot(k.at.x - p.x, k.at.z - p.z) > k.r && !(Math.abs(k.at.x - p.x) < 0.9 && p.z > k.at.z && p.z - k.at.z < tall));
  const apart = (list: Planted[], p: Spot, r: number) => list.every((q) => Math.hypot(q.at.x - p.x, q.at.z - p.z) > r);
  for (let i = 0; i < 9000; i++) {
    const at = { x: (rnd() * 2 - 1) * 17, z: (rnd() * 2 - 1) * 17 }, h = heightAt(at.x, at.z), size = 0.75 + rnd() * 0.55, turn = rnd() * 6.28, pick = rnd();
    const steep = Math.max(Math.abs(heightAt(at.x + 0.4, at.z) - h), Math.abs(heightAt(at.x, at.z + 0.4) - h)) / 0.4;
    if (h < 0.3) continue;
    const grove = noise(at.x * 0.24 + 5, at.z * 0.24 - 9), high = h > 1.5 || noise(at.x * 0.15, at.z * 0.15 + 60) > 0.15;
    const trees = [...out.round, ...out.pine];
    // The south shore stays open, so the fox is not lost under leaves in the first minute.
    const room = at.z > 5 ? 0.34 : -0.08;
    if (h > 0.62 && h < 4.4 && steep < 1.15 && grove > room && pick < 0.75 && free(at, 3.4) && apart(trees, at, 1.05) && trees.length < 190) (high ? out.pine : out.round).push({ at, size, turn });
    else if (pick > 0.97 && h < 5 && free(at, 0) && out.rock.length < 46) out.rock.push({ at, size: size * (0.3 + rnd() * 0.45), turn });
    else if (pick > 0.78 && pick < 0.88 && h > 0.6 && steep < 0.6 && out.tuft.length < 420) out.tuft.push({ at, size, turn });
    else if (pick > 0.93 && pick < 0.95 && h > 0.62 && steep < 0.5 && free(at, 0) && out.flower.length < 80) out.flower.push({ at, size, turn });
  }
  return out;
}

function many(g: THREE.BufferGeometry, material: THREE.Material, list: Planted[], lift: number, colors?: string[], wide = 1): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(g, material, list.length), o = new THREE.Object3D(), c = new THREE.Color(), rnd = dice(list.length + 5);
  list.forEach((t, i) => {
    o.position.set(t.at.x, heightAt(t.at.x, t.at.z) + lift * t.size, t.at.z);
    o.rotation.set(0, t.turn, 0);
    o.scale.set(t.size * wide, t.size, t.size * wide);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (colors) mesh.setColorAt(i, c.set(colors[Math.floor(rnd() * colors.length)]).offsetHSL(0, 0, (rnd() - 0.5) * 0.06));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Drawings shared by the pages and the stones: lines in a box from -1 to 1. */
export const MARK_LINES: Record<Mark, number[][]> = {
  sun: [...Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4, b = a + Math.PI / 4; return [Math.cos(a) * 0.42, Math.sin(a) * 0.42, Math.cos(b) * 0.42, Math.sin(b) * 0.42]; }),
    ...Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return [Math.cos(a) * 0.62, Math.sin(a) * 0.62, Math.cos(a) * 0.95, Math.sin(a) * 0.95]; })],
  wave: [-0.45, 0, 0.45].flatMap((y) => [[-0.9, y, -0.45, y - 0.28], [-0.45, y - 0.28, 0, y], [0, y, 0.45, y - 0.28], [0.45, y - 0.28, 0.9, y]]),
  leaf: [[0, -0.95, 0.55, -0.2], [0.55, -0.2, 0, 0.55], [0, 0.55, -0.55, -0.2], [-0.55, -0.2, 0, -0.95], [0, -0.5, 0, 0.95]],
  peak: [[-0.95, 0.7, -0.2, -0.75], [-0.2, -0.75, 0.25, 0.1], [0.25, 0.1, 0.45, -0.2], [0.45, -0.2, 0.95, 0.7], [0.95, 0.7, -0.95, 0.7]],
};
function markOn(mark: Mark): THREE.Group {
  const g = new THREE.Group();
  for (const [x1, y1, x2, y2] of MARK_LINES[mark]) {
    const long = Math.hypot(x2 - x1, y2 - y1), bar = new THREE.Mesh(new THREE.BoxGeometry(long + 0.1, 0.05, 0.13), new THREE.MeshBasicMaterial({ color: '#4c4a52' }));
    bar.position.set((x1 + x2) / 2, 0, (y1 + y2) / 2);
    bar.rotation.y = -Math.atan2(y2 - y1, x2 - x1);
    g.add(bar);
  }
  g.scale.setScalar(0.56);
  return g;
}

function fox() {
  const g = new THREE.Group(), coat = flat('#ec6f22'), white = flat('#fff2df'), dark = flat('#3b2620');
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = g) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; to.add(mesh); return mesh;
  };
  const body = new THREE.Group(); g.add(body);
  part(crumple(new THREE.IcosahedronGeometry(0.34, 1).scale(1.35, 0.92, 0.86), 0.03, 3), coat, 0, 0.56, 0, body);
  part(new THREE.IcosahedronGeometry(0.21, 0).scale(0.8, 1, 0.9), white, 0.34, 0.52, 0, body);
  const head = new THREE.Group(); head.position.set(0.46, 0.86, 0); body.add(head);
  part(new THREE.IcosahedronGeometry(0.27, 1).scale(1, 0.9, 1.08), coat, 0, 0, 0, head);
  part(new THREE.ConeGeometry(0.15, 0.36, 5).rotateZ(-Math.PI / 2), white, 0.29, -0.06, 0, head);
  part(new THREE.IcosahedronGeometry(0.05, 0), dark, 0.47, -0.05, 0, head);
  for (const side of [-1, 1]) {
    part(new THREE.ConeGeometry(0.115, 0.3, 4), coat, -0.05, 0.31, side * 0.15, head).rotation.x = side * 0.18;
    part(new THREE.ConeGeometry(0.06, 0.14, 4), dark, -0.055, 0.42, side * 0.17, head).rotation.x = side * 0.18;
    part(new THREE.IcosahedronGeometry(0.038, 0), dark, 0.22, 0.05, side * 0.13, head);
  }
  const legs = [[0.26, 0.15], [0.26, -0.15], [-0.28, 0.15], [-0.28, -0.15]].map(([x, z]) =>
    part(new THREE.CylinderGeometry(0.07, 0.05, 0.42, 5).translate(0, -0.21, 0), dark, x, 0.42, z));
  const tail = new THREE.Group(); tail.position.set(-0.4, 0.62, 0); g.add(tail);
  part(new THREE.ConeGeometry(0.2, 0.72, 6).rotateZ(-Math.PI / 2), coat, -0.3, 0.08, 0, tail).rotation.z = -0.35;
  part(new THREE.IcosahedronGeometry(0.17, 0).scale(1.3, 0.9, 0.9), white, -0.68, 0.22, 0, tail);
  return { group: g, body, head, legs, tail };
}

export interface IslandScene {
  render(s: IslandState, dt: number): void;
  resize(width: number, height: number): void;
  /** Where the fox is on the screen, 0..1, for steering with a finger. */
  foxOnScreen(): { x: number; y: number };
  /** Stand in front of a wider or nearer part of the island; 1 is the view for playing. */
  zoom(times: number): void;
  dispose(): void;
}

export function buildIslandScene(canvas: HTMLCanvasElement, calm = false): IslandScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1c678e');
  scene.add(new THREE.HemisphereLight('#d9efff', '#7d9a55', 1.55));
  const sun = new THREE.DirectionalLight('#fff0cf', 3.1);
  sun.position.set(SUN.x, SUN.y, SUN.z).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 5, far: 90 });
  sun.shadow.normalBias = 0.05;
  scene.add(sun, land());
  const water = sea();
  scene.add(water.mesh);

  const grown = plant();
  const leaves = crumple(new THREE.IcosahedronGeometry(0.72, 1), 0.13, 5), bark = flat('#7a5236');
  scene.add(many(new THREE.CylinderGeometry(0.09, 0.14, 0.8, 5), bark, grown.round, 0.35), many(leaves, flat('#ffffff'), grown.round, 1.2, ['#4d9a34', '#62ab37', '#7dbb3f', '#3f8b38']));
  scene.add(many(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 5), bark, grown.pine, 0.25));
  [[0.72, 0.95, 0.85], [0.56, 0.85, 1.38], [0.38, 0.75, 1.88]].forEach(([r, h, y]) => scene.add(many(new THREE.ConeGeometry(r, h, 7), flat('#ffffff'), grown.pine, y, ['#1f6b4c', '#267a52', '#2d8457'])));
  scene.add(many(crumple(new THREE.DodecahedronGeometry(0.9, 0), 0.2, 9), flat('#ffffff'), grown.rock, 0.3, ['#a39a90', '#8d867f', '#b7aea2']));
  scene.add(many(new THREE.ConeGeometry(0.05, 0.42, 3), flat('#ffffff'), grown.tuft, 0.16, ['#8fcc4a', '#5cae3b', '#a7d455']));
  scene.add(many(new THREE.IcosahedronGeometry(0.09, 0), flat('#ffffff'), grown.flower, 0.16, ['#fff7e2', '#ffd24d', '#f58db0', '#b79cf0']));

  const put = (o: THREE.Object3D, p: Spot, lift = 0) => { o.position.set(p.x, heightAt(p.x, p.z) + lift, p.z); o.traverse((m) => { m.castShadow = m.receiveShadow = true; }); scene.add(o); return o; };
  const grey = flat('#a7a099');
  const tall = put(new THREE.Mesh(crumple(new THREE.CylinderGeometry(0.26, 0.5, TALL_STONE.height + 0.4, 6, 3), 0.09, 2), grey), TALL_STONE, TALL_STONE.height / 2 - 0.2);
  tall.rotation.y = 0.4;

  // The white tree and the three rings of flowers that count its rounds.
  const white = new THREE.Group();
  white.add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.26, 1.7, 6).translate(0, 0.8, 0), flat('#e9e2d6')));
  for (const [x, y, z, r] of [[0, 2.35, 0, 0.95], [0.62, 1.95, 0.25, 0.62], [-0.6, 2.02, -0.1, 0.66]]) {
    white.add(new THREE.Mesh(crumple(new THREE.IcosahedronGeometry(r, 1), 0.14, x * 9).translate(x, y, z), flat('#fbe9f1')));
  }
  put(white, LONE_TREE);
  const rings = [1.25, 1.8, 2.35].map((r, k) => {
    const g = new THREE.Group(), n = 9 + k * 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + k, p = { x: LONE_TREE.x + Math.cos(a) * r, z: LONE_TREE.z + Math.sin(a) * r };
      const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), flat(['#f58db0', '#ffd24d', '#ff7f6b'][k]));
      f.position.set(p.x, heightAt(p.x, p.z) + 0.12, p.z); f.castShadow = true; g.add(f);
    }
    scene.add(g); return g;
  });

  const steps = Array.from({ length: 6 }, (_, i) => {
    const z = BRIDGE.from - 0.5 - (i * (BRIDGE.from - BRIDGE.to - 1)) / 5;
    const m = new THREE.Mesh(crumple(new THREE.CylinderGeometry(0.52, 0.6, 1.5, 7), 0.05, i * 7), flat('#b9b0a2'));
    m.position.set(BRIDGE.x + (i % 2 ? 0.16 : -0.16), -3, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m;
  });

  const stoneTop = new Map<Mark, THREE.MeshLambertMaterial>(), stoneBody = new Map<Mark, THREE.Group>();
  for (const mark of STONE_ORDER) {
    const g = new THREE.Group(), top = flat('#c9c1b4'), slab = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.84, 0.34, 8), top), lines = markOn(mark);
    lines.position.y = 0.19; g.add(slab, lines); put(g, STONES[mark], 0.1); stoneTop.set(mark, top); stoneBody.set(mark, g);
  }

  // The way in at the foot of the mountain: two posts, a lintel, a slab, and a lamp for each secret.
  const gate = new THREE.Group(), slab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2, 0.3).translate(0, 1, 0.12), flat('#cfc6b8', { emissive: '#3a3530' }));
  for (const x of [-1, 1]) gate.add(new THREE.Mesh(crumple(new THREE.BoxGeometry(0.55, 2.6, 0.7, 1, 3, 1).translate(x, 1.1, 0), 0.07, x), grey));
  for (const [w, h, x, y] of [[0.06, 1.9, 0, 1], [0.09, 0.3, -0.16, 1], [0.09, 0.3, 0.16, 1]]) { const cut = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), new THREE.MeshBasicMaterial({ color: '#5b544e' })); cut.position.set(x, y, 0.28); slab.add(cut); }
  gate.add(new THREE.Mesh(crumple(new THREE.BoxGeometry(3, 0.55, 0.85, 4, 1, 1).translate(0, 2.55, 0), 0.07, 8), grey), slab);
  const dark = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.2).translate(0, 1.1, -0.18), new THREE.MeshBasicMaterial({ color: '#1b1320' })); gate.add(dark);
  put(gate, { x: DOOR.x, z: DOOR.z - 0.75 }, -0.1);
  dark.castShadow = false;
  const lamps = [-1, 1].map((x) => { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: '#4b4650' })); m.position.set(x, 3.05, 0.1); gate.add(m); return m; });

  const sheets = new Map<PageId, THREE.Group>();
  for (const id of Object.keys(PAGES) as PageId[]) {
    const g = new THREE.Group(), paper = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.8), new THREE.MeshLambertMaterial({ color: '#fff4d2', emissive: '#7a6432' }));
    paper.rotation.x = 0.6; g.add(paper);
    put(g, PAGES[id], 0.55); sheets.set(id, g);
  }

  // Clouds are only their shadows: they cast one and are not drawn.
  const clouds = calm ? [] : [[-10, -4, 3.1], [6, 4, 2.6], [15, -9, 3.4]].map(([x, z, r]) => {
    const m = new THREE.Mesh(crumple(new THREE.IcosahedronGeometry(r, 1).scale(1.5, 0.35, 0.9), 0.5, x), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    m.position.set(x, 13, z); m.castShadow = true; scene.add(m); return m;
  });

  const hero = fox();
  hero.group.scale.setScalar(0.92);
  scene.add(hero.group);
  // Behind something, the fox shows as a soft shape, so it is never lost.
  const ghost = hero.group.clone(true), ghostMaterial = new THREE.MeshBasicMaterial({ color: '#ffd9a8', transparent: true, opacity: 0.32, depthFunc: THREE.GreaterDepth, depthWrite: false, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp });
  ghost.traverse((m) => { if ((m as THREE.Mesh).isMesh) { (m as THREE.Mesh).material = ghostMaterial; m.castShadow = false; m.renderOrder = 5; } });
  scene.add(ghost);

  const camera = new THREE.OrthographicCamera(-9, 9, 5, -5, 0.1, 140), look = new THREE.Vector3();
  let across = VIEW_ACROSS, aspect = 16 / 9, wide = 1, walk = 0, t = 0, rise = 0, turn = 0, open = 0, first = true;
  const frame = () => {
    // A tall phone sees less across, never less than what is needed to steer.
    across = (aspect > 1 ? VIEW_ACROSS : 11.5) * wide;
    camera.left = -across / 2; camera.right = across / 2; camera.top = across / aspect / 2; camera.bottom = -across / aspect / 2; camera.updateProjectionMatrix();
  };
  const ease = (from: number, to: number, dt: number, speed: number) => from + (to - from) * (1 - Math.exp(-dt * speed));

  return {
    resize(w, h) { aspect = w / Math.max(1, h); renderer.setSize(w, h, false); frame(); },
    zoom(times) { wide = times; frame(); },
    foxOnScreen() { const v = hero.group.position.clone().project(camera); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; },
    render(s, dt) {
      t += dt;
      if (!calm) water.time.value = t;
      const y = footing(s.at, s.bridge && rise > 0.85);
      hero.group.position.set(s.at.x, first ? y : ease(hero.group.position.y, y, dt, 14), s.at.z);
      turn += Math.atan2(Math.sin(-s.heading - turn), Math.cos(-s.heading - turn)) * (first ? 1 : 1 - Math.exp(-dt * 12));
      hero.group.rotation.y = turn;
      if (s.moving) walk += dt * 13;
      const down = s.sitting > 0 ? 1 : 0;
      hero.legs.forEach((leg, i) => { leg.rotation.z = s.moving ? Math.sin(walk + (i % 3 ? Math.PI : 0)) * 0.7 : ease(leg.rotation.z, down && i > 1 ? 1.35 : 0, dt, 12); });
      hero.body.rotation.z = ease(hero.body.rotation.z, down * 0.42, dt, 10);
      hero.body.position.y = s.moving ? Math.abs(Math.sin(walk)) * 0.05 : ease(hero.body.position.y, -down * 0.1, dt, 10);
      hero.head.rotation.z = ease(hero.head.rotation.z, -down * 0.42, dt, 10);
      hero.tail.rotation.y = Math.sin(t * (s.moving ? 9 : 1.8)) * 0.22;
      hero.tail.position.y = ease(hero.tail.position.y, down ? 0.26 : 0.62, dt, 10);
      ghost.position.copy(hero.group.position); ghost.quaternion.copy(hero.group.quaternion);
      const from: THREE.Object3D[] = [], to: THREE.Object3D[] = [];
      hero.group.traverse((o) => from.push(o)); ghost.traverse((o) => to.push(o));
      for (let i = 1; i < from.length; i++) { to[i].position.copy(from[i].position); to[i].quaternion.copy(from[i].quaternion); }

      rise = ease(rise, s.bridge ? 1 : 0, dt, 1.6);
      steps.forEach((m, i) => { m.position.y = -3 + 2.55 * Math.min(1, Math.max(0, rise * 1.9 - i * 0.16)); });
      STONE_ORDER.forEach((mark, i) => {
        const warm = s.stonesDone || i < s.stones, body = stoneBody.get(mark)!, top = stoneTop.get(mark)!, p = STONES[mark];
        top.color.lerp(TINT.set(warm ? '#ffc35c' : '#c9c1b4'), 1 - Math.exp(-dt * 8));
        body.position.y = ease(body.position.y, heightAt(p.x, p.z) + (warm ? 0.02 : 0.1), dt, 9);
      });
      const made = roundsMade(s);
      rings.forEach((g, i) => { const k = ease(g.scale.y, i < made ? 1 : 0.001, dt, 5); g.scale.set(1, k, 1); g.visible = k > 0.02; });
      [s.stonesDone, s.roundDone].forEach((lit, i) => (lamps[i].material as THREE.MeshBasicMaterial).color.set(lit ? '#ffd35a' : '#4b4650'));
      open = ease(open, doorOpen(s) ? 1 : 0, dt, 1.3); slab.position.y = -open * 2.1;
      for (const [id, g] of sheets) { g.visible = !s.pages.includes(id); g.children[0].position.y = calm ? 0 : Math.sin(t * 2.2) * 0.07; g.children[0].rotation.y = calm ? 0.3 : t * 0.8; }
      for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 27) c.position.x = -27; }

      const aim = wide > 1.4 ? { x: 0, z: -1.5 } : s.at;
      look.set(first ? aim.x : ease(look.x, aim.x, dt, 3.2), 0.7, first ? aim.z : ease(look.z, aim.z, dt, 3.2));
      camera.position.set(look.x, look.y + VIEW_PITCH * 45, look.z + 45);
      camera.lookAt(look);
      first = false;
      renderer.render(scene, camera);
    },
    dispose() {
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of [m.material].flat()) x.dispose(); } });
      renderer.dispose();
    },
  };
}
const TINT = new THREE.Color();

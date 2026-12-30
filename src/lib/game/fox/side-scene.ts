/**
 * The side view of the fox game: what each place is like from inside. The rules are in world.ts, where
 * everything happens on the line z = 0. MATT, 2026-12-29: the side view "needs a bit more improvement but
 * should stay". It is a real landscape now, with near and far, made from the same kit as the island.
 */
import * as THREE from 'three';
import { FOX_SHEET_URL, buildFoxSpriteMesh, foxSpriteCell, loadFoxSheet, type FoxSpriteHandle } from '$lib/game/objects/fox-sprite';
import { buildFoxModel, type FoxModel } from './fox-model';
import { noise } from './island';
import { bareTree, breeze, crumple, dice, disposeAll, ease, fern, flat, flower, flyer, grove, leafy, mushroom, paint, pineTree, rock, roundTree, scatter, sparkle, tuft, twinkle, type Planted } from './kit';
import { INTRO_FALL_T, INTRO_SHADOW_T, SCENES, type ClearingId, type FoxState, type Scene } from './world';

/** The light and the ground of a place. */
interface Mood {
  top: string; low: string; haze: string; sun: string; power: number; from: [number, number, number]; fill: string; ground: string; glow: number;
  grass: [string, string]; rock: string; trees: 'round' | 'pine' | 'mixed' | 'bare' | 'none'; count: number; near: number; far: number; fox: string;
}
const MOOD: Record<ClearingId, Mood> = {
  cliff: { top: '#5b2f56', low: '#ff9a5e', haze: '#d9785f', sun: '#ffb070', power: 2.7, from: [-10, 7, 9], fill: '#b59bd6', ground: '#8a5a4a', glow: 1.1, grass: ['#8a7a3a', '#c79a4a'], rock: '#8d6f68', trees: 'bare', count: 9, near: 26, far: 95, fox: '#ffe2cf' },
  den: { top: '#4d78a8', low: '#ffd08a', haze: '#f0b684', sun: '#ffd59a', power: 3, from: [-9, 9, 9], fill: '#b9cdf0', ground: '#8c7a4c', glow: 1.25, grass: ['#6f9a3a', '#cdb84e'], rock: '#a08a78', trees: 'mixed', count: 44, near: 24, far: 88, fox: '#fff1e0' },
  glade: { top: '#3f9fd8', low: '#d6f2ea', haze: '#bfe6dd', sun: '#fff2c8', power: 3.4, from: [-6, 13, 8], fill: '#cfe8ff', ground: '#7fae52', glow: 1.35, grass: ['#4fa53a', '#b5d44c'], rock: '#a7a096', trees: 'round', count: 46, near: 26, far: 100, fox: '#ffffff' },
  hollow: { top: '#5a5aa0', low: '#e6b9d6', haze: '#bda3cf', sun: '#ffd0e2', power: 2.5, from: [9, 8, 9], fill: '#b8b4f0', ground: '#74688c', glow: 1.25, grass: ['#5a7f6a', '#9a8fc0'], rock: '#8f86a0', trees: 'mixed', count: 40, near: 18, far: 70, fox: '#f6e6f4' },
  stream: { top: '#2f86c4', low: '#c4ecf4', haze: '#a6dbe6', sun: '#fff6da', power: 3.1, from: [8, 11, 8], fill: '#c6e6ff', ground: '#6f9a72', glow: 1.3, grass: ['#3f9a55', '#8fcf6a'], rock: '#98a2a6', trees: 'round', count: 36, near: 24, far: 92, fox: '#f8fcff' },
  thicket: { top: '#123f3a', low: '#6fb48a', haze: '#3f8068', sun: '#e6ffb4', power: 2.6, from: [-5, 14, 5], fill: '#7fc4a8', ground: '#3f6a4a', glow: 0.95, grass: ['#1f6f42', '#6fb04a'], rock: '#6f8078', trees: 'pine', count: 78, near: 15, far: 52, fox: '#dff0dc' },
  cave: { top: '#120f22', low: '#2c2748', haze: '#2b2850', sun: '#a5c4ff', power: 2.3, from: [-8, 9, 8], fill: '#6f74c8', ground: '#4a4570', glow: 1.25, grass: ['#3a3a5c', '#4a4a74'], rock: '#5d5a7c', trees: 'none', count: 0, near: 12, far: 46, fox: '#c4c8ee' },
};
const DEEP = -7;
const over = (x: number, spans: readonly { x: number; w: number }[]) => spans.some((s) => x > s.x && x < s.x + s.w);

/** How high the ground is. Along the fox's line it is exactly what the rules say: level, water or a drop. */
function groundAt(scene: Scene, x: number, z: number): number {
  const wide = Math.abs(z), inside = x >= 0 && x <= scene.width, solid = !inside || over(x, scene.ground), wet = over(x, scene.water);
  const roll = noise(x * 0.16 + scene.width, z * 0.16) * 1.1 + noise(x * 0.5, z * 0.5 + 9) * 0.25;
  // Level by the path, rising into hills behind, falling away in front.
  const back = z < -2.2 ? Math.min(1, (-2.2 - z) / 9) : 0, front = z > 2 ? Math.min(1, (z - 2) / 5) : 0;
  let y = back * (1.6 + roll * 1.7) - front * 1.1 + Math.min(1, Math.max(0, wide - 1.1)) * roll * 0.14;
  if (scene.id === 'cliff' && x > 16) return DEEP * 2 - noise(x, z) * 2;
  if (!solid) {
    const reach = wet ? 5.5 : 3.4, k = Math.min(1, Math.max(0, (reach + noise(x, z) * 0.6 - wide) / 1.2));
    y = y * (1 - k) + (wet ? -1.1 : DEEP) * k;
  }
  return y;
}

const bank = (x: number, z: number) => Math.min(1, Math.max(0, (Math.abs(z) - 0.8) / 2.5)) * noise(x * 0.09 + 3, z * 0.55) * 1.3;
function ground(scene: Scene, mood: Mood): THREE.Mesh {
  const step = 0.62, x0 = -16, x1 = scene.width + 16, z0 = -26, z1 = 7.5, rnd = dice(scene.width * 7), xs: number[] = [], edges = scene.ground.flatMap((g) => [g.x, g.x + g.w]).filter((x) => x > 0 && x < scene.width);
  for (let x = x0; x <= x1; x += step) if (!edges.some((e) => Math.abs(e - x) < 0.34)) xs.push(x);
  // A drop begins exactly where the rules say it does, so the picture never lies about a jump.
  for (const e of edges) xs.push(e - 0.03, e + 0.03);
  xs.sort((a, b) => a - b);
  const nz = Math.ceil((z1 - z0) / step), other = new THREE.Color(), low = new THREE.Color(mood.grass[0]), high = new THREE.Color(mood.grass[1]);
  const at = Array.from({ length: nz + 1 }, (_, j) => xs.map((x) => {
    const edge = edges.some((e) => Math.abs(e - x) < 0.04), z = z0 + j * step + (rnd() - 0.5) * 0.3, px = edge ? x : x + (rnd() - 0.5) * 0.3;
    // Banks run true along the fox's line and wander away from it.
    return new THREE.Vector3(px + bank(px, z), groundAt(scene, px, z), z);
  }));
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => { for (const v of [a, b, d]) pos.push(v.x, v.y, v.z); };
  for (let j = 0; j < nz; j++) for (let i = 0; i < xs.length - 1; i++) {
    const a = at[j][i], b = at[j][i + 1], d = at[j + 1][i], e = at[j + 1][i + 1];
    if ((i + j) % 2) { tri(a, d, b); tri(b, d, e); } else { tri(a, d, e); tri(a, e, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(paint(g, (p, up, c) => {
    const drift = noise(p.x * 0.3 + 5, p.z * 0.3), fine = noise(p.x * 1.6, p.z * 1.6 + 3), path = Math.abs(p.z + noise(p.x * 0.35, 2) * 0.35);
    if (up < 0.72) { const layer = ((Math.floor((p.y + fine * 0.3) * 1.9) % 3) + 3) % 3; c.set(mood.rock).offsetHSL(0, 0, layer * 0.035 - 0.05); }
    else {
      c.lerpColors(low, high, Math.min(1, Math.max(0, 0.5 + drift * 0.8)));
      if (path < 0.62 + fine * 0.2) c.lerp(other.set(mood.ground), 0.75);
      if (p.y < -0.3) c.lerp(other.set(mood.rock), 0.6);
    }
    c.offsetHSL(0, 0, (rnd() - 0.5) * 0.035);
  }), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  m.receiveShadow = true;
  return m;
}

/** Far hills in three rows, each lower on the screen and paler than the next one is high. */
function hills(scene: Scene, mood: Mood): THREE.Mesh[] {
  return [[-32, 4.2, 0.4], [-48, 7.5, 0.64], [-74, 15, 0.8]].map(([z, tall, pale], row) => {
    const x0 = -60, x1 = scene.width + 60, step = 1.6 + row * 0.9, rows = 6, n = Math.ceil((x1 - x0) / step), rnd = dice(row + scene.width), pos: number[] = [];
    const haze = new THREE.Color(mood.haze), body = new THREE.Color(mood.trees === 'none' ? mood.rock : mood.grass[0]), stony = new THREE.Color(mood.rock);
    const crest = (x: number) => tall * (0.5 + 0.32 * noise(x * 0.055 + row * 9, scene.width) + 0.16 * noise(x * 0.17, row * 5) + (row === 2 ? 0.1 * noise(x * 0.5, 4) : 0));
    const at = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: n + 1 }, (_, i) => {
      const k = j / rows, x = x0 + i * step + (rnd() - 0.5) * step * 0.6;
      return [x, k === 0 ? -8 : crest(x) * k + (k < 1 ? (rnd() - 0.5) * tall * 0.1 : 0), z + (1 - k) * 9 + (rnd() - 0.5) * 2.4];
    }));
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) { const [a, b, d, e] = [at[j][i], at[j][i + 1], at[j + 1][i], at[j + 1][i + 1]]; pos.push(...a, ...b, ...e, ...a, ...e, ...d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(paint(g, (p, up, c) => {
      const snow = row === 2 && mood.trees !== 'none' && mood.trees !== 'bare' && p.y > tall * 0.55 + noise(p.x * 0.4, p.y) * 1.2;
      c.copy(row === 2 ? stony : body).offsetHSL(0, 0, (up - 0.4) * 0.12 + (rnd() - 0.5) * 0.02);
      if (snow) c.set('#ffffff').offsetHSL(0, 0, (up - 0.6) * 0.1);
      c.lerp(haze, snow ? pale * 0.6 : pale);
    }), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    m.position.y = -0.5 - row * 0.4; return m;
  });
}
function backdrop(mood: Mood): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 4; c.height = 512;
  const g = c.getContext('2d')!, grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, mood.top); grad.addColorStop(0.72, mood.low); grad.addColorStop(1, mood.haze);
  g.fillStyle = grad; g.fillRect(0, 0, 4, 512);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function soft(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,255,255,0.55)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

interface Built { id: ClearingId; scene: THREE.Scene; update(s: FoxState, t: number, dt: number, camX: number): void }

function build(id: ClearingId, calm: boolean): Built {
  const place = SCENES[id], mood = MOOD[id], scene = new THREE.Scene(), rnd = dice(id.length * 131 + place.width), W = place.width;
  scene.background = backdrop(mood); scene.fog = new THREE.Fog(mood.haze, mood.near, mood.far);
  scene.add(new THREE.HemisphereLight(mood.fill, mood.ground, mood.glow));
  const sun = new THREE.DirectionalLight(mood.sun, mood.power);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.4;
  Object.assign(sun.shadow.camera, { left: -19, right: 19, top: 17, bottom: -17, near: 1, far: 70 });
  scene.add(sun, sun.target, ground(place, mood), ...(id === 'cave' ? [] : hills(place, mood)));
  const stone = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), glow = soft();
  const worked = (g: THREE.BufferGeometry, seed: number, body: string, top?: string, by = 0.1) => {
    const base = new THREE.Color(body), turf = new THREE.Color(top ?? body), grain = dice(seed);
    const m = new THREE.Mesh(paint(crumple(g, by, seed), (_p, up, c) => { c.copy(up > 0.7 ? turf : base).offsetHSL(0, 0, (grain() - 0.5) * 0.07); }), stone); m.castShadow = m.receiveShadow = true; return m;
  };

  // The sun itself, and clouds.
  if (id !== 'cave') {
    const disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: mood.sun, fog: false, depthWrite: false, transparent: true, opacity: 0.9 }));
    disc.scale.setScalar(34); disc.position.set(W / 2 + mood.from[0] * 2.6, 9 + mood.from[1] * 1.5, -78); disc.renderOrder = -1; scene.add(disc);
    const puff = new THREE.MeshBasicMaterial({ color: new THREE.Color(mood.low).lerp(new THREE.Color('#ffffff'), 0.55), fog: false, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(crumple(new THREE.IcosahedronGeometry(1.5 + rnd() * 1.3, 1).scale(2.7, 0.5, 0.6), 0.35, i), puff); m.position.set(-50 + rnd() * (W + 100), 13 + rnd() * 8, -66 - rnd() * 8); scene.add(m); }
  }

  // Trees behind, thick and thin, none between the fox and the viewer.
  const list: Planted[] = [], grass: Planted[] = [], ferns: Planted[] = [], blooms: Planted[] = [], rocks: Planted[] = [], caps: Planted[] = [];
  const dry = (x: number) => (x < 0 || x > W || over(x, place.ground)) && !(id === 'cliff' && x > 15);
  const taken = [...place.exits.filter((e) => !e.hidden).map((e) => e.x), ...place.platforms.map((p) => p.x + p.w / 2), ...(place.homeX === undefined ? [] : [place.homeX])];
  for (let i = 0; i < 1500 && list.length < mood.count; i++) {
    const x = -13 + rnd() * (W + 26), z = -2.7 - rnd() ** 1.5 * 17, y = groundAt(place, x, z);
    if (!dry(x) || (z > -5 && taken.some((t) => Math.abs(t - x) < 2.6)) || list.some((q) => Math.hypot(q.x - x, q.z - z) < 1.35)) continue;
    list.push({ x, y: y - 0.08, z, size: 1.35 + rnd() * 0.95 + (z < -8 ? 0.5 : 0), turn: rnd() * 6.28 });
  }
  for (let i = 0; i < 5200; i++) {
    const x = -12 + rnd() * (W + 24), z = rnd() < 0.34 ? 0.9 + rnd() * 4.6 : -0.75 - rnd() * 9, y = groundAt(place, x, z), k = rnd();
    if (!dry(x) || y < -1.4 || id === 'cave') continue;
    const p: Planted = { x, y: y - 0.02, z, size: 0.9 + rnd() * 0.7, turn: rnd() * 6.28 };
    if (k < 0.6 && grass.length < 1500) grass.push({ ...p, tint: `#${new THREE.Color(mood.grass[1]).lerp(new THREE.Color('#ffffff'), 0.45).getHexString()}` });
    else if (k > 0.96 && Math.abs(z) > 1 && ferns.length < 60) ferns.push({ ...p, size: p.size * 1.25 });
    else if (k > 0.9 && k < 0.93 && noise(x * 0.4, z * 0.4) > 0 && blooms.length < 90) blooms.push({ ...p, size: p.size * 1.25, tint: ['#ffffff', '#ffe36b', '#ff9cc2', '#c3a6ff'][Math.floor(rnd() * 4)] });
    else if (k > 0.935 && k < 0.94 && z < -1 && caps.length < 12) caps.push({ ...p, size: p.size * 1.5 });
  }
  for (let i = 0; i < 200 && rocks.length < 22; i++) { const x = -10 + rnd() * (W + 20), z = rnd() < 0.25 ? 2.6 + rnd() * 2.5 : -1.7 - rnd() * 8; if (dry(x)) rocks.push({ x, z, y: groundAt(place, x, z) - 0.1, size: 0.5 + rnd() * 1.3, turn: rnd() * 6 }); }
  const tree = leafy(0.012), still = leafy(0);
  const shapes = mood.trees === 'round' ? [3, 14, 25].map(roundTree) : mood.trees === 'pine' ? [5, 16, 27].map(pineTree) : mood.trees === 'bare' ? [2, 7].map(bareTree) : [roundTree(3), pineTree(5), roundTree(25), pineTree(27)];
  if (list.length) scene.add(...grove(shapes, tree, list));
  scene.add(...grove([1, 2, 3].map((n) => tuft(n, 7)), leafy(0.22), grass).map((m) => { m.castShadow = false; return m; }), ...grove([6, 7].map(fern), leafy(0.1), ferns), scatter(flower(), leafy(0.3), blooms, false), scatter(mushroom(), still, caps), ...grove([4, 9].map((n) => rock(n, mood.rock, mood.grass[1])), still, rocks));

  // Ledges stand on a shoulder of rock behind them; the fox walks past in front.
  for (const p of place.platforms) {
    const mid = p.x + p.w / 2, bottom = Math.min(0, groundAt(place, mid, -2)), top = worked(new THREE.BoxGeometry(p.w + 0.35, 0.5, 2.2, Math.ceil(p.w * 1.6), 2, 4), p.x, mood.rock, mood.grass[1], 0.09);
    top.position.set(mid, p.top - 0.27, -0.95); // its front edge is just at the fox's feet, so it never covers the face
    const pier = worked(new THREE.CylinderGeometry(p.w * 0.36, p.w * 0.56, p.top - bottom + 0.2, 8, 4), p.x + 3, mood.rock, mood.grass[0], 0.22); pier.scale.z = 0.62; pier.position.set(mid, (p.top + bottom) / 2 - 0.4, -2.3);
    scene.add(top, pier);
    const edge: Planted[] = Array.from({ length: Math.ceil(p.w * 9) }, () => ({ x: p.x + rnd() * p.w, y: p.top - 0.06, z: -0.25 - rnd() * 1.6, size: 0.65 + rnd() * 0.4, turn: rnd() * 6, tint: '#f2ffd8' }));
    if (id !== 'cave') { const m = scatter(tuft(5), leafy(0.22), edge); m.castShadow = false; scene.add(m); }
  }

  const waterTime = { value: 0 };
  for (const w of place.water) {
    const g = new THREE.PlaneGeometry(w.w + 2.6, 13, 30, 40).rotateX(-Math.PI / 2), p = g.getAttribute('position');
    // It runs downhill towards the viewer with the land, and stays inside its banks.
    for (let i = 0; i < p.count; i++) p.setY(i, -Math.min(1, Math.max(0, (p.getZ(i) - 2.3) / 5)) * 1.1 - (Math.abs(p.getX(i)) > w.w / 2 + 0.1 && Math.abs(p.getZ(i) - 0.3) < 1.6 ? 0.8 : 0));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, uniforms: { time: waterTime, deep: { value: new THREE.Color('#1c7f9c') }, pale: { value: new THREE.Color(mood.low) } },
      vertexShader: 'varying vec3 at; void main() { at = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0); }',
      fragmentShader: `uniform float time; uniform vec3 deep; uniform vec3 pale; varying vec3 at;
        void main() { float w = sin(at.z * 5.0 + time * 1.1 + sin(at.x * 1.9 + time * 0.6) * 1.3); float line = smoothstep(0.88, 1.0, w);
          vec3 c = mix(deep, pale, 0.28 + 0.22 * sin(at.z * 0.7 + 1.0) + line * 0.45); gl_FragColor = vec4(c, 0.86);
          #include <colorspace_fragment>
        }` }));
    m.position.set(w.x + w.w / 2, -0.24, -0.3); scene.add(m);
  }

  // The ways out: two leaning stones with a paw between them.
  for (const e of place.exits) {
    if (e.hidden || id === 'cliff') continue;
    const g = new THREE.Group(), side = e.x <= 0 ? -1 : 1;
    for (const z of [-1.7, 1.5]) { const m = worked(new THREE.CylinderGeometry(0.24, 0.4, z < 0 ? 3 : 1.1, 7, 4), e.x + z * 3 + 9, mood.rock, mood.grass[1], 0.12); m.position.set(0, (z < 0 ? 3 : 1.1) / 2 - 0.15, z); m.rotation.z = -side * 0.08; g.add(m); }
    const light = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: e.to === 'cave' ? '#8fa6ff' : '#ffe9a8', transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })); light.scale.set(3.4, 5, 1); light.position.set(side * 0.7, 1.7, -0.6); g.add(light);
    g.position.set(e.x, 0, 0); scene.add(g);
  }
  if (place.homeX !== undefined) {
    const den = worked(new THREE.IcosahedronGeometry(2, 2).scale(1.35, 0.85, 0.7), 2, '#8b6a48', mood.grass[1], 0.16); den.position.set(place.homeX - 0.4, 0.1, -3);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.8, 14), new THREE.MeshBasicMaterial({ color: '#2a1a12' })); hole.position.set(place.homeX - 0.2, 0.55, -1.55); scene.add(den, hole);
  }
  if (id === 'cave') {
    for (let i = 0; i < 46; i++) { const x = -6 + rnd() * (W + 12), z = -1.6 - rnd() * 7, h = 1 + rnd() * 3.4, down = rnd() < 0.7, m = worked(new THREE.ConeGeometry(0.2 + rnd() * 0.35, h, 6, 3), i, mood.rock, undefined, 0.1); if (down) m.rotation.x = Math.PI; m.position.set(x, down ? 8.4 - h / 2 : groundAt(place, x, z) + h / 2 - 0.2, z); scene.add(m); }
    const roof = worked(new THREE.BoxGeometry(W + 30, 5, 22, 50, 2, 18), 3, '#2c2a48', undefined, 0.7); roof.position.set(W / 2, 10.6, -4); roof.castShadow = false; scene.add(roof); // or no light would reach the floor
    const wall = worked(new THREE.PlaneGeometry(W + 40, 18, 60, 14), 11, '#4a466e', undefined, 1.1); wall.position.set(W / 2, 4, -11); wall.castShadow = false; scene.add(wall);
    const crystal = new THREE.MeshBasicMaterial({ color: '#6fe0e8' });
    for (let i = 0; i < 15; i++) { const x = 1 + rnd() * (W - 2), z = -1.8 - rnd() * 4, g = new THREE.Group(); for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0).scale(0.6, 1.9 + k * 0.7, 0.6), crystal); m.position.set(k * 0.17 - 0.17, 0.2, 0); m.rotation.z = (k - 1) * -0.4; g.add(m); } const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#58d6e6', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(2.6); g.add(s); g.position.set(x, groundAt(place, x, z), z); scene.add(g); }
    const nest = place.platforms[0]; for (let i = 0; i < 26; i++) { const a = rnd() * 6.28, m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 1.1, 4), flat('#7a5f48')); m.position.set(nest.x + nest.w / 2 + Math.cos(a) * 0.75, nest.top + 0.1 + rnd() * 0.22, -0.95 + Math.sin(a) * 0.4); m.rotation.set(1.4, a, 0.3); m.castShadow = true; scene.add(m); }
  }

  const plates = (place.plates ?? []).map((plate) => { const top = flat('#bdb6aa'), m = new THREE.Mesh(crumple(new THREE.CylinderGeometry(0.56, 0.66, 0.2, 9), 0.04, plate.order), top); m.position.set(plate.x, 0.06, 0); m.receiveShadow = m.castShadow = true; scene.add(m); return { plate, m, top }; });
  const gate = place.gateX === undefined ? null : worked(new THREE.BoxGeometry(0.6, 3.8, 3.4, 2, 6, 5), 9, mood.rock, mood.grass[1], 0.12);
  if (gate) { gate.position.set(place.gateX!, 1.8, -0.2); scene.add(gate); }
  const stars = place.clues.map((clue) => { const g = sparkle(3); g.position.set(clue.x, clue.y + 0.45, 0.25); scene.add(g); return { clue, g }; });

  // Shafts of light under the trees, and specks that drift in it.
  if (id === 'thicket' || id === 'hollow') for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1 + rnd() * 1.4, 15), new THREE.MeshBasicMaterial({ color: mood.sun, transparent: true, opacity: 0.075, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); m.position.set(rnd() * W, 5, -2.5 - rnd() * 5); m.rotation.z = mood.from[0] < 0 ? -0.33 : 0.33; scene.add(m); }
  const n = 60, specks = new Float32Array(n * 3).map((_, i) => (i % 3 === 0 ? rnd() * W : i % 3 === 1 ? 0.4 + rnd() * 4.6 : -4 + rnd() * 5.5)), dust = new THREE.BufferGeometry(); dust.setAttribute('position', new THREE.BufferAttribute(specks.slice(), 3));
  scene.add(new THREE.Points(dust, new THREE.PointsMaterial({ color: id === 'cave' ? '#8fe8f0' : '#fff3c0', map: glow, size: 0.13, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })));
  const beast = id === 'cliff' ? flyer(new THREE.MeshBasicMaterial({ color: '#1d1020', side: THREE.DoubleSide, fog: false })) : null;
  if (beast) { beast.group.scale.setScalar(5.5); scene.add(beast.group); }

  return {
    id, scene,
    update(s, t, dt, camX) {
      if (!calm) { breeze.value = t; waterTime.value = t; }
      sun.position.set(camX + mood.from[0] * 2, mood.from[1] * 2, mood.from[2] * 2); sun.target.position.set(camX, 0, -2);
      for (const { plate, m, top } of plates) { const done = plate.order <= s.plateProgress || s.gateOpen, on = s.plateHit === plate.id; top.color.lerp(TINT.set(on || done ? '#ffc35c' : '#bdb6aa'), 1 - Math.exp(-dt * 9)); m.position.y = ease(m.position.y, on ? -0.02 : 0.06, dt, 12); }
      if (gate) gate.position.y = ease(gate.position.y, s.gateOpen ? -2.6 : 1.8, dt, 1.8);
      for (const { clue, g } of stars) { g.visible = !s.found.includes(clue.id); twinkle(g, calm ? 0 : t, clue.x); }
      if (!calm) { const p = dust.getAttribute('position') as THREE.BufferAttribute; for (let i = 0; i < n; i++) p.setXYZ(i, specks[i * 3] + Math.sin(t * 0.3 + i) * 0.8, specks[i * 3 + 1] + Math.sin(t * 0.5 + i * 1.7) * 0.4, specks[i * 3 + 2]); p.needsUpdate = true; }
      if (beast) {
        // It crosses once, high; then it comes back low, and the fox goes over the edge.
        const once = s.introT / INTRO_SHADOW_T, back = (s.introT - INTRO_SHADOW_T) / (INTRO_FALL_T - INTRO_SHADOW_T);
        if (once < 1) beast.group.position.set(-14 + once * 40, 8.5, -7); else beast.group.position.set(-12 + back * 17, 7.4 - Math.sin(Math.min(1, back) * Math.PI * 0.5) * 3.6, 0.5);
        beast.group.rotation.set(0.35, 0, back > 0 ? -0.18 : 0); beast.flap(t * 1.8);
      }
    },
  };
}
const TINT = new THREE.Color();

export interface SideView { render(s: FoxState, moving: boolean, dt: number): void; resize(width: number, height: number): void; dispose(): void }

export function buildSideView(renderer: THREE.WebGLRenderer, calm = false): SideView {
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 0.5, 160);
  let now: Built | null = null, sprite: FoxSpriteHandle | null = null, spare: FoxModel | null = null, gone = false, t = 0, walk = 0, camX = 0, back = 21;
  loadFoxSheet().then((img) => {
    if (gone) return;
    const tex = new THREE.Texture(img); tex.needsUpdate = true; tex.anisotropy = 8;
    sprite = buildFoxSpriteMesh(tex);
    // Its shadow is the shape of the fox, not of the picture it is on.
    Object.assign(sprite.mesh.material as THREE.MeshBasicMaterial, { alphaTest: 0.4, depthWrite: true, fog: false }); sprite.mesh.castShadow = true;
    now?.scene.add(sprite.mesh);
  }, () => { if (!gone) { console.warn(`The drawn fox did not load (${FOX_SHEET_URL}); the modelled one stands in.`); spare = buildFoxModel(); now?.scene.add(spare.group); } });

  return {
    resize(w, h) { camera.aspect = w / Math.max(1, h); back = camera.aspect > 1 ? 21 : 27; camera.updateProjectionMatrix(); },
    render(s, moving, dt) {
      t += dt;
      const fresh = now?.id !== s.clearing;
      if (fresh) {
        if (sprite) now?.scene.remove(sprite.mesh); if (spare) now?.scene.remove(spare.group);
        if (now) disposeAll(now.scene);
        now = build(s.clearing, calm); if (sprite) now.scene.add(sprite.mesh); if (spare) now.scene.add(spare.group);
      }
      const place = SCENES[s.clearing], half = Math.tan((camera.fov * Math.PI) / 360) * back * camera.aspect, min = Math.min(half - 1.5, place.width / 2), aim = THREE.MathUtils.clamp(s.x + s.facing * 0.9, min, Math.max(place.width - min, place.width / 2));
      camX = fresh ? aim : ease(camX, aim, dt, 4.5);
      const rise = Math.max(0, s.y - 1.5) * 0.45 + Math.min(0, s.y) * 0.5;
      camera.position.set(camX, 4.4 + rise, back); camera.lookAt(camX, 2.35 + rise, 0);
      now!.update(s, t, dt, camX);
      const run = moving && s.onGround; walk += run ? dt * 13.2 : 0;
      const stretch = THREE.MathUtils.clamp(s.vy * 0.03, -0.18, 0.18), falls = s.phase === 'intro' && s.introT > INTRO_FALL_T ? Math.min(6, (s.introT - INTRO_FALL_T) * 8) : 0;
      if (sprite) {
        const m = sprite.mesh, motion = !s.onGround ? 'leap' : run ? 'walk' : 'idle';
        m.position.set(s.x + falls, s.y, 0); m.rotation.y = s.facing === 1 ? 0 : Math.PI; m.rotation.z = -falls * 0.12;
        m.scale.set((1 - stretch * 0.5) * 0.92, (1 + stretch + (motion === 'idle' && !calm ? Math.sin(t * 2.4) * 0.006 : 0)) * 0.92, 1);
        sprite.setCell(foxSpriteCell(motion, motion === 'leap' ? (s.vy > 0 ? 0 : 1) : walk * 0.95));
        (m.material as THREE.MeshBasicMaterial).color.set(MOOD[s.clearing].fox);
      } else if (spare) { spare.group.position.set(s.x + falls, s.y, 0); spare.group.rotation.y = s.facing === 1 ? 0 : Math.PI; spare.pose(moving, false, dt); }
      renderer.render(now!.scene, camera);
    },
    dispose() { gone = true; if (now) disposeAll(now.scene); sprite?.dispose(); spare?.dispose(); },
  };
}

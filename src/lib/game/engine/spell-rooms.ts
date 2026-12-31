import * as THREE from 'three';
import type { SceneSpec } from '../spells/scenes';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { pictureData } from '../spells/scanned-assets';
import { buildMoonEncounter } from './spell-moon';

/**
 * The three rooms of the spell game (F314), drawn from scanned stone, wood and things, with a painted view behind each.
 * MATT, 2026-12-30: "We should upgrade visuals and the spell caster game with these new tactics."
 * Nothing here can be touched: what a person can pick up comes from the statements of the room, in spell-poc.ts.
 */
type Model = (path: string, size: number) => THREE.Group | null;
export interface Lit { sky: string; ground: string; fill: number; key: string; strength: number; from: [number, number, number]; front: number; reflect: number; dim: number; fog: [string, number, number] }
/** The light of each room: soft light from above and below, one lamp that throws shadows, and a warm one beside the player. */
export const LIGHT: Record<SceneSpec['mood'], Lit> = {
  moonlit: { sky: '#8fa9dc', ground: '#4a3426', fill: 1.15, key: '#a9c4ff', strength: 3.4, from: [3.5, 11, -15], front: 34, reflect: 0.42, dim: 0.09, fog: ['#0d1830', 34, 90] },
  ember: { sky: '#a99a94', ground: '#3a2a22', fill: 0.95, key: '#ffb87a', strength: 3.1, from: [-5, 8.5, -7], front: 30, reflect: 0.35, dim: 0.12, fog: ['#2a1a12', 26, 80] },
  forest: { sky: '#d8f0c8', ground: '#4c5a34', fill: 1.7, key: '#fff0c4', strength: 4.2, from: [5, 12, -9], front: 14, reflect: 0.55, dim: 0.5, fog: ['#5d7a4a', 14, 46] },
};

export async function buildRoom(room: THREE.Group, spec: SceneSpec, model: Model) {
  const textures: THREE.Texture[] = [], live = new THREE.Group(), flames: THREE.Sprite[] = [], drifts: { points: THREE.Points; speed: number; top: number; sway: number }[] = [];
  live.name = 'room-light';
  async function picture(name: string, color = true) {
    const t = await new THREE.TextureLoader().loadAsync(pictureData(name)); textures.push(t); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  /** A scanned material. Everything built below measures its picture in meters, so stones are the same size everywhere. */
  async function scanned(name: string, meters: number, extra: THREE.MeshStandardMaterialParameters = {}) {
    const [map, normalMap, arm] = await Promise.all([picture(`${name}-color`), picture(`${name}-normal`, false), picture(`${name}-arm`, false)]);
    for (const t of [map, normalMap, arm]) t.repeat.setScalar(1 / meters);
    return new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm, metalness: 1, roughness: 1, aoMapIntensity: 0.9, ...extra });
  }
  const place = spec.mood === 'moonlit' ? 'study' : spec.mood === 'ember' ? 'workshop' : 'grove';
  let wall: THREE.MeshStandardMaterial, floor: THREE.MeshStandardMaterial, ground: THREE.MeshStandardMaterial | null = null, view: THREE.Texture, boards: THREE.MeshStandardMaterial;
  try {
    [wall, floor, view, ground, boards] = await Promise.all([scanned(`${place}-wall`, place === 'study' ? 3 : 2.6, { color: tint(spec.wall) }), scanned(`${place}-floor`, place === 'study' ? 2.4 : 2.8, { color: tint(spec.floor) }), picture(`${place}-view`),
      place === 'grove' ? scanned('grove-ground', 3.2, { color: '#8a9c63' }) : Promise.resolve(null), scanned('study-floor', 2.4, { color: place === 'study' ? '#ffffff' : '#c9a78a' })]);
  } catch (error) { textures.forEach((t) => t.dispose()); throw error; }
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a45a', metalness: 1, roughness: 0.28 }), iron = new THREE.MeshStandardMaterial({ color: '#4b4d52', metalness: 0.9, roughness: 0.5 });
  const wax = new THREE.MeshStandardMaterial({ color: '#f1e2c0', roughness: 0.55, emissive: '#ff9b45', emissiveIntensity: 0.25 }), oak = boards.clone(), owned: THREE.Material[] = [wall, floor, boards, brass, iron, wax, oak]; oak.color.set('#d9a06a'); if (ground) owned.push(ground);

  function add(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = room) {
    const m = new THREE.Mesh(geo, mat.clone()); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }
  /** A box whose picture is measured in meters on every side. */
  function slab(w: number, h: number, d: number) {
    const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv as THREE.BufferAttribute, sides = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) { const [a, b] = sides[Math.floor(i / 4)]; uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b); } return g;
  }
  function pillar(r: number, h: number) {
    const g = new THREE.CylinderGeometry(r, r * 1.12, h, 20), uv = g.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 6.28, uv.getY(i) * h); return g;
  }
  /** A wall with a round-topped opening in it, thick enough to see its depth. */
  function arched(w: number, h: number, hole: number, spring: number, thick: number, at = 0) {
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath();
    const o = new THREE.Path(), r = hole / 2; o.moveTo(at - r, 0); o.lineTo(at - r, spring); o.absarc(at, spring, r, Math.PI, 0, true); o.lineTo(at + r, 0); o.closePath(); s.holes.push(o);
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 40 }); g.translate(0, 0, -thick / 2); return g;
  }
  /** The stones around an opening. */
  function ring(r: number, spring: number, x: number, z: number, mat: THREE.Material, stones = 17, deep = 0.75) {
    for (let i = 0; i < stones; i++) { const a = ((i + 0.5) / stones) * Math.PI, b = add(slab(0.42, (Math.PI * (r + 0.21)) / stones - 0.02, deep), mat, x + Math.cos(a) * (r + 0.17), spring + Math.sin(a) * (r + 0.17), z); b.rotation.z = a; }
  }
  function put(name: string, size: number, x: number, z: number, turn = 0, y = 0) {
    const m = model(name.startsWith('spell-') ? `assets/models/${name}.glb` : `assets/spells/${name}.glb`, size); if (!m) return null;
    m.rotation.y = turn; m.updateMatrixWorld(true); const low = new THREE.Box3().setFromObject(m).min.y; m.position.set(x, y - low, z); room.add(m); return m;
  }
  const dot = glow(['rgba(255,255,255,1)', 'rgba(255,225,170,.75)', 'rgba(255,150,60,.22)', 'rgba(255,120,40,0)']); textures.push(dot);
  function flame(x: number, y: number, z: number, size = 0.3, color = '#ffc47a') {
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); f.position.set(x, y, z); f.scale.setScalar(size); f.userData.size = size; live.add(f); flames.push(f); return f;
  }
  function lamp(x: number, y: number, z: number, color: string, power: number, reach: number) { const l = new THREE.PointLight(color, power, reach, 2); l.position.set(x, y, z); l.userData.power = power; live.add(l); return l; }
  function drift(count: number, box: [number, number, number, number, number, number], color: string, size: number, speed: number, sway = 0.25) {
    const [x0, x1, y0, y1, z0, z1] = box, at = new Float32Array(count * 3); for (let i = 0; i < count; i++) at.set([x0 + rand(i) * (x1 - x0), y0 + rand(i + 99) * (y1 - y0), z0 + rand(i + 199) * (z1 - z0)], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.userData.low = y0;
    const points = new THREE.Points(g, new THREE.PointsMaterial({ map: dot, color, size, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false })); points.frustumCulled = false; live.add(points); drifts.push({ points, speed, top: y1, sway });
  }
  /** Light one can see in the air. */
  function shaft(x: number, y: number, z: number, w: number, h: number, lean: number, color: string, strength: number, turn = 0) {
    const t = beam(); textures.push(t); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(x, y, z); m.rotation.set(0, turn, lean); live.add(m);
  }
  function backdrop(w: number, h: number, y: number, z: number, bright = 1) {
    view.wrapS = view.wrapT = THREE.ClampToEdgeWrapping; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: view, color: new THREE.Color().setScalar(bright), fog: false, toneMapped: false })); m.position.set(0, y, z); live.add(m);
  }
  /** A piece of furniture: built around its own middle, on the floor, then put in its place. */
  function piece(x: number, z: number, turn = 0) { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = turn; room.add(g); return g; }
  /** A heavy bench: legs, rails, a low board to keep things on, and a thick top at `high`. */
  function bench(mat: THREE.Material, x: number, z: number, w: number, high: number, d: number, turn = 0) {
    const g = piece(x, z, turn), leg = 0.15; add(slab(w, 0.11, d), mat, 0, high - 0.055, 0, g); add(slab(w - 0.24, 0.05, d - 0.16), mat, 0, 0.27, 0, g);
    for (const a of [-1, 1]) { for (const b of [-1, 1]) add(slab(leg, high - 0.11, leg), mat, a * (w / 2 - 0.16), (high - 0.11) / 2, b * (d / 2 - 0.12), g); add(slab(w - 0.4, 0.13, 0.06), mat, 0, high - 0.18, a * (d / 2 - 0.12), g); }
    return g;
  }
  /** A sideboard with two paneled doors and a cornice. */
  function sideboard(mat: THREE.Material, knob: THREE.Material, x: number, z: number, w: number, high: number, turn = 0) {
    const g = piece(x, z, turn); add(slab(w, 0.12, 0.66), mat, 0, 0.06, 0, g); add(slab(w - 0.1, high - 0.2, 0.58), mat, 0, high / 2, 0, g); add(slab(w + 0.08, 0.08, 0.72), mat, 0, high - 0.04, 0, g);
    for (const s of [-1, 1]) { const at = s * (w / 4 - 0.01), dw = w / 2 - 0.16, dh = high - 0.36; for (const [bw, bh, bx, by] of [[dw, 0.08, 0, dh / 2 - 0.04], [dw, 0.08, 0, 0.04 - dh / 2], [0.08, dh - 0.16, dw / 2 - 0.04, 0], [0.08, dh - 0.16, 0.04 - dw / 2, 0]]) add(slab(bw, bh, 0.035), mat, at + bx, high / 2 + by, 0.305, g); add(new THREE.SphereGeometry(0.03, 14, 10), knob, at - s * (dw / 2 - 0.04), high / 2, 0.345, g); }
    return g;
  }
  /** Wood paneling along a side wall, from `z0` to `z1`: a foot, uprights with fields between them, and a rail on top. */
  function paneling(mat: THREE.Material, side: number, z0: number, z1: number, high = 1.25) {
    const long = z1 - z0, mid = (z0 + z1) / 2, x = side * 7.42, n = Math.max(1, Math.round(long / 0.85)); add(slab(0.05, high, long), mat, x, high / 2, mid); add(slab(0.13, 0.2, long), mat, x - side * 0.03, 0.1, mid); add(slab(0.16, 0.08, long), mat, x - side * 0.05, high, mid);
    for (let i = 0; i <= n; i++) add(slab(0.09, high - 0.2, 0.1), mat, x - side * 0.02, high / 2 + 0.05, z0 + 0.05 + ((long - 0.1) * i) / n);
  }

  let moon: ReturnType<typeof buildMoonEncounter> | null = null;
  const half = 7.7;
  if (place === 'study') {
    add(slab(15.6, 0.3, 23.6), floor, 0, -0.15, -3);
    add(arched(15.6, 7.9, 6.6, 4.1, 0.6), wall, 0, 0, -8.3); ring(3.3, 4.1, 0, -8.2, wall);
    for (const side of [-1, 1]) {
      // A real opening for each door, at z = -0.8.
      add(slab(0.5, 7.9, 6.5), wall, side * half, 3.95, -5.05); add(slab(0.5, 7.9, 6.9), wall, side * half, 3.95, 3.65 - 0.05); add(slab(0.5, 4.2, 2), wall, side * half, 5.8, -0.8); add(new THREE.BoxGeometry(0.05, 3.8, 2.1), iron, side * (half + 0.24), 1.85, -0.8);
      for (const z of [-7.55, -3.3, 1.9, 5.6]) {
        add(pillar(0.24, 6.4), wall, side * 7.3, 3.2, z); add(slab(0.72, 0.3, 0.72), wall, side * 7.3, 0.15, z); add(slab(0.72, 0.34, 0.72), wall, side * 7.3, 6.5, z);
      }
      put('spell-bookcase', 4.3, side * 5.75, -7.55)?.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).color.set('#9a745a'); });
      for (let row = 0; row < 5; row++) for (let col = 0; col < 4; col++) { if (rand(row * 7 + col + side * 3) > 0.78) continue; const b = put('spell-books', 0.5 + rand(row + col * 5) * 0.07, side * 5.75 + (col - 1.5) * 0.52 + rand(col + row) * 0.1, -7.35, 0, 0.17 + row * 0.615); if (b && (row + col) % 3 === 0) b.rotation.y = Math.PI; }
      put('candelabra', 2.3, side * 3.95, -7.1, side); for (let i = 0; i < 3; i++) flame(side * 3.95 + (i - 1) * 0.36, 2.35, -7.1, 0.34);
      const s = put('hanging', 2.1, side * 5.2, 0.6, 0, 5.8); if (s) flame(side * 5.2, 6.12, 0.6, 0.8).material.depthTest = false;
    }
    // Paneling between the pillars, a cornice under the beams, and a statue on a plinth of its own.
    for (const side of [-1, 1]) { for (const [a, b] of [[-7.2, -3.65], [-2.95, -1.95], [0.35, 1.55], [2.25, 5.25]]) paneling(oak, side, a, b); add(slab(0.3, 0.26, 15), oak, side * 7.35, 7.2, 0); add(slab(0.18, 0.18, 15), oak, side * 7.38, 6.98, 0); }
    put('clock', 3.3, -7.0, -4.9, Math.PI / 2); add(slab(1.3, 0.14, 1.3), wall, 6.6, 0.07, -5.2); add(slab(1.05, 0.5, 1.05), wall, 6.6, 0.36, -5.2); add(slab(1.2, 0.1, 1.2), wall, 6.6, 0.64, -5.2); put('statue', 2.4, 6.6, -5.2, -Math.PI / 2 + 0.25, 0.69);
    // The writing desk, with its chair, its candles, and room for the book and the potion.
    put('spell-table', 2.9, -2.9, -3.35, 0.06); put('spell-chair', 2.1, -3, -4.55, 0.06); put('candles', 0.5, -1.95, -3.5, 0.3, 0.9); for (const x of [-0.15, 0, 0.15]) flame(-1.95 + x, 1.42, -3.47, 0.18);
    // The sideboard, for the lantern and the cups.
    sideboard(oak, brass, 3.2, -3.5, 2.3, 1.03, -0.12); put('goblets', 0.5, 3.85, -3.45, 0.4, 1.03);
    // The window: leading, a sill, and what turns slowly in front of it.
    add(slab(6.6, 0.3, 0.9), wall, 0, 0.12, -8.2);
    for (const x of [-1.75, 0, 1.75]) { const top = 4.1 + Math.sqrt(3.3 ** 2 - x ** 2); add(new THREE.CylinderGeometry(0.05, 0.05, top - 0.25, 10), iron, x, (top + 0.25) / 2, -8.3); }
    for (const y of [2.6, 4.1]) add(new THREE.BoxGeometry(6.6, 0.06, 0.09), iron, 0, y, -8.3);
    for (const [i, r] of [0.62, 0.74, 0.86].entries()) { const o = add(new THREE.TorusGeometry(r, 0.022, 10, 72), brass, 0, 2.15, -6.8); o.rotation.set(i * 0.6, i * 1.1, i * 0.5); }
    add(new THREE.SphereGeometry(0.2, 28, 20), new THREE.MeshStandardMaterial({ color: '#ffe2ae', emissive: '#ffb860', emissiveIntensity: 2.2 }), 0, 2.15, -6.8); flame(0, 2.15, -6.7, 0.95, '#ffcf8a'); add(pillar(0.13, 1.1), brass, 0, 0.72, -6.8); add(new THREE.CylinderGeometry(0.42, 0.5, 0.18, 32), brass, 0, 0.09, -6.8);
    const rug = carpet(spec.wall); textures.push(rug); const r = add(new THREE.CircleGeometry(2.75, 96), new THREE.MeshStandardMaterial({ map: rug, roughness: 0.95 }), 0, 0.012, 0); r.rotation.x = -Math.PI / 2;
    // A seat under the window.
    for (const x of [-2.1, 2.1]) { add(slab(2.2, 0.5, 0.62), oak, x, 0.25, -7.45); add(slab(2.3, 0.07, 0.7), oak, x, 0.53, -7.45); add(new RoundedBoxGeometry(2.1, 0.16, 0.6, 3, 0.07), new THREE.MeshStandardMaterial({ color: tint(spec.wall).lerp(new THREE.Color(spec.wall), 0.75), roughness: 0.95 }), x, 0.64, -7.45); }
    // Above: boards on heavy beams.
    add(slab(15.6, 0.2, 16.4), floor, 0, 7.9, -0.4, live); for (const z of [-7.4, -4.4, -1.4, 1.6, 4.6]) add(slab(15.2, 0.42, 0.42), floor, 0, 7.55, z); add(slab(15.6, 7.9, 0.5), wall, 0, 3.95, 7.4, live);
    backdrop(76, 42.75, 9, -46, 1.25); shaft(-0.6, 3.4, -5.4, 5.2, 7.6, -0.32, '#8fb0ff', 0.15);
    lamp(-5.4, 3, -5.7, '#ffb066', 13, 9); lamp(5.2, 2.7, -4.9, '#ffb066', 13, 9);
    drift(70, [-6, 6, 0.4, 6, -7, 3], '#c9d6ff', 0.035, 0.045);
    moon = buildMoonEncounter();
  } else if (place === 'workshop') {
    add(slab(15.6, 0.3, 23.6), floor, 0, -0.15, -3); add(arched(15.6, 7.9, 9, 2.7, 0.9), wall, 0, 0, -7.2); ring(4.5, 2.7, 0, -7.05, wall, 21, 1.05);
    for (const side of [-1, 1]) { add(slab(0.5, 7.9, 14.8), wall, side * half, 3.95, 0); for (const z of [-3.9, 0.6, 5]) { add(slab(0.8, 6.6, 0.8), wall, side * 7.3, 3.3, z); } }
    add(slab(15.6, 0.2, 15), boards, 0, 8, 0, live); 
    for (const z of [-6.2, -3.4, -0.6, 2.2, 5]) add(slab(15.2, 0.46, 0.4), boards, 0, 7.5, z);
    // The fire, with a pot over it.
    put('pit', 2.5, -5.1, -4.2); add(new THREE.CylinderGeometry(0.72, 0.78, 0.16, 20), new THREE.MeshStandardMaterial({ color: '#2a1006', emissive: '#ff5a17', emissiveIntensity: 1.6, roughness: 1 }), -5.1, 0.12, -4.2);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.1 + rand(i) * 0.5; flame(-5.1 + Math.cos(a) * r, 0.42 + rand(i + 4) * 0.55, -4.2 + Math.sin(a) * r, 0.75 + rand(i + 9) * 0.6, i % 2 ? '#ff9a45' : '#ffc873'); }
    put('pot', 1.15, -5.1, -4.2, 0.5, 1.35); for (const a of [0, 2.1, 4.2]) { const leg = add(new THREE.CylinderGeometry(0.035, 0.045, 3.2, 8), iron, -5.1 + Math.cos(a) * 0.62, 1.5, -4.2 + Math.sin(a) * 0.62); leg.rotation.set(-Math.sin(a) * 0.36, 0, Math.cos(a) * 0.36); } add(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 6), iron, -5.1, 2.4, -4.2);
    // The hood that takes the smoke away, on two stone brackets, and its chimney.
    const hood = new THREE.CylinderGeometry(0.85, 2.05, 1.9, 4, 1, false, Math.PI / 4), hu = hood.attributes.uv as THREE.BufferAttribute; for (let i = 0; i < hu.count; i++) hu.setXY(i, hu.getX(i) * 9, hu.getY(i) * 1.9);
    add(hood, wall, -5.95, 4.75, -4.2); add(slab(3.1, 0.3, 3.1), boards, -5.95, 3.7, -4.2); add(slab(1.3, 2.6, 1.3), wall, -5.95, 6.9, -4.2); for (const z of [-5.55, -2.85]) { add(slab(1.7, 0.34, 0.34), wall, -6.65, 3.4, z); add(slab(0.8, 0.34, 0.34), wall, -7.1, 3.06, z); }
    put('cabinet', 3.4, 6.55, -0.6, -Math.PI / 2); put('shield', 1.5, -7.35, -1.7, Math.PI / 2, 3); put('shield', 1.5, 7.2, 2.6, -Math.PI / 2, 3);
    for (const [x, z, s, y, t] of [[5.9, -5.2, 1.55, 0, 0], [6.6, -4.1, 1.45, 0, 1], [5.3, -6, 1.5, 0, 2], [-6.6, 1.6, 1.5, 0, 0.4]] as const) put('spell-barrel', s, x, z, t, y);
    put('spell-crate', 1.6, -6.5, -0.2, 0.2); put('spell-crate', 1.3, -6.45, -0.25, -0.35, 0.62); 
    // The workbench: everything one works with is on it, and the spare wood is under it.
    bench(oak, -1, -3.95, 4.4, 1.03, 0.95); put('hammer', 0.55, -0.55, -3.8, 0.6, 1.03); put('candles', 0.5, -0.05, -4.15, 0.2, 1.03); for (const x of [-0.15, 0, 0.15]) flame(-0.05 + x, 1.55, -4.12, 0.18); put('goblets', 0.45, -2.95, -4.1, 0.4, 1.03);
    for (const [i, x] of [-2.2, -1.75, -1.3].entries()) add(slab(0.32, 0.16 + i * 0.05, 0.6), boards, x, 0.38 + i * 0.025, -3.95); put('spell-crate', 0.62, 0.25, -3.95, 0.1, 0.3);
    for (const [x, z] of [[-4.6, -1], [4.6, -2.2], [0, -4.6]]) { put('hanging', 2.4, x, z, 0, 5.1); flame(x, 5.42, z, 0.8).material.depthTest = false; }
    // A pier of its own for the way back.
    add(arched(2.6, 3.5, 1.36, 1.9, 0.6), wall, 3.7, 0, -3.62);
    backdrop(40, 22.5, 6.6, -19, 1.05);
    lamp(-4.9, 1.6, -3.6, '#ff7a2c', 42, 12).userData.fire = true; lamp(4.6, 4.9, -2, '#ffb56b', 16, 10);
    drift(90, [-6.6, 5, 0.3, 7, -7, 1], '#ff9442', 0.045, 0.55, 0.5); shaft(1.5, 4.6, -5.6, 4.6, 8, 0.28, '#ffc58c', 0.12);
  } else {
    const soil = ground!; const g = new THREE.CircleGeometry(26, 64), uv = g.attributes.uv as THREE.BufferAttribute, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i), p.getY(i)); add(g, soil, 0, -0.04, -4).rotation.x = -Math.PI / 2;
    const path = new THREE.CircleGeometry(3.7, 64), u = path.attributes.uv as THREE.BufferAttribute, q = path.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, q.getX(i), q.getY(i)); add(path, floor, 0, 0.01, -0.2).rotation.x = -Math.PI / 2;
    // The ruin of a glass house: low walls and iron ribs, open to the wood.
    for (const side of [-1, 1]) for (const [z, long, high] of [[4.4, 4.2, 1.5], [0.2, 3.4, 1.15], [-4.2, 3.6, 1.7]]) add(slab(0.55, high, long), wall, side * 6.4, high / 2, z);
    for (const z of [5.4, 2.1, -1.8, -5.6]) { const rib = add(new THREE.TorusGeometry(6.4, 0.055, 10, 72, Math.PI), iron, 0, 1.3, z); rib.scale.y = 0.98; for (const side of [-1, 1]) add(new THREE.CylinderGeometry(0.055, 0.075, 1.4, 10), iron, side * 6.4, 0.65, z); }
    for (const a of [0.45, 0.95, Math.PI / 2, Math.PI - 0.95, Math.PI - 0.45]) { const rail = add(new THREE.CylinderGeometry(0.03, 0.03, 11, 8), iron, Math.cos(a) * 6.4, 1.3 + Math.sin(a) * 6.27, -0.1); rail.rotation.x = Math.PI / 2; }
    add(arched(3.3, 3.8, 1.4, 1.95, 0.7), wall, 0, 0, -5.14); ring(0.7, 1.95, 0, -5.05, wall, 9, 0.8);
    put('statue', 2.9, -4.7, -4.6, 0.5); put('stump', 2.7, 4.9, -4.5, 0.6, -0.12); put('rocks', 3.4, -5, 2.4, 0.4, -0.1); put('rocks', 4.2, 5.6, -7.6, 2, -0.12); put('rocks', 3.2, -6.2, -8.2, 1, -0.1);
    for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 4.3 + rand(i) * 5.4, x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8 - 3; if ((Math.abs(x) < 3.4 && z > -5.6) || (x > -5.8 && x < 0 && z > -2.6)) continue; // the paving, and the way to the chest, stay open
      put('fern', 1.1 + rand(i + 40) * 1.2, x, z, a, -0.04); }
    for (let i = 0; i < 9; i++) { const a = i * 1.9 + 0.4, r = 4.1 + rand(i), x = Math.cos(a) * r, z = Math.sin(a) * r - 0.2; if (z > 2.6 || (Math.abs(x) < 3.8 && z < -2)) continue; put('spell-gazania', 0.75 + rand(i + 3) * 0.3, x, z, a, 0); }
    // What is left of the potting bench: a slab on two piers. The lantern has a broken column.
    for (const x of [-3.55, -1.85]) add(slab(0.5, 0.86, 0.7), wall, x, 0.43, -3.05); add(slab(2.6, 0.12, 0.95), floor, -2.7, 0.92, -3.05);
    add(slab(0.95, 0.16, 0.95), wall, 2.4, 0.08, -3); add(pillar(0.32, 0.9), wall, 2.4, 0.6, -3); add(slab(0.82, 0.12, 0.82), wall, 2.4, 1.09, -3);
    const round = new THREE.CylinderGeometry(27, 27, 72, 64, 1, true, Math.PI * 0.32, Math.PI * 1.36); view.wrapS = view.wrapT = THREE.MirroredRepeatWrapping; view.repeat.set(-2.42, 2.43); view.offset.set(1.71, 0);
    const around = new THREE.Mesh(round, new THREE.MeshBasicMaterial({ map: view, side: THREE.BackSide, fog: false, toneMapped: false })); around.position.set(0, 29.4, 0); live.add(around);
    lamp(-3.4, 3.4, -3.4, '#ffe6a6', 10, 10); for (const [x, z, w, lean, s] of [[1.6, -4.4, 2.2, 0.42, 0.24], [3.6, -5.6, 3.1, 0.5, 0.2], [-2.6, -6.4, 2.6, 0.36, 0.17]]) shaft(x, 4.6, z, w, 11, -lean, '#fff3c4', s);
    drift(110, [-6.5, 6.5, 0.3, 6, -8, 3.5], '#fff2a8', 0.055, 0.06, 0.45);
  }
  owned.forEach((m) => m.dispose());
  let clock = 0;
  return {
    live, moon, light: LIGHT[spec.mood],
    /** Fire flickers and dust drifts. With less motion asked for, both stand still. */
    tick(dt: number, still: boolean) {
      if (still) return; clock += dt;
      for (const [i, f] of flames.entries()) f.scale.setScalar((f.userData.size as number) * (0.9 + 0.12 * Math.sin(clock * 9 + i * 2.1) + 0.08 * Math.sin(clock * 23 + i)));
      for (const l of live.children) if (l instanceof THREE.PointLight) l.intensity = (l.userData.power as number) * (l.userData.fire ? 0.88 + 0.12 * Math.sin(clock * 11) + 0.08 * Math.sin(clock * 27) : 0.97 + 0.03 * Math.sin(clock * 7));
      for (const d of drifts) { const p = d.points.geometry.attributes.position as THREE.BufferAttribute, low = d.points.geometry.userData.low as number; for (let i = 0; i < p.count; i++) { const y = p.getY(i) + dt * d.speed * (0.6 + rand(i) * 0.8); p.setY(i, y > d.top ? low : y); p.setX(i, p.getX(i) + Math.sin(clock * 0.7 + i) * dt * d.sway); } p.needsUpdate = true; }
    },
    dispose() { textures.forEach((t) => t.dispose()); },
  };
}

/** The light inside a lantern one can carry. It is looked through, so a tap reaches the lantern itself. */
let lampPicture: THREE.Texture | undefined;
export function lampGlow(size: number): THREE.Sprite {
  lampPicture ??= glow(['rgba(255,240,200,1)', 'rgba(255,205,120,.8)', 'rgba(255,150,60,.2)', 'rgba(255,120,40,0)']);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampPicture, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, transparent: true })); s.scale.setScalar(size); s.position.set(0, -0.05, 0.12); s.raycast = () => {}; return s;
}
/** The room's own color, only as a tint: the stone keeps its look, and an edited color still shows. */
function tint(hex: string) { const c = new THREE.Color(hex), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return new THREE.Color().setHSL(h.h, Math.min(0.45, h.s * 0.6), 0.84).lerp(new THREE.Color('#ffffff'), 0.35); }
/** The same numbers each time, so a room looks the same at every visit. */
function rand(n: number) { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function glow(stops: string[]) { return canvas(96, 96, (g) => { const r = g.createRadialGradient(48, 48, 0, 48, 48, 48); [0, 0.14, 0.45, 1].forEach((at, i) => r.addColorStop(at, stops[i])); g.fillStyle = r; g.fillRect(0, 0, 96, 96); }); }
function beam() { return canvas(128, 256, (g) => { const a = g.createLinearGradient(0, 0, 128, 0); a.addColorStop(0, 'rgba(255,255,255,0)'); a.addColorStop(0.35, 'rgba(255,255,255,.8)'); a.addColorStop(0.6, 'rgba(255,255,255,.55)'); a.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = a; g.fillRect(0, 0, 128, 256); g.globalCompositeOperation = 'destination-in'; const b = g.createLinearGradient(0, 0, 0, 256); b.addColorStop(0, 'rgba(0,0,0,.9)'); b.addColorStop(0.6, 'rgba(0,0,0,.45)'); b.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = b; g.fillRect(0, 0, 128, 256); }); }
/** A round rug with a ring of moons and stars. */
function carpet(color: string) {
  return canvas(1024, 1024, (g) => {
    const base = new THREE.Color(color), dark = `#${base.clone().multiplyScalar(0.55).getHexString()}`, mid = `#${base.getHexString()}`, gold = '#c9a660'; g.translate(512, 512);
    const disc = (r: number, fill: string) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = fill; g.fill(); }, line = (r: number, w: number) => { g.beginPath(); g.arc(0, 0, r, 0, 7); g.strokeStyle = gold; g.lineWidth = w; g.stroke(); };
    disc(512, gold); disc(500, dark); line(478, 5); disc(400, mid); line(400, 8); line(384, 3); disc(210, dark); line(210, 6);
    const star = (r: number, n: number, inner: number) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n - Math.PI / 2, q = i % 2 ? r * inner : r; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fillStyle = gold; g.fill(); };
    star(188, 8, 0.42); disc(58, dark); disc(44, gold);
    for (let i = 0; i < 16; i++) { g.save(); g.rotate((i * Math.PI) / 8); g.translate(0, -439); if (i % 2) star(26, 4, 0.36); else { g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fillStyle = gold; g.fill(); g.beginPath(); g.arc(((i % 8) - 3) * 7, 0, 24, 0, 7); g.fillStyle = dark; g.fill(); } g.restore(); }
    for (let i = 0; i < 24; i++) { g.save(); g.rotate((i * Math.PI) / 12); g.translate(0, -300); g.scale(i % 2 ? 0.6 : 1, 1); star(30, 4, 0.3); g.restore(); }
    // The weave.
    g.globalAlpha = 0.1; for (let i = -512; i < 512; i += 4) { g.fillStyle = i % 8 ? '#000' : '#fff'; g.fillRect(-512, i, 1024, 2); }
  });
}

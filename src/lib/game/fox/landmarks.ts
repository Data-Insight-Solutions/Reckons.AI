/**
 * What both views of the fox game draw: the color of the land, the sea, what grows where, and the things a
 * person would know again. Made once, so the tall stone of the island is the tall stone of the side view.
 * Everything is made here, no picture or model is loaded.
 */
import * as THREE from 'three';
import { BRIDGE, BURIED, CREEK, DOOR, EAST_ARM, ECHO, LONE_TREE, PAGES, PLACES, POOL, SHADOW_TIP, SMALL, STONES, TALL_STONE, TRAILS, heightAt, noise, toLine, type Mark, type Spot } from './island';
import { LEDGES, PITS, STONE_GATE } from './walk';
import { crumple, dice, flat, leafy, paint, type Planted } from './kit';

export type Grown = Record<'round' | 'pine' | 'rock' | 'tuft' | 'flower' | 'fern' | 'mushroom' | 'pebble', Planted[]>;

const OTHER = new THREE.Color();
/** The color of the land at a spot of the island: `y` is the height there, `up` how level it is (1 is flat). */
export function landColor(c: THREE.Color, x: number, y: number, z: number, up: number): THREE.Color {
  const other = OTHER, n = { y: up };
  const drift = noise(x * 0.3 + 90, z * 0.3), fine = noise(x * 1.7 - 40, z * 1.7), way = Math.min(...TRAILS.map((t) => toLine({ x, z }, t))), bed = toLine({ x, z }, CREEK);
  const steep = n.y < 0.74;
  if (y < 0.02) c.set('#d9c489');
  else if (y < 0.2) c.set('#dcbd79');
  else if (y < 0.44 + drift * 0.12) c.set('#f4d78f');
  else if (y > 4.8 + drift * 0.9 && n.y > 0.34) c.set('#fbfdff').lerp(other.set('#cfe2f2'), Math.max(0, 0.62 - n.y) * 1.6);
  else if (steep) {
    // Rock in layers, lighter and darker, tilted a little.
    const layer = Math.floor((y + x * 0.07 + fine * 0.22) * 2.1);
    c.set(['#8d8278', '#a39585', '#7f766f', '#b0a08a'][((layer % 4) + 4) % 4]);
    if (n.y > 0.6 && y < 3 && fine > 0) c.lerp(other.set('#7ea646'), 0.6);
  } else {
    c.set('#6fb83c').lerp(other.set(drift > 0 ? '#b9d34e' : '#3f9638'), Math.min(1, Math.abs(drift) * 1.25));
    if (fine > 0.45) c.lerp(other.set('#d4dc62'), 0.35);
    if (way < 0.42 + fine * 0.16) c.lerp(other.set('#e0c07c'), 0.8);
    if (bed < 0.85) c.lerp(other.set('#8a8f63'), 0.55);
  }
  return c;
}

/** Pale at the shore, then turquoise, then deep blue. With `haze` it fades far away, as the side view needs. */
export function seaMaterial(time: { value: number }, haze?: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, uniforms: { time, haze: { value: new THREE.Color(haze ?? '#ffffff') }, thick: { value: haze ? 1 : 0 } },
    vertexShader: `attribute float depth; attribute vec2 spot; varying float d; varying vec2 at; varying float away;
      void main() { d = depth; at = spot; vec4 v = modelViewMatrix * vec4(position, 1.0); away = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform float time; uniform vec3 haze; uniform float thick; varying float d; varying vec2 at; varying float away;
      void main() {
        float wash = 0.5 + 0.5 * sin(time * 0.9 + at.x * 0.55 + sin(at.y * 0.7) * 1.4);
        vec3 pale = vec3(0.66, 0.96, 0.86), shallow = vec3(0.07, 0.56, 0.60), deep = vec3(0.012, 0.135, 0.27);
        vec3 c = mix(pale, shallow, smoothstep(0.1, 0.75, d));
        c = mix(c, deep, smoothstep(0.7, 1.95, d));
        float foam = 1.0 - smoothstep(0.0, 0.08 + wash * 0.10, d);
        // Lines that roll in toward the land and thin out in deep water.
        float roll = sin(d * 11.0 + time * 1.1 + sin(at.x * 0.9) * 0.8 + sin(at.y * 1.3) * 0.6);
        foam = max(foam, smoothstep(0.90, 0.985, roll) * (1.0 - smoothstep(0.25, 1.05, d)) * 0.75);
        float swell = sin(at.x * 0.35 + at.y * 0.6 + time * 0.35) * sin(at.y * 0.23 - time * 0.2);
        float glint = smoothstep(0.965, 1.0, sin(at.x * 2.1 + time * 0.7 + sin(at.y * 3.3 - time * 0.5) * 1.7) * sin(at.y * 4.3 + time * 0.4));
        c *= 1.0 + swell * 0.09;
        c = mix(c, vec3(1.0), max(foam * 0.85, glint * 0.3));
        c = mix(c, haze, thick * smoothstep(60.0, 400.0, away));
        gl_FragColor = vec4(c, mix(0.72, 1.0, smoothstep(0.1, 1.2, d)));
        #include <colorspace_fragment>
      }`,
  });
}
const waves = { value: 0 };
/** The sea, colored by how deep it is: pale at the shore, then turquoise, then deep blue. */
export function seaSurface(): { mesh: THREE.Mesh; time: { value: number } } {
  const size = 90, cells = 150, g = new THREE.PlaneGeometry(size, size, cells, cells);
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute, depth = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) depth[i] = Math.max(0, -heightAt(p.getX(i), p.getZ(i)));
  g.setAttribute('depth', new THREE.BufferAttribute(depth, 1)); g.setAttribute('spot', new THREE.BufferAttribute(new Float32Array(p.count * 2).map((_, i) => (i % 2 ? p.getZ(i >> 1) : p.getX(i >> 1))), 2));
  return { mesh: new THREE.Mesh(g, seaMaterial(waves)), time: waves };
}

/** Where things may grow: on level grass, off the ways, and never in front of something to find. */
let planted: Grown | null = null;
export function plant(): Grown {
  if (planted) return planted;
  const rnd = dice(77), out: Grown = { round: [], pine: [], rock: [], tuft: [], flower: [], fern: [], mushroom: [], pebble: [] };
  const keep: { at: Spot; r: number }[] = [
    { at: SHADOW_TIP, r: 1.9 }, { at: TALL_STONE, r: 1.6 }, { at: LONE_TREE, r: 3 }, { at: DOOR, r: 2.2 }, { at: POOL, r: 1.1 }, { at: STONE_GATE, r: 1 }, ...LEDGES.map((at) => ({ at, r: 0.8 })), ...PITS.map((at) => ({ at, r: 0.8 })), { at: ECHO, r: 1.8 },
    ...Object.values(PAGES).map((at) => ({ at, r: 1.4 })), ...Object.values(BURIED).map((at) => ({ at, r: 1.3 })), ...Object.values(PLACES).map((at) => ({ at, r: 1.7 })),
    ...Object.values(SMALL).map((s) => ({ at: s.at, r: 0.8 })), ...Object.values(STONES).map((at) => ({ at, r: 1.5 })), { at: { x: BRIDGE.x, z: 7 }, r: 1.7 }, { at: { x: BRIDGE.x, z: -1.5 }, r: 1.7 },
  ];
  // A tree this side of a place would stand in front of it.
  const free = (p: Spot, tall: number) => keep.every((k) => Math.hypot(k.at.x - p.x, k.at.z - p.z) > k.r && !(Math.abs(k.at.x - p.x) < 0.9 && p.z > k.at.z && p.z - k.at.z < tall));
  const ways = [...TRAILS, CREEK, EAST_ARM], off = (p: Spot, by: number) => ways.every((w) => toLine(p, w) > by);
  const apart = (list: Planted[], p: Spot, r: number) => list.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > r);
  for (let i = 0; i < 26000; i++) {
    const at = { x: (rnd() * 2 - 1) * 17, z: (rnd() * 2 - 1) * 17 }, y = heightAt(at.x, at.z), size = 0.78 + rnd() * 0.5, turn = rnd() * 6.28, pick = rnd();
    if (y < 0.18) continue;
    const p: Planted = { ...at, y: y - 0.03, size, turn };
    const steep = Math.max(Math.abs(heightAt(at.x + 0.4, at.z) - y), Math.abs(heightAt(at.x, at.z + 0.4) - y)) / 0.4;
    const wood = noise(at.x * 0.24 + 5, at.z * 0.24 - 9), high = y > 1.5 || noise(at.x * 0.15, at.z * 0.15 + 60) > 0.15, trees = [...out.round, ...out.pine];
    // The south shore stays open, so the fox is not lost under leaves in the first minute.
    if (pick < 0.3) { if (y > 0.62 && y < 4.6 && steep < 1.2 && wood > (at.z > 5 ? 0.3 : -0.12) && trees.length < 230 && free(at, 3) && off(at, 0.95) && apart(trees, at, 0.92)) (high ? out.pine : out.round).push(p); }
    else if (pick < 0.32) { if (y < 5 && free(at, 0) && off(at, 0.8) && out.rock.length < 60) out.rock.push({ ...p, size: size * (0.5 + rnd() * 0.8) }); }
    else if (pick < 0.7) { if (y > 0.5 && y < 4.4 && steep < 0.8 && off(at, 0.4) && out.tuft.length < 2600 && noise(at.x * 0.9, at.z * 0.9 + 30) > -0.35) out.tuft.push({ ...p, size: size * 0.8, tint: rnd() < 0.2 ? '#f3efb0' : '#ffffff' }); }
    else if (pick < 0.76) { if (y > 0.6 && steep < 0.6 && off(at, 0.5) && noise(at.x * 0.6 + 12, at.z * 0.6) > 0.2 && out.flower.length < 260) out.flower.push({ ...p, tint: ['#ffffff', '#ffe36b', '#ff9cc2', '#c3a6ff'][Math.floor((noise(at.x * 0.3, at.z * 0.3 + 8) + 1) * 1.99)] }); }
    else if (pick < 0.8) { if (y > 0.6 && y < 3 && steep < 0.7 && wood > -0.05 && free(at, 0) && off(at, 0.7) && out.fern.length < 130) out.fern.push({ ...p, size: size * 0.95 }); }
    else if (pick < 0.805) { if (y > 0.6 && y < 2 && wood > 0 && off(at, 0.5) && out.mushroom.length < 22) out.mushroom.push(p); }
    else if (pick < 0.84 && y < 0.62 && out.pebble.length < 170) out.pebble.push({ ...p, size: size * 0.16 });
  }
  return (planted = out);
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

/** A ribbon of water laid on the land, white where it falls. `lay` puts it somewhere else than the island. */
export function creek(line: readonly Spot[], lay = (p: Spot) => ({ x: p.x, y: heightAt(p.x, p.z), z: p.z }), wide = 1): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], pts: Spot[] = [], calmWater = new THREE.Color('#5fc6d8'), white = new THREE.Color('#f2fdff');
  for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 9; k++) pts.push({ x: THREE.MathUtils.lerp(line[i].x, line[i + 1].x, k / 9), z: THREE.MathUtils.lerp(line[i].z, line[i + 1].z, k / 9) });
  const edge = pts.map((p, i) => {
    const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)], long = Math.hypot(q.x - o.x, q.z - o.z) || 1, w = (0.27 + noise(i * 0.7, 3) * 0.07) * wide, nx = -(q.z - o.z) / long, nz = (q.x - o.x) / long;
    const l = lay({ x: p.x + nx * w, z: p.z + nz * w }), r = lay({ x: p.x - nx * w, z: p.z - nz * w }), y = Math.max(lay(p).y, l.y, r.y) + 0.03;
    return { l: [l.x, y, l.z], r: [r.x, y, r.z], y, dry: heightAt(p.x, p.z) > 0.02 };
  });
  for (let i = 0; i < edge.length - 1; i++) {
    const a = edge[i], b = edge[i + 1], c = calmWater.clone().lerp(white, Math.min(1, Math.abs(a.y - b.y) * 4 + (i % 3 === 0 ? 0.18 : 0)));
    if (!b.dry) break;
    pos.push(...a.l, ...b.l, ...a.r, ...a.r, ...b.l, ...b.r); for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9, emissive: '#1c5a68' })); m.receiveShadow = true; return m;
}

/** Worked stone: grey, a little moss on what faces up. */
export function worked(g: THREE.BufferGeometry, seed: number, body = '#aaa297'): THREE.Mesh {
  const rnd = dice(seed), base = new THREE.Color(body), moss = new THREE.Color('#86a94f');
  return new THREE.Mesh(paint(crumple(g, 0.07, seed), (_at, up, c) => { c.copy(base).offsetHSL(0, 0, (rnd() - 0.5) * 0.07); if (up > 0.6 && rnd() < 0.45) c.lerp(moss, 0.6); }), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}
export function tallStone(): THREE.Object3D { const g = new THREE.Group(), m = worked(new THREE.CylinderGeometry(0.26, 0.5, TALL_STONE.height + 0.4, 7, 5), 2); m.position.y = TALL_STONE.height / 2 - 0.2; m.rotation.y = 0.4; g.add(m); return g; }
/** The three rings of flowers that count the rounds made of the white tree. */
export const flowerRings = (): (Spot & { turn: number; tint: string })[][] => [1.25, 1.8, 2.35].map((r, k) => Array.from({ length: 11 + k * 5 }, (_, i) => { const a = (i / (11 + k * 5)) * Math.PI * 2 + k; return { x: LONE_TREE.x + Math.cos(a) * r, z: LONE_TREE.z + Math.sin(a) * r, turn: a, tint: ['#ff8fb8', '#ffd84d', '#ff7f6b'][k] }; }));
export function whiteTree(): THREE.Group {
  const white = new THREE.Group(), blossom = leafy(0.01), petal = [new THREE.Color('#e7b9cf'), new THREE.Color('#fff6fa')], shade = dice(9);
  white.add(worked(new THREE.CylinderGeometry(0.13, 0.27, 1.8, 7, 3).translate(0, 0.85, 0), 6, '#ece5da'));
  for (const [x, y, z, r] of [[0, 2.5, 0, 0.9], [0.72, 2, 0.25, 0.6], [-0.7, 2.08, -0.1, 0.64], [0.1, 1.95, 0.62, 0.52], [-0.1, 2.1, -0.6, 0.55]]) {
    white.add(new THREE.Mesh(paint(crumple(new THREE.IcosahedronGeometry(r, 1), 0.13, x * 9 + z), (at, up, c) => c.lerpColors(petal[0], petal[1], Math.min(1, Math.max(0, 0.5 + up * 0.4 + at.y * 0.4 + (shade() - 0.5) * 0.3)))).translate(x, y, z), blossom));
  }
  return white;
}
export function markStone(mark: Mark): { group: THREE.Group; top: THREE.MeshLambertMaterial } {
  const group = new THREE.Group(), top = flat('#c9c1b4'), lines = markOn(mark);
  lines.position.y = 0.21; group.add(new THREE.Mesh(crumple(new THREE.CylinderGeometry(0.72, 0.84, 0.34, 9), 0.05, mark.length), top), lines);
  return { group, top };
}
/** Two posts, a lintel, and the slab that slides down when the lamps are lit. */
export function caveGate(): { group: THREE.Group; slab: THREE.Mesh } {
  const group = new THREE.Group(), slab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2, 0.3).translate(0, 1, 0.12), flat('#cfc6b8', { emissive: '#3a3530' }));
  for (const x of [-1, 1]) group.add(worked(new THREE.BoxGeometry(0.55, 2.6, 0.7, 2, 5, 2).translate(x, 1.1, 0), x + 5));
  for (const [w, h, x, y] of [[0.06, 1.9, 0, 1], [0.09, 0.3, -0.16, 1], [0.09, 0.3, 0.16, 1]]) { const line = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), new THREE.MeshBasicMaterial({ color: '#5b544e' })); line.position.set(x, y, 0.28); slab.add(line); }
  group.add(worked(new THREE.BoxGeometry(3.1, 0.6, 0.9, 6, 2, 2).translate(0, 2.55, 0), 8), slab, new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.2).translate(0, 1.1, -0.18), new THREE.MeshBasicMaterial({ color: '#1b1320' })));
  return { group, slab };
}
export function denMound(): THREE.Group {
  const den = new THREE.Group(), earth = new THREE.Color('#8b6a48'), turf = new THREE.Color('#6fae3c'), grain = dice(4);
  den.add(new THREE.Mesh(paint(crumple(new THREE.IcosahedronGeometry(1.15, 2).scale(1.25, 0.72, 0.9), 0.12, 2), (_at, up, c) => { c.copy(up > 0.45 ? turf : earth).offsetHSL(0, 0, (grain() - 0.5) * 0.07); }), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12).scale(1, 0.95, 1), new THREE.MeshBasicMaterial({ color: '#23160f' })); hole.position.set(0.1, 0.2, 1.06); hole.rotation.x = -0.3; den.add(hole);
  return den;
}
export function hollowLog(): THREE.Group {
  const log = new THREE.Group();
  log.add(worked(new THREE.CylinderGeometry(0.5, 0.56, 2.1, 9, 3, true).rotateZ(Math.PI / 2), 12, '#7c5a3d'), new THREE.Mesh(new THREE.CircleGeometry(0.47, 9).rotateY(Math.PI / 2).translate(1.03, 0, 0), new THREE.MeshBasicMaterial({ color: '#23160f' })));
  log.rotation.y = -0.75; return log;
}
export const ledge = (wide: number, high: number) => worked(new THREE.BoxGeometry(wide, high, 0.5, Math.max(2, Math.ceil(wide * 3)), 2, 2).translate(0, high / 2, 0), wide * 9 + high, '#a49c90');
/** The gate the three small stones open, across the walk. */
export function stoneGate(): THREE.Group { const g = new THREE.Group(); for (const z of [-0.45, 0.45]) g.add(worked(new THREE.BoxGeometry(0.24, 1.1, 0.24, 1, 3, 1).translate(0, 0.5, z), z * 9 + 7)); g.add(worked(new THREE.BoxGeometry(0.28, 0.2, 1.3, 1, 1, 3).translate(0, 1.1, 0), 4)); return g; }

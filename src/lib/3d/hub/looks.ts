/**
 * F342 — moving preview objects for a hub: an entity with leaps around it.
 *
 * Each look has ONE PART PER LEAP (a branch, an arm, a moon, a lamp), each in its own color, so
 * the object says how much hangs off it. The shapes are made here in code and the movement is TSL
 * (three.js shading language), so there is no model file to load and nothing to license.
 *
 * NOTHING TURNS BY ITSELF (kb:auto-rotation-off): parts sway and light travels, in place. The one clock is
 * a uniform the caller moves, so holding still for prefers-reduced-motion is simply not moving it.
 *
 * Runs in today's WebGLRenderer through three's own WebGLNodesHandler (see enableTsl), no engine change.
 */
import * as THREE from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, color, float, fract, length, mix, mx_noise_float, normalView, positionLocal, positionViewDirection, sin, smoothstep, uniform, uv, vec3, atan } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hubColor, spread, type HubLook } from './names';

export interface HubObject {
  object: THREE.Group;
  /** Move the clock, in seconds. Not calling it leaves the object still. */
  update(seconds: number): void;
  /** 0 = as normal, 1 = pushed back, for when other things are in focus. */
  dim(amount: number): void;
  dispose(): void;
}

// The types of three's TSL are deep unions; the graph below is checked by drawing it, not by the compiler.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const GREY = new THREE.Color('#2b3038');

/** A bent, tapering tube carrying how far along it each point is, and which part it belongs to. */
function limb(points: THREE.Vector3[], r0: number, r1: number, part: number, tint: THREE.Color, sides = 7): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const steps = 18;
  const g = new THREE.TubeGeometry(curve, steps, 1, sides, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const along = new Float32Array(pos.count);
  const p = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.floor(i / (sides + 1)) / steps;
    curve.getPointAt(t, c);
    p.fromBufferAttribute(pos, i).sub(c).multiplyScalar(r0 + (r1 - r0) * t).add(c);
    pos.setXYZ(i, p.x, p.y, p.z);
    along[i] = t;
  }
  g.computeVertexNormals();
  return tagged(g, part, tint, along);
}

function tagged(g: THREE.BufferGeometry, part: number, tint: THREE.Color, along: Float32Array | number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const tints = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tint.toArray(tints, i * 3);
  g.setAttribute('along', new THREE.BufferAttribute(typeof along === 'number' ? new Float32Array(n).fill(along) : along, 1));
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setAttribute('tint', new THREE.BufferAttribute(tints, 3));
  return g.index ? g.toNonIndexed() : g;
}

const ball = (at: THREE.Vector3, r: number, part: number, tint: THREE.Color, along = 1) =>
  tagged(new THREE.IcosahedronGeometry(r, 3).translate(at.x, at.y, at.z), part, tint, along);

function kit() {
  const clock = uniform(0), dimmed = uniform(0);
  const group = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const along: N = attribute('along', 'float'), part: N = attribute('part', 'float'), tint: N = attribute('tint', 'vec3');
  const rim: N = float(1).sub(normalView.dot(positionViewDirection).abs()).pow(2.5);
  const soften = (c: N): N => mix(c, color(GREY), (dimmed as N).mul(0.85));
  const add = (parts: THREE.BufferGeometry[], look: { color: N; glow?: N; move?: N; rough?: number; metal?: number }) => {
    const geometry = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    const m = new MeshStandardNodeMaterial();
    m.colorNode = soften(look.color);
    if (look.glow) m.emissiveNode = look.glow.mul((dimmed as N).mul(0.9).oneMinus());
    if (look.move) m.positionNode = (positionLocal as N).add(look.move);
    m.roughness = look.rough ?? 0.6;
    m.metalness = look.metal ?? 0;
    trash.push(geometry, m);
    group.add(new THREE.Mesh(geometry, m));
  };
  /** Light that is not lit by anything: rings, water, haze. */
  const light = (geometry: THREE.BufferGeometry, c: N, opacity: N) => {
    const m = new MeshBasicNodeMaterial();
    m.colorNode = soften(c);
    m.opacityNode = opacity.mul((dimmed as N).mul(0.8).oneMinus());
    m.transparent = true;
    m.depthWrite = false;
    m.side = THREE.DoubleSide;
    trash.push(geometry, m);
    const mesh = new THREE.Mesh(geometry, m);
    group.add(mesh);
    return mesh;
  };
  const t: N = clock;
  /** A bright bead running outward along each part, one after the other. */
  const bead: N = smoothstep(0.12, 0, fract(t.mul(0.16).sub(part.mul(0.381))).mul(1.3).sub(along).abs());
  const done = (): HubObject => ({
    object: group,
    update: (s) => { clock.value = s; },
    dim: (a) => { dimmed.value = a; },
    dispose: () => trash.forEach((x) => x.dispose())
  });
  return { t, along, part, tint, rim, bead, add, light, done };
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A small tree. Each branch ends in leaves of its own color, and light climbs from the root. */
function tree(parts: number): HubObject {
  const k = kit();
  const bark = new THREE.Color('#8a5a3c');
  const wood = [limb([v(0, -1, 0), v(0.05, -0.65, 0.02), v(-0.03, -0.3, -0.02), v(0, 0.02, 0)], 0.17, 0.085, 0, bark, 9)];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    wood.push(limb([v(0, -0.82, 0), v(Math.cos(a) * 0.16, -0.95, Math.sin(a) * 0.16), v(Math.cos(a) * 0.36, -1.03, Math.sin(a) * 0.36)], 0.075, 0.015, 0, bark, 6));
  }
  const leaves: THREE.BufferGeometry[] = [], fruit: THREE.BufferGeometry[] = [];
  const size = parts > 9 ? 0.2 : 0.27;
  for (let i = 0; i < parts; i++) {
    const { x, z, up } = spread(i, parts);
    const reach = 0.42 + 0.34 * (1 - up);
    const from = -0.28 + 0.3 * up;
    const tip = v(x * reach, 0.18 + up * 0.72, z * reach);
    const tint = new THREE.Color(hubColor(i));
    wood.push(limb([v(0, from, 0), v(tip.x * 0.42, from + (tip.y - from) * 0.35, tip.z * 0.42), tip], 0.062, 0.02, i + 1, bark, 6));
    for (let l = 0; l < 46; l++) {
      const s = spread(l, 46, true);
      const leaf = new THREE.CircleGeometry(0.085 * (0.75 + ((l * 7) % 5) / 9), 5).scale(0.62, 1.15, 1);
      leaf.lookAt(v(s.x, s.y, s.z).add(v(((l * 13) % 7) / 9 - 0.35, ((l * 5) % 7) / 9 - 0.2, ((l * 11) % 7) / 9 - 0.35)));
      const r = size * (0.72 + ((l * 17) % 10) / 26);
      leaf.translate(tip.x + s.x * r, tip.y + s.y * r * 0.82, tip.z + s.z * r);
      leaves.push(tagged(leaf, i + 1, tint, 0.55 + 0.45 * (s.y * 0.5 + 0.5)));
    }
    fruit.push(ball(v(tip.x, tip.y + size * 0.2, tip.z), size * 0.52, i + 1, tint));
  }
  const height: N = smoothstep(-0.9, 1, (positionLocal as N).y);
  const wind: N = vec3(sin(k.t.mul(0.9).add(k.part)), 0, sin(k.t.mul(0.7).add(k.part.mul(1.7)))).mul(height.mul(0.035));
  const flutter: N = vec3(0, sin(k.t.mul(2.4).add((positionLocal as N).x.mul(17)).add((positionLocal as N).z.mul(13))), 0).mul(0.012);
  const grain: N = mx_noise_float((positionLocal as N).mul(vec3(14, 3, 14))).mul(0.35).add(0.85);
  k.add(wood, { color: k.tint.mul(grain), glow: color('#ffb067').mul(k.bead).mul(0.9), move: wind, rough: 0.85 });
  k.add(leaves, { color: k.tint.mul(k.along.mul(0.75).add(0.45)), glow: k.tint.mul(k.rim.mul(0.12).add(0.14)), move: wind.add(flutter), rough: 0.7 });
  k.add(fruit, { color: k.tint.mul(0.5), glow: k.tint.mul(k.bead.mul(0.9).add(0.12)), move: wind });
  const done = k.done();
  // A leaf is a flat sheet: seen from both sides.
  ((done.object.children[1] as THREE.Mesh).material as THREE.Material).side = THREE.DoubleSide;
  return done;
}

/** A sea anemone on its rock: one arm for each leap, moving as if in a slow current. */
function reef(parts: number): HubObject {
  const k = kit();
  const rock = new THREE.IcosahedronGeometry(0.62, 4).scale(1, 0.55, 1).translate(0, -0.72, 0);
  const arms: THREE.BufferGeometry[] = [], tips: THREE.BufferGeometry[] = [], frill: THREE.BufferGeometry[] = [];
  const thick = parts > 9 ? 0.075 : 0.105;
  for (let i = 0; i < parts; i++) {
    const { x, z, up } = spread(i, parts);
    const tint = new THREE.Color(hubColor(i));
    const lean = 0.3 + (1 - up) * 0.42, top = 0.3 + up * 0.52;
    const tip = v(x * lean, top, z * lean);
    arms.push(limb([v(x * 0.2, -0.5, z * 0.2), v(x * 0.4, -0.12, z * 0.4), v(x * lean * 1.12, top * 0.55, z * lean * 1.12), tip], thick, thick * 0.42, i, tint, 10));
    tips.push(ball(tip, thick * 1.05, i, tint));
  }
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996, r = 0.34 + ((i * 7) % 10) / 34;
    const y = -0.4 - r * 0.28;
    frill.push(limb([v(Math.cos(a) * r, y, Math.sin(a) * r), v(Math.cos(a) * r * 1.15, y + 0.13, Math.sin(a) * r * 1.15), v(Math.cos(a) * r * 1.45, y + 0.2 + (i % 4) * 0.03, Math.sin(a) * r * 1.45)], 0.026, 0.01, i, new THREE.Color('#e9d8c3'), 5));
  }
  const p: N = positionLocal;
  const bend: N = smoothstep(-0.55, 0.9, p.y).pow(1.4);
  const current: N = vec3(
    sin(k.t.mul(0.8).add(p.y.mul(2.6)).add(k.part.mul(0.9))),
    sin(k.t.mul(1.1).add(k.part)).mul(0.25),
    sin(k.t.mul(0.63).add(p.y.mul(2.1)).add(k.part.mul(1.4)))
  ).mul(bend.mul(0.13));
  const band: N = smoothstep(0.35, 0.65, fract(k.along.mul(7))).mul(0.22).add(0.78);
  const lumps: N = mx_noise_float(p.mul(5));
  k.add([tagged(rock, 0, new THREE.Color('#5d4a63'), 0)], { color: mix(color('#3d3350'), color('#8d6a78'), lumps.mul(0.5).add(0.5)), move: p.mul(lumps.mul(0.12)), rough: 0.95 });
  k.add(arms, { color: k.tint.mul(band).mul(k.along.mul(0.6).add(0.4)), glow: k.tint.mul(k.rim.mul(0.45).add(k.bead.mul(0.7))), move: current, rough: 0.35 });
  k.add(tips, { color: k.tint, glow: k.tint.mul(k.bead.mul(1.1).add(0.35)), move: current, rough: 0.3 });
  k.add(frill, { color: k.tint.mul(k.along.mul(0.5).add(0.45)), move: current.mul(0.8), rough: 0.6 });
  return k.done();
}

/** A small sea world. Each leap is a moon on its own ring; light runs round the ring to it. */
function world(parts: number): HubObject {
  const k = kit();
  const p: N = positionLocal;
  const n: N = mx_noise_float(p.mul(3.4)).add(mx_noise_float(p.mul(8)).mul(0.4));
  const land: N = smoothstep(0.08, 0.14, n);
  const clouds: N = smoothstep(0.15, 0.5, mx_noise_float(p.mul(vec3(3, 7, 3)).add(vec3(k.t.mul(0.06), 0, k.t.mul(0.04)))));
  const sea: N = mix(color('#0e4a63'), color('#2aa6a0'), smoothstep(-0.35, 0.1, n));
  const ground: N = mix(color('#d9b26a'), color('#4f9a55'), smoothstep(0.14, 0.24, n));
  k.add([tagged(new THREE.IcosahedronGeometry(0.46, 24), 0, new THREE.Color('#fff'), 0)], {
    color: mix(mix(sea, ground, land), color('#f4f7fa'), clouds.mul(0.8)),
    glow: color('#6dd3c4').mul(k.rim.mul(0.7)), move: p.mul(land.mul(0.035)), rough: 0.7
  });
  const moons: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts; i++) {
    const r = 0.64 + (parts > 1 ? (i / (parts - 1)) * 0.4 : 0.15);
    const a = i * 2.39996 + 0.6;
    const tilt = new THREE.Euler(((i % 3) - 1) * 0.2, 0, ((i % 4) - 1.5) * 0.11);
    const tint = new THREE.Color(hubColor(i));
    moons.push(ball(v(Math.cos(a) * r, 0, Math.sin(a) * r).applyEuler(tilt), parts > 9 ? 0.075 : 0.1, i, tint));
    const ring = new THREE.TorusGeometry(r, 0.007, 6, 96).rotateX(Math.PI / 2).rotateY(-a).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(tilt));
    // uv.x runs once round the ring and is 0 at the moon.
    const run: N = fract((uv() as N).x.sub(k.t.mul(0.09)).add(i * 0.37));
    k.light(ring, color(tint), smoothstep(0.55, 1, run).mul(0.75).add(0.16));
  }
  const swell: N = sin(k.t.mul(1.2).add(k.part.mul(1.9))).mul(0.5).add(0.5);
  k.add(moons, { color: k.tint, glow: k.tint.mul(swell.mul(0.35).add(0.25).add(k.rim.mul(0.4))), rough: 0.5 });
  return k.done();
}

/** A stone doorway onto moving water. Each leap is a lamp in the arch. */
function door(parts: number): HubObject {
  const k = kit();
  const stone: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [];
  const R = 0.78, blocks = 22;
  for (let i = 0; i < blocks; i++) {
    const a = (i / blocks) * Math.PI * 2;
    const wide = ((2 * Math.PI * R) / blocks) * 0.94;
    const b = new THREE.BoxGeometry(wide, 0.23 + ((i * 7) % 5) * 0.012, 0.3 + ((i * 3) % 4) * 0.02, 4, 4, 4).rotateZ(a - Math.PI / 2).translate(Math.cos(a) * R, Math.sin(a) * R, 0);
    stone.push(tagged(b, i, new THREE.Color('#8b8fa0').offsetHSL(((i * 5) % 7) / 90 - 0.03, 0, ((i * 11) % 7) / 60 - 0.05), 0));
  }
  stone.push(tagged(new THREE.BoxGeometry(1.15, 0.16, 0.62, 6, 2, 4).translate(0, -0.97, 0), 40, new THREE.Color('#6f7384'), 0));
  for (let i = 0; i < parts; i++) {
    // From the lower left, over the top, to the lower right.
    const a = parts === 1 ? Math.PI / 2 : Math.PI * 1.22 - (i / (parts - 1)) * Math.PI * 1.44;
    lamps.push(ball(v(Math.cos(a) * R, Math.sin(a) * R, 0.19), parts > 12 ? 0.055 : 0.075, i, new THREE.Color(hubColor(i))));
  }
  const p: N = positionLocal;
  const rough: N = mx_noise_float(p.mul(11));
  k.add(stone, { color: k.tint.mul(rough.mul(0.22).add(0.9)), glow: color('#3fb8c8').mul(smoothstep(0.75, 0.6, length(p.xy)).mul(0.35)), move: p.mul(rough.mul(0.018)), rough: 0.95 });
  const swell: N = sin(k.t.mul(1.4).sub(k.part.mul(0.8))).mul(0.5).add(0.5);
  k.add(lamps, { color: k.tint, glow: k.tint.mul(swell.mul(0.8).add(0.45)), rough: 0.3 });
  const at: N = (uv() as N).sub(0.5).mul(2);
  const far: N = length(at);
  const turn: N = atan(at.y, at.x);
  // Twist the water with a pattern that has no seam where the angle wraps.
  const swirl: N = far.mul(4.5).sub(k.t.mul(0.35)).add(sin(turn.mul(2)).mul(0.4));
  const water: N = mx_noise_float((vec3 as N)(sin(turn.add(swirl)).mul(far).mul(2.2), sin(turn.add(swirl).add(1.5708)).mul(far).mul(2.2), k.t.mul(0.16)));
  const streak: N = smoothstep(0.12, 0.55, water);
  const deep: N = mix(color('#d8fff4'), mix(color('#1b9aa6'), color('#15234f'), smoothstep(0.1, 0.85, far)), smoothstep(0, 0.42, far));
  k.light(new THREE.CircleGeometry(0.7, 64), deep.add(vec3(0.35, 0.75, 0.7).mul(streak)), float(0.94));
  return k.done();
}

const MAKE: Record<HubLook, (parts: number) => HubObject> = { tree, reef, world, door };

/** Build one. `parts` is how many leaps the hub shows; at least 1, at most 24 are drawn. */
export function makeHub(look: HubLook, parts: number): HubObject {
  return MAKE[look](Math.max(1, Math.min(24, Math.round(parts))));
}

const ready = new WeakSet<object>();
/** Let a WebGLRenderer draw TSL materials. Ordinary materials are drawn exactly as before. */
export async function enableTsl(renderer: THREE.WebGLRenderer): Promise<void> {
  if (ready.has(renderer)) return;
  const { WebGLNodesHandler } = await import('three/examples/jsm/tsl/WebGLNodesHandler.js');
  if (ready.has(renderer)) return;
  ready.add(renderer);
  (renderer as unknown as { setNodesHandler(h: unknown): void }).setNodesHandler(new WebGLNodesHandler());
}

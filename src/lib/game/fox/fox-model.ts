/**
 * The fox of the bird view, traced from the one in the side view (static/img/fox/gallop-sheet.png, the
 * pictures Matt had made). MATT, 2026-12-29: "the fox should nearly match the side view". The numbers below
 * are pixels of the sheet's first cell, where the fox stands: ground at 286, about 100 to one unit.
 */
import * as THREE from 'three';
import { noise } from './island';

const GROUND = 286, MIDDLE = 215, SCALE = 1 / 100;
const FUR = ['#d2692f', '#da7a3f', '#c25a26', '#e08d52', '#b8542a'], WHITE = ['#efe9e3', '#ddd5cd', '#f6f2ee'], SOCK = ['#43302a', '#37261f', '#523c33'];

/** One slice through a part: its middle, half its height, half its width. */
type Ring = [x: number, y: number, tall: number, wide: number];
/** Which color a face gets, from where it is: x and y in pixels, down is 1 on the underside and -1 on top. */
type Paint = (x: number, y: number, down: number, forward: number) => string[];

/** A skin over a row of slices, in flat faces, each with its own shade like the pictures. */
function skin(rings: Ring[], paint: Paint, z = 0, sides = 8, seed = 1): THREE.BufferGeometry {
  const at: THREE.Vector3[][] = rings.map(([x, y, tall, wide], i) => {
    const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)], long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / long, ny = (b[0] - a[0]) / long;
    return Array.from({ length: sides }, (_, k) => {
      const t = ((k + (i % 2) * 0.5) / sides) * Math.PI * 2, r = 1 + noise(i * 1.7 + seed, k * 2.3) * 0.07, up = Math.cos(t) * tall * r;
      return new THREE.Vector3(x - nx * up, y - ny * up, z + Math.sin(t) * wide * r);
    });
  });
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(), ab = new THREE.Vector3(), ad = new THREE.Vector3();
  const face = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    const mid = a.clone().add(b).add(d).divideScalar(3), n = ab.subVectors(b, a).cross(ad.subVectors(d, a)).normalize();
    const shades = paint(mid.x, mid.y, n.y, n.x);
    c.set(shades[Math.floor((noise(mid.x * 0.9 + seed, mid.y * 0.8 + mid.z) + 1) * 0.4999 * shades.length)]);
    for (const v of [a, b, d]) { pos.push((v.x - MIDDLE) * SCALE, (GROUND - v.y) * SCALE, v.z * SCALE); col.push(c.r, c.g, c.b); }
  };
  for (let i = 0; i < at.length - 1; i++) for (let k = 0; k < sides; k++) {
    const l = (k + 1) % sides, [a, b, d, e] = [at[i][k], at[i][l], at[i + 1][k], at[i + 1][l]];
    if (i % 2) { face(a, d, e); face(a, e, b); } else { face(a, d, b); face(b, d, e); }
  }
  for (const [ring, first] of [[at[0], true], [at[at.length - 1], false]] as const) {
    const mid = ring.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(sides);
    for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; if (first) face(mid, ring[k], ring[l]); else face(mid, ring[l], ring[k]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
const point = (x: number, y: number, z = 0) => new THREE.Vector3((x - MIDDLE) * SCALE, (GROUND - y) * SCALE, z * SCALE);

export interface FoxModel {
  group: THREE.Group;
  /** speed 0..1, dt in seconds; sitting folds it down. */
  pose(moving: boolean, sitting: boolean, dt: number, act?: 'sniff' | 'dig' | 'call' | null): void;
  dispose(): void;
}

export function buildFoxModel(): FoxModel {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const group = new THREE.Group(), body = new THREE.Group(), made: THREE.BufferGeometry[] = [];
  group.add(body);
  /** A part that turns about a joint. */
  const part = (to: THREE.Object3D, joint: THREE.Vector3, ...shapes: THREE.BufferGeometry[]) => {
    const g = new THREE.Group(), from = to.userData.joint as THREE.Vector3 | undefined;
    g.position.copy(joint); if (from) g.position.sub(from);
    g.userData.joint = joint;
    for (const s of shapes) { s.translate(-joint.x, -joint.y, -joint.z); made.push(s); const m = new THREE.Mesh(s, material); m.castShadow = true; g.add(m); }
    to.add(g); return g;
  };
  // y grows downward in the pictures, so "down" is a positive n.y there.
  const coat: Paint = (x, y, down, forward) => ((down > 0.62 && x > 196) || (x > 284 && forward > 0.3 && down > -0.1 && y > 150) ? WHITE : FUR);
  const torso = part(body, point(172, 190),
    skin([[146, 172, 9, 8], [156, 176, 23, 16], [178, 180, 31, 23], [208, 178, 29, 23], [240, 179, 31, 24], [270, 182, 37, 26], [294, 173, 37, 22], [313, 153, 28, 18], [326, 137, 21, 16]], coat, 0, 9, 3));
  const face: Paint = (x, y, down) => (down > 0.2 || y > 147 + Math.max(0, x - 352) * 0.12 ? WHITE : FUR);
  const ear = (side: number) => {
    const g = new THREE.BufferGeometry(), [a, b, d, tip] = [point(326, 124, side * 5), point(350, 121, side * 9), point(333, 128, side * 24), point(343, 90, side * 17)];
    const f = [[a, b, tip], [b, d, tip], [d, a, tip]], tint = ['#4b352c', '#f0d3b4', '#37261f'];
    g.setAttribute('position', new THREE.Float32BufferAttribute(f.flat().flatMap((v) => v.toArray()), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tint.flatMap((t) => { const c = new THREE.Color(t); return [c, c, c].flatMap((q) => q.toArray()); }), 3));
    g.computeVertexNormals(); return g;
  };
  const bead = (x: number, y: number, z: number, r: number, paint: string) => skin([[x - r, y, r * 0.5, r * 0.5], [x, y, r, r], [x + r, y, r * 0.5, r * 0.5]], () => [paint], z, 6);
  const head = part(torso, point(326, 142),
    skin([[318, 141, 15, 14], [330, 136, 21, 22], [345, 137, 21, 23], [357, 143, 17, 18], [369, 149, 12.5, 11.5], [382, 153, 9.5, 8.5], [392, 156, 6, 5.5]], face, 0, 9, 8),
    ear(1), ear(-1), bead(395, 154, 0, 5, '#241a18'), bead(361, 140, 13.5, 3.2, '#241a18'), bead(361, 140, -13.5, 3.2, '#241a18'));
  const tail = part(torso, point(156, 170),
    skin([[160, 166, 7, 7], [142, 178, 14, 12], [120, 196, 20, 17], [98, 211, 20, 17], [78, 221, 15, 13], [58, 228, 9, 8], [40, 232, 1.5, 1.5]], (x) => (x < 80 ? WHITE : FUR), 0, 8, 12));

  const legs = [1, -1].flatMap((side) => {
    const z = side * 13, limb: Paint = (_x, y) => (y > 236 ? SOCK : FUR), hind: Paint = (_x, y) => (y > 238 ? SOCK : FUR);
    const shoulder = part(torso, point(284, 190, z), skin([[284, 178, 11, 7], [282, 200, 18, 11], [279, 220, 13, 9.5], [279, 236, 10, 8]], limb, z, 6, 20 + side));
    const wrist = part(shoulder, point(279, 236, z), skin([[279, 232, 10, 8], [279, 252, 8.5, 7], [281, 272, 8.5, 7], [287, 280, 6, 8], [300, 282, 4, 7]], limb, z, 6, 30 + side));
    const hip = part(torso, point(174, 184, z), skin([[172, 170, 17, 9], [174, 192, 25, 13], [178, 212, 19, 12], [168, 230, 12.5, 9.5], [156, 243, 9.5, 8]], hind, z, 7, 40 + side));
    const hock = part(hip, point(157, 243, z), skin([[158, 240, 9.5, 8], [155, 254, 8.5, 7], [159, 273, 8.5, 7], [166, 280, 6, 8], [180, 282, 4, 7]], hind, z, 6, 50 + side));
    return [{ top: shoulder, low: wrist, front: true, side }, { top: hip, low: hock, front: false, side }];
  });

  let run = 0, go = 0, down = 0, t = 0, nose = 0, paws = 0, voice = 0;
  const ease = (from: number, to: number, dt: number, speed: number) => from + (to - from) * (1 - Math.exp(-dt * speed));
  return {
    group,
    pose(moving, sitting, dt, act = null) {
      nose = ease(nose, act === 'sniff' ? 1 : 0, dt, 9); paws = ease(paws, act === 'dig' ? 1 : 0, dt, 9); voice = ease(voice, act === 'call' ? 1 : 0, dt, 9);
      t += dt; go = ease(go, moving ? 1 : 0, dt, 10); down = ease(down, sitting && !moving ? 1 : 0, dt, 7);
      if (moving) run += dt * 14;
      // A bounding run: the front pair and the hind pair take turns, and the back bends between them.
      for (const l of legs) {
        const p = run + (l.front ? 0 : 2.5) + l.side * 0.28, swing = Math.sin(p) * 0.78 * go, tuck = Math.max(0, Math.cos(p)) * go;
        const scratch = l.front ? Math.sin(t * 26 + l.side * 1.6) * paws : 0;
        l.top.rotation.z = swing + (l.front ? down * -0.5 + scratch * 0.7 + paws * 0.25 : down * 1.05);
        l.low.rotation.z = l.front ? -tuck * 1.15 - Math.max(0, scratch) * 0.7 : tuck * 0.9 - down * 1.95;
      }
      torso.rotation.z = Math.sin(run + 1.1) * 0.13 * go + down * 0.46 - (nose + paws) * 0.2 + voice * 0.12;
      body.position.y = Math.max(0, Math.sin(run + 2.2)) * 0.16 * go - down * 0.3;
      head.rotation.z = -torso.rotation.z * 0.8 + Math.sin(t * 1.3) * 0.03 * (1 - go) - nose * 0.55 - paws * 0.4 + voice * 0.85;
      tail.rotation.z = -0.42 * go + Math.sin(run + 0.4) * 0.16 * go - down * 0.35 + paws * 0.5;
      tail.rotation.y = Math.sin(t * 1.7) * 0.16 * (1 - go) + down * 0.7 + Math.sin(t * 11) * 0.3 * paws;
    },
    dispose() { for (const g of made) g.dispose(); material.dispose(); },
  };
}

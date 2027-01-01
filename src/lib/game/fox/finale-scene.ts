/** What the end of the fox game looks like: the pterodactyl on its nest, the family coming out of the dark, and the morning. The rules are in finale.ts. */
import * as THREE from 'three';
import { FOLDS, HATCHES, NEEDED, WAKES, type Finale } from './finale';
import { crumple, dice, ease, flat, paint } from './kit';

const clamp = THREE.MathUtils.clamp, soft = (v: number) => { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); };

export interface Beast { group: THREE.Group; /** `open` spreads the wings, `rise` lifts it up, `look` turns the head down to the nest, `gape` opens the beak, all 0..1. */ pose(p: { open: number; rise: number; look: number; gape: number; eyes: number }): void }
/** How the wing goes: arm, forearm and one long finger, each as [length, angle folded, angle open], outward from the shoulder. */
const LIMB = [[1.25, -0.75, 0.42], [1.5, 1.25, 0.72], [4.1, -1.5, -0.16]] as const;
const ALONG = 24, DOWN = 5;
/** One wing: a single skin from the shoulder to the fingertip and down to the hip, that stretches with the bones, so that nothing can tear at a joint. */
function wing(web: string, bone: THREE.Material): { group: THREE.Group; fold(open: number, wave: number): void } {
  const group = new THREE.Group(), g = new THREE.BufferGeometry(), at = new Float32Array((ALONG + 1) * (DOWN + 1) * 3), colors = new Float32Array(at.length), index: number[] = [];
  const base = new THREE.Color(web), deep = base.clone().offsetHSL(-0.03, 0.02, -0.13), pale = base.clone().offsetHSL(0.02, 0.06, 0.1), c = new THREE.Color();
  for (let u = 0; u <= ALONG; u++) for (let v = 0; v <= DOWN; v++) {
    const rib = Math.abs(Math.sin((u / ALONG) * Math.PI * 5)); // dark along the folds, paler where the light comes through
    c.copy(deep).lerp(pale, 0.2 + rib * 0.45 + (v / DOWN) * 0.25).toArray(colors, (u * (DOWN + 1) + v) * 3);
    if (u < ALONG && v < DOWN) { const a = u * (DOWN + 1) + v, b = a + DOWN + 1; index.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.setIndex(index);
  const skin = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive: web, emissiveIntensity: 0.22 })); skin.castShadow = true; skin.frustumCulled = false; group.add(skin);
  const bones = LIMB.map(([long], n) => { const m = new THREE.Mesh(new THREE.CylinderGeometry([0.15, 0.1, 0.025][n], [0.24, 0.15, 0.1][n], long, 6).translate(0, long / 2, 0), bone); m.castShadow = true; group.add(m); return m; });
  const joint = [0.23, 0.17].map((r, n) => { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), bone); m.castShadow = true; group.add(m); return m; });
  const claws = [-0.5, 0, 0.5].map((turn) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.42, 5).translate(0, 0.2, 0), bone); m.userData.turn = turn; group.add(m); return m; });
  const joints = [0, 1, 2, 3].map(() => new THREE.Vector3()), lead = new THREE.Vector3(), trail = new THREE.Vector3(), hip = new THREE.Vector3(-0.35, -1.75, 0.05), pull = new THREE.Vector3(), total = LIMB.reduce((a, [l]) => a + l, 0);
  return { group, fold(open, wave) {
    LIMB.forEach(([long, shut, wide], n) => {
      const angle = shut + (wide - shut) * open + wave * [0.5, 0.8, 1.3][n] * open, from = joints[n], to = joints[n + 1];
      to.set(from.x + Math.cos(angle) * long, from.y + Math.sin(angle) * long, from.z + [-0.06, 0.12, -0.2][n] * long * (1.3 - open));
      bones[n].position.copy(from); bones[n].quaternion.setFromUnitVectors(UP, lead.copy(to).sub(from).normalize());
    });
    joint[0].position.copy(joints[1]); joint[1].position.copy(joints[2]);
    for (const m of claws) { m.position.copy(joints[2]); m.position.z += 0.1; m.rotation.set(0.5, 0, m.userData.turn - 0.5 + open * 0.4); }
    // The free edge hangs from the fingertip to the hip and is drawn in toward the wrist, scalloped between five folds.
    pull.copy(joints[2]).lerp(hip, 0.62); pull.y -= 0.25;
    for (let u = 0; u <= ALONG; u++) {
      const k = u / ALONG; let left = k * total, n = 0; while (n < 2 && left > LIMB[n][0]) left -= LIMB[n++][0];
      lead.copy(joints[n]).lerp(joints[n + 1], Math.min(1, left / LIMB[n][0]));
      const q = 1 - k; trail.set(0, 0, 0).addScaledVector(hip, q * q).addScaledVector(pull, 2 * q * k).addScaledVector(joints[3], k * k);
      trail.lerp(lead, Math.abs(Math.sin(k * Math.PI * 5)) * 0.13);
      for (let v = 0; v <= DOWN; v++) {
        const w = v / DOWN, o = (u * (DOWN + 1) + v) * 3;
        at[o] = lead.x + (trail.x - lead.x) * w; at[o + 1] = lead.y + (trail.y - lead.y) * w; at[o + 2] = lead.z + (trail.z - lead.z) * w - Math.sin(w * Math.PI) * (0.12 + Math.abs(Math.sin(k * Math.PI * 5)) * 0.22);
      }
    }
    g.attributes.position.needsUpdate = true;
  } };
}
const UP = new THREE.Vector3(0, 1, 0);
/** A tube along a line of points, thick at one end. */
function taper(points: [number, number, number][], from: number, to: number, sides = 8, steps = 10): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), g = new THREE.TubeGeometry(curve, steps, 1, sides, false), a = g.attributes.position, p = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < a.count; i++) { const k = Math.floor(i / (sides + 1)) / steps; curve.getPointAt(k, c); p.fromBufferAttribute(a, i).sub(c).multiplyScalar(from + (to - from) * k).add(c); a.setXYZ(i, p.x, p.y, p.z); }
  g.deleteAttribute('uv'); g.computeVertexNormals(); return g;
}

/** A pterodactyl facing the viewer, about 4 tall and 12 across with its wings open. */
export function pterodactyl(body: string, belly: string, web: string): Beast {
  const group = new THREE.Group(), tall = new THREE.Group(), hide = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: body, emissiveIntensity: 0.24 }), bone = flat(new THREE.Color(body).offsetHSL(0, 0.02, -0.06).getStyle()), horn = flat('#e3a765', { emissive: '#8a4a20', emissiveIntensity: 0.25 }), grain = dice(12);
  const part = (g: THREE.BufferGeometry, seed: number, by = 0.05, pale = 0.3) => { const a = new THREE.Color(body), b = new THREE.Color(belly); const m = new THREE.Mesh(paint(crumple(g, by, seed), (at, _up, c) => { c.copy(a).lerp(b, soft((at.z - pale) * 3)).offsetHSL(0, 0, (grain() - 0.5) * 0.06); }), hide); m.castShadow = true; return m; };
  const plain = (g: THREE.BufferGeometry, m: THREE.Material) => { const x = new THREE.Mesh(g, m); x.castShadow = true; return x; };

  // Broad at the shoulders with a deep breast, narrow at the hips.
  const trunk = new THREE.IcosahedronGeometry(1, 2), a = trunk.attributes.position;
  for (let i = 0; i < a.count; i++) { const y = a.getY(i), wide = y > 0 ? 1.08 - y * y * 0.35 : 1.08 + y * 0.52; a.setXYZ(i, a.getX(i) * wide * 0.92, y * 1.4, a.getZ(i) * (wide * 0.78 + Math.max(0, 0.5 - Math.abs(y - 0.25)) * 0.3)); }
  const chest = part(trunk, 3); chest.position.y = 1.55; tall.add(chest);
  for (const s of [1, -1]) { const shoulder = part(new THREE.IcosahedronGeometry(0.42, 1).scale(1.25, 1, 0.95), 11, 0.03); shoulder.position.set(s * 0.68, 2.3, 0); shoulder.rotation.z = s * -0.35; tall.add(shoulder); }
  for (const s of [1, -1]) {
    const leg = part(taper([[s * 0.4, 0.95, 0.1], [s * 0.62, 0.55, 0.38], [s * 0.5, 0.08, 0.2]], 0.3, 0.09, 6, 6), s + 5, 0.02); group.add(leg);
    for (const k of [-1, 0, 1]) { const toe = plain(new THREE.ConeGeometry(0.075, 0.5, 5).rotateX(Math.PI / 2), horn); toe.position.set(s * 0.5 + k * 0.17, 0.06, 0.45); toe.rotation.y = k * 0.5; group.add(toe); }
  }

  // The neck bends like an S out of the shoulders; the head looks to the right, along x.
  const neck = new THREE.Group(), head = new THREE.Group(), jaw = new THREE.Group(); neck.position.set(0.1, 2.5, 0.2);
  neck.add(part(taper([[-0.1, -0.55, -0.1], [-0.22, 0.2, 0.05], [0.0, 0.85, 0.15], [0.5, 1.35, 0.1]], 0.6, 0.27, 9), 8, 0.03, 0.34));
  head.position.set(0.55, 1.4, 0.1); head.add(part(taper([[-0.42, 0.04, 0], [0.05, 0.1, 0], [0.5, 0.05, 0], [0.95, -0.02, 0]], 0.4, 0.23, 8, 6), 6, 0.02, 0.5), part(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.95, 0.9), 7, 0.03, 0.5));
  // A long bill, a little bent down at the tip, and a blade of a crest with a bright edge.
  const bill = plain(taper([[0.7, 0.03, 0], [1.4, 0.04, 0], [2.05, -0.02, 0], [2.5, -0.16, 0]], 0.25, 0.02, 7), horn); bill.scale.z = 0.8;
  const blade = (pts: number[][], m: THREE.Material, thick: number) => { const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))); return plain(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.04, bevelSegments: 1, steps: 1 }).translate(0, 0, -thick / 2), m); };
  head.add(bill, blade([[0.32, 0.28], [-0.05, 0.56], [-0.8, 0.78], [-1.7, 0.72], [-1.05, 0.38], [-0.38, 0.0]], bone, 0.12), blade([[-0.05, 0.56], [-0.8, 0.78], [-1.7, 0.72], [-0.9, 0.62], [-0.2, 0.4]], flat(web, { emissive: web, emissiveIntensity: 0.45 }), 0.17));
  const low = plain(taper([[0.1, 0, 0], [0.8, -0.03, 0], [1.5, -0.02, 0], [1.95, -0.06, 0]], 0.19, 0.02, 7), horn); low.scale.z = 0.8; jaw.add(low, part(new THREE.IcosahedronGeometry(0.24, 1).scale(1.5, 0.6, 1), 9, 0.02)); jaw.position.set(0.2, -0.22, 0); head.add(jaw);
  const glow = new THREE.MeshBasicMaterial({ color: '#ffd766', fog: false }), dark = new THREE.MeshBasicMaterial({ color: '#1b1026', fog: false });
  const lids = [1, -1].map((side) => {
    const e = new THREE.Group(), slit = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6).scale(0.55, 1.35, 0.6), dark); slit.position.set(0.02, 0, side * 0.1); e.add(new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8), glow), slit); e.position.set(0.26, 0.16, side * 0.33); head.add(e);
    const brow = plain(new THREE.SphereGeometry(0.17, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1.25, 0.8, 1), bone); brow.position.set(0.26, 0.17, side * 0.32); brow.rotation.z = -0.32; head.add(brow); return e;
  });
  neck.add(head); tall.add(neck);

  const wings = [1, -1].map((s) => { const w = wing(web, bone), side = new THREE.Group(); w.group.position.set(0.85, 2.35, -0.12); side.scale.x = s; side.add(w.group); tall.add(side); return w; });
  group.add(tall);
  return { group, pose({ open, rise, look, gape, eyes }) {
    const flap = clamp(open, 0, 1.1); for (const w of wings) w.fold(flap, (open - flap) + Math.max(0, open - 0.95) * 1.2);
    tall.position.y = -1.1 + rise * 1.1; tall.rotation.x = (1 - rise) * 0.5; neck.rotation.z = 0.18 - look * 0.75; head.rotation.z = -0.1 - look * 0.45; jaw.rotation.z = -gape * 0.5;
    for (const e of lids) e.scale.set(1, Math.max(0.05, eyes), 1);
  } };
}

/** One of the family, however it is drawn. */
export interface Kin { object: THREE.Object3D; pose(run: boolean, dt: number): void }
/** Who comes with which call, how big, where to, and how high the small ones jump. The fox itself is 0.92. */
export const FAMILY = [
  { who: 'brother', call: 1, size: 0.6, x: 7.9, z: 3, hop: 0.5, tint: '#ffffff' }, { who: 'sister', call: 2, size: 0.74, x: 4.9, z: 2.9, hop: 0.28, tint: '#fff0e0' },
  { who: 'father', call: 2, size: 1.08, x: 4, z: 1.1, hop: 0, tint: '#f0d8d0' }, { who: 'mother', call: 3, size: 0.98, x: 6.7, z: 1.4, hop: 0, tint: '#ffe9dc' },
] as const;

export interface FinaleView { /** 0 in the dark, 1 in the morning. */ dawn: number; shake: number; update(f: Finale | null, foxX: number, t: number, dt: number, kin: Kin[]): void }
export function buildFinale(scene: THREE.Scene, nest: { x: number; top: number }, glow: THREE.Texture, calm: boolean): FinaleView {
  const beast = pterodactyl('#6d5a92', '#c9afd6', '#b0567f'), young = pterodactyl('#7a55b0', '#b58ad0', '#d0508c');
  beast.group.scale.setScalar(1.5); beast.group.position.set(nest.x - 2, 0.2, -4.2); beast.group.rotation.y = 0.12; scene.add(beast.group);
  young.group.scale.setScalar(0.36); young.group.position.set(nest.x, nest.top + 0.3, -0.7); scene.add(young.group);
  const shell = flat('#f1e6cf', { side: THREE.DoubleSide }), half = (from: number, long: number) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.36, 9, 7, 0, Math.PI * 2, from, long).scale(1, 1.3, 1), shell); m.castShadow = true; return m; };
  const egg = new THREE.Group(), top = half(0, 1.35), low = half(1.35, Math.PI - 1.35); egg.add(top, low); egg.position.set(nest.x, nest.top + 0.5, -0.75); scene.add(egg);
  const beam = (color: string, x: number, z: number, wide: number, tilt: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, 16), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); m.position.set(x, 5, z); m.rotation.z = tilt; scene.add(m); return m; };
  const beams = [-3.4, -1.3, 0.8, 2.6, 4.6].map((dx, i) => beam('#ffd9a0', nest.x + dx, -3 + (i % 3) * 1.1, 1 + (i % 2) * 0.9, -0.3));
  const warm = new THREE.PointLight('#ffc27a', 0, 26, 1.1); warm.position.set(nest.x + 1, 6.5, 3.5); scene.add(warm);
  const halo = (color: string, size: number, y: number, z: number) => { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); h.scale.setScalar(size); h.position.set(nest.x - 1, y, z); scene.add(h); return h.material as THREE.SpriteMaterial; };
  // Cold light behind it when it rises, and the morning through the roof after.
  const cold = halo('#5f8dff', 19, 4.6, -8.5), morning = halo('#ffcf8a', 26, 7.6, -7.5), front = new THREE.PointLight('#9db4ff', 0, 16, 1.2); front.position.set(nest.x + 1.5, 3.2, 1.5); scene.add(front);
  const eyeshine = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: '#ffcf5a', transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); eyeshine.scale.setScalar(1.7); scene.add(eyeshine);
  const now = { open: 0, rise: 0, look: 0.5, gape: 0, eyes: 0 }, came = FAMILY.map(() => 0), at = new THREE.Vector3();

  const view: FinaleView = { dawn: 0, shake: 0, update(f, foxX, t, dt, kin) {
    const calls = f?.calls ?? 0, done = calls >= NEEDED ? f!.since : -1, folding = done > FOLDS, hatched = done > HATCHES;
    // Before it wakes, two eyes: they open as the fox comes near, and blink.
    const near = foxX < 16, blink = Math.sin(t * 0.9) > 0.97 ? 0 : 1, scream = !!f && calls === 0 && f.t > 2.2 && f.t < 3.9, still = !!f && calls > 0 && !folding;
    now.eyes = ease(now.eyes, f ? 1 : near ? 0.35 * blink : 0, dt, 9);
    now.rise = ease(now.rise, f ? 1 : 0, dt, 1.5); now.open = ease(now.open, folding ? 0.04 : f && f.t > 1.1 ? (still ? 0.72 : 1) : 0, dt, folding ? 1.1 : 2.3);
    now.look = ease(now.look, folding ? 1 : f ? 0.3 : 0.5, dt, 1.6); now.gape = ease(now.gape, scream ? 1 : 0, dt, 12);
    view.shake = scream && !calm ? Math.sin(t * 61) * 0.07 : 0; view.dawn = ease(view.dawn, folding ? 1 : calls * 0.08, dt, 0.55);
    beast.pose({ ...now, open: now.open + (calm || folding || !f ? 0 : Math.sin(t * 2.6) * 0.05) }); beast.group.position.y = 0.2 + (calm ? 0 : Math.sin(t * 1.3) * 0.05);
    beast.group.updateWorldMatrix(true, true); at.set(0.95, 4.1, 0.9); beast.group.localToWorld(at); eyeshine.position.set(at.x, at.y - (1 - now.rise) * 1.4, at.z); (eyeshine.material as THREE.SpriteMaterial).opacity = now.eyes * (1 - now.rise) * 0.8;

    const rocking = folding && !hatched && !calm; egg.rotation.z = rocking ? Math.sin(t * 17) * 0.16 * soft(Math.sin(t * 2.4) + 0.4) : 0;
    const out = hatched ? soft((done - HATCHES) / 0.9) : 0; top.position.set(out * 0.55, Math.sin(out * Math.PI) * 0.6 - out * 0.42, out * 0.25); top.rotation.z = -out * 2.1;
    young.group.visible = out > 0.05; young.pose({ open: hatched && !calm ? 0.35 + Math.sin(t * 9) * 0.3 : 0.3, rise: out, look: 0, gape: hatched && Math.sin(t * 4) > 0.3 ? 1 : 0, eyes: 1 });
    for (const [i, b] of beams.entries()) (b.material as THREE.MeshBasicMaterial).opacity = view.dawn * (0.15 + (calm ? 0 : Math.sin(t * 0.5 + i) * 0.03)); warm.intensity = view.dawn * 34; morning.opacity = view.dawn * 0.5; cold.opacity = now.rise * (1 - view.dawn) * 0.55; front.intensity = now.rise * (1 - view.dawn) * 26;

    FAMILY.forEach((who, i) => {
      const k = kin[i]; if (!k) return;
      came[i] = clamp(came[i] + (calls >= who.call ? dt / 1.5 : -came[i]), 0, 1); // each from behind the creature, out of the dark on the left
      const wait = who.who === 'sister' ? 0 : who.who === 'father' ? 0.12 : 0, p = clamp((came[i] - wait) / (1 - wait), 0, 1), run = p > 0 && p < 1;
      k.object.visible = p > 0; const joy = p >= 1 && who.hop && !calm ? Math.abs(Math.sin(t * 5.2 + i * 1.3)) * who.hop * (Math.sin(t * 0.8 + i * 2) > -0.2 ? 1 : 0) : 0;
      k.object.position.set(-4 + (who.x + 4) * p, joy, who.z); k.object.rotation.y = 0; k.object.scale.setScalar(who.size); k.pose(run, dt);
    });
  } };
  return view;
}

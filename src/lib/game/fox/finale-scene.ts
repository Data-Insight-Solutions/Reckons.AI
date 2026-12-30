/** What the end of the fox game looks like: the pterodactyl on its nest, the family coming out of the dark, and the morning. The rules are in finale.ts. */
import * as THREE from 'three';
import { FOLDS, HATCHES, NEEDED, WAKES, type Finale } from './finale';
import { crumple, dice, ease, flat, paint } from './kit';

const clamp = THREE.MathUtils.clamp, soft = (v: number) => { const k = clamp(v, 0, 1); return k * k * (3 - 2 * k); };

export interface Beast { group: THREE.Group; /** `open` spreads the wings, `rise` lifts it up, `look` turns the head down to the nest, `gape` opens the beak, all 0..1. */ pose(p: { open: number; rise: number; look: number; gape: number; eyes: number }): void }
/** A pterodactyl facing the viewer, about 4 tall and 12 across with its wings open. */
export function pterodactyl(body: string, belly: string, web: string): Beast {
  const group = new THREE.Group(), tall = new THREE.Group(), hide = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: body, emissiveIntensity: 0.28 }), skin = flat(web, { side: THREE.DoubleSide, emissive: web, emissiveIntensity: 0.3 }), bone = flat(body), grain = dice(12);
  const part = (g: THREE.BufferGeometry, seed: number, by = 0.08) => { const a = new THREE.Color(body), b = new THREE.Color(belly); const m = new THREE.Mesh(paint(crumple(g, by, seed), (at, _up, c) => { c.copy(at.z > 0.35 ? b : a).offsetHSL(0, 0, (grain() - 0.5) * 0.06); }), hide); m.castShadow = true; return m; };
  const chest = part(new THREE.IcosahedronGeometry(1, 1).scale(0.95, 1.35, 0.8), 3); chest.position.y = 1.5; tall.add(chest);
  for (const s of [1, -1]) { const leg = part(new THREE.CylinderGeometry(0.2, 0.12, 0.9, 5), s + 5); leg.position.set(s * 0.45, 0.35, 0.15); group.add(leg); for (const k of [-1, 0, 1]) { const toe = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.4, 4).rotateX(Math.PI / 2), bone); toe.position.set(s * 0.45 + k * 0.16, 0.05, 0.4); toe.rotation.y = k * 0.5; group.add(toe); } }

  // Neck and head turn as one; the head looks to the right, along x.
  const neck = new THREE.Group(), head = new THREE.Group(), jaw = new THREE.Group(); neck.position.set(0.1, 2.5, 0.25);
  const stem = part(new THREE.CylinderGeometry(0.24, 0.45, 1.5, 7, 2).translate(0, 0.65, 0), 8); stem.rotation.z = -0.35; neck.add(stem);
  head.position.set(0.55, 1.4, 0.1); head.add(part(new THREE.IcosahedronGeometry(0.46, 1).scale(1.15, 0.85, 0.8), 6, 0.04));
  const beak = part(new THREE.ConeGeometry(0.27, 1.9, 5).rotateZ(-Math.PI / 2).translate(1.2, 0.06, 0), 2, 0.02), crest = part(new THREE.ConeGeometry(0.24, 1.7, 4).rotateZ(Math.PI / 2 - 0.5).translate(-0.95, 0.55, 0), 4, 0.03);
  jaw.add(part(new THREE.ConeGeometry(0.16, 1.5, 5).rotateZ(-Math.PI / 2).translate(0.85, 0, 0), 9, 0.02)); jaw.position.set(0.2, -0.2, 0); head.add(beak, crest, jaw);
  const glow = new THREE.MeshBasicMaterial({ color: '#ffd766', fog: false }), dark = new THREE.MeshBasicMaterial({ color: '#1b1026', fog: false }), lids = [0.33, -0.33].map((z) => { const e = new THREE.Group(), pupil = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), dark); pupil.position.set(0.02, 0, Math.sign(z) * 0.09); e.add(new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 6), glow), pupil); e.position.set(0.2, 0.14, z); head.add(e); return e; });
  neck.add(head); tall.add(neck);

  const tri = (...p: number[][]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, skin); m.castShadow = true; return m; };
  const arm = (x: number, y: number, thick: number) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(thick * 0.6, thick, Math.hypot(x, y), 5).translate(0, Math.hypot(x, y) / 2, 0), bone); m.rotation.z = -Math.atan2(x, y); m.castShadow = true; return m; };
  const wings = [1, -1].map((s) => {
    const inner = new THREE.Group(), outer = new THREE.Group();
    inner.add(tri([0, 0.1, 0], [2.3, 1.1, 0.1], [1.7, -1.5, -0.1], [0, 0.1, 0], [1.7, -1.5, -0.1], [0, -1.6, 0]), arm(2.3, 1.1, 0.16)); inner.position.set(0.55, 2.25, -0.1);
    outer.add(tri([0, 0, 0], [3.6, -0.5, 0.1], [1.5, -1.5, 0], [0, 0, 0], [1.5, -1.5, 0], [-0.6, -2.6, -0.2]), arm(3.6, -0.5, 0.1)); outer.position.set(2.3, 1.1, 0.1); inner.add(outer);
    const side = new THREE.Group(); side.scale.x = s; side.add(inner); tall.add(side); return { inner, outer };
  });
  group.add(tall);
  return { group, pose({ open, rise, look, gape, eyes }) {
    for (const w of wings) { w.inner.rotation.z = -1.25 + open * 1.35; w.outer.rotation.z = -1.9 + open * 1.95; w.inner.rotation.y = (1 - open) * 0.5; }
    tall.position.y = -1.1 + rise * 1.1; tall.rotation.x = (1 - rise) * 0.5; neck.rotation.z = 0.25 - look * 0.75; head.rotation.z = -0.1 - look * 0.45; jaw.rotation.z = -gape * 0.5;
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

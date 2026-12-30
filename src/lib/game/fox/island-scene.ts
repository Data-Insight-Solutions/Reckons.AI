/**
 * What the fox island looks like. The rules live in island.ts; this only draws them. The look follows the
 * fox Reckoning's reference: land in flat facets, a crowd of round and pointed trees, strong daylight
 * color, and water that turns pale at the shore. Everything is made here, no picture or model is loaded.
 */
import * as THREE from 'three';
import {
  BOUNDS, BRIDGE, CREEK, DOOR, EAST_ARM, LONE_TREE, PAGES, PLACES, POOL, STONES, STONE_ORDER, SUN, TALL_STONE,
  doorOpen, footing, heightAt, lampsLit, roundsMade, sparkles, type IslandState, type Mark, type PageId, type Spot,
} from './island';
import { LEDGES, PITS, PLATES, STONE_GATE } from './walk';
import { caveGate, creek, denMound, hollowLog, landColor, ledge, markStone, plant, seaSurface, stoneGate, tallStone, whiteTree, worked, type Grown } from './landmarks';
import { buildFoxModel } from './fox-model';
import { breeze, crumple, dice, disposeAll, ease, fern, flat, flower, flyer, grove, leafy, mushroom, paint, pineTree, rock, roundTree, scatter, sparkle, tuft, twinkle, type Planted } from './kit';

/** Climb of the line of sight for each step away: the rules' hidden page is tested against it. */
export const VIEW_PITCH = 0.8;
const VIEW_ACROSS = 16.5;

/** The land as loose triangles, one color each: the facets are the point. Shade under trees is painted in. */
function land(grown: Grown): THREE.Mesh {
  const step = 0.46, nx = Math.ceil((BOUNDS.x * 2) / step), nz = Math.ceil((BOUNDS.z * 2) / step), rnd = dice(11);
  const at: THREE.Vector3[][] = [];
  for (let j = 0; j <= nz; j++) {
    at.push([]);
    for (let i = 0; i <= nx; i++) {
      const x = -BOUNDS.x + i * step + (rnd() - 0.5) * step * 0.6, z = -BOUNDS.z + j * step + (rnd() - 0.5) * step * 0.6;
      at[j].push(new THREE.Vector3(x, heightAt(x, z), z));
    }
  }
  const trees = [...grown.round, ...grown.pine], shade = new Map<string, Planted[]>();
  for (const t of trees) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = `${Math.floor(t.x / 2) + i},${Math.floor(t.z / 2) + j}`; shade.set(k, [...(shade.get(k) ?? []), t]); }
  const pos: number[] = [], col: number[] = [], c = new THREE.Color(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const face = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    const y = (a.y + b.y + d.y) / 3, x = (a.x + b.x + d.x) / 3, z = (a.z + b.z + d.z) / 3;
    if (y < -1.95) return;
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(d, a)).normalize();
    landColor(c, x, y, z, n.y);
    let dim = 1;
    for (const t of shade.get(`${Math.floor(x / 2)},${Math.floor(z / 2)}`) ?? []) dim = Math.min(dim, 0.68 + 0.32 * Math.min(1, Math.hypot(t.x - x, t.z - z) / (0.85 * t.size)));
    c.multiplyScalar(dim).offsetHSL((rnd() - 0.5) * 0.012, 0, (rnd() - 0.5) * 0.035);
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

export interface IslandView {
  render(s: IslandState, dt: number): void;
  resize(width: number, height: number): void;
  /** Where the fox is on the screen, 0..1, for steering with a finger. */
  foxOnScreen(): { x: number; y: number };
  /** 1 is the view for playing; more shows more of the island. */
  zoom(times: number): void;
  /** Look at the fox at once, instead of gliding there. */
  arrive(): void;
  dispose(): void;
}
/** Seconds between two crossings of the thing that flies. */
const CROSSING = 46;

export function buildIslandView(renderer: THREE.WebGLRenderer, calm = false): IslandView {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1c678e');
  scene.add(new THREE.HemisphereLight('#cfe8ff', '#8fa05e', 1.32));
  const sun = new THREE.DirectionalLight('#ffecc2', 3.35);
  sun.position.set(SUN.x, SUN.y, SUN.z).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, near: 5, far: 90 });
  sun.shadow.normalBias = 0.04; sun.shadow.radius = 2.2;
  // A little cool light from the other side, so shadows are blue and not grey.
  const sky = new THREE.DirectionalLight('#8fc4ff', 0.45);
  sky.position.set(20, 18, -12);
  const grown = plant(), water = seaSurface();
  scene.add(sun, sky, land(grown), water.mesh);

  const tree = leafy(0.012), low = leafy(0.22), still = leafy(0);
  scene.add(
    ...grove([3, 14, 25, 36].map(roundTree), tree, grown.round), ...grove([5, 16, 27].map(pineTree), tree, grown.pine),
    ...grove([4, 9, 21].map((n) => rock(n)), still, grown.rock), scatter(rock(31, '#d8cdb8', '#d8cdb8'), still, grown.pebble, false),
    ...grove([1, 2, 3].map((n) => tuft(n)), low, grown.tuft).map((m) => { m.castShadow = false; return m; }),
    ...grove([6, 7].map(fern), leafy(0.1), grown.fern), scatter(flower(), leafy(0.3), grown.flower, false), scatter(mushroom(), still, grown.mushroom),
  );

  const put = (o: THREE.Object3D, p: Spot, lift = 0) => { o.position.set(p.x, heightAt(p.x, p.z) + lift, p.z); o.traverse((m) => { m.castShadow = m.receiveShadow = true; }); scene.add(o); return o; };
  put(tallStone(), TALL_STONE);

  // The creek and its second arm, and the still water in the thicket.
  for (const line of [CREEK, EAST_ARM]) scene.add(creek(line));
  { const m = new THREE.Mesh(new THREE.CircleGeometry(POOL.r, 11).rotateX(-Math.PI / 2), flat('#4fb4c8', { transparent: true, opacity: 0.92, emissive: '#1c5a68' })); m.position.set(POOL.x, heightAt(POOL.x + 0.5, POOL.z) + 0.02, POOL.z); m.receiveShadow = true; scene.add(m); }
  // What the side view stands on: holes to go round, ledges, the three small stones and the stone gate.
  for (const p of PITS) { const m = new THREE.Mesh(crumple(new THREE.CircleGeometry(0.42, 9).rotateX(-Math.PI / 2), 0.05, p.x), new THREE.MeshBasicMaterial({ color: '#2a2030' })); m.position.set(p.x, heightAt(p.x, p.z) + 0.05, p.z); scene.add(m); }
  for (const l of LEDGES) put(ledge(l.wide, l.high), l, -0.05);
  for (const p of PLATES) { const m = worked(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 9), p.x); put(m, p, 0.05); }
  put(stoneGate(), STONE_GATE);

  // The white tree and the three rings of flowers that count its rounds.
  put(whiteTree(), LONE_TREE);
  const ringShape = flower(), rings = [1.25, 1.8, 2.35].map((r, k) => {
    const list = Array.from({ length: 11 + k * 5 }, (_, i) => { const a = (i / (11 + k * 5)) * Math.PI * 2 + k, x = LONE_TREE.x + Math.cos(a) * r, z = LONE_TREE.z + Math.sin(a) * r; return { x, z, y: heightAt(x, z), size: 1.7, turn: a, tint: ['#ff8fb8', '#ffd84d', '#ff7f6b'][k] }; });
    const m = scatter(ringShape, still, list, false); scene.add(m); return m;
  });

  const steps = Array.from({ length: 6 }, (_, i) => {
    const m = worked(new THREE.CylinderGeometry(0.52, 0.6, 1.5, 8, 2), i * 7, '#b9b0a2');
    m.position.set(BRIDGE.x + (i % 2 ? 0.16 : -0.16), -3, BRIDGE.from - 0.5 - (i * (BRIDGE.from - BRIDGE.to - 1)) / 5); m.castShadow = m.receiveShadow = true; scene.add(m); return m;
  });

  const stoneTop = new Map<Mark, THREE.MeshLambertMaterial>(), stoneBody = new Map<Mark, THREE.Group>();
  for (const mark of STONE_ORDER) {
    const { group: g, top } = markStone(mark); put(g, STONES[mark], 0.1); stoneTop.set(mark, top); stoneBody.set(mark, g);
  }

  // The way in at the foot of the mountain: two posts, a lintel, a slab, and a lamp for each secret.
  const { group: gate, slab } = caveGate();
  put(gate, { x: DOOR.x, z: DOOR.z - 0.75 }, -0.1);
  const lamps = [-0.95, 0, 0.95].map((x) => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: '#4b4650' })), halo = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20), new THREE.MeshBasicMaterial({ color: '#ffcf5a', transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.position.set(x, 3.06, 0.15); halo.position.z = 0.25; halo.rotation.x = -0.67; m.add(halo); gate.add(m); return { m, halo };
  });

  // Each place of the side view: a way in, and a low stone with a paw on it.
  put(denMound(), { x: PLACES.den.x - 0.1, z: PLACES.den.z - 1.5 });
  put(hollowLog(), { x: PLACES.hollow.x - 0.7, z: PLACES.hollow.z - 0.9 }, 0.35);
  const paws = (Object.keys(PLACES) as (keyof typeof PLACES)[]).filter((id) => id !== 'cave').map((id) => {
    const g = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: '#5d544a' });
    g.add(worked(new THREE.CylinderGeometry(0.3, 0.36, 0.62, 7).translate(0, 0.25, 0), id.length + 40, '#bdb4a6'));
    for (const [x, z, r] of [[0, 0.05, 0.1], [-0.12, -0.08, 0.045], [0, -0.13, 0.05], [0.12, -0.08, 0.045]]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.03, 9), glow); m.position.set(x, 0.6, z); g.add(m); }
    g.rotation.x = 0.28; put(g, { x: PLACES[id].x + 0.75, z: PLACES[id].z + 0.1 }); return { at: PLACES[id], glow };
  });

  const sheets = new Map<PageId, THREE.Mesh>();
  for (const id of ['shadow', 'stones', 'round'] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 0.6), new THREE.MeshLambertMaterial({ color: '#fff4d2', emissive: '#5a4a24' }));
    m.rotation.set(0.12, 0.5, 0.06); put(m, PAGES[id], 0.06); sheets.set(id, m);
  }
  const stars = new Map<string, THREE.Group>();
  const holeShape = new THREE.CylinderGeometry(0.34, 0.24, 0.06, 9), holeMaterial = new THREE.MeshBasicMaterial({ color: '#4a3220' }), heapMaterial = flat('#9a7548'), holes: THREE.Group[] = [];

  // What the nose, the paws and the voice look like.
  const wisps = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), new THREE.MeshBasicMaterial({ color: '#fff0b8', transparent: true, depthWrite: false, opacity: 0 })); m.renderOrder = 4; scene.add(m); return m; });
  const crumbs = Array.from({ length: 14 }, (_, i) => { const m = new THREE.Mesh(new THREE.TetrahedronGeometry(0.07 + (i % 3) * 0.02, 0), heapMaterial); m.visible = false; scene.add(m); return m; });
  const rounds = Array.from({ length: 6 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide })); scene.add(m); return m; });

  // Clouds are only their shadows: they cast one and are not drawn. So is the thing that flies.
  const unseen = () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const clouds = calm ? [] : [[-10, -4, 3.1], [6, 4, 2.6], [15, -9, 3.4]].map(([x, z, r]) => {
    const m = new THREE.Mesh(crumple(new THREE.IcosahedronGeometry(r, 1).scale(1.5, 0.35, 0.9), 0.5, x), unseen());
    m.position.set(x, 15, z); m.castShadow = true; scene.add(m); return m;
  });
  const beast = flyer(unseen()); beast.group.scale.setScalar(4.2); beast.group.visible = false; scene.add(beast.group);
  const gullMaterial = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), gulls = calm ? [] : [0, 1, 2, 3].map((i) => { const g = flyer(gullMaterial); g.group.scale.setScalar(0.42); scene.add(g.group); return { ...g, i }; });

  const hero = buildFoxModel(), SIZE = 0.52;
  hero.group.scale.setScalar(SIZE); scene.add(hero.group);
  // Drawn last, and marked where it is seen: the soft shape below is only for where it is not.
  hero.group.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.renderOrder = 4; Object.assign((m as THREE.Mesh).material as THREE.Material, { stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp }); } });
  // Behind something, the fox shows as a soft shape, so it is never lost.
  const ghost = hero.group.clone(true), ghostMaterial = new THREE.MeshBasicMaterial({ color: '#ffd9a8', transparent: true, opacity: 0.36, depthFunc: THREE.GreaterDepth, depthWrite: false, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp });
  ghost.traverse((m) => { if ((m as THREE.Mesh).isMesh) { (m as THREE.Mesh).material = ghostMaterial; m.castShadow = false; m.renderOrder = 5; } });
  scene.add(ghost);
  const from: THREE.Object3D[] = [], to: THREE.Object3D[] = [];
  hero.group.traverse((o) => from.push(o)); ghost.traverse((o) => to.push(o));

  const camera = new THREE.OrthographicCamera(-9, 9, 5, -5, 0.1, 140), look = new THREE.Vector3();
  camera.position.set(0, VIEW_PITCH * 45, 45); camera.lookAt(0, 0, 0);
  const facing = camera.quaternion.clone();
  let aspect = 16 / 9, wide = 1, t = 0, rise = 0, turn = 0, open = 0, first = true, called = 99, echoes = 0;
  const frame = () => {
    // A tall phone sees less across, never less than what is needed to steer.
    const across = (aspect > 1 ? VIEW_ACROSS : 11.5) * wide;
    camera.left = -across / 2; camera.right = across / 2; camera.top = across / aspect / 2; camera.bottom = -across / aspect / 2; camera.updateProjectionMatrix();
  };

  return {
    resize(w, h) { aspect = w / Math.max(1, h); frame(); },
    zoom(times) { wide = times; frame(); },
    arrive() { first = true; },
    foxOnScreen() { const v = hero.group.position.clone().project(camera); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; },
    render(s, dt) {
      t += dt;
      if (!calm) { water.time.value = t; breeze.value = t; }
      const y = footing(s.at, s.bridge && rise > 0.85);
      hero.group.position.set(s.at.x, first ? y : ease(hero.group.position.y, y, dt, 14), s.at.z);
      turn += Math.atan2(Math.sin(-s.heading - turn), Math.cos(-s.heading - turn)) * (first ? 1 : 1 - Math.exp(-dt * 11));
      hero.group.rotation.y = turn;
      hero.pose(s.moving, s.sitting > 0, dt, s.act?.kind ?? null);
      for (let i = 0; i < from.length; i++) { to[i].position.copy(from[i].position); to[i].quaternion.copy(from[i].quaternion); }

      rise = ease(rise, s.bridge ? 1 : 0, dt, first ? 99 : 1.6);
      steps.forEach((m, i) => { m.position.y = -3 + 2.55 * Math.min(1, Math.max(0, rise * 1.9 - i * 0.16)); });
      STONE_ORDER.forEach((mark, i) => {
        const warm = s.stonesDone || i < s.stones, body = stoneBody.get(mark)!, p = STONES[mark];
        stoneTop.get(mark)!.color.lerp(TINT.set(warm ? '#ffc35c' : '#c9c1b4'), 1 - Math.exp(-dt * 8));
        body.position.y = ease(body.position.y, heightAt(p.x, p.z) + (warm ? 0.02 : 0.1), dt, 9);
      });
      const made = roundsMade(s);
      rings.forEach((g, i) => { g.userData.k = ease(g.userData.k ?? 0, i < made ? 1 : 0, dt, 4); g.visible = g.userData.k > 0.02; g.position.y = (g.userData.k - 1) * 0.5; });
      lampsLit(s).forEach((lit, i) => { (lamps[i].m.material as THREE.MeshBasicMaterial).color.set(lit ? '#ffdf7a' : '#4b4650'); lamps[i].halo.visible = lit; });
      open = ease(open, doorOpen(s) ? 1 : 0, dt, 1.3); slab.position.y = -open * 2.1;
      for (const p of paws) p.glow.color.lerp(TINT.set(Math.hypot(p.at.x - s.at.x, p.at.z - s.at.z) < 1.6 ? '#ffb030' : '#5d544a'), 1 - Math.exp(-dt * 7));
      for (const [id, m] of sheets) m.visible = !s.pages.includes(id);

      // Large sparkles for what matters, small ones for passing details, seen from a few steps off.
      const now = new Set<string>();
      for (const star of sparkles(s)) {
        const key = `${star.at.x},${star.at.z}`; now.add(key);
        let g = stars.get(key);
        if (!g || g.userData.kind !== star.size) { if (g) scene.remove(g); g = sparkle(star.size); g.userData.kind = star.size; g.quaternion.copy(facing); scene.add(g); stars.set(key, g); }
        g.position.set(star.at.x, heightAt(star.at.x, star.at.z) + (star.size === 1 ? 0.35 : 0.75) + (calm ? 0 : Math.sin(t * 2 + star.at.x) * 0.06), star.at.z);
        twinkle(g, calm ? 0 : t, star.at.x);
        g.visible = star.size > 1 || Math.hypot(star.at.x - s.at.x, star.at.z - s.at.z) < 6.5;
      }
      for (const [key, g] of stars) if (!now.has(key)) { scene.remove(g); stars.delete(key); }
      while (holes.length > s.holes.length) scene.remove(holes.pop()!);
      s.holes.forEach((h, i) => {
        if (!holes[i]) { const g = new THREE.Group(), heap = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.2, 7), heapMaterial); heap.position.set(-0.42, 0.05, -0.12); heap.castShadow = true; g.add(new THREE.Mesh(holeShape, holeMaterial), heap); scene.add(g); holes[i] = g; }
        holes[i].position.set(h.x, heightAt(h.x, h.z) + 0.02, h.z);
      });

      const away = s.scent ? Math.hypot(s.scent.to.x - s.at.x, s.scent.to.z - s.at.z) : 0;
      wisps.forEach((m, i) => {
        const mat = m.material as THREE.MeshBasicMaterial, k = (i / wisps.length + t * 0.22) % 1;
        if (!s.scent || away < 0.4) { mat.opacity = ease(mat.opacity, 0, dt, 5); return; }
        // It leads a few steps and thins out; the rest is for the nose.
        const go = Math.min(away, 5.5) * k, side = Math.sin(k * 7 + t * 1.4 + i) * 0.32 * Math.sin(k * Math.PI), dx = (s.scent.to.x - s.at.x) / away, dz = (s.scent.to.z - s.at.z) / away, x = s.at.x + dx * go - dz * side, z = s.at.z + dz * go + dx * side;
        m.position.set(x, Math.max(0, heightAt(x, z)) + 0.55 + Math.sin(k * 9 + i) * 0.12, z); m.quaternion.copy(facing); m.scale.setScalar(0.6 + k * 1.1);
        mat.opacity = Math.sin(k * Math.PI) * 0.62 * Math.min(1, s.scent.left);
      });
      const digging = s.act?.kind === 'dig', last = s.holes[s.holes.length - 1];
      crumbs.forEach((m, i) => {
        m.visible = digging && !!last; if (!m.visible) return;
        const k = (t * 2.4 + i / crumbs.length) % 1, a = turn + Math.PI + (i % 5 - 2) * 0.24; // thrown out behind
        m.position.set(last.x + Math.cos(a) * k * 1.3, heightAt(last.x, last.z) + 0.1 + Math.sin(k * Math.PI) * 0.75, last.z - Math.sin(a) * k * 1.3); m.rotation.set(t * 9 + i, t * 7, 0);
      });
      if (s.sinceCall < called) echoes = s.calls || 0;
      called = s.sinceCall;
      rounds.forEach((m, i) => {
        // Three from the fox, and three back from behind the mountain when it is answered.
        const answer = i > 2, k = (s.sinceCall - (answer ? 1 : 0) - (i % 3) * 0.16) / 1.1, mat = m.material as THREE.MeshBasicMaterial;
        m.visible = k > 0 && k < 1 && (!answer || echoes > 0); if (!m.visible) return;
        m.position.set(answer ? -1 : s.at.x, answer ? 6 : y + 0.7, answer ? -13 : s.at.z); m.scale.setScalar(0.4 + k * (answer ? 9 : 3.2)); mat.color.set(answer ? '#ffe08a' : '#ffffff'); mat.opacity = (1 - k) * 0.7;
      });

      for (const c of clouds) { c.position.x += dt * 0.5; if (c.position.x > 27) c.position.x = -27; }
      for (const g of gulls) { const a = t * 0.24 + g.i * 1.7, r = 6 + g.i * 1.6, x = Math.cos(a) * r + 3, z = Math.sin(a) * r * 0.7 + 1.5; g.group.position.set(x, 6.4 + g.i * 0.5 + Math.sin(t * 0.7 + g.i) * 0.4, z); g.group.rotation.y = -a - Math.PI / 2; g.flap(t * 1.7 + g.i); }
      const pass = calm ? 1 : ((t + CROSSING - 14) % CROSSING) / 6; // six seconds to cross
      beast.group.visible = pass < 1;
      if (beast.group.visible) { beast.group.position.set(-26 + pass * 52, 12, 13 - pass * 22); beast.group.rotation.y = 0.4; beast.flap(t * 0.8); }

      const aim = wide > 1.4 ? { x: 0, z: -1.5 } : s.at;
      look.set(first ? aim.x : ease(look.x, aim.x, dt, 3.2), 0.7, first ? aim.z : ease(look.z, aim.z, dt, 3.2));
      camera.position.set(look.x, look.y + VIEW_PITCH * 45, look.z + 45);
      first = false;
      renderer.render(scene, camera);
    },
    dispose() { disposeAll(scene); hero.dispose(); sun.shadow.map?.dispose(); },
  };
}
const TINT = new THREE.Color();

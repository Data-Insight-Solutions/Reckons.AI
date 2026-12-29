/**
 * Modelling kit for title → TSL object (F305.1). Runs in the browser, under plain three.js.
 *
 * WHY A KIT. A local code model writes correct TSL far more reliably than it composes 3D rotations.
 * So parts are placed by ENDPOINTS ("a limb from here to here"), never by Euler angles plus offsets,
 * and every vertex is baked into one shared object space. That makes `positionLocal` mean the same
 * thing in every part's shader, and makes "does this part touch that one" a check a script can do.
 */
import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const v = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const isNode = (x) => !!x && typeof x === 'object' && x.isNode === true;

function need(cond, msg) {
  if (!cond) throw new Error(`kit: ${msg}`);
}
const show = (x) => (isNode(x) ? 'a TSL node (use Math for shapes, TSL only inside kit.mat)' : x && x.isMaterial ? 'a material (check the argument order)' : JSON.stringify(x));
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * STYLES are the kit's job, not the model's: they change mesh detail, material, outline and light, so
 * one generated object can be shown in any of them without asking the model again. `detail` scales
 * how many segments a curve gets. A style cannot add parts, so 'realistic' means realistic surfaces
 * and light on the same shapes; STYLE_HINTS in prompt.js asks for more or fewer parts when a new object is written.
 */
export const STYLES = {
  standard: { label: 'Standard', detail: 1 },
  realistic: { label: 'Realistic', detail: 2 },
  lowpoly: { label: 'Low poly', detail: 0.3 },
  anime: { label: 'Anime', detail: 1.4 },
  manga: { label: 'Manga', detail: 1.4 },
};

export function createKit(TSL, style = 'standard') {
  const look = STYLES[style] ?? STYLES.standard;
  const seg = (n, least = 3) => Math.max(least, Math.round(n * look.detail));
  const root = new THREE.Group();
  const parts = [];

  function add(geometry, material, label) {
    need(material && material.isMaterial, `${label}: pass a material made with kit.mat({...})`);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${label} #${parts.length + 1}`;
    parts.push(mesh);
    root.add(mesh);
    return mesh;
  }

  /** Sweep a circle of changing radius along points, closed with round-ish caps. */
  function sweep(points, radii, sides = seg(14, 5)) {
    const curve = points.length === 2 ? new THREE.LineCurve3(points[0], points[1]) : new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const steps = points.length === 2 ? seg(6, 1) : Math.min(160, points.length * seg(10, 3));
    const frames = curve.computeFrenetFrames(steps, false);
    const radiusAt = (t) => {
      const f = t * (radii.length - 1);
      const i = Math.min(radii.length - 2, Math.floor(f));
      return radii[i] + (radii[i + 1] - radii[i]) * (f - i);
    };
    const rings = [];
    const CAP = seg(4, 1);
    for (let c = CAP; c >= 1; c--) rings.push({ t: 0, a: (c / CAP) * (Math.PI / 2), s: -1 });
    for (let i = 0; i <= steps; i++) rings.push({ t: i / steps, a: 0, s: 0, i });
    for (let c = 1; c <= CAP; c++) rings.push({ t: 1, a: (c / CAP) * (Math.PI / 2), s: 1 });
    const pos = [], uv = [], idx = [];
    rings.forEach((r, ri) => {
      const i = r.s === -1 ? 0 : r.s === 1 ? steps : r.i;
      const base = radiusAt(r.t);
      const centre = curve.getPointAt(r.t).addScaledVector(frames.tangents[i], r.s * Math.sin(r.a) * base);
      const rad = Math.max(base * Math.cos(r.a), 1e-4);
      for (let k = 0; k <= sides; k++) {
        const th = (k / sides) * Math.PI * 2;
        const p = centre.clone().addScaledVector(frames.normals[i], Math.cos(th) * rad).addScaledVector(frames.binormals[i], Math.sin(th) * rad);
        pos.push(p.x, p.y, p.z);
        uv.push(k / sides, ri / (rings.length - 1));
      }
    });
    const w = sides + 1;
    for (let r = 0; r < rings.length - 1; r++)
      for (let k = 0; k < sides; k++) {
        const a = r * w + k, b = a + w;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  const deg = (r) => new THREE.Euler(...(r ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180));
  const place = (g, at, rot) => {
    if (rot) g.applyQuaternion(new THREE.Quaternion().setFromEuler(deg(rot)));
    return g.translate(at[0], at[1], at[2]);
  };

  const kit = {
    /** Material. `color`/`glow` take '#hex' or a vec3 node; the rest take a number or a float node. */
    mat({ color = '#999999', roughness = 0.8, metalness = 0, glow, opacity, displace, flat = false } = {}) {
      const rough = isNode(roughness) ? roughness : TSL.float(roughness);
      const drawn = style === 'anime' || style === 'manga';
      const paint = (c) => (isNode(c) ? c : TSL.color(c));
      let col = TSL.vec3(paint(color)), m;
      const lit = { side: THREE.DoubleSide, flatShading: flat || style === 'lowpoly' };
      if (style === 'realistic') {
        // Real surfaces are never one value: vary tone and gloss a little, and break up the normal.
        const grime = TSL.mx_fractal_noise_float(TSL.positionLocal.mul(7), 4);
        m = new THREE.MeshPhysicalNodeMaterial(lit);
        col = TSL.saturation(col, 0.86).mul(grime.mul(0.22).add(0.95));
        m.roughnessNode = TSL.clamp(rough.add(grime.mul(0.18)), 0.06, 1);
        m.normalNode = TSL.normalize(TSL.normalView.add(TSL.mx_noise_vec3(TSL.positionLocal.mul(55)).mul(0.1)));
        if (!isNode(roughness) && roughness < 0.4) m.clearcoat = 0.4;
      } else if (style === 'anime') {
        m = new THREE.MeshToonNodeMaterial({ side: THREE.DoubleSide, gradientMap: toonSteps() });
        col = TSL.saturation(col, 1.3);
      } else if (style === 'manga') {
        // Ink on paper: white, a dot screen, or solid black, by the light and the colour's own tone.
        m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
        const light = TSL.dot(TSL.normalWorld, TSL.normalize(TSL.vec3(0.5, 0.8, 0.55))).mul(0.5).add(0.5);
        const tone = TSL.pow(TSL.luminance(col), 0.4).mul(TSL.smoothstep(0.1, 0.85, light).mul(0.85).add(0.15));
        const at = TSL.screenCoordinate.xy;
        const cell = TSL.fract(TSL.vec2(at.x.add(at.y), at.x.sub(at.y)).div(7)).sub(0.5);
        const dots = TSL.step(TSL.smoothstep(0.78, 0.2, tone).mul(0.62), TSL.length(cell));
        col = TSL.vec3(TSL.mix(TSL.step(0.16, tone).mul(dots), 1, TSL.step(0.74, tone))).mul(0.97);
      } else m = new THREE.MeshStandardNodeMaterial(lit);
      m.colorNode = col;
      if (style !== 'manga') {
        if (style !== 'anime') {
          m.roughnessNode ??= rough;
          m.metalnessNode = isNode(metalness) ? metalness : TSL.float(metalness);
        }
        if (glow !== undefined) m.emissiveNode = drawn ? TSL.vec3(paint(glow)).mul(0.35) : paint(glow);
      }
      // Ink and cel paint are opaque: only things meant to be seen through stay so.
      if (opacity !== undefined && !(drawn && (isNode(opacity) || opacity > 0.6))) {
        m.transparent = true;
        m.depthWrite = false;
        m.opacityNode = isNode(opacity) ? opacity : TSL.float(opacity);
      }
      // Low poly takes its colour per face, where a per-pixel push would tear the faces apart.
      if (displace !== undefined && style !== 'lowpoly') m.positionNode = TSL.positionLocal.add(TSL.normalLocal.mul(isNode(displace) ? displace : TSL.float(displace)));
      return m;
    },
    ball(at, r, mat, rot) {
      need(isPoint(at), 'ball(at, r, mat): at must be [x,y,z]');
      const s = Array.isArray(r) ? r : [r, r, r];
      need(isPoint(s), `ball(at, r, mat): r must be a plain number or [rx,ry,rz], but it was ${show(r)}`);
      return add(place(new THREE.SphereGeometry(1, seg(28, 7), seg(20, 5)).scale(s[0], s[1], s[2]), at, rot), mat, 'ball');
    },
    box(at, size, mat, rot, round = 0.08) {
      need(isPoint(at) && isPoint(size), 'box(at, size, mat): at and size must be [x,y,z] arrays');
      const rad = Math.min(...size) * Math.min(0.45, round);
      return add(place(new RoundedBoxGeometry(size[0], size[1], size[2], seg(2, 1), rad), at, rot), mat, 'box');
    },
    limb(from, to, r0, r1, mat) {
      need(isPoint(from) && isPoint(to), 'limb(from, to, r0, r1, mat): from and to must be [x,y,z]');
      need(typeof r0 === 'number' && typeof r1 === 'number', 'limb(from, to, r0, r1, mat): r0 and r1 must be numbers');
      need(v(from).distanceTo(v(to)) > 1e-4, 'limb: from and to are the same point');
      return add(sweep([v(from), v(to)], [r0, r1]), mat, 'limb');
    },
    tube(points, radii, mat) {
      need(Array.isArray(points) && points.length >= 2 && points.every(isPoint), 'tube(points, radii, mat): points must be a list of 2 or more points, [[x,y,z], [x,y,z], ...]; for a straight piece use kit.limb([from], [to], r0, r1, mat)');
      const r = typeof radii === 'number' ? [radii, radii] : radii;
      need(Array.isArray(r) && r.length >= 2 && r.every((n) => typeof n === 'number'), 'tube(points, radii, mat): radii must be an array of 2 or more numbers');
      return add(sweep(points.map(v), r), mat, 'tube');
    },
    cone(base, tip, r, mat) {
      need(isPoint(base) && isPoint(tip) && typeof r === 'number', 'cone(base, tip, r, mat): base and tip must be [x,y,z], r a number');
      const d = v(tip).sub(v(base));
      const g = new THREE.ConeGeometry(r, d.length(), seg(20, 5), seg(4, 1)).translate(0, d.length() / 2, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      return add(g.translate(base[0], base[1], base[2]), mat, 'cone');
    },
    lathe(at, profile, mat, sides = 40) {
      need(isPoint(at) && Array.isArray(profile) && profile.length >= 2 && profile.every((p) => Array.isArray(p) && p.length === 2), 'lathe(at, profile, mat): profile must be [[radius, y], ...]');
      const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), sides <= 8 ? sides : seg(sides, 8));
      return add(place(g, at), mat, 'lathe');
    },
    ring(at, radius, thick, mat, axis = 'y') {
      need(isPoint(at), 'ring(at, radius, thick, mat, axis): at must be [x,y,z]');
      const g = new THREE.TorusGeometry(radius, thick, seg(12, 4), seg(48, 10));
      if (axis === 'y') g.rotateX(Math.PI / 2);
      if (axis === 'x') g.rotateY(Math.PI / 2);
      return add(place(g, at), mat, 'ring');
    },
    /** Skin stretched from `hub` across `tips`, with the free edge pulled inwards between tips. */
    fan(hub, tips, mat, scallop = 0.25) {
      need(isPoint(hub) && Array.isArray(tips) && tips.length >= 2 && tips.every(isPoint), 'fan(hub, tips, mat, scallop): tips must be 2 or more [x,y,z] points');
      const A = seg(10, 2), B = seg(8, 2), h = v(hub), pos = [], uv = [], idx = [];
      const cols = (tips.length - 1) * A;
      for (let c = 0; c <= cols; c++) {
        const i = Math.min(tips.length - 2, Math.floor(c / A)), f = c / A - i;
        const edge = v(tips[i]).lerp(v(tips[i + 1]), f).lerp(h, scallop * Math.sin(Math.PI * f));
        for (let r = 0; r <= B; r++) {
          const p = h.clone().lerp(edge, r / B);
          pos.push(p.x, p.y, p.z);
          uv.push(c / cols, r / B);
        }
      }
      for (let c = 0; c < cols; c++)
        for (let r = 0; r < B; r++) {
          const a = c * (B + 1) + r, b = a + B + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return add(g, mat, 'fan');
    },
    /** Flat outline in X/Y, given depth in Z, centred on `at`. */
    slab(at, outline, depth, mat, rot) {
      need(isPoint(at) && Array.isArray(outline) && outline.length >= 3 && outline.every((p) => Array.isArray(p) && p.length === 2), 'slab(at, outline, depth, mat): outline must be [[x,y], ...]');
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
      return add(place(g, at, rot), mat, 'slab');
    },
    /** Copy parts to the other side (x becomes -x). */
    mirror(...meshes) {
      return meshes.flat(3).map((m) => {
        need(m && m.isMesh, 'mirror(...parts): pass parts returned by other kit calls');
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.scale(-1, 1, 1);
        for (const name of Object.keys(g.attributes)) {
          const a = g.attributes[name];
          for (let i = 0; i < a.count; i += 3)
            for (let c = 0; c < a.itemSize; c++) {
              const t = a.getComponent(i, c);
              a.setComponent(i, c, a.getComponent(i + 1, c));
              a.setComponent(i + 1, c, t);
            }
        }
        return add(g, m.material, `mirrored ${m.name.split(' #')[0]}`);
      });
    },
    /** Call fn(angleRadians, x, z, i) n times around a circle; returns the parts it made. */
    around(n, radius, fn) {
      return Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return fn(a, Math.cos(a) * radius, Math.sin(a) * radius, i);
      });
    },
  };

  // ---- Rigs: anatomy and joints are arithmetic, so the kit does them and returns where things attach.
  const at3 = (o, x, y, z) => [o[0] + x, o[1] + y, o[2] + z];
  const pt = (p) => [p.x, p.y, p.z];

  /** Two-bone reach: where the elbow or knee goes so the end lands on the target. */
  function reach(from, target, a, b, pole) {
    const s = v(from), d = v(target).sub(s);
    const L = Math.min(Math.max(d.length(), Math.abs(a - b) + 1e-3, 0.05), (a + b) * 0.995);
    d.normalize();
    const along = (a * a - b * b + L * L) / (2 * L);
    const off = v(pole).addScaledVector(d, -v(pole).dot(d));
    if (off.lengthSq() < 1e-6) off.set(0, 0, 1).addScaledVector(d, -d.z);
    off.normalize();
    const mid = s.clone().addScaledVector(d, along).addScaledVector(off, Math.sqrt(Math.max(0, a * a - along * along)));
    return { mid: pt(mid), end: pt(s.clone().addScaledVector(d, L)) };
  }

  Object.assign(kit, {
    person({ at = [0, 0, 0], height = 1.8, bulk = 1, skin, top, bottom, shoes, robe, handR, handL, footR, footL, lean = 0 } = {}) {
      need(isPoint(at), 'person({ at }): at must be [x,y,z]');
      for (const [k, m] of Object.entries({ skin, top, bottom, shoes })) need(m && m.isMaterial, `person({ ${k} }) must be a material from kit.mat`);
      for (const [k, p] of Object.entries({ handR, handL, footR, footL })) need(p === undefined || isPoint(p), `person({ ${k} }) must be [x,y,z], but it was ${show(p)}`);
      const h = height, w = h * bulk;
      const hips = at3(at, 0, 0.5 * h, 0), chest = at3(at, 0, 0.72 * h, lean * h), neck = at3(at, 0, 0.83 * h, lean * h * 1.25), head = at3(at, 0, 0.915 * h, lean * h * 1.4);
      const j = { hips, chest, neck, head, headTop: at3(head, 0, 0.078 * h, 0), headRadius: 0.07 * h, face: at3(head, 0, 0, 0.066 * h), back: at3(chest, 0, 0, -0.085 * w), belt: at3(at, 0, 0.55 * h, 0), beltRadius: 0.095 * w };
      kit.tube([at3(hips, 0, -0.03 * h, 0), at3(at, 0, 0.6 * h, lean * h * 0.4), chest, at3(neck, 0, -0.035 * h, 0)], [0.085 * w, 0.082 * w, 0.1 * w, 0.055 * w], top);
      kit.limb(at3(chest, -0.1 * w, 0.055 * h, 0), at3(chest, 0.1 * w, 0.055 * h, 0), 0.052 * w, 0.052 * w, top);
      kit.limb(at3(neck, 0, -0.05 * h, 0), head, 0.032 * h, 0.032 * h, skin);
      kit.ball(head, [0.06 * h, 0.078 * h, 0.068 * h], skin);
      kit.cone(at3(head, 0, -0.012 * h, 0.06 * h), at3(head, 0, -0.022 * h, 0.088 * h), 0.013 * h, skin);
      const dark = kit.mat({ color: '#14100e', roughness: 0.2 });
      for (const s of [1, -1]) {
        const R = s === 1 ? 'R' : 'L';
        kit.ball(at3(head, s * 0.024 * h, 0.012 * h, 0.06 * h), 0.0095 * h, dark);
        const shoulder = at3(chest, s * 0.125 * w, 0.055 * h, 0);
        const arm = reach(shoulder, (s === 1 ? handR : handL) ?? at3(at, s * 0.19 * h, 0.45 * h, 0.05 * h), 0.17 * h, 0.17 * h, [s * 0.5, -0.8, -0.5]);
        kit.limb(shoulder, arm.mid, 0.043 * w, 0.034 * w, top);
        kit.limb(arm.mid, arm.end, 0.034 * w, 0.026 * w, top);
        kit.ball(arm.end, [0.028 * h, 0.032 * h, 0.03 * h], skin);
        Object.assign(j, { [`shoulder${R}`]: shoulder, [`elbow${R}`]: arm.mid, [`hand${R}`]: arm.end });
        const hip = at3(hips, s * 0.048 * w, -0.03 * h, 0);
        const foot = (s === 1 ? footR : footL) ?? at3(at, s * 0.075 * h, 0, 0);
        const leg = reach(hip, at3(foot, 0, 0.045 * h, 0), 0.235 * h, 0.225 * h, [s * 0.1, 0, 1]);
        kit.limb(hip, leg.mid, 0.058 * w, 0.042 * w, bottom);
        kit.limb(leg.mid, leg.end, 0.042 * w, 0.03 * w, bottom);
        kit.limb(at3(leg.end, 0, -0.018 * h, -0.012 * h), at3(leg.end, s * 0.01 * h, -0.024 * h, 0.075 * h), 0.026 * h, 0.02 * h, shoes);
        Object.assign(j, { [`knee${R}`]: leg.mid, [`foot${R}`]: leg.end });
      }
      if (robe) kit.lathe(at, [[0.17 * w, 0.02 * h], [0.15 * w, 0.2 * h], [0.115 * w, 0.42 * h], [0.09 * w, 0.58 * h], [0.1 * w, 0.68 * h]], robe);
      return j;
    },

    beast({ at = [0, 0, 0], length = 1.4, legs = 0.5, bulk = 0.2, neck = 0.3, neckUp = 0.6, head = 0.13, snout = 0.2, tail = 0.8, tailUp = 0.2, feet = 4, body, limbs, belly } = {}) {
      need(isPoint(at), 'beast({ at }): at must be [x,y,z]');
      need(body && body.isMaterial, 'beast({ body }) must be a material from kit.mat');
      const L = limbs ?? body, half = length / 2, y = legs + bulk * 0.75, upright = feet === 2;
      const rise = upright ? length * 0.38 : 0;
      const hipsP = at3(at, 0, y, -half * (upright ? 0.5 : 0.8)), chestP = at3(at, 0, y + rise, half * (upright ? 0.4 : 0.75));
      const midP = at3(at, 0, y + rise * 0.45, 0);
      const up = Math.sin(neckUp * Math.PI / 2), out = Math.cos(neckUp * Math.PI / 2);
      const nk = neck + bulk * 0.8;
      const headP = at3(chestP, 0, nk * up, nk * out + bulk * 0.35);
      const neckMid = [(chestP[0] + headP[0]) / 2, (chestP[1] + headP[1]) / 2 + nk * 0.05, (chestP[2] + headP[2]) / 2 + nk * 0.12 * up];
      const tailTip = at3(hipsP, 0, tail * tailUp - bulk * 0.2, -tail);
      kit.tube([at3(hipsP, 0, 0, -bulk * 0.3), hipsP, midP, chestP, at3(chestP, 0, bulk * 0.12, bulk * 0.35)], [bulk * 0.6, bulk * 0.92, bulk * 0.95, bulk * 1.08, bulk * 0.6], body);
      if (belly) kit.tube([at3(hipsP, 0, -bulk * 0.3, 0), at3(midP, 0, -bulk * 0.32, 0), at3(chestP, 0, -bulk * 0.22, bulk * 0.3)], [bulk * 0.6, bulk * 0.72, bulk * 0.72], belly);
      kit.tube([at3(chestP, 0, bulk * 0.1, bulk * 0.1), neckMid, headP], [bulk * 0.8, Math.max(head * 0.72, bulk * 0.45), head * 0.7], body);
      kit.ball(headP, [head * 0.85, head * 0.85, head], body);
      const snoutTip = at3(headP, 0, -head * 0.3, head * 0.6 + snout);
      if (snout > 0) kit.limb(at3(headP, 0, -head * 0.12, head * 0.35), snoutTip, head * 0.62, head * 0.4, body);
      if (tail > 0) kit.tube([hipsP, at3(hipsP, 0, -bulk * 0.25, -tail * 0.4), at3(hipsP, 0, tail * tailUp * 0.35 - bulk * 0.3, -tail * 0.75), tailTip], [bulk * 0.75, bulk * 0.42, bulk * 0.2, bulk * 0.05], body);
      const white = kit.mat({ color: '#f4e7b0', roughness: 0.2 }), dark = kit.mat({ color: '#0b0b0b', roughness: 0.1 });
      const j = { head: headP, headRadius: head, headTop: at3(headP, 0, head * 0.8, 0), snoutTip, neck: neckMid, chest: chestP, hips: hipsP, back: at3(midP, 0, bulk * 0.9, 0), shoulders: at3(chestP, 0, bulk * 0.8, -bulk * 0.3), tailTip, bodyRadius: bulk };
      for (const s of [1, -1]) {
        const R = s === 1 ? 'R' : 'L';
        kit.ball(at3(headP, s * head * 0.6, head * 0.28, head * 0.55), head * 0.23, white);
        kit.ball(at3(headP, s * head * 0.7, head * 0.3, head * 0.68), head * 0.13, dark);
        j[`eye${R}`] = at3(headP, s * head * 0.7, head * 0.3, head * 0.68);
        const spots = upright ? [[hipsP, 'foot', -1]] : [[chestP, 'frontFoot', -1], [hipsP, 'backFoot', 1]];
        for (const [root0, name, bend] of spots) {
          const hip = at3(root0, s * bulk * 0.6, -bulk * 0.15, 0);
          const foot = [hip[0] + s * bulk * 0.15, at[1] + bulk * 0.13, hip[2] + (upright ? half * 0.35 : 0)];
          const drop = Math.max(0.05, hip[1] - foot[1]);
          const k = reach(hip, foot, drop * 0.56, drop * 0.56, [0, 0, upright ? 1 : -bend]);
          kit.limb(hip, k.mid, bulk * 0.42, bulk * 0.24, L);
          kit.limb(k.mid, k.end, bulk * 0.24, bulk * 0.17, L);
          kit.limb(k.end, at3(k.end, 0, -bulk * 0.02, bulk * 0.32), bulk * 0.16, bulk * 0.12, L);
          j[`${name}${R}`] = at3(k.end, 0, 0, bulk * 0.32);
        }
      }
      return j;
    },

    /** A pair of wings from a shoulder point: bones plus skin, or overlapping feathers. */
    wings({ at, span = 1.2, lift = 0.6, sweep = 0.5, drop = 0.7, mat, bone, feathers = false } = {}) {
      need(isPoint(at), 'wings({ at }): at must be [x,y,z], for example the shoulders point of kit.beast');
      need(mat && mat.isMaterial, 'wings({ mat }) must be a material from kit.mat');
      const B = bone ?? mat, r = span * 0.022;
      const rootP = at3(at, 0.03, 0, 0), elbow = at3(at, span * 0.3, lift * 0.75, -sweep * 0.15), wrist = at3(at, span * 0.55, lift, -sweep * 0.1);
      const made = [kit.limb(at, elbow, r * 1.5, r * 1.2, B), kit.limb(elbow, wrist, r * 1.2, r, B)];
      const tips = [];
      const n = feathers ? 9 : 5;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1);
        tips.push(at3(at, span * (1 - 0.88 * f ** 1.3), lift * (0.9 - 0.75 * f) - drop * Math.sin(f * Math.PI * 0.75) * 0.8, -sweep * (0.35 + 0.65 * Math.sin(f * Math.PI * 0.8))));
      }
      if (feathers) tips.forEach((t, i) => {
        const f = i / (n - 1), base = pt(v(wrist).lerp(v(rootP), f));
        made.push(kit.tube([base, pt(v(base).lerp(v(t), 0.5)), t], [r * 1.4, r * 2.6, r * 0.6], mat));
      });
      else {
        tips.slice(0, 4).forEach((t) => made.push(kit.tube([wrist, at3(pt(v(wrist).lerp(v(t), 0.5)), 0, span * 0.03, 0), t], [r, r * 0.7, r * 0.3], B)));
        made.push(kit.fan(wrist, tips, mat, 0.18), kit.fan(rootP, [wrist, tips[n - 1]], mat, 0.1));
      }
      kit.mirror(made);
      return { tipR: tips[0], wristR: wrist };
    },

    /** Boat hull along Z, bow at +Z, with a deck. Returns where masts and cabins stand. */
    hull({ at = [0, 0, 0], length = 2, width = 0.6, depth = 0.4, mat, deck } = {}) {
      need(isPoint(at) && mat && mat.isMaterial, 'hull({ at, mat }): at must be [x,y,z] and mat a material from kit.mat');
      const N = seg(28, 8), M = seg(12, 5), pos = [], idx = [];
      const shape = (t) => {
        const w = (width / 2) * (t < 0.5 ? 0.72 + 0.28 * Math.sin(t * Math.PI) : Math.cos((t - 0.5) * Math.PI) ** 0.62);
        return { w: Math.max(w, 0.004), rim: depth * (1 + 0.45 * (2 * t - 1) ** 2), keel: depth * 0.55 * Math.max(0, (t - 0.72) / 0.28) ** 2, z: (t - 0.5) * length };
      };
      for (let i = 0; i <= N; i++) {
        const q = shape(i / N);
        for (let k = 0; k <= M; k++) {
          const a = (k / M) * Math.PI;
          pos.push(at[0] + Math.cos(a) * q.w, at[1] + q.rim - (q.rim - q.keel) * Math.sin(a) ** 0.7, at[2] + q.z);
        }
      }
      for (let i = 0; i < N; i++) for (let k = 0; k < M; k++) { const a = i * (M + 1) + k, b = a + M + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const stern = pos.length / 3;
      pos.push(at[0], at[1] + depth, at[2] - length / 2);
      for (let k = 0; k < M; k++) idx.push(stern, k, k + 1);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      add(g, mat, 'hull');
      const outline = [];
      for (let i = 0; i <= N; i++) { const q = shape(i / N); outline.push([q.w * 0.86, -q.z * 0.95]); }
      for (let i = N; i >= 0; i--) { const q = shape(i / N); outline.push([-q.w * 0.86, -q.z * 0.95]); }
      const deckY = at[1] + depth * 0.86;
      kit.slab([at[0], deckY, at[2]], outline, depth * 0.08, deck ?? mat, [-90, 0, 0]);
      return { deckY: deckY + depth * 0.04, bow: at3(at, 0, depth * 1.42, length / 2), stern: at3(at, 0, depth * 1.42, -length / 2), length, width };
    },

    /** Round or square tower standing on `at`, with battlements. Returns the height of its top. */
    turret({ at = [0, 0, 0], radius = 0.35, height = 1.4, taper = 0.88, square = false, battlements = 8, mat, trim } = {}) {
      need(isPoint(at) && mat && mat.isMaterial, 'turret({ at, mat }): at must be [x,y,z] and mat a material from kit.mat');
      const T = trim ?? mat, sides = square ? 4 : 40, top = radius * taper, lip = top * 1.18, k = square ? Math.SQRT2 : 1;
      const wall = (profile, m) => {
        const mesh = kit.lathe([0, 0, 0], profile.map(([r, y]) => [r * k, y]), m, sides);
        if (square) mesh.geometry = mesh.geometry.rotateY(Math.PI / 4).toNonIndexed(), mesh.geometry.computeVertexNormals();
        mesh.geometry.translate(at[0], at[1], at[2]);
        return mesh;
      };
      wall([[0, 0], [radius * 1.12, 0], [radius * 1.08, height * 0.06], [radius, height * 0.08], [top, height * 0.86], [0, height * 0.86]], mat);
      wall([[top * 0.98, height * 0.84], [lip, height * 0.9], [lip, height], [lip * 0.84, height], [lip * 0.84, height * 0.92], [0, height * 0.92]], T);
      const th = lip * 0.16, mh = height * 0.07;
      for (let i = 0; i < battlements; i++) {
        const a = (i / battlements) * Math.PI * 2;
        let x = Math.cos(a), z = Math.sin(a);
        if (square) { const m = Math.max(Math.abs(x), Math.abs(z)); x /= m; z /= m; }
        const wide = Math.min(lip * 0.42, ((square ? 8 : 2 * Math.PI) * lip) / battlements / 2);
        const face = square ? (Math.abs(x) > Math.abs(z) + 1e-6 ? 90 : 0) : 90 - (a * 180) / Math.PI;
        kit.box([at[0] + x * lip * 0.92, at[1] + height + mh / 2, at[2] + z * lip * 0.92], [square && Math.abs(Math.abs(x) - Math.abs(z)) < 1e-6 ? th : wide, mh * 1.1, th], T, [0, face, 0]);
      }
      return { top: at[1] + height * 0.92, rim: at[1] + height + mh, radius: top, wallAt: (y) => radius + (top - radius) * Math.min(1, Math.max(0, (y - at[1]) / (height * 0.86))) };
    },
  });
  // A bad call must show the model its own arguments: told only the rule, it repeats the mistake.
  for (const name of Object.keys(kit)) {
    const fn = kit[name];
    kit[name] = (...args) => {
      let out;
      try {
        out = fn(...args);
      } catch (e) {
        if (!e.shown) { e.message += `. You called kit.${name}(${args.map((a) => (a && typeof a === 'object' && !Array.isArray(a) && !a.isMaterial && !isNode(a) && !a.isMesh ? '{...}' : a?.isMaterial ? 'material' : a?.isMesh ? 'a part' : isNode(a) ? 'a TSL node' : typeof a === 'function' ? 'function' : JSON.stringify(a, (_, x) => (x && x.isNode ? 'TSL node' : x)))).join(', ')})`.slice(0, 260); e.shown = true; }
        throw e;
      }
      // Rig results: points also answer to .x .y .z, and a joint that does not exist says so.
      if (out && Object.getPrototypeOf(out) === Object.prototype) {
        for (const q of Object.values(out)) if (isPoint(q)) Object.defineProperties(q, { x: { get: () => q[0] }, y: { get: () => q[1] }, z: { get: () => q[2] } });
        return strict(out, `the result of kit.${name}`);
      }
      return out;
    };
  }
  return { kit, root, parts };
}

let steps;
/** Two hard steps of shade, the cel look. */
function toonSteps() {
  if (!steps) {
    steps = new THREE.DataTexture(new Uint8Array([120, 120, 200, 255]), 4, 1, THREE.RedFormat);
    steps.minFilter = steps.magFilter = THREE.NearestFilter;
    steps.needsUpdate = true;
  }
  return steps;
}

/** Point the faces outwards: a lathe drawn top to bottom comes out inside out, and its outline would swallow it. */
function faceOutwards(g) {
  const p = g.attributes.position, ix = g.index, n = (ix ?? p).count;
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3()), t = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let volume = 0;
  for (let i = 0; i < n; i += 3) {
    for (let k = 0; k < 3; k++) t[k].fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).sub(c);
    volume += t[0].dot(t[1].cross(t[2]));
  }
  if (volume >= 0) return;
  g.setIndex(Array.from({ length: n }, (_, i) => { const j = i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i; return ix ? ix.getX(j) : j; }));
  g.computeVertexNormals();
}

/** What a style does to finished parts: one colour per face, or an ink line around each. */
export function finish(parts, root, TSL, style, span, oriented = false) {
  let ink;
  for (const m of parts) {
    if (!oriented && !m.name.includes('fan')) faceOutwards(m.geometry);
    if (style === 'lowpoly') {
      if (m.geometry.index) m.geometry = m.geometry.toNonIndexed();
      const p = m.geometry.attributes.position, mid = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i += 3) for (let c = 0; c < 3; c++) {
        const avg = (p.getComponent(i, c) + p.getComponent(i + 1, c) + p.getComponent(i + 2, c)) / 3;
        for (let k = 0; k < 3; k++) mid[(i + k) * 3 + c] = avg;
      }
      m.geometry.setAttribute('faceMid', new THREE.BufferAttribute(mid, 3));
    }
    if ((style === 'anime' || style === 'manga') && !m.material.transparent && !m.name.includes('fan')) {
      m.geometry.computeBoundingSphere();
      ink ??= [0.0028 * span, 0.0055 * span].map((w) => Object.assign(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, color: style === 'manga' ? '#000000' : '#1c1226' }), { positionNode: TSL.positionLocal.add(TSL.normalLocal.mul(w)) }));
      const line = new THREE.Mesh(m.geometry, ink[m.geometry.boundingSphere.radius > 0.035 * span ? 1 : 0]);
      line.userData.outline = true;
      root.add(line);
    }
    m.castShadow = !m.material.transparent;
    m.receiveShadow = style !== 'manga';
  }
}

/** A wrong name must fail with that name, so the model is told exactly what does not exist. */
export function strict(obj, label) {
  return new Proxy(obj, {
    get(t, k) {
      if (typeof k === 'symbol' || k in t) return t[k];
      throw new Error(`${label}.${String(k)} does not exist in this version`);
    },
  });
}

/** A page's content policy may refuse new Function yet allow an inline script, so try both. */
function compile(source) {
  const body = `"use strict";\n${source}\nreturn build;`;
  try {
    return new Function('TSL', 'kit', body);
  } catch (e) {
    if (!(e instanceof EvalError)) throw e;
    const tag = document.createElement('script');
    tag.textContent = `self.__tslObject = function (TSL, kit) {\n\n${body}\n};`;
    document.head.append(tag);
    tag.remove();
    const made = self.__tslObject;
    delete self.__tslObject;
    if (!made) throw new Error('this page may not run generated code');
    return made;
  }
}

/** Build one object from generated source. The caller has already passed it through check.js. */
export function buildObject(source, TSL, style = 'standard') {
  const { kit, root, parts } = createKit(TSL, style);
  // Low poly: a pattern reads the middle of its face, so each face gets one flat colour.
  const nodes = style === 'lowpoly' ? { ...TSL, positionLocal: TSL.attribute('faceMid', 'vec3') } : TSL;
  compile(source)(strict(nodes, 'TSL'), strict(kit, 'kit'))();
  const problems = [];
  const boxes = parts.map((m) => {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox;
    if (![...b.min.toArray(), ...b.max.toArray()].every(Number.isFinite)) problems.push(`${m.name} has NaN coordinates`);
    return b;
  });
  const all = boxes.reduce((a, b) => a.union(b), new THREE.Box3());
  const size = all.getSize(new THREE.Vector3());
  const span = Math.max(size.x, size.y, size.z);

  finish(parts, root, TSL, style, span);

  // Which parts touch? Boxes grown by 2% of the object: generous, so a report is a real gap.
  const grown = boxes.map((b) => b.clone().expandByScalar(span * 0.02));
  const seen = new Set();
  const groups = [];
  for (let i = 0; i < parts.length; i++) {
    if (seen.has(i)) continue;
    const stack = [i], g = [];
    seen.add(i);
    while (stack.length) {
      const c = stack.pop();
      g.push(c);
      for (let j = 0; j < parts.length; j++) if (!seen.has(j) && grown[c].intersectsBox(grown[j])) { seen.add(j); stack.push(j); }
    }
    groups.push(g);
  }
  groups.sort((a, b) => b.length - a.length);
  const r2 = (n) => Math.round(n * 100) / 100;
  const floating = groups.slice(1).map((g) => {
    const m = parts[g[0]], c = boxes[g[0]].getCenter(new THREE.Vector3());
    return `${m.name} centred at [${r2(c.x)}, ${r2(c.y)}, ${r2(c.z)}]${g.length > 1 ? ` and ${g.length - 1} part(s) attached to it` : ''}`;
  });

  const holder = new THREE.Group();
  holder.add(root);
  const s = 2 / (span || 1), c = all.getCenter(new THREE.Vector3());
  root.scale.setScalar(s);
  root.position.set(-c.x * s, -all.min.y * s, -c.z * s);
  const triangles = parts.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
  return { object: holder, problems, floating, parts: parts.length, materials: new Set(parts.map((m) => m.material)).size, triangles, size: [size.x * s, size.y * s, size.z * s] };
}

/** Background, floor and light for a style. Call again to change style; it replaces the last one. */
export function setStage(scene, renderer, style = 'standard', colors = {}) {
  const old = scene.getObjectByName('stage');
  if (old) scene.remove(old);
  const g = new THREE.Group(), real = ['realistic', 'detailed', 'original', 'mossy', 'bronze', 'frozen', 'molten', 'crystal'].includes(style), sea = style === 'underwater', manga = style === 'manga';
  g.name = 'stage';
  const { back = '#2a3140', floor = '#4a5266' } = colors;
  scene.background = new THREE.Color(manga ? '#ffffff' : sea ? '#04323f' : real ? '#3d3b3a' : back);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 64).rotateX(-Math.PI / 2), manga ? new THREE.MeshBasicNodeMaterial({ color: '#d9d9d9' }) : new THREE.MeshStandardNodeMaterial({ color: sea ? '#2f5a5a' : real ? '#6b665f' : floor, roughness: real ? 0.75 : 1 }));
  disc.position.y = -0.004;
  disc.receiveShadow = true;
  const key = new THREE.DirectionalLight('#fff1dd', real ? 2.3 : style === 'anime' ? 2.6 : 3.2);
  key.position.set(3, 5, 4);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -2.2, near: 1, far: 14 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.02;
  if (real) key.shadow.radius = 4;
  const rim = new THREE.DirectionalLight('#9fc4ff', real ? 1.2 : style === 'anime' ? 0.6 : 2);
  rim.position.set(-4, 3, -4);
  g.add(disc, key, rim, new THREE.HemisphereLight('#dfe9ff', '#6b5a48', real ? 0.35 : 1.5));
  scene.add(g);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ((real || sea) && !scene.userData.room) {
    const maker = new THREE.PMREMGenerator(renderer);
    scene.userData.room = maker.fromScene(new RoomEnvironment(), 0.04).texture;
  }
  scene.environment = real || sea ? scene.userData.room : null;
  scene.environmentIntensity = style === 'bronze' ? 0.9 : 0.35;
}

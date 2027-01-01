/**
 * What the claw machine looks like (F326): a glass case with a candy race track in it, seen from one fixed place. The
 * country behind the glass and the ground are pictures, made by this project's own image model; the rest is made by rule.
 * The rules are in machine.ts, and this only draws them.
 */
import * as THREE from 'three';
import { drawsInSoftware, plainSurfaces, watchDetail } from '../engine/scene-detail';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CANDY, CART_TOP, CHUTE, FALL, HALF_X, HALF_Z, LEVELS, TOP, TRACKS, cartAt, levelOf, overChute, tip, wouldCatch, type Candy, type ClawState, type Want } from './machine';
import { COLORS, buildSweets, drawn, molded, rounded, stripes } from './sweets';
import { isEmoji } from '$lib/game/maker/plan';
import { emojiPicture } from '$lib/game/picture';
import { at } from '../alone/files';

const AT = '/assets/claw/', ROOF = 6.15, W = HALF_X + 0.65, D = HALF_Z + 0.6;
/** One color for each kind, so that the picture above and the sweet on its cart look the same. Gumdrops come in all of them. */
const PAINT: Record<Candy, number> = { gumdrop: 5, mint: 0, bear: 4, donut: 0, lolly: 3, coin: 0 };
/** Another look for the same machine (F294.9): the place behind it, the ground, its colors, and a picture on each thing to catch. */
export interface ArcadeLook { /** None: the candy country, with its sweets and trees. */ view: string | null; ground: string | null; case: string; stripe: string; pictures: Partial<Record<Candy, string>> }
export interface Arcade { render(s: ClawState, dt: number, goal: Want | null): void; /** Where on the bed a point of the screen (-1..1) is. */ point(nx: number, ny: number): Want; resize(w: number, h: number): void; dispose(): void; readonly ready: Promise<void>; /** A little picture of each sweet. */ icons(): Record<Candy, string>; /** How many sweets are drawn now. */ sweets(): number }

export function buildArcade(canvas: HTMLCanvasElement, calm: boolean, look: ArcadeLook | null = null): Arcade {
  const plain = !!look?.ground;
  const small = Math.min(window.innerWidth, window.innerHeight) < 700, software = drawsInSoftware(), detail = watchDetail(software ? 'plain' : 'full'), renderer = new THREE.WebGLRenderer({ canvas, antialias: !software, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(small ? 1.75 : 2, window.devicePixelRatio)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80), loads: Promise<unknown>[] = [], loader = new THREE.TextureLoader(), owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => { owned.push(x); return x; };
  const load = (file: string) => { let done = () => {}, lost = (_: unknown) => {}; loads.push(new Promise<void>((ok, no) => { done = ok; lost = no; })); const t = loader.load(at(/^(\/|data:|blob:)/.test(file) ? file : AT + file), () => done(), undefined, (e) => lost(e)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return own(t); };
  const tiled = (file: string, x: number, y = x) => { const t = load(file); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(x, y); return t; };
  const pm = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment(), env = own(pm.fromScene(room, 0.03)); scene.environment = env.texture; scene.environmentIntensity = 0.5; pm.dispose(); room.dispose();

  // Light: the lamp in the roof of the machine is nearly overhead, so what hangs from the claw has its shadow right below it.
  scene.add(new THREE.HemisphereLight('#fff1f6', '#c77a8f', 0.45));
  const lamp = new THREE.DirectionalLight('#fff3df', 2.3); lamp.position.set(-0.7, 11, 1.3); lamp.castShadow = true; lamp.shadow.mapSize.setScalar(small ? 1024 : 2048); Object.assign(lamp.shadow.camera, { left: -4.4, right: 4.4, top: 4.4, bottom: -4.4, near: 3, far: 14 }); lamp.shadow.camera.updateProjectionMatrix(); lamp.shadow.bias = -0.0008; lamp.shadow.normalBias = 0.02; lamp.shadow.radius = 4; owned.push(lamp.shadow);
  const side = new THREE.DirectionalLight('#9fd8ff', 0.7); side.position.set(6, 4, 5); scene.add(lamp, side);

  const add = <T extends THREE.Object3D>(o: T, x = 0, y = 0, z = 0): T => { o.position.set(x, y, z); scene.add(o); return o; };
  const solid = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = add(new THREE.Mesh(own(g), m), x, y, z); o.castShadow = o.receiveShadow = true; return o; };
  const pink = own(new THREE.MeshPhysicalMaterial({ color: look?.case ?? '#ff6fa5', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 })), cream = own(new THREE.MeshPhysicalMaterial({ color: '#fff3e2', roughness: 0.4, clearcoat: 0.5 })), chrome = own(new THREE.MeshPhysicalMaterial({ color: '#e9eef5', metalness: 1, roughness: 0.16 }));
  const cane = own(stripes('#fff8f2', look?.stripe ?? '#e2264d')); const caneMat = (x: number, y: number) => { const t = own(cane.clone()); t.repeat.set(x, y); t.needsUpdate = true; return own(new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 })); };

  // The bed: frosting, with the tracks pressed into it.
  const frosting = tiled(look?.ground ?? 'frosting.webp', 0.3), bed = own(new THREE.MeshPhysicalMaterial({ map: frosting, color: plain ? '#ffffff' : '#ffc4d6', bumpMap: frosting, bumpScale: 4, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }));
  const floor = new THREE.Shape([[-W, -D], [W, -D], [W, D], [-W, D]].map(([x, y]) => new THREE.Vector2(x, y))), h = CHUTE.half, hole = new THREE.Path([[-h, -h], [-h, h], [h, h], [h, -h]].map(([x, y]) => new THREE.Vector2(CHUTE.x + x, -CHUTE.z + y))); floor.holes.push(hole);
  const ground = new THREE.Mesh(own(new THREE.ShapeGeometry(floor)), bed); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const crumb = tiled('crumbs.webp', 1), road = own(new THREE.MeshStandardMaterial({ map: crumb, bumpMap: crumb, bumpScale: 3, roughness: 0.85 })), icing = own(new THREE.MeshPhysicalMaterial({ color: '#fffaf0', roughness: 0.35, clearcoat: 0.6 }));
  const ring = (o: (typeof TRACKS)[number], inner: number, outer: number, y: number, m: THREE.Material, from = 0, to = 1, n = 120) => { const pos: number[] = [], uv: number[] = [], index: number[] = []; for (let i = 0; i <= n; i++) { const a = 2 * Math.PI * (from + ((to - from) * i) / n), nx = o.rz * Math.cos(a), nz = o.rx * Math.sin(a), l = Math.hypot(nx, nz); for (const r of [inner, outer]) { const x = o.x + o.rx * Math.cos(a) + (nx / l) * r, z = o.z + o.rz * Math.sin(a) + (nz / l) * r; pos.push(x, y, z); uv.push(x * 0.5, z * 0.5); } if (i < n) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); } const g = own(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals(); const o3 = new THREE.Mesh(g, m); o3.receiveShadow = true; return o3; };
  const pearl = own(new THREE.SphereGeometry(0.062, 12, 8)), pearls = (o: (typeof TRACKS)[number], r: number) => { const n = Math.round((2 * Math.PI * Math.sqrt(((o.rx + r) ** 2 + (o.rz + r) ** 2) / 2)) / 0.155), m = new THREE.InstancedMesh(pearl, own(new THREE.MeshPhysicalMaterial({ roughness: 0.15, clearcoat: 1 })), n), d = new THREE.Object3D(), c = new THREE.Color(); for (let i = 0; i < n; i++) { const a = (2 * Math.PI * i) / n, nx = o.rz * Math.cos(a), nz = o.rx * Math.sin(a), l = Math.hypot(nx, nz); d.position.set(o.x + o.rx * Math.cos(a) + (nx / l) * r, 0.03, o.z + o.rz * Math.sin(a) + (nz / l) * r); d.updateMatrix(); m.setMatrixAt(i, d.matrix); m.setColorAt(i, c.set(i % 2 ? '#ffffff' : '#ff3f74')); } m.castShadow = m.receiveShadow = true; return m; };
  const lanes = TRACKS.map((o) => { const g = new THREE.Group(), wide = 0.43; g.add(ring(o, -wide, wide, 0.012, road), pearls(o, wide), pearls(o, -wide)); const dashes = Math.round((o.rx + o.rz) * 6); for (let i = 0; i < dashes; i++) g.add(ring(o, -0.022, 0.022, 0.018, icing, i / dashes, (i + 0.5) / dashes, 6)); scene.add(g); return g; });
  // Start line, in icing and chocolate.
  const flag = own(drawn(64, 32, (g) => { for (let y = 0; y < 2; y++) for (let x = 0; x < 6; x++) { g.fillStyle = (x + y) % 2 ? '#fffaf0' : '#3a1a10'; g.fillRect((x * 64) / 6, y * 16, 11, 16); } })), start = new THREE.Mesh(own(new THREE.PlaneGeometry(0.84, 0.24)), own(new THREE.MeshStandardMaterial({ map: flag, roughness: 0.6 }))); start.rotation.x = -Math.PI / 2; start.position.set(TRACKS[0].x + TRACKS[0].rx, 0.02, TRACKS[0].z); start.receiveShadow = true; scene.add(start);

  // The chute: a hole with a clear wall round it and a lit rim.
  const dark = own(drawn(8, 64, (g) => { const f = g.createLinearGradient(0, 0, 0, 64); f.addColorStop(0, '#ff8fb8'); f.addColorStop(0.35, '#a12a58'); f.addColorStop(1, '#2a0716'); g.fillStyle = f; g.fillRect(0, 0, 8, 64); })), wall = own(new THREE.MeshBasicMaterial({ map: dark, side: THREE.DoubleSide })), rim = own(new THREE.MeshStandardMaterial({ color: '#ffe9a6', emissive: '#ffc93d', emissiveIntensity: 0.5, roughness: 0.3 })), clear = own(new THREE.MeshPhysicalMaterial({ color: '#dff6ff', transparent: true, opacity: 0.16, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2, x = CHUTE.x + Math.sin(a) * h, z = CHUTE.z + Math.cos(a) * h; const deep = add(new THREE.Mesh(own(new THREE.PlaneGeometry(2 * h, 2.4)), wall), x, -1.2, z); deep.rotation.y = a; const pane = add(new THREE.Mesh(own(new THREE.PlaneGeometry(2 * h, 0.5)), clear), x, 0.25, z); pane.rotation.y = a; const bar = solid(new THREE.CapsuleGeometry(0.05, 2 * h, 4, 10), rim, x, 0.5, z); bar.rotation.set(0, a, Math.PI / 2, 'YXZ'); solid(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 10), rim, CHUTE.x + (i & 1 ? h : -h), 0.25, CHUTE.z + (i & 2 ? h : -h)); }
  const arrow = new THREE.Shape([[0, -0.3], [0.27, 0], [0.11, 0], [0.11, 0.3], [-0.11, 0.3], [-0.11, 0], [-0.27, 0]].map(([x, y]) => new THREE.Vector2(x, y))), sign = add(new THREE.Mesh(own(new THREE.ExtrudeGeometry(arrow, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 })), rim), CHUTE.x, 1.4, CHUTE.z); sign.visible = false;

  // The case: candy cane posts, an enamel frame, rails for the claw, and bulbs.
  for (const x of [-W, W]) for (const z of [-D, D]) { solid(new THREE.CylinderGeometry(0.13, 0.13, ROOF, 20), caneMat(2, 9), x, ROOF / 2, z); solid(new THREE.SphereGeometry(0.2, 20, 14), pink, x, 0.05, z); }
  for (const z of [-D, D]) solid(rounded(2 * W + 0.5, 0.36, 0.3, 0.12), pink, 0, -0.12, z); for (const x of [-W, W]) solid(rounded(0.3, 0.36, 2 * D + 0.4, 0.12), pink, x, -0.12, 0);
  const front = solid(new THREE.BoxGeometry(2 * W + 0.3, 5, 0.2), pink, 0, -2.75, D); front.castShadow = false; const beams = [-D, D].map((z) => solid(rounded(2 * W + 0.6, 0.62, 0.34, 0.14), pink, 0, ROOF + 0.2, z)); for (const x of [-W, W]) solid(rounded(0.34, 0.62, 2 * D + 0.4, 0.14), pink, x, ROOF + 0.2, 0);
  const drip = solid(molded(Array.from({ length: 15 }, (_, i) => [-W + (i * 2 * W) / 14, -0.12 - 0.13 * Math.abs(Math.sin(i * 2.3)), 0, 0.33, 0.2 + 0.2 * Math.abs(Math.sin(i * 1.7)), 0.12] as [number, number, number, number, number, number]), 0.12, 110), cream, 0, 0.02, D + 0.1); drip.castShadow = false; drip.visible = !plain;
  const bulbs = new THREE.InstancedMesh(own(new THREE.SphereGeometry(0.075, 12, 10)), own(new THREE.MeshBasicMaterial({ toneMapped: false })), 21), bd = new THREE.Object3D(), bc = new THREE.Color(); for (let i = 0; i < 21; i++) { bd.position.set(-W + (i * 2 * W) / 20, ROOF + 0.2, D + 0.2); bd.updateMatrix(); bulbs.setMatrixAt(i, bd.matrix); } scene.add(bulbs);
  const rails = [-1, 1].map((s) => solid(new THREE.CylinderGeometry(0.05, 0.05, 2 * D, 10).rotateX(Math.PI / 2), chrome, s * (HALF_X + 0.35), ROOF - 0.25, 0)); rails.forEach((r) => (r.castShadow = false));
  const beam = solid(rounded(2 * HALF_X + 0.7, 0.12, 0.16, 0.05), chrome, 0, ROOF - 0.25, 0), trolley = solid(rounded(0.55, 0.3, 0.5, 0.1), pink, 0, ROOF - 0.35, 0); beam.castShadow = trolley.castShadow = false;
  const shine = new THREE.Mesh(own(new THREE.PlaneGeometry(2 * W, ROOF)), own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'varying vec2 v; void main(){ float d=v.x*1.3-v.y*0.8; float s=smoothstep(0.02,0.05,d)*smoothstep(0.17,0.14,d)+0.6*smoothstep(0.2,0.22,d)*smoothstep(0.26,0.24,d); gl_FragColor=vec4(1.0,1.0,1.0,0.055*s+0.012);}' }))); shine.position.set(0, ROOF / 2, D); scene.add(shine);

  const wafer = tiled('waffle.webp', 1.4), sweets = own(buildSweets(wafer));
  const hill: THREE.Object3D[] = [];
  if (!plain) {
  // The country inside the case: lollipop trees and gumdrop bushes at the back, out of the way of claw and carts.
  const caneTree = (() => { const pts = [[0, 0], [0, 0.5], [0, 1], [0.03, 1.2], [0.16, 1.36], [0.32, 1.33], [0.4, 1.15]].map(([x, y]) => new THREE.Vector3(x, y, 0)); return own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.07, 12)); })(), treeMat = caneMat(14, 1);
  for (const [x, z, turn, size] of [[-3.4, -2.75, 0.2, 1.1], [3.4, -2.7, 2.7, 1.25]] as const) { const t = new THREE.Mesh(caneTree, treeMat); t.castShadow = true; add(t, x, 0, z).rotation.y = turn; t.scale.setScalar(size); }
  ([['lolly', -2.6, -2.75, 1.7, 1], ['lolly', -1.7, -2.85, 1.25, 2], ['lolly', 2.6, -2.8, 1.5, 3]] as const).forEach(([c, x, z, size, n]) => { const o = sweets.make(c, n); o.scale.setScalar(size); add(o, x, 0, z).rotation.y = -x * 0.12; });
  // Dabs of cream with a cherry: nothing here looks like something to catch.
  const dab = own(new THREE.LatheGeometry([[0, 0], [0.42, 0], [0.47, 0.07], [0.42, 0.15], [0.34, 0.17], [0.36, 0.24], [0.3, 0.31], [0.23, 0.32], [0.24, 0.38], [0.16, 0.45], [0.08, 0.5], [0, 0.52]].map(([x, y]) => new THREE.Vector2(x, y)), 48)), red = own(new THREE.MeshPhysicalMaterial({ color: '#c3082f', roughness: 0.1, clearcoat: 1 })), ball = own(new THREE.SphereGeometry(0.11, 20, 14));
  { const p = dab.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.07 * Math.sin(Math.atan2(z, x) * 8 + y * 9); p.setX(i, x * k); p.setZ(i, z * k); } dab.computeVertexNormals(); }
  for (const [x, z, size] of [[-3.15, -2.2, 0.8], [3.35, -1.8, 0.9], [3.2, 2.45, 1], [2.45, 2.8, 0.7], [3.4, 1.5, 0.6], [-3.4, 0.5, 0.6], [-1.1, 2.85, 0.5], [0.5, -0.25, 1]]) { const g = new THREE.Group(), a = new THREE.Mesh(dab, cream), b = new THREE.Mesh(ball, red); b.position.y = 0.58; g.add(a, b); g.scale.setScalar(size); for (const m of [a, b]) m.castShadow = m.receiveShadow = true; if (x === 0.5) hill.push(g); add(g, x, 0, z); }

  }

  // The claw
  const claw = new THREE.Group(), hub = new THREE.Mesh(own(new THREE.SphereGeometry(0.21, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55)), pink), neck = new THREE.Mesh(own(new THREE.CylinderGeometry(0.15, 0.2, 0.16, 20)), chrome), fingers: THREE.Group[] = []; neck.position.y = -0.06; claw.add(hub, neck);
  const bend = own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0], [0.24, -0.14], [0.36, -0.42], [0.3, -0.72], [0.12, -0.9]].map(([x, y]) => new THREE.Vector3(x, y, 0))), 24, 0.036, 8)), nail = own(new THREE.SphereGeometry(0.066, 14, 10));
  for (let i = 0; i < 3; i++) { const f = new THREE.Group(), turn = new THREE.Group(), a = new THREE.Mesh(bend, chrome), b = new THREE.Mesh(nail, pink); b.position.set(0.12, -0.9, 0); f.add(a, b); f.position.y = -0.08; turn.rotation.y = (i * 2 * Math.PI) / 3 + 0.5; turn.add(f); claw.add(turn); fingers.push(f); }
  claw.traverse((o) => { o.castShadow = true; }); scene.add(claw);
  const cable = solid(new THREE.CylinderGeometry(0.022, 0.022, 1, 8), chrome);
  // Where it would come down: a ring of light on the ground.
  const spot = new THREE.Mesh(own(new THREE.PlaneGeometry(2, 2)), own(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { tint: { value: new THREE.Color('#ffffff') }, strong: { value: 1 } }, vertexShader: 'varying vec2 v; void main(){ v=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'uniform vec3 tint; uniform float strong; varying vec2 v; void main(){ float r=length(v), w=smoothstep(0.78,0.84,r)*smoothstep(0.98,0.92,r); float a=w*0.95+(1.0-smoothstep(0.0,0.84,r))*0.18+smoothstep(0.1,0.06,r)*0.8; gl_FragColor=vec4(tint, a*strong);}' }))); spot.rotation.x = -Math.PI / 2; spot.renderOrder = 2; scene.add(spot);

  // Paper and sugar in the air when the coin is won.
  const MANY = small ? 90 : 160, paper = new THREE.InstancedMesh(own(new THREE.PlaneGeometry(0.1, 0.06)), own(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4 })), MANY), pd = new THREE.Object3D(), bits = Array.from({ length: MANY }, (_, i) => ({ a: i * 2.4, r: 0.4 + ((i * 37) % 100) / 32, up: 3 + ((i * 53) % 100) / 40, spin: 3 + (i % 7) })); bits.forEach((_, i) => paper.setColorAt(i, bc.set(COLORS[i % COLORS.length]))); paper.frustumCulled = false; paper.visible = false; scene.add(paper);

  let level = -1, carts: { group: THREE.Group; wheels: THREE.Object3D[]; seat: THREE.Object3D; load: THREE.Object3D | null; candy: Candy | null; was: THREE.Vector3; bob: number }[] = [], open = 0.5, clock = 0, seenN = -1, party = 9, flying: THREE.Object3D | null = null, flyingOf = '';
  const views = look?.view ? [load(look.view)] : LEVELS.map((_, i) => load(`view${i + 1}.webp`)), size = { w: 1, h: 1 };
  const faces = new Map(Object.entries(look?.pictures ?? {}).map(([c, file]) => [c, load(isEmoji(file) ? emojiPicture(file) : file)])), thing = (c: Candy, n: number) => (faces.has(c) ? sweets.badge(c, faces.get(c)!) : sweets.make(c, n));
  const loadFor = (i: number, c: Candy) => { const o = thing(c, c === 'gumdrop' ? i * 2 + 1 : PAINT[c]); if (c === 'coin') o.scale.setScalar(1.08); return o; };
  /** Every sweet on show is in here, so that a new level can clear the last one's: left in the scene they would stand still beside the new ones. */
  const shown = new THREE.Group(); scene.add(shown);
  function lay(s: ClawState) {
    level = s.level; for (const c of carts) scene.remove(c.group); shown.clear(); flying = null; flyingOf = '';
    carts = levelOf(s).carts.map((_, i) => { const { body, wheels, seat } = sweets.cart(i), group = new THREE.Group(); group.add(body); scene.add(group); return { group, wheels, seat, load: null, candy: null, was: new THREE.Vector3(), bob: 0 }; });
    const two = levelOf(s).carts.some((c) => c.track === 1); lanes[1].visible = two; for (const o of hill) o.visible = !two; frame();
  }
  /** The picture behind, as large as it must be to fill the screen, its horizon above the bed. */
  function frame() { const t = views[Math.min(views.length - 1, Math.max(0, level))], img = t.image as HTMLImageElement | undefined; if (!img?.width) return; const a = size.w / size.h, b = img.width / img.height; if (a > b) { t.repeat.set(1, b / a); t.offset.set(0, 1 - b / a); } else { t.repeat.set(a / b, 1); t.offset.set((1 - a / b) / 2, 0); } scene.background = t; scene.backgroundIntensity = 0.92; }

  const v = new THREE.Vector3(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.3), ray = new THREE.Raycaster();
  const sit = (candy: Candy) => (candy === 'coin' ? 0.03 : 0) + CART_TOP - 0.03;
  /** A slow device draws fewer pixels first, then plain sweets without shadows. */
  function lessen() {
    const plain = detail.level === 'plain'; renderer.domElement.dataset.detail = detail.level; if (detail.level === 'full') return;
    renderer.setPixelRatio(plain ? 0.6 : Math.min(1, window.devicePixelRatio)); if (plain) { lamp.castShadow = false; plainSurfaces(scene); }
  }
  lessen();
  return {
    ready: Promise.all(loads).then(() => undefined),
    point(nx, ny) { ray.setFromCamera(new THREE.Vector2(nx, ny), camera); return ray.ray.intersectPlane(plane, v) ? { x: v.x, z: v.z } : { x: 0, z: 0 }; },
    resize(w, h) {
      size.w = w; size.h = h; renderer.setSize(w, h, false); camera.aspect = w / h; const tall = w < h, look = new THREE.Vector3(0, tall ? 1.5 : 2.0, 0.1), from = new THREE.Vector3(0, tall ? 0.95 : 0.5, 1).normalize(); beams[1].visible = bulbs.visible = shine.visible = !tall;
      // As near as it can be with the whole bed, and the claw at its highest, inside the picture. Room is left for the words above and the button below.
      const box = [-W, W].flatMap((x) => [[x, 0, D], [x, tall ? 0 : TOP + 0.5, D], [x, 0, -D], [x, TOP + 0.5, -D]]), side = tall ? 0.99 : 0.97, top = tall ? 0.8 : 0.99, low = tall ? -0.62 : -0.84;
      for (let d = 6; d < 40; d += 0.1) { camera.position.copy(look).addScaledVector(from, d); camera.lookAt(look); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); if (box.every(([x, y, z]) => { v.set(x, y, z).project(camera); return Math.abs(v.x) < side && v.y < top && v.y > low; })) break; }
      frame();
    },
    render(s, dt, goal) {
      clock += dt; if (level !== s.level || carts.length !== s.on.length) { lay(s); if (detail.level === 'plain') plainSurfaces(scene); }
      if (s.n !== seenN) { if (s.event === 'won' && s.n > seenN) party = 0; seenN = s.n; } party += dt;
      const l = levelOf(s), at = tip(s), headY = s.y + 0.5;
      carts.forEach((c, i) => {
        const p = cartAt(l, i, s.time), moved = Math.hypot(p.x - c.was.x, p.z - c.was.z); c.group.position.set(p.x, 0.02 + (calm ? 0 : Math.sin(clock * 17 + i * 2) * 0.004), p.z); c.group.rotation.y = p.turn; if (moved < 0.5) for (const w of c.wheels) w.rotation.x += moved / 0.155; c.was.set(p.x, 0, p.z);
        const want = s.on[i]; if (want !== c.candy) { if (c.load) shown.remove(c.load); c.load = want ? loadFor(i, want) : null; c.candy = want; c.bob = 0; if (c.load) shown.add(c.load); } c.bob += dt;
        if (!c.load) return;
        if (s.held === i) { const tall = CANDY[want!].tall; c.load.position.set(at.x, headY - 0.28 - tall, at.z); c.load.rotation.set(s.sz + Math.sin(clock * 21) * s.slip * 0.13, c.load.rotation.y, -s.sx + Math.cos(clock * 17) * s.slip * 0.13); c.load.position.y -= s.slip * 0.24; c.load.scale.setScalar(want === 'coin' ? 1.08 : 1); }
        else { const fresh = Math.min(1, c.bob / 0.3); c.load.position.set(p.x - Math.sin(p.turn) * 0.13, sit(want!) + (1 - fresh) * 0.3, p.z - Math.cos(p.turn) * 0.13); c.load.rotation.set(0, faces.has(want!) ? (calm ? 0 : Math.sin(clock * 1.6 + i) * 0.35) - p.x * 0.09 : want === 'coin' ? clock * 1.8 : p.turn * 0.35 + (i % 3 - 1) * 0.3, 0); c.load.scale.setScalar((want === 'coin' ? 1.08 : 1) * (0.6 + 0.4 * fresh)); }
      });
      // What is falling: straight down the chute, or down and back to its cart in one hop.
      const key = s.loose ? `${s.loose.cart}${s.loose.candy}` : ''; if (key !== flyingOf) { if (flying) shown.remove(flying); flying = s.loose ? loadFor(s.loose.cart, s.loose.candy) : null; flyingOf = key; if (flying) shown.add(flying); }
      if (flying && s.loose) { const f = s.loose, tall = CANDY[f.candy].tall, from = f.y + 0.72 - tall; if (f.home) flying.position.set(f.x + (CHUTE.x - f.x) * Math.min(1, f.t * 2.4), Math.max(-3, from - 6 * f.t * f.t * (f.t > 0.1 ? 1.4 : 1)), f.z + (CHUTE.z - f.z) * Math.min(1, f.t * 2.4)); else { const k = f.t / FALL, land = 0.42, to = cartAt(l, f.cart, s.time); if (k < land) flying.position.set(f.x, from * (1 - (k / land) ** 2), f.z); else { const m = (k - land) / (1 - land); flying.position.set(f.x + (to.x - f.x) * m, CART_TOP * m + Math.sin(Math.PI * m) * 1.1, f.z + (to.z - f.z) * m); } } flying.rotation.set(f.t * 3, f.t * 2, 0); }

      const px = s.x, pz = s.z; beam.position.z = pz; trolley.position.set(px, ROOF - 0.35, pz);
      claw.position.set(at.x, headY, at.z); claw.rotation.set(s.sz, 0, -s.sx); const topY = ROOF - 0.45, len = Math.hypot(at.x - px, topY - headY - 0.15, at.z - pz); cable.position.set((px + at.x) / 2, (topY + headY + 0.15) / 2, (pz + at.z) / 2); cable.scale.y = len; cable.quaternion.setFromUnitVectors(v.set(0, 1, 0), new THREE.Vector3(px - at.x, topY - headY - 0.15, pz - at.z).normalize());
      const wide = s.phase === 'down' ? 0.62 : s.held !== null ? 0.16 : s.phase === 'up' ? -0.05 : 0.3; open += (wide - open) * Math.min(1, dt * (s.phase === 'up' ? 16 : 8)); for (const f of fingers) f.rotation.z = open;
      const aim = s.phase === 'aim', carry = s.phase === 'carry', good = carry ? overChute(at) : aim && s.level < 2 && wouldCatch(s) !== null, m = spot.material as THREE.ShaderMaterial; spot.visible = aim || carry || s.phase === 'down'; spot.position.set(at.x, 0.06, at.z); spot.scale.setScalar(l.reach); m.uniforms.tint.value.set(good ? '#3dff7c' : '#ffffff'); m.uniforms.strong.value = carry ? 0.55 : 1;
      if (goal && aim) spot.position.y = 0.065;
      const pulse = calm ? 0.6 : 0.5 + 0.5 * Math.sin(clock * 5); rim.emissiveIntensity = carry ? 1 + pulse * 1.6 : 0.45; sign.visible = carry; sign.position.y = 1.35 + (calm ? 0 : pulse * 0.16);
      for (let i = 0; i < 21; i++) { const lit = calm || party < 4 ? (Math.floor(clock * 6) + i) % 2 === 0 || calm : (Math.floor(clock * 2) + i) % 3 !== 0; bulbs.setColorAt(i, bc.set(lit ? '#fff2b8' : '#d98a4a')); } bulbs.instanceColor!.needsUpdate = true;
      paper.visible = party < 5 && !calm; if (paper.visible) { bits.forEach((b, i) => { const y = 0.4 + b.up * party * 1.5 - 1.6 * party * party + (i % 5) * 0.2; pd.position.set(CHUTE.x + 1.7 + Math.cos(b.a) * b.r * Math.min(1.3, party * 1.6), Math.max(0.03, y), CHUTE.z - 1.2 + Math.sin(b.a) * b.r * 0.8 * Math.min(1.3, party * 1.6)); pd.rotation.set(party * b.spin, b.a + party * 2, 0); if (y <= 0.03) pd.rotation.set(-Math.PI / 2, 0, b.a); pd.updateMatrix(); paper.setMatrixAt(i, pd.matrix); }); paper.instanceMatrix.needsUpdate = true; }
      if (detail.frame(dt)) lessen();
      renderer.render(scene, camera);
    },
    sweets: () => shown.children.length,
    icons() {
      const little = new THREE.Scene(), eye = new THREE.PerspectiveCamera(24, 1, 0.1, 10), out = {} as Record<Candy, string>, keep = renderer.getPixelRatio(); little.environment = env.texture; little.environmentIntensity = 0.4; little.add(new THREE.HemisphereLight('#fff', '#d9a', 0.5)); const l = new THREE.DirectionalLight('#fff', 1.3); l.position.set(-1, 3, 3); little.add(l); renderer.setPixelRatio(1); renderer.setSize(96, 96, false);
      for (const c of Object.keys(CANDY) as Candy[]) { const o = thing(c, PAINT[c]), tall = CANDY[c].tall; o.rotation.y = 0.35; little.add(o); eye.position.set(0, tall * 0.5 + 0.35, tall * 2.9); eye.lookAt(0, tall * 0.5, 0); renderer.render(little, eye); out[c] = canvas.toDataURL('image/webp', 0.9); little.remove(o); }
      renderer.setPixelRatio(keep); renderer.setSize(size.w, size.h, false); return out;
    },
    dispose() { for (const o of owned) o.dispose(); renderer.dispose(); },
  };
}

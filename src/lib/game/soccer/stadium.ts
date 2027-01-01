/**
 * What the shootout looks like (F315): a floodlit stadium seen from behind the ball, from one fixed place. The pitch,
 * goal, net and ball are three-dimensional. The stand full of people and the keeper are pictures, made by the image and
 * video models of this project, standing where they belong. Rules are in shootout.ts; this only draws them.
 */
import * as THREE from 'three';
import { isEmoji } from '$lib/game/maker/plan';
import { emojiPicture } from '$lib/game/picture';
import { at } from '../alone/files';
import { BALL_R, CROSSBAR, GOAL_HALF_WIDTH, NET_DEEP, path, specOf, type ShootoutState } from './shootout';
import { KEEPER, frameOf } from './keeper';

const AT = '/assets/soccer/';
export interface Stadium { render(s: ShootoutState, dt: number, sure: boolean): void; /** Where on the goal a point of the screen (-1..1) is. */ point(nx: number, ny: number): { x: number; y: number }; resize(w: number, h: number): void; dispose(): void; readonly ready: Promise<void> }

/** White lines on the grass, soft at the edges as paint is. World x and z in metres; the goal line is z = 0. */
const LINES = /* glsl */ `
  float seg(float d, float a, float lo, float hi){ return smoothstep(0.075,0.045,abs(d)) * smoothstep(lo-0.03,lo+0.03,a) * smoothstep(hi+0.03,hi-0.03,a); }
  float chalk(vec2 p){
    float x = abs(p.x), z = p.y, m = seg(z, x, -1.0, 40.0);
    m = max(m, seg(z-5.5, x, -1.0, 9.16)); m = max(m, seg(x-9.16, z, 0.0, 5.5));
    m = max(m, seg(z-16.5, x, -1.0, 20.16)); m = max(m, seg(x-20.16, z, 0.0, 16.5));
    return max(m, smoothstep(0.13,0.1,length(p-vec2(0.0,SPOTZ))));
  }`;

/** A soccer ball: 12 black patches and 20 white ones, with the seams pressed in. */
function ballMaps(): { map: THREE.DataTexture; bump: THREE.DataTexture } {
  const g = (1 + Math.sqrt(5)) / 2, five: THREE.Vector3[] = [], six: THREE.Vector3[] = [];
  for (const a of [-1, 1]) for (const b of [-g, g]) five.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
  five.forEach((v) => v.normalize());
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) if (five[i].dot(five[j]) > 0.4 && five[j].dot(five[k]) > 0.4 && five[i].dot(five[k]) > 0.4) six.push(five[i].clone().add(five[j]).add(five[k]).normalize());
  const W = 1024, H = 512, color = new Uint8Array(W * H * 4), bump = new Uint8Array(W * H * 4), d = new THREE.Vector3();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = ((H - 0.5 - y) / H) * Math.PI, u = ((x + 0.5) / W) * Math.PI * 2; d.set(-Math.cos(u) * Math.sin(v), Math.cos(v), Math.sin(u) * Math.sin(v));
    let a = 9, b = 9, black = false; // angles to the nearest two patches; a pentagon is a little smaller than a hexagon
    for (let i = 0; i < 32; i++) { const p = i < 12, q = Math.acos(Math.min(1, d.dot(p ? five[i] : six[i - 12]))) + (p ? 0.055 : 0); if (q < a) { b = a; a = q; black = p; } else if (q < b) b = q; }
    const seam = Math.min(1, (b - a) / 0.045), scuff = 0.96 + 0.04 * Math.sin(x * 12.9898 + y * 78.233), i = (y * W + x) * 4, c = (black ? 26 : 240) * (0.55 + 0.45 * seam) * scuff;
    color.set([c, c, black ? c + 3 : c * 0.985, 255], i); const h = 255 * Math.sqrt(seam); bump.set([h, h, h, 255], i);
  }
  const t = (a: Uint8Array, s: THREE.ColorSpace) => { const m = new THREE.DataTexture(a, W, H); m.colorSpace = s; m.wrapS = THREE.RepeatWrapping; m.magFilter = THREE.LinearFilter; m.minFilter = THREE.LinearMipmapLinearFilter; m.generateMipmaps = true; m.anisotropy = 8; m.needsUpdate = true; return m; };
  return { map: t(color, THREE.SRGBColorSpace), bump: t(bump, THREE.NoColorSpace) };
}

/** The net: strings between knots. A ball pushes the knots back, and they swing. */
function buildNet() {
  const W = GOAL_HALF_WIDTH, H = CROSSBAR, TOP = 0.9, MESH = 0.12;
  type Sheet = { cols: number; rows: number; at: (u: number, v: number) => [number, number, number] };
  const sheets: Sheet[] = [
    { cols: Math.round((2 * W) / MESH), rows: 22, at: (u, v) => [-W + 2 * W * u, H * v, -NET_DEEP + (NET_DEEP - TOP) * v ** 1.6] },
    { cols: Math.round((2 * W) / MESH), rows: 8, at: (u, v) => [-W + 2 * W * u, H - 0.05 * Math.sin(Math.PI * v), -TOP * v] },
    ...[-1, 1].map((s): Sheet => ({ cols: 14, rows: 22, at: (u, v) => [s * W, H * v, -(NET_DEEP + (TOP - NET_DEEP) * v ** 1.6) * u] })),
  ];
  const rest: number[] = [], index: number[] = [];
  for (const { cols, rows, at } of sheets) { const from = rest.length / 3; for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { rest.push(...at(i / cols, j / rows)); const n = from + j * (cols + 1) + i; if (i < cols) index.push(n, n + 1); if (j < rows) index.push(n, n + cols + 1); } }
  const geometry = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(rest), 3); geometry.setAttribute('position', pos); geometry.setIndex(index);
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#f4f7fa', transparent: true, opacity: 0.5 })); lines.frustumCulled = false;
  let hit = { x: 0, y: 1, push: 0 }, since = 9;
  return {
    lines,
    strike(x: number, y: number, push: number) { hit = { x, y, push }; since = 0; },
    swing(dt: number) {
      if (since > 3) return; since += dt;
      const k = hit.push * (since < 0.12 ? since / 0.12 : Math.exp(-(since - 0.12) * 2.2) * Math.cos((since - 0.12) * 9)), a = pos.array as Float32Array;
      for (let i = 0; i < rest.length; i += 3) { const d = (rest[i] - hit.x) ** 2 + (rest[i + 1] - hit.y) ** 2, near = Math.min(1, -rest[i + 2] / 0.5); a[i + 2] = rest[i + 2] - k * near * Math.exp(-d / 0.7); a[i + 1] = rest[i + 1] - k * 0.12 * near * Math.exp(-d / 3); }
      pos.needsUpdate = true;
    },
  };
}

/** The lit boards behind the goal. */
function boards(words: readonly string[]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 64; const g = c.getContext('2d')!;
  const back = g.createLinearGradient(0, 0, 2048, 0); for (let i = 0; i <= 4; i++) back.addColorStop(i / 4, i % 2 ? '#0c6f68' : '#062b33'); g.fillStyle = back; g.fillRect(0, 0, 2048, 64);
  g.fillStyle = '#eafffb'; g.font = '800 40px system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; words.forEach((t, i) => g.fillText(t, 256 + i * 512, 34, 480));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

/** Another place for the same game (F294.9): what is behind the goal, the ground, and a picture on the ball. */
export interface StadiumLook { view: string; ground: string; ball: string | null; words: readonly string[] }
export function buildStadium(canvas: HTMLCanvasElement, calm: boolean, look: StadiumLook | null = null): Stadium {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700, renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(small ? 1.75 : 2, window.devicePixelRatio)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, 0.1, 120); scene.background = new THREE.Color('#05070b');
  const loads: Promise<unknown>[] = [], loader = new THREE.TextureLoader(), owned: { dispose(): void }[] = [];
  const load = (file: string, space: THREE.ColorSpace = THREE.SRGBColorSpace) => {
    let done = () => {}, lost = (_: unknown) => {}; loads.push(new Promise<void>((ok, no) => { done = ok; lost = no; }));
    const t = loader.load(at(/^(\/|data:|blob:)/.test(file) ? file : AT + file), () => done(), undefined, (e) => lost(e)); t.colorSpace = space; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); owned.push(t); return t;
  };

  // Light: four floodlight towers, of which the nearest two throw shadows, and what comes back from the stands.
  scene.add(new THREE.HemisphereLight('#b9cbe0', '#29401f', 0.75));
  for (const [x, z, power, throws] of [[-26, 14, 1.9, true], [26, 14, 1.9, true], [-24, -20, 0.8, false], [24, -20, 0.8, false]] as const) {
    const l = new THREE.DirectionalLight('#f3f7ff', power); l.position.set(x, 26, z); l.target.position.set(0, 0, 4); scene.add(l, l.target);
    if (throws) { l.castShadow = true; l.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); Object.assign(l.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 5, far: 60 }); l.shadow.camera.updateProjectionMatrix(); l.shadow.bias = -0.0006; l.shadow.radius = 3; owned.push(l.shadow); }
  }

  // Grass
  const spot = { value: 11 }, clock = { value: 0 }, joy = { value: 0 };
  const color = load(look?.ground ?? 'grass-color.webp'), normal = load('grass-normal.webp', THREE.NoColorSpace), rough = load('grass-rough.webp', THREE.NoColorSpace);
  for (const t of [color, normal, rough]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(50, 35); } if (look) { color.wrapS = color.wrapT = THREE.MirroredRepeatWrapping; color.repeat.set(22, 15.4); }
  const turf = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, normalScale: new THREE.Vector2(1.1, 1.1), roughnessMap: rough, color: look ? '#ffffff' : '#cfe0b8' }); if (look) { turf.normalMap = turf.roughnessMap = null; turf.roughness = 0.9; turf.bumpMap = color; turf.bumpScale = 3; }
  turf.onBeforeCompile = (s) => {
    s.uniforms.SPOTZ = spot; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position,1.0)).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vGround; uniform float SPOTZ;\n${LINES}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 near = texture2D(map, vMapUv).rgb, wide = texture2D(map, vMapUv * 0.137 + 0.31).rgb;
        diffuseColor.rgb *= near${look ? '' : ' * mix(vec3(1.0), wide / 0.19, 0.35)'};
        float mown = smoothstep(-0.04, 0.04, sin(vGround.y * 3.14159 / 2.75)); diffuseColor.rgb *= mix(${look ? '0.94, 1.06' : '0.8, 1.14'}, mown);
        float paint = chalk(vGround) * smoothstep(0.02, 0.16, near.g + 0.06); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86), paint * 0.9);`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(100, 70), turf); ground.rotation.x = -Math.PI / 2; ground.position.z = 18; ground.receiveShadow = true; scene.add(ground);
  // Blades that stand up, where the eye is near enough to see them.
  const many = small ? 16000 : 42000, blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.0035, 0, 0, 0.0035, 0, 0, 0, 1, 0.012, 0.0035, 0, 0, -0.0035, 0, 0, 0, 1, 0.012], 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2], 3));
  const blades = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }), many), o = new THREE.Object3D(), tint = new THREE.Color();
  for (let i = 0; i < many; i++) {
    const near = Math.random() ** 0.8, z = 15.6 - near * 9, x = (Math.random() - 0.5) * (1.6 + (16.6 - z) * 1.1); o.position.set(x, 0, z); o.rotation.set((Math.random() - 0.5) * 0.7, Math.random() * 6.3, (Math.random() - 0.5) * 0.7); o.scale.set(1, (0.02 + Math.random() * 0.022) * Math.min(1, 0.15 + (1 - near) * 2.2), 1); o.updateMatrix(); blades.setMatrixAt(i, o.matrix);
    const stripe = Math.sin((z * Math.PI) / 2.75) > 0 ? 1.1 : 0.8; blades.setColorAt(i, tint.setRGB((0.13 + Math.random() * 0.06) * stripe, (0.24 + Math.random() * 0.1) * stripe, 0.05 * stripe));
  }
  blades.receiveShadow = true; if (!look) scene.add(blades); else owned.push(blade, blades.material as THREE.Material);

  // The stand, its people never quite still, and wild after a goal.
  const standAt = { z: -9, y: 0.7, w: 21, h: 21 * (880 / 1536) }, people = (file: string) => new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    uniforms: { map: { value: load(file) }, time: clock, joy }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float time, joy; varying vec2 v;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      void main(){
        vec2 uv = v, cells = vec2(96.0, 46.0), id = floor(uv * cells), f = fract(uv * cells); float r = h(id);
        float seats = smoothstep(0.0,0.03,v.y) * smoothstep(0.86,0.8,v.y), hold = f.x*(1.0-f.x)*f.y*(1.0-f.y)*16.0;
        float move = sin(time * (2.0 + r * 3.0 + joy * 7.0) + r * 40.0) * (0.0008 + joy * 0.0022) * hold * seats; uv += vec2(move * 0.45, move);
        vec3 c = texture2D(map, uv).rgb;
        float flash = step(0.9985 - joy * 0.006, h(id + floor(time * 9.0))) * seats * smoothstep(0.42, 0.0, length(f - 0.5));
        c = mix(vec3(dot(c, vec3(0.3,0.59,0.11))), c, 0.88) * 0.84 + vec3(0.006,0.01,0.018);
        gl_FragColor = vec4(min(vec3(1.0), c + flash * vec3(1.0,1.05,1.15)), 1.0);
        #include <colorspace_fragment>
      }` });
  if (look) {
    const backdrop = load(look.view); // cut to the middle, so that a square picture is not stretched
    void loads.at(-1)!.then(() => { const i = backdrop.image as HTMLImageElement, k = i.width / i.height / (46 / 27.6); if (k > 1) { backdrop.repeat.set(1 / k, 1); backdrop.offset.set((1 - 1 / k) / 2, 0); } else { backdrop.repeat.set(1, k); backdrop.offset.set(0, (1 - k) / 2); } }, () => {});
    const place = new THREE.Mesh(new THREE.PlaneGeometry(46, 27.6), new THREE.MeshBasicMaterial({ map: backdrop, color: '#e8e8e8' })); place.position.set(0, 5.6, -12); scene.add(place); }
  else {
  const middle = people('stand.webp'), beside = people('stand2.webp'), column = new THREE.MeshStandardMaterial({ color: '#59616a', roughness: 0.9 });
  for (const side of [-3, -2, -1, 0, 1, 2, 3]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(standAt.w, standAt.h), side % 2 ? beside : middle); m.position.set(side * standAt.w, standAt.y + standAt.h / 2, standAt.z); if (side < 0) m.scale.x = -1; scene.add(m); }
  for (const x of [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.55, standAt.h, 0.5), column); m.position.set(x * standAt.w, standAt.y + standAt.h / 2, standAt.z + 0.2); scene.add(m); }
  }
  const sign = boards(look?.words ?? ['RECKONS.AI', 'PLAY FAIR', 'RECKONS.AI', 'AIM · HOLD · LET GO']), board = new THREE.Mesh(new THREE.PlaneGeometry(120, 1), new THREE.MeshBasicMaterial({ map: sign, toneMapped: false, color: '#c4c4c4' })); sign.repeat.set(5, 1); board.position.set(0, 0.5, -6.5); scene.add(board);
  const shine = new THREE.Mesh(new THREE.PlaneGeometry(120, 3), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'varying vec2 v; void main(){ gl_FragColor=vec4(0.1,0.6,0.55, 0.2*v.y*v.y);}' })); shine.rotation.x = -Math.PI / 2; shine.position.set(0, 0.012, -5); scene.add(shine);

  // Goal
  const white = new THREE.MeshPhysicalMaterial({ color: '#f6f8fa', roughness: 0.3, clearcoat: 0.6 }), R = 0.06;
  const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material = white) => { const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 20), m); t.position.copy(a).lerp(b, 0.5); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); t.castShadow = t.receiveShadow = true; scene.add(t); };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), X = GOAL_HALF_WIDTH + R, grey = new THREE.MeshStandardMaterial({ color: '#aeb6bf', roughness: 0.5, metalness: 0.4 });
  for (const s of [-1, 1]) { bar(V(s * X, 0, 0), V(s * X, CROSSBAR + R * 2, 0), R); bar(V(s * X, CROSSBAR + R, 0), V(s * X, CROSSBAR, -0.9), 0.02, grey); bar(V(s * X, 0.02, 0), V(s * X, 0.02, -NET_DEEP), 0.02, grey); }
  bar(V(-X - R, CROSSBAR + R, 0), V(X + R, CROSSBAR + R, 0), R); bar(V(-X, 0.02, -NET_DEEP), V(X, 0.02, -NET_DEEP), 0.02, grey);
  const net = buildNet(); scene.add(net.lines);

  // Ball
  const skin = ballMaps(); owned.push(skin.map, skin.bump);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 48, 32), new THREE.MeshPhysicalMaterial({ map: skin.map, bumpMap: skin.bump, bumpScale: 1.4, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 })); ball.castShadow = true; ball.rotation.set(0.5, 0.4, 0); scene.add(ball);

  // A picture on the ball: a large round sticker, front and back.
  if (look?.ball) { ball.rotation.set(-0.12, 0, 0); const face = load(isEmoji(look.ball) ? emojiPicture(look.ball) : look.ball); for (let i = 0; i < 2; i++) { const g = new THREE.SphereGeometry(BALL_R * 1.012, 24, 16, 0, Math.PI * 2, 0, 1.15), p = g.attributes.position, uv = g.attributes.uv as THREE.BufferAttribute; for (let k = 0; k < p.count; k++) uv.setXY(k, 0.5 + p.getX(k) / (BALL_R * 1.7), 0.5 - p.getZ(k) / (BALL_R * 1.7)); const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.4, clearcoat: 0.4 })); m.rotation.set(Math.PI / 2, i * Math.PI, 0, 'YXZ'); ball.add(m); } }

  // Keeper: one picture out of a sheet, turned to the camera.
  const sheet = load(KEEPER.file); sheet.repeat.set(1 / KEEPER.cols, 1 / KEEPER.rows);
  const keeper = new THREE.Mesh(new THREE.PlaneGeometry(KEEPER.wide, KEEPER.high), new THREE.MeshStandardMaterial({ map: sheet, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.8, emissive: '#ffffff', emissiveMap: sheet, emissiveIntensity: 0.22 })); keeper.castShadow = true; scene.add(keeper);

  // The dark under a thing that stands or lies on the grass.
  const soft = () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { k: { value: 0.5 } }, vertexShader: 'varying vec2 v; void main(){ v=uv-0.5; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'varying vec2 v; uniform float k; void main(){ gl_FragColor=vec4(0.0,0.02,0.0, k*smoothstep(0.5,0.05,length(v)));}' })); m.rotation.x = -Math.PI / 2; scene.add(m); return m; };
  const underBall = soft(), underKeeper = soft();

  // Aim: a ring on the goal, and the way there.
  const ring = new THREE.Group(), ink = new THREE.MeshBasicMaterial({ color: '#ffd84a', transparent: true, depthTest: false, toneMapped: false });
  ring.add(new THREE.Mesh(new THREE.RingGeometry(0.2, 0.245, 48), ink), new THREE.Mesh(new THREE.CircleGeometry(0.045, 20), ink)); for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.12), ink); m.position.set(Math.sin((i * Math.PI) / 2) * 0.29, Math.cos((i * Math.PI) / 2) * 0.29, 0); m.rotation.z = -(i * Math.PI) / 2; ring.add(m); } ring.renderOrder = 5; scene.add(ring);
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe58a', transparent: true, opacity: 0.75, toneMapped: false }), 14); dots.frustumCulled = false; scene.add(dots);

  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), ray = new THREE.Raycaster(), hitAt = new THREE.Vector3(), turn = new THREE.Quaternion(), axis = new THREE.Vector3();
  let aspect = 1, was: ShootoutState | null = null, level = -1;
  /** One place to look from; farther back on a tall screen, so that the whole goal is always in view. */
  const place = (startZ: number) => {
    const back = startZ + (aspect < 0.8 ? 4.6 : 5.5), wide = Math.atan((GOAL_HALF_WIDTH + 1.15) / back), tall = 2 * Math.atan(Math.tan(wide) / aspect);
    camera.aspect = aspect; camera.fov = THREE.MathUtils.radToDeg(Math.max(tall, THREE.MathUtils.degToRad(38))); camera.position.set(0, aspect < 0.8 ? 1.75 : 1.5, back); camera.lookAt(0, aspect < 0.8 ? 1.9 : 1.1, 0); camera.updateProjectionMatrix();
  };
  return {
    ready: Promise.all(loads).then(() => undefined),
    point(nx, ny) { ray.setFromCamera(new THREE.Vector2(nx, ny), camera); return ray.ray.intersectPlane(plane, hitAt) ? { x: hitAt.x, y: hitAt.y } : { x: 0, y: 1 }; },
    resize(w, h) { renderer.setSize(w, h, false); aspect = w / Math.max(1, h); level = -1; },
    render(s, dt, sure) {
      if (s.level !== level) { level = s.level; const z = specOf(s).startZ; spot.value = z; place(z); }
      clock.value += calm ? dt * 0.25 : dt; sign.offset.x = calm ? 0 : clock.value * 0.012;
      const glad = s.phase === 'after' && s.lastResult === 'goal' ? 1 : s.phase === 'final' && s.goals >= specOf(s).target ? 0.8 : 0; joy.value += (glad * (calm ? 0.25 : 1) - joy.value) * Math.min(1, dt * (glad ? 7 : 1.2));
      if (s.phase === 'after' && s.lastResult === 'goal' && was && was.ball.z > -NET_DEEP + 0.4 && s.ball.z <= -NET_DEEP + 0.4) net.strike(s.ball.x, s.ball.y, 0.75);
      net.swing(dt);
      ball.position.set(s.ball.x, s.ball.y, s.ball.z);
      const v = Math.hypot(s.ball.vx, s.ball.vz); if (v > 0.01) { axis.set(s.ball.vz / v, 0, -s.ball.vx / v); ball.quaternion.premultiply(turn.setFromAxisAngle(axis, (Math.min(v, 14) * dt) / BALL_R * (s.phase === 'flight' ? 0.35 : 1))); }
      const f = frameOf(s, clock.value); sheet.offset.set((f.cell % KEEPER.cols) / KEEPER.cols, 1 - (Math.floor(f.cell / KEEPER.cols) + 1) / KEEPER.rows);
      keeper.scale.x = f.flip ? -1 : 1; keeper.position.set(f.x, f.y, 0.35); keeper.rotation.z = f.lean;
      underBall.position.set(s.ball.x, 0.014, s.ball.z); underBall.scale.setScalar(0.3 + s.ball.y * 0.4); (underBall.material as THREE.ShaderMaterial).uniforms.k.value = 0.75 / (1 + s.ball.y * 3);
      underKeeper.position.set(f.x, 0.013, 0.3); underKeeper.scale.set(2.1, 0.9, 1);
      const aiming = s.phase === 'aim' || s.phase === 'charge'; ring.visible = aiming; dots.visible = aiming && sure;
      if (aiming) {
        ring.position.set(s.target.x, s.target.y, 0.02); ring.scale.setScalar(s.phase === 'charge' ? 0.85 : 1 + (calm ? 0 : Math.sin(clock.value * 4) * 0.06));
        path(s, 14).slice(1).forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, 0, 0); o.scale.setScalar(0.7 + 0.06 * (14 - i)); o.updateMatrix(); dots.setMatrixAt(i, o.matrix); }); dots.count = 14; dots.instanceMatrix.needsUpdate = true;
      }
      was = s; renderer.render(scene, camera);
    },
    dispose() { scene.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); for (const k of [m.material].flat()) k?.dispose(); }); owned.forEach((x) => x.dispose()); sign.dispose(); renderer.dispose(); },
  };
}

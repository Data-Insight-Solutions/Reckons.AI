import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import oceanImage from '../../../../static/generated/lighthouse-island/image.webp?inline';
import { OBJECTS, type Effect, type ObjectKind, type Spell } from '../spells/registry';
import { startObjective, stepObjective, type ObjectiveEvent, type ObjectiveKind, type ObjectiveState, type RemovalCause } from '../spells/objectives';
import type { SpellSettings } from '../spells/settings';
import { SCENES, type SceneSpec } from '../spells/scenes';

export interface GameView {
  objective: ObjectiveState; selected: string | null; selectedKind: ObjectKind | null;
  objects: { id: string; kind: ObjectKind; iri?: string; environmental: boolean; position: { x: number; y: number; z: number }; scale: number; frozen: boolean; levitated: boolean; solid: boolean }[];
  power: number; shieldSeconds: number; playing: boolean;
}
export interface GameOptions {
  settings: SpellSettings;
  scene?: SceneSpec;
  onChange(view: GameView): void;
  onCast(spell: Spell): void;
  onTargetTap?(): void;
}
interface BodyObject {
  id: string; kind: ObjectKind; role: 'balloon' | 'hazard' | 'prop'; body: RAPIER.RigidBody;
  collider: RAPIER.Collider; mesh: THREE.Group; age: number; buoyancy: number;
  levitated: boolean; frozen: boolean; anchor: THREE.Vector3; iri?: string; environmental: boolean; scale: number;
}
let rapierReady: Promise<void> | undefined;
const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
const fixedStep = 1 / 60;

/** Loaded only by /interact. Objects, effect functions and objective reducers are independent content slots. */
export async function createSpellGame(host: HTMLElement, options: GameOptions) {
  await (rapierReady ??= RAPIER.init()); // compat embeds WASM; never downloads physics from a CDN
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const space = options.scene ?? SCENES.room;
  renderer.domElement.dataset.runtime = 'spell-canvas-runtime';
  renderer.domElement.setAttribute('aria-label', `${space.title}. Tap to select; drag to move an object.`);
  renderer.domElement.style.touchAction = 'none'; // the canvas owns dragging; the surrounding controls use manipulation
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(space.sky);
  scene.fog = new THREE.Fog(space.sky, 16, 35);
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 50);
  camera.position.set(0, 6, 12);
  camera.lookAt(0, 3.1, 0);
  const world = new RAPIER.World(vec(0, -4.5, 0));
  world.timestep = fixedStep;
  const events = new RAPIER.EventQueue(true);
  let settings = { ...options.settings }, disposed = false, playing = false, paused = false;
  let sequence = 0, selected: string | null = null, frame = 0, previous = 0, accumulator = 0, time = 0, droppedAt = -5;
  let shieldUntil = 0, glowUntil = 0, publishAt = 0;
  // POWER / CHARGE SLOT: the next game's kick consumes this same normalized power and raycast aim.
  let power = 0.5, charging = false;
  const aim = new THREE.Vector3(0, 1, -0.3).normalize();
  const objects = new Map<string, BodyObject>(), handles = new Map<number, string>();
  let objective = startObjective('keepy-uppy', []);
  const particles: { points: THREE.Points; velocity: Float32Array; life: number }[] = [];
  const animatedCandles: THREE.Group[] = [];
  const projectiles: { mesh: THREE.Mesh; origin: THREE.Vector3; destination: THREE.Vector3; target: string; age: number }[] = [];
  let drag: { id: string; pointer: number; startX: number; startY: number; moved: boolean; frozen: boolean; offset: THREE.Vector3; plane: THREE.Plane } | null = null;

  function material(color: string, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.65, ...extra });
  }
  function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, mat: THREE.Material, position = vec()) {
    const value = new THREE.Mesh(geometry, mat);
    value.castShadow = true; value.receiveShadow = true;
    value.position.set(position.x, position.y, position.z);
    parent.add(value);
    return value;
  }
  function freeObject(root: THREE.Object3D) {
    root.traverse(child => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points || child instanceof THREE.Line) {
        child.geometry.dispose();
        for (const mat of Array.isArray(child.material) ? child.material : [child.material]) mat.dispose();
      }
    });
  }

  scene.add(new THREE.HemisphereLight('#a5dfec', '#182f35', 2.2));
  const key = new THREE.DirectionalLight('#ffdb9e', 3);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.normalBias = 0.04;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 9, bottom: -4, near: 0.5, far: 25 });
  key.position.set(-3, 7, 5); scene.add(key);
  const roomLight = new THREE.PointLight(space.light, 12, 10);
  roomLight.position.set(2.2, 2, -1.5); scene.add(roomLight);
  const room = new THREE.Group(); scene.add(room);
  // A shallow dollhouse on a stepped base: modeled thickness, alcoves and a layered wizardly vista.
  mesh(room, new THREE.BoxGeometry(8, 0.4, 7), material('#18323d'), vec(0, -0.35, 0));
  mesh(room, new THREE.BoxGeometry(7.6, 0.15, 6.7), material(space.floor), vec(0, -0.08, 0));
  for (const side of [-1, 1]) {
    mesh(room, new THREE.BoxGeometry(1.9, 7.6, 0.5), material(space.wall), vec(side * 2.85, 3.75, -3.5));
    mesh(room, new THREE.BoxGeometry(0.25, 5.6, 3), material(space.wall), vec(side * 3.75, 2.7, -2));
    for (let i = 0; i < 5; i++) mesh(room, new THREE.BoxGeometry(1.85, 0.06, 0.07), material('#42616a'), vec(side * 2.85, i * 1.1 + 0.4, -3.2));
    mesh(room, new THREE.CylinderGeometry(0.17, 0.22, 4.8, 12), material('#b39d76'), vec(side * 1.85, 2.4, -3.15));
    mesh(room, new THREE.BoxGeometry(0.5, 0.18, 0.6), material('#d3bb8d'), vec(side * 1.85, 0.08, -3.15));
  }
  mesh(room, new THREE.BoxGeometry(7.6, 0.28, 0.8), material('#8a7351'), vec(0, 7.1, -3.3));
  mesh(room, new THREE.BoxGeometry(3.7, 0.8, 0.5), material(space.wall), vec(0, 7, -3.5));
  mesh(room, new THREE.TorusGeometry(1.85, 0.17, 8, 36, Math.PI), material('#b39d76'), vec(0, 4.8, -3.15));
  const rug = mesh(room, new THREE.CircleGeometry(2.25, 64), material(space.wall), vec(0, 0.012, 0.3)); rug.rotation.x = -Math.PI / 2;
  for (const radius of [1.85, 2.08]) {
    const trim = mesh(room, new THREE.TorusGeometry(radius, 0.016, 4, 64), material('#b7aa7d'), vec(0, 0.025, 0.3)); trim.rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const rune = mesh(room, new THREE.OctahedronGeometry(0.065), material('#c8ba86'), vec(Math.cos(angle) * 1.94, 0.03, Math.sin(angle) * 1.94 + 0.3)); rune.scale.y = 0.2;
  }
  for (let x = -5; x <= 5; x++) {
    if (Math.abs(x) < 4) mesh(room, new THREE.BoxGeometry(0.018, 0.005, 6.6), material('#769095'), vec(x, 0, 0));
  }
  for (let z = -3; z <= 3; z++) mesh(room, new THREE.BoxGeometry(7.5, 0.005, 0.018), material('#769095'), vec(0, 0, z));
  // DIORAMA SEAM: a scene space can replace this group with depth-sliced/parallax planes or a reviewed
  // room splat. These purpose-built backgrounds are modeled at near, middle and far depth, not theme
  // wallpaper. An existing ocean image is reused only on the physical book prop below.
  const image = new Image();
  const texture = new THREE.Texture(image); texture.colorSpace = THREE.SRGBColorSpace;
  image.onload = () => { if (!disposed) texture.needsUpdate = true; };
  image.src = oceanImage;
  mesh(room, new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial({ color: space.sky }), vec(0, 4, -9));
  if (space.mood === 'moonlit') {
    mesh(room, new THREE.SphereGeometry(0.7, 24, 16), new THREE.MeshBasicMaterial({ color: '#f1e7d0' }), vec(0.8, 5.1, -8));
    for (let i = 0; i < 35; i++) mesh(room, new THREE.OctahedronGeometry(0.02 + i % 3 * 0.008), new THREE.MeshBasicMaterial({ color: '#d6d2fa' }), vec(Math.sin(i * 2.4) * 4.5, 2 + (i % 13) * 0.45, -8.7));
    for (const [x, z, h] of [[-1.4, -6, 2.1], [1.2, -7.3, 3], [-0.6, -8, 1.8]]) {
      mesh(room, new THREE.CylinderGeometry(0.4, 0.5, h, 12), material('#3b405c'), vec(x, h / 2, z));
      mesh(room, new THREE.ConeGeometry(0.65, 1.2, 12), material('#66567f'), vec(x, h + 0.5, z));
      mesh(room, new THREE.BoxGeometry(0.12, 0.3, 0.03), new THREE.MeshBasicMaterial({ color: '#ffc77d' }), vec(x, h * 0.6, z + 0.5));
    }
  } else if (space.mood === 'ember') {
    for (let i = 0; i < 5; i++) {
      mesh(room, new THREE.BoxGeometry(0.35, 5.5, 0.4), material('#594844'), vec((i - 2) * 0.8, 2.75, -5.3 - i * 0.45));
    }
    mesh(room, new THREE.BoxGeometry(3.2, 0.25, 2), material('#64534b'), vec(0, 1.2, -5.5));
    mesh(room, new THREE.CylinderGeometry(0.8, 1, 1.4, 10), material('#59423d'), vec(0, 0.7, -6.7));
    mesh(room, new THREE.SphereGeometry(0.6, 16, 10), material('#ff9f53', { emissive: '#fd6735', emissiveIntensity: 2 }), vec(0, 1.7, -6.7));
  } else {
    const soil = mesh(room, new THREE.CircleGeometry(4, 40), material('#315043'), vec(0, 0.1, -6)); soil.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 7; i++) {
      const x = Math.sin(i * 2.1) * 3, z = -5 - i * 0.45, h = 1.8 + i % 3 * 0.6;
      mesh(room, new THREE.CylinderGeometry(0.09, 0.18, h, 8), material('#80725a'), vec(x, h / 2, z));
      mesh(room, new THREE.IcosahedronGeometry(0.8 + i % 2 * 0.2, 1), material(i % 2 ? '#66856b' : '#3f7763'), vec(x, h, z)).scale.y = 1.3;
    }
    for (let i = 0; i < 3; i++) mesh(room, new THREE.TorusGeometry(2.3, 0.06, 6, 32, Math.PI), material('#b4b897'), vec(0, 3.5, -4.8 - i * 1.2));
  }
  for (const side of [-1, 1]) {
    mesh(room, new THREE.CylinderGeometry(0.12, 0.14, 8, 8), material('#50606b'), vec(side * 4.2, 3.7, -3.5));
    mesh(room, new THREE.BoxGeometry(2.1, 0.12, 0.7), material('#806344'), vec(side * 3, 2.6, -3.1));
    mesh(room, new THREE.BoxGeometry(1.9, 0.12, 0.6), material('#806344'), vec(side * 3, 4.5, -3.1));
    for (let i = 0; i < 5; i++) {
      mesh(room, new THREE.BoxGeometry(0.18, 0.5 + i % 2 * 0.15, 0.3), material(['#8aafad', '#a7869b', '#bfaa79'][i % 3]), vec(side * 3 - 0.55 + i * 0.25, 4.82, -3.1));
    }
    const foliage = new THREE.Group(); foliage.position.set(side * 3.3, 5.3, -3); room.add(foliage);
    mesh(foliage, new THREE.SphereGeometry(0.22, 10, 8), material('#b3976f'));
    for (let i = 0; i < 9; i++) mesh(foliage, new THREE.SphereGeometry(0.09, 6, 6), material('#659582'), vec(Math.sin(i * 1.3) * 0.19, -0.15 - i * 0.08, 0.12)).scale.set(1, 1.6, 0.5);
  }
  mesh(room, new THREE.SphereGeometry(0.55, 20, 12, 0, Math.PI * 2, 0.4, 2.5), material('#15222f', { metalness: 0.5 }), vec(2.5, 0.65, -1.3));
  const rim = mesh(room, new THREE.TorusGeometry(0.47, 0.06, 8, 24), material('#ac945d'), vec(2.5, 0.95, -1.3)); rim.rotation.x = Math.PI / 2;
  const soup = mesh(room, new THREE.CircleGeometry(0.44, 24), material('#60d9bb', { emissive: '#238575', emissiveIntensity: 2 }), vec(2.5, 0.95, -1.3)); soup.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 7; i++) {
    const candle = new THREE.Group(); candle.position.set(-3 + i, 6.1 + Math.sin(i) * 0.35, -2.6 + (i % 2) * 0.5);
    mesh(candle, new THREE.CylinderGeometry(0.06, 0.07, 0.4, 8), material('#f4dfb8'));
    mesh(candle, new THREE.SphereGeometry(0.085, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffe6a1' }), vec(0, 0.3, 0));
    scene.add(candle); animatedCandles.push(candle);
  }
  world.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.12, 4.5).setTranslation(0, -0.14, 0));
  const selection = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.022, 6, 48), new THREE.MeshBasicMaterial({ color: '#fff1b5', depthTest: false }));
  selection.renderOrder = 10; scene.add(selection);
  const shield = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    material('#9df9e5', { transparent: true, opacity: 0.12, side: THREE.DoubleSide, wireframe: true }));
  shield.position.set(0, 0.1, 0); scene.add(shield);

  function objectMesh(kind: ObjectKind, color: string = OBJECTS[kind].color): THREE.Group {
    const group = new THREE.Group();
    const mat = material(color, { roughness: kind === 'balloon' ? 0.25 : 0.55 });
    const radius = OBJECTS[kind].radius;
    if (kind === 'balloon' || kind === 'bubble') {
      if (kind === 'bubble') { mat.transparent = true; mat.opacity = 0.48; mat.metalness = 0.4; }
      mesh(group, new THREE.SphereGeometry(radius, 20, 12), mat).scale.y = kind === 'balloon' ? 1.18 : 1;
      if (kind === 'balloon') {
        mesh(group, new THREE.ConeGeometry(0.055, 0.11, 8), material(color), vec(0, -0.4, 0));
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.43, 0), new THREE.Vector3(0.04, -0.65, 0), new THREE.Vector3(-0.03, -0.85, 0)]), new THREE.LineBasicMaterial({ color: '#b5d7d6' }));
        group.add(line);
      }
    } else if (kind === 'box') {
      mesh(group, new THREE.BoxGeometry(radius * 2, radius * 2, radius * 2), mat);
      for (const x of [-0.27, 0.27]) mesh(group, new THREE.BoxGeometry(0.06, 0.79, 0.79), material('#d6ae78'), vec(x, 0, 0));
    } else if (kind === 'potion') {
      mesh(group, new THREE.SphereGeometry(0.21, 16, 12), mat).scale.y = 1.15;
      mesh(group, new THREE.CylinderGeometry(0.075, 0.1, 0.22, 12), material('#bce9df'), vec(0, 0.27, 0));
      mesh(group, new THREE.CylinderGeometry(0.085, 0.085, 0.07, 10), material('#a28b65'), vec(0, 0.4, 0));
    } else if (kind === 'book') {
      mesh(group, new THREE.BoxGeometry(0.48, 0.12, 0.36), material('#e3d6ba'));
      for (const y of [-0.075, 0.075]) mesh(group, new THREE.BoxGeometry(0.53, 0.04, 0.4), material(color), vec(0, y, 0));
      mesh(group, new THREE.BoxGeometry(0.045, 0.13, 0.4), mat, vec(-0.25, 0, 0));
      const cover = mesh(group, new THREE.PlaneGeometry(0.35, 0.28), new THREE.MeshBasicMaterial({ map: texture }), vec(0, 0.097, 0)); cover.rotation.x = -Math.PI / 2;
    } else if (kind === 'lantern') {
      mesh(group, new THREE.CylinderGeometry(0.17, 0.17, 0.42, 8), material('#ffe5a3', { emissive: '#e9ba65', emissiveIntensity: 0.8 }));
      for (const y of [-0.25, 0.25]) mesh(group, new THREE.CylinderGeometry(0.23, 0.23, 0.08, 8), material(color), vec(0, y, 0));
      for (const x of [-0.17, 0.17]) mesh(group, new THREE.BoxGeometry(0.035, 0.5, 0.035), mat, vec(x, 0, 0.13));
      mesh(group, new THREE.TorusGeometry(0.1, 0.02, 6, 16), material(color), vec(0, 0.4, 0));
    } else if (kind === 'door') {
      mesh(group, new THREE.BoxGeometry(0.95, 2.4, 0.14), mat);
      for (const x of [-0.32, -0.1, 0.1, 0.32]) mesh(group, new THREE.BoxGeometry(0.016, 2.3, 0.02), material('#b6a180'), vec(x, 0, 0.08));
      mesh(group, new THREE.SphereGeometry(0.065, 10, 8), material('#e0c17e', { metalness: 0.6 }), vec(0.31, 0, 0.13));
    } else if (kind === 'rabbit') {
      mesh(group, new THREE.SphereGeometry(0.25, 12, 10), mat).scale.set(1, 1.2, 0.8);
      mesh(group, new THREE.SphereGeometry(0.18, 12, 10), material(color), vec(0, 0.27, 0.1));
      for (const x of [-0.09, 0.09]) {
        mesh(group, new THREE.SphereGeometry(0.08, 10, 8), material(color), vec(x, 0.55, 0.1)).scale.set(0.8, 2.4, 0.8);
        mesh(group, new THREE.SphereGeometry(0.024, 8, 6), material('#243b48'), vec(x * 0.7, 0.3, 0.26));
      }
    } else if (kind === 'bird') {
      mesh(group, new THREE.SphereGeometry(0.22, 12, 10), mat);
      for (const x of [-0.25, 0.25]) mesh(group, new THREE.SphereGeometry(0.16, 10, 8), material('#bdddea'), vec(x, 0, 0)).scale.set(1.8, 0.25, 1);
      const beak = mesh(group, new THREE.ConeGeometry(0.08, 0.2, 6), material('#efc578'), vec(0, 0, 0.28)); beak.rotation.x = Math.PI / 2;
    } else {
      const shape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5, r = i % 2 ? 0.17 : 0.39;
        if (i === 0) shape.moveTo(Math.sin(a) * r, Math.cos(a) * r); else shape.lineTo(Math.sin(a) * r, Math.cos(a) * r);
      }
      shape.closePath(); mat.emissive.set(color); mat.emissiveIntensity = 0.6;
      mesh(group, new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false }), mat);
    }
    return group;
  }

  function spawn(kind: ObjectKind, position: THREE.Vector3, role: BodyObject['role'] = OBJECTS[kind].role, address?: { id: string; iri: string }): BodyObject {
    const id = address?.id ?? `object-${++sequence}`, spec = OBJECTS[kind];
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(position.x, position.y, position.z).setLinearDamping(0.6).setCcdEnabled(true));
    body.setEnabledRotations(false, false, false, true);
    const descriptor = kind === 'door' ? RAPIER.ColliderDesc.cuboid(0.48, 1.2, 0.08) : kind === 'box' ? RAPIER.ColliderDesc.cuboid(spec.radius, spec.radius, spec.radius) : RAPIER.ColliderDesc.ball(spec.radius);
    const collider = world.createCollider(descriptor.setMass(spec.mass).setRestitution(0.2).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
    const color = kind === 'balloon' ? ['#dc91b9', '#85cfd2', '#ddb982', '#a8a0de'][sequence % 4] : spec.color;
    const visual = objectMesh(kind, color); visual.position.copy(position); visual.userData.id = id; scene.add(visual);
    const value: BodyObject = { id, kind, role, body, collider, mesh: visual, age: 0, buoyancy: 1.16, levitated: false, frozen: false, anchor: position.clone(), iri: address?.iri, environmental: !!address, scale: 1 };
    objects.set(id, value); handles.set(collider.handle, id);
    return value;
  }
  function dispatch(event: ObjectiveEvent) { objective = stepObjective(objective, event); if (objective.status !== 'running') playing = false; }
  function burst(position: THREE.Vector3, color: string) {
    // Bounded particles and owned geometry: no sprite downloads and no growth over long sandbox sessions.
    if (particles.length >= 12) { const old = particles.shift()!; scene.remove(old.points); freeObject(old.points); }
    const points = new Float32Array(72), velocity = new Float32Array(72);
    for (let i = 0; i < 72; i += 3) {
      points.set([position.x, position.y, position.z], i);
      velocity.set([(Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 3], i);
    }
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    const visual = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size: 0.065, transparent: true, depthWrite: false }));
    scene.add(visual); particles.push({ points: visual, velocity, life: 1 });
  }
  function remove(value: BodyObject, cause?: RemovalCause) {
    if (!objects.has(value.id)) return;
    if (cause) burst(value.mesh.position, OBJECTS[value.kind].color);
    if (cause && value.role === 'balloon') dispatch({ type: 'balloon-removed', id: value.id, cause });
    if (cause && value.role === 'hazard') dispatch({ type: 'hazard-removed', id: value.id, cause: cause === 'ground' ? 'ground' : 'magic' });
    handles.delete(value.collider.handle); world.removeRigidBody(value.body);
    scene.remove(value.mesh); freeObject(value.mesh); objects.delete(value.id);
    if (selected === value.id) selected = null;
  }
  function freeze(value: BodyObject, frozen: boolean) {
    value.frozen = frozen; value.levitated = false; value.body.setLinvel(vec(), true);
    value.body.setBodyType(frozen ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, true);
  }
  function push(value: BodyObject, direction: THREE.Vector3, strength: number) {
    freeze(value, false); value.body.applyImpulse(direction.multiplyScalar(strength * value.body.mass()), true);
  }
  function conjure(value: BodyObject, kind: ObjectKind) {
    // CONJURE SLOT: preserve identity/role for hazards; the objective knows what the transformed thing was.
    burst(value.mesh.position, OBJECTS[kind].color);
    if (value.role === 'balloon') { dispatch({ type: 'balloon-removed', id: value.id, cause: 'transfigure' }); value.role = 'prop'; }
    scene.remove(value.mesh); freeObject(value.mesh);
    value.mesh = objectMesh(kind); value.mesh.position.copy(value.body.translation()); value.mesh.userData.id = value.id;
    scene.add(value.mesh); value.kind = kind; value.anchor.copy(value.mesh.position); value.age = 0; value.scale = 1;
    value.collider.setShape(new RAPIER.Ball(OBJECTS[kind].radius)); value.collider.setSensor(false);
    freeze(value, false); value.buoyancy = 1; value.body.setGravityScale(0, true);
  }

  // Mechanics are effect functions; new games supply a different table against these same body operations.
  const effects: Record<Effect, (target?: BodyObject) => boolean> = {
    levitate(target) {
      if (!target) return false;
      const held = target.levitated; freeze(target, false); target.levitated = !held;
      target.buoyancy = 1.16; target.anchor.copy(target.mesh.position); target.anchor.y = Math.max(3.2, target.anchor.y);
      return true;
    },
    summon(target) {
      const prop = target?.iri && target.kind !== 'door' ? target : [...objects.values()].find(obj => obj.environmental && obj.kind !== 'door');
      if (!prop) return false;
      burst(prop.mesh.position, '#a7e8dc'); freeze(prop, false); prop.environmental = false;
      prop.body.setTranslation(vec(0, 3.5, 1.1), true); prop.body.setLinvel(vec(0, 0.8, 0), true);
      prop.mesh.position.copy(prop.body.translation()); selected = prop.id;
      return true;
    },
    fling(target) { if (!target) return false; push(target, aim.clone(), 4 + power * 9); return true; },
    blast(target) {
      if (!target) return false;
      const origin = target.mesh.position.clone(); burst(origin, '#ffc78c');
      for (const obj of objects.values()) if (obj !== target) push(obj, obj.mesh.position.clone().sub(origin).normalize(), 5);
      if (target.role === 'hazard') remove(target, 'magic'); else push(target, vec3(0, 1, 0), 3);
      return true;
    },
    repel() { for (const obj of objects.values()) push(obj, obj.mesh.position.clone().sub(vec3(0, 2.5, 0)).normalize(), 5); return true; },
    freeze(target) { if (!target) return false; freeze(target, true); return true; },
    unlock(target) {
      const door = target?.kind === 'door' ? target : [...objects.values()].find(obj => obj.kind === 'door');
      if (!door) return false;
      door.mesh.rotation.y = -1.1; door.collider.setSensor(true); burst(door.mesh.position, '#ffe6a1'); return true;
    },
    release(target) { if (!target) return false; freeze(target, false); return true; },
    ascend(target) { if (!target) return false; push(target, vec3(0, 1, 0), 6 + power * 3); return true; },
    nudge(target) { if (!target) return false; push(target, vec3(0, 1, 0), 1.7 + power * 0.5); return true; },
    lower(target) { if (!target) return false; push(target, vec3(0, -1, 0), 2.2); return true; },
    inflate(target) {
      if (!target || target.kind === 'door') return false;
      target.scale = Math.min(1.8, target.scale * 1.25); target.mesh.scale.setScalar(target.scale);
      const radius = OBJECTS[target.kind].radius * target.scale;
      target.collider.setShape(target.kind === 'box' ? new RAPIER.Cuboid(radius, radius, radius) : new RAPIER.Ball(radius));
      target.buoyancy = 1.4; burst(target.mesh.position, '#f4c3dc'); return true;
    },
    bombard(target) {
      if (!target || projectiles.length >= 4) return false;
      const origin = vec3(1.2, 1, 3.2), destination = target.mesh.position.clone();
      const charge = mesh(scene, new THREE.SphereGeometry(0.12, 12, 8), material('#ffc08b', { emissive: '#f7954a', emissiveIntensity: 2 }), origin);
      projectiles.push({ mesh: charge, origin, destination, target: target.id, age: 0 }); return true;
    },
    disintegrate(target) { if (!target) return false; remove(target, 'magic'); return true; },
    shield() { shieldUntil = time + 4; return true; },
    spirit() { for (const obj of objects.values()) if (obj.body.linvel().y < 0 || obj.role === 'hazard') push(obj, vec3(obj.mesh.position.x || 0.5, 2, -0.4).normalize(), 8); burst(vec3(0, 3, 0), '#e5faff'); return true; },
    sink(target) { if (!target) return false; freeze(target, false); target.buoyancy = 0; return true; },
    light() { glowUntil = time + 6; burst(vec3(0, 4, 0), '#fff0ab'); return true; },
    'freeze-all'() { for (const obj of objects.values()) freeze(obj, true); return true; },
    reset() { reset(objective.kind); return true; },
    'transfigure:rabbit'(target) { if (!target) return false; conjure(target, 'rabbit'); return true; },
    'transfigure:bird'(target) { if (!target) return false; conjure(target, 'bird'); return true; },
    'transfigure:star'(target) { if (!target) return false; conjure(target, 'star'); return true; },
    'transfigure:bubble'(target) { if (!target) return false; conjure(target, 'bubble'); return true; },
  };
  function vec3(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z); }
  function cast(spell: Spell): boolean {
    if (!playing || paused || !['supported', 'demo-recorded'].includes(spell.status)) return false;
    const target = selected ? objects.get(selected) : undefined;
    const popsBubble = target?.kind === 'bubble';
    if (popsBubble) remove(target!, 'magic');
    else if (!effects[spell.effect]?.(target)) return false;
    if (target && objects.has(target.id)) burst(target.mesh.position, spell.color);
    options.onCast(popsBubble ? { ...spell, effect: 'disintegrate', description: 'The bubble popped.' } : spell); publish(); return true;
  }
  function reset(kind: ObjectiveKind) {
    drag = null; charging = false; accumulator = 0;
    for (const projectile of projectiles) { scene.remove(projectile.mesh); freeObject(projectile.mesh); }
    projectiles.length = 0;
    for (const particle of particles) { scene.remove(particle.points); freeObject(particle.points); }
    particles.length = 0;
    for (const obj of [...objects.values()]) remove(obj);
    selected = null; shieldUntil = 0; glowUntil = 0; time = 0; droppedAt = kind === 'box-drop' ? -settings.boxInterval : 0;
    const balloons = [];
    for (let i = 0; i < (kind === 'box-drop' ? 0 : settings.balloonCount); i++) {
      const x = settings.balloonCount === 1 ? 0 : ((i % 5) - Math.min(4, settings.balloonCount - 1) / 2) * 0.9;
      balloons.push(spawn('balloon', vec3(x, 2.8 + Math.floor(i / 5) * 0.8 + (i % 2) * 0.5, 0.4)).id);
    }
    objective = startObjective(kind, balloons); playing = true; publish();
    for (const prop of space.environment) {
      const obj = spawn(prop.kind, new THREE.Vector3(...prop.position), 'prop', prop); freeze(obj, true);
    }
    publish();
  }
  function publish() {
    options.onChange({ objective, selected, selectedKind: selected ? objects.get(selected)?.kind ?? null : null,
      objects: [...objects.values()].map(o => ({ id: o.id, kind: o.kind, iri: o.iri, environmental: o.environmental,
        position: { ...o.body.translation() }, scale: o.scale, frozen: o.frozen, levitated: o.levitated, solid: !o.collider.isSensor() })),
      power, shieldSeconds: Math.max(0, shieldUntil - time), playing });
  }

  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function aimRay(event: PointerEvent) {
    const bounds = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
    raycaster.setFromCamera(pointer, camera);
  }
  function pick(event: PointerEvent) {
    if (paused || !playing || drag || !event.isPrimary || event.button !== 0) return;
    aimRay(event);
    const hit = raycaster.intersectObjects([...objects.values()].map(o => o.mesh), true)[0];
    if (hit) {
      let ancestor: THREE.Object3D | null = hit.object;
      while (ancestor && !ancestor.userData.id) ancestor = ancestor.parent;
      selected = ancestor?.userData.id ?? null;
      const target = selected ? objects.get(selected) : undefined;
      if (target) {
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -target.mesh.position.z);
        const hitPoint = raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ?? target.mesh.position;
        drag = { id: target.id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false,
          frozen: target.frozen, plane, offset: target.mesh.position.clone().sub(hitPoint) };
        renderer.domElement.setPointerCapture(event.pointerId);
      }
    } else {
      const point = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
      const target = selected ? objects.get(selected) : undefined;
      if (point && target) aim.copy(point).sub(target.mesh.position).normalize();
    }
    publish();
  }
  function move(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId || paused || !playing) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    const target = objects.get(drag.id); if (!target) return;
    drag.moved = true; target.environmental = false;
    target.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    aimRay(event);
    const point = raycaster.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!point) return;
    point.add(drag.offset); point.x = Math.max(-2.8, Math.min(2.8, point.x)); point.y = Math.max(0.5, Math.min(7, point.y));
    target.body.setNextKinematicTranslation(point); target.anchor.copy(point);
  }
  function releaseDrag(event: PointerEvent) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const target = objects.get(drag.id), moved = drag.moved;
    if (target && moved) { target.body.setBodyType(drag.frozen ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, true); target.body.setLinvel(vec(), true); }
    drag = null;
    if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
    if (!moved && event.type === 'pointerup' && settings.clickToCast) options.onTargetTap?.();
    publish();
  }
  renderer.domElement.addEventListener('pointerdown', pick);
  renderer.domElement.addEventListener('pointermove', move);
  renderer.domElement.addEventListener('pointerup', releaseDrag);
  renderer.domElement.addEventListener('pointercancel', releaseDrag);
  function resize() {
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight), aspect = width / height;
    const halfWidth = Math.max(3.2, aspect * 4.1), halfHeight = halfWidth / aspect;
    camera.left = -halfWidth; camera.right = halfWidth; camera.top = halfHeight; camera.bottom = -halfHeight;
    camera.updateProjectionMatrix(); renderer.setSize(width, height);
  }
  const observer = new ResizeObserver(resize); observer.observe(host); resize();

  function advance(dt: number) {
    time += dt;
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]; p.age += dt;
      const target = objects.get(p.target); if (target) p.destination.copy(target.mesh.position);
      p.mesh.position.lerpVectors(p.origin, p.destination, Math.min(1, p.age / 0.45));
      if (p.age >= 0.45) {
        burst(p.destination, '#ffb579');
        for (const obj of [...objects.values()]) {
          const distance = obj.mesh.position.distanceTo(p.destination);
          if (distance < 1.5 && obj.kind !== 'door') remove(obj, 'magic');
          else if (distance < 3) push(obj, obj.mesh.position.clone().sub(p.destination).normalize(), 5);
        }
        scene.remove(p.mesh); freeObject(p.mesh); projectiles.splice(i, 1);
      }
    }
    if (charging) power = Math.min(1, power + dt * 0.65);
    if (objective.kind === 'box-drop' && time - droppedAt >= settings.boxInterval) {
      // Six hazards is a hard performance cap, even after freeze-all in a long round.
      if ([...objects.values()].filter(o => o.role === 'hazard').length < 6) {
        const target = [...objects.values()].find(o => o.role === 'balloon');
        spawn('box', vec3(target?.mesh.position.x ?? 0, settings.fallHeight, target?.mesh.position.z ?? 0.4));
      }
      droppedAt = time;
    }
    for (const value of objects.values()) {
      value.age += dt;
      if (value.frozen || drag?.id === value.id && drag.moved) continue;
      value.body.resetForces(true);
      if (value.levitated) {
        value.body.setGravityScale(0, true);
        value.body.setLinvel(vec(0, (value.anchor.y - value.body.translation().y) * 3, 0), true);
      } else if (value.kind === 'balloon') {
        value.buoyancy = Math.max(0, value.buoyancy - settings.buoyancyDecay * dt);
        value.body.setGravityScale(1, true); value.body.addForce(vec(0, 4.5 * value.body.mass() * value.buoyancy, 0), true);
      } else if (['rabbit', 'bird', 'star', 'bubble'].includes(value.kind)) {
        value.body.setGravityScale(0, true);
        const y = value.kind === 'bird' ? Math.cos(value.age * 2) * 0.6 : Math.cos(value.age * 3) * 0.3;
        value.body.setLinvel(vec(value.kind === 'bird' ? Math.sin(value.age * 1.3) * 0.8 : 0, y, 0), true);
      } else value.body.setGravityScale(1, true);
    }
    world.step(events);
    const collisions: [string, string][] = [];
    events.drainCollisionEvents((a, b, started) => {
      if (started && handles.has(a) && handles.has(b)) collisions.push([handles.get(a)!, handles.get(b)!]);
    });
    for (const [a, b] of collisions) {
      const pair = [objects.get(a), objects.get(b)];
      const hazard = pair.find(o => o?.role === 'hazard'), balloon = pair.find(o => o?.role === 'balloon');
      if (hazard && balloon) {
        if (time < shieldUntil) remove(hazard, 'magic');
        else { remove(balloon, 'collision'); remove(hazard, 'ground'); }
      }
    }
    for (const value of [...objects.values()]) {
      const p = value.body.translation();
      if (!value.frozen && drag?.id !== value.id && (Math.abs(p.x) > 2.8 || Math.abs(p.z) > 2 || p.y > 7.6)) {
        value.body.setTranslation(vec(Math.max(-2.8, Math.min(2.8, p.x)), Math.min(7.6, p.y), Math.max(-2, Math.min(2, p.z))), true);
        const v = value.body.linvel(); value.body.setLinvel(vec(Math.abs(p.x) > 2.8 ? -v.x * 0.6 : v.x, p.y > 7.6 ? -0.2 : v.y, Math.abs(p.z) > 2 ? -v.z * 0.6 : v.z), true);
      }
      value.mesh.position.copy(value.body.translation());
      if (value.role === 'hazard' && time < shieldUntil && p.y < 3.2 && value.body.linvel().y < 0) { remove(value, 'magic'); continue; }
      if (value.kind === 'star') value.mesh.rotation.z += dt * 0.5;
      if (drag?.id !== value.id && value.age > 0.5 && p.y <= OBJECTS[value.kind].radius * value.scale + 0.025) {
        if (value.role !== 'prop') remove(value, 'ground');
        else if (['rabbit', 'bird', 'star', 'bubble'].includes(value.kind)) value.body.setTranslation(vec(p.x, 0.6, p.z), true);
      }
    }
    dispatch({ type: 'tick', dt, levitated: [...objects.values()].filter(o => o.role === 'hazard' && o.levitated && drag?.id !== o.id).map(o => o.id) });
  }
  function animate(now: number) {
    if (disposed) return;
    const dt = previous ? Math.min((now - previous) / 1000, 0.05) : 0; previous = now;
    if (!paused && !document.hidden && playing) {
      accumulator += dt;
      while (accumulator >= fixedStep && playing) { advance(fixedStep); accumulator -= fixedStep; }
    } else accumulator = 0;
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i]; particle.life -= dt;
      if (particle.life <= 0) { scene.remove(particle.points); freeObject(particle.points); particles.splice(i, 1); continue; }
      const positions = particle.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let n = 0; n < positions.array.length; n++) (positions.array as Float32Array)[n] += particle.velocity[n] * dt;
      positions.needsUpdate = true; (particle.points.material as THREE.PointsMaterial).opacity = particle.life;
    }
    selection.visible = !!selected && objects.has(selected);
    if (selected && objects.has(selected)) { selection.position.copy(objects.get(selected)!.mesh.position); selection.quaternion.copy(camera.quaternion); }
    shield.visible = time < shieldUntil; roomLight.intensity = time < glowUntil ? 35 : 12;
    animatedCandles.forEach((c, i) => { c.rotation.z = Math.sin(now / 1400 + i) * 0.06; });
    renderer.render(scene, camera);
    if (now - publishAt > 100) { publish(); publishAt = now; }
    frame = requestAnimationFrame(animate);
  }
  // Show a composed room before the Start gesture without advancing the objective clock.
  reset(space.objective); playing = false; publish(); frame = requestAnimationFrame(animate);
  return {
    cast, reset,
    select(id: string) { if (objects.has(id)) { selected = id; publish(); } },
    pause(value: boolean) { paused = value; },
    charge(value: boolean) { charging = value; if (value) power = 0; publish(); },
    configure(next: SpellSettings) { const changed = next.balloonCount !== settings.balloonCount; settings = { ...next }; if (changed && objective.kind === 'keepy-uppy') { const active = playing; reset(objective.kind); playing = active; publish(); } },
    dispose() {
      if (disposed) return; disposed = true; cancelAnimationFrame(frame); observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', pick); renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', releaseDrag); renderer.domElement.removeEventListener('pointercancel', releaseDrag);
      image.onload = null; texture.dispose();
      freeObject(scene); renderer.dispose(); renderer.domElement.remove(); events.free(); world.free();
    },
  };
}
export type SpellGame = Awaited<ReturnType<typeof createSpellGame>>;

/** User-gesture mic activation. Samples never leave the AnalyserNode and are never stored. */
export function createShoutMeter(onEnergy: (energy: number) => void, onShout: () => void) {
  let context: AudioContext | undefined, stream: MediaStream | undefined, source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined, frame = 0, generation = 0, armed = true, lastShout = 0;
  function stop() {
    generation++; cancelAnimationFrame(frame); stream?.getTracks().forEach(track => track.stop()); stream = undefined;
    source?.disconnect(); analyser?.disconnect(); source = undefined; analyser = undefined;
    void context?.close().catch(() => {}); context = undefined; onEnergy(0);
  }
  return {
    async start(getSettings: () => SpellSettings) {
      stop(); const token = generation;
      // Create/resume synchronously inside the mic tap, before awaiting permissions: iOS's media gate.
      const Constructor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Constructor || !navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no local microphone meter. Use the spell chips.');
      const active = new Constructor(); context = active;
      // Attach a handler immediately: a permission prompt can outlive a rejected resume promise.
      const resumed = active.resume().then(() => null, error => error);
      try {
        const request = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true }, video: false });
        const acquired = await request;
        if (token !== generation) { acquired.getTracks().forEach(track => track.stop()); return; }
        stream = acquired; const resumeError = await resumed; if (resumeError) throw resumeError;
        if (token !== generation) return;
        source = active.createMediaStreamSource(acquired); analyser = active.createAnalyser(); analyser.fftSize = 512;
        source.connect(analyser); const samples = new Float32Array(analyser.fftSize); armed = false;
        const tick = (now: number) => {
          if (token !== generation || !analyser) return;
          analyser.getFloatTimeDomainData(samples);
          const settings = getSettings(); const energy = Math.min(1, Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length) * settings.micGain);
          onEnergy(energy);
          if (energy < settings.shoutThreshold * 0.6) armed = true;
          if (armed && energy >= settings.shoutThreshold && now - lastShout > 900) { armed = false; lastShout = now; onShout(); }
          frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } catch (error) { if (token === generation) stop(); throw error; }
    },
    stop, dispose: stop,
  };
}
export type ShoutMeter = ReturnType<typeof createShoutMeter>;

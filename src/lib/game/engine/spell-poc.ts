import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MODEL_DATA, SKY_DATA, bundledBytes } from '../spells/bundled-assets';
import oceanImage from '../../../../static/generated/lighthouse-island/image.webp?inline';
import { OBJECTS, OBJECT_MODELS, isFixture, isUnlockTarget, unlockLevelOf, type Effect, type ObjectKind, type Spell, type EnvironmentObject } from '../spells/registry';
import { startObjective, stepObjective, type ObjectiveEvent, type ObjectiveKind, type ObjectiveState, type RemovalCause } from '../spells/objectives';
import { DEFAULT_SETTINGS, type SpellSettings } from '../spells/settings';
import { SCENES, type SceneSpec } from '../spells/scenes';
import { buildStudy } from './spell-study';
import { createSpellXR, type XRAction, type XRStatus } from './spell-xr';
import type { Lesson, CastingMode } from '../spells/progression';
import { drawTreasure, TREASURES, type Power, type Treasure } from '../spells/treasures';

export interface GameView {
  objective: ObjectiveState; selected: string | null; selectedKind: ObjectKind | 'window' | null;
  objects: { id: string; kind: ObjectKind | 'window'; iri?: string; label?: string; environmental: boolean; materialized: boolean; opened: boolean; position: { x: number; y: number; z: number }; scale: number; frozen: boolean; levitated: boolean; solid: boolean }[];
  power: number; shieldSeconds: number; playing: boolean;
  effects: Effect[]; dragged: boolean; modified: boolean; mode: CastingMode; castsLeft: number | null;
  rewards: Power[]; reaction: string; powers: { id: Power; seconds: number }[];
}
export interface GameOptions {
  settings: SpellSettings;
  scene?: SceneSpec;
  treasures?: readonly Treasure[];
  practice?: boolean;
  onChange(view: GameView): void;
  onCast(spell: Spell): void;
  onTargetTap?(): void;
  onDoorEnter?(destination: string): void;
  onAssetWarning?(message: string): void;
  onXRState?(state: XRStatus): void;
  onXRStart?(): void;
  xrActions?(): XRAction[];
  xrStatus?(): string;
  canCast?(spell: Spell): boolean;
  onDiscovery?(achievement: string): void;
}
interface BodyObject {
  id: string; kind: ObjectKind; role: 'balloon' | 'hazard' | 'prop'; body: RAPIER.RigidBody;
  collider: RAPIER.Collider; mesh: THREE.Group; age: number; buoyancy: number;
  levitated: boolean; frozen: boolean; anchor: THREE.Vector3; iri?: string; environmental: boolean; scale: number;
  materialized: boolean; opened: boolean; opening: number; entered: boolean;
  destination?: string; contents?: EnvironmentObject['contents'];
  reward?: Power; heldUntil?: number; nearFloor?: boolean;
}
let rapierReady: Promise<void> | undefined;
let modelLibrary: Promise<Map<string, THREE.Group>> | undefined;
function loadModels() {
  return modelLibrary ??= (async () => {
    const result = new Map<string, THREE.Group>();
    await Promise.allSettled(Object.entries(MODEL_DATA).map(async ([path, data]) => {
      const gltf = await new GLTFLoader().parseAsync(bundledBytes(data), '');
      const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
      gltf.scene.position.sub(centre); const root = new THREE.Group(); root.add(gltf.scene);
      root.scale.setScalar(1 / Math.max(size.x, size.y, size.z)); result.set(path, root);
    }));
    return result;
  })();
}
const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
const fixedStep = 1 / 60;

/** Loaded only by /interact. Objects, effect functions and objective reducers are independent content slots. */
export async function createSpellGame(host: HTMLElement, options: GameOptions) {
  await (rapierReady ??= RAPIER.init()); // compat embeds WASM; never downloads physics from a CDN
  const models = new Map(await loadModels());
  if (models.size !== Object.keys(MODEL_DATA).length) options.onAssetWarning?.('Some models could not open; their procedural shapes remain available.');
  const uploadedModels: THREE.Group[] = [];
  for (const object of options.scene?.environment ?? []) {
    const data = object.model;
    if (!data?.startsWith('data:') || models.has(data)) continue;
    let loaded: THREE.Group | undefined;
    try {
      // Uploaded geometry may contain resource references. Only embedded resources can
      // load here, so editing a model cannot silently contact an external texture host.
      const manager = new THREE.LoadingManager();
      manager.setURLModifier(url => {
        if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('The model has external resources.');
        return url;
      });
      const gltf = await new GLTFLoader(manager).parseAsync(bundledBytes(data), '');
      loaded = gltf.scene;
      const bounds = new THREE.Box3().setFromObject(gltf.scene), size = bounds.getSize(new THREE.Vector3());
      const extent = Math.max(size.x, size.y, size.z);
      if (!Number.isFinite(extent) || extent <= 0) throw new Error('The model has no visible geometry.');
      gltf.scene.position.sub(bounds.getCenter(new THREE.Vector3()));
      const root = new THREE.Group(); root.add(gltf.scene); root.scale.setScalar(1 / extent);
      models.set(data, root); uploadedModels.push(root);
    } catch {
      if (loaded) freeObject(loaded);
      options.onAssetWarning?.(`${object.label ?? object.id}: that model could not open. Using its built-in shape.`);
    }
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const space = options.scene ?? SCENES.room;
  // All rooms now have real depth for looking around. A spell wakes scenery into physics.
  renderer.domElement.dataset.scenery = 'live-3d';
  renderer.domElement.dataset.runtime = 'spell-canvas-runtime';
  renderer.domElement.dataset.models = String(models.size);
  renderer.domElement.setAttribute('aria-label', `${space.title}. Tap to interact; drag to move an object.`);
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(space.sky);
  scene.fog = new THREE.Fog(space.sky, 28, 70);
  let environment: THREE.DataTexture | undefined;
  try {
    const hdr = new HDRLoader().parse(bundledBytes(SKY_DATA));
    environment = new THREE.DataTexture(hdr.data, hdr.width, hdr.height, THREE.RGBAFormat, hdr.type);
    Object.assign(environment, { colorSpace: hdr.colorSpace, minFilter: hdr.minFilter, magFilter: hdr.magFilter, flipY: hdr.flipY, generateMipmaps: false });
    environment.mapping = THREE.EquirectangularReflectionMapping; environment.needsUpdate = true;
    scene.background = environment; scene.environment = environment;
    scene.backgroundIntensity = space.mood === 'moonlit' ? 0.09 : space.mood === 'ember' ? 0.22 : 0.65;
    scene.environmentIntensity = 0.35; scene.backgroundBlurriness = 0.08;
    renderer.domElement.dataset.environment = 'bundled-hdri';
  } catch { options.onAssetWarning?.('The sky could not open; the space uses its fallback colour.'); }
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  let lookAngle = 0, lookTarget = 0;
  function aimCamera() {
    const portrait = host.clientWidth < host.clientHeight;
    camera.fov = portrait ? 90 : 60; camera.updateProjectionMatrix();
    camera.position.set(-Math.sin(lookAngle) * 0.75, 1.75, 5.7 - (1 - Math.cos(lookAngle)) * 0.35);
    camera.lookAt(Math.sin(lookAngle) * 8, 2.8, -1); camera.updateMatrixWorld();
    renderer.domElement.dataset.lookAngle = lookAngle.toFixed(3);
  }
  aimCamera();
  const world = new RAPIER.World(vec(0, -space.gravity, 0));
  world.timestep = fixedStep;
  const events = new RAPIER.EventQueue(true);
  let settings = { ...options.settings }, disposed = false, playing = false, paused = false;
  const treasures = options.treasures ?? TREASURES;
  let sequence = 0, selected: string | null = null, previous = 0, accumulator = 0, time = 0, droppedAt = -5;
  let shieldUntil = 0, glowUntil = 0, publishAt = 0;
  let lesson: Lesson | undefined, castEffects: Effect[] = [], dragged = false, modified = false, mode: CastingMode = 'tap';
  let casts = 0, extraCasts = 0, reaction = '', reactionUntil = 0, nextNearMiss = 0;
  const labelTextures: THREE.Texture[] = [];
  const rewards = new Map<Power, string>(), powerUntil: Partial<Record<Power, number>> = {};
  // POWER / CHARGE SLOT: the next game's kick consumes this same normalized power and raycast aim.
  let power = 0.5, charging = false;
  const aim = new THREE.Vector3(0, 1, -0.3).normalize();
  const objects = new Map<string, BodyObject>(), handles = new Map<number, string>();
  let objective = startObjective('keepy-uppy', []);
  const particles: { points: THREE.Points; velocity: Float32Array; life: number }[] = [];
  const magic: { root: THREE.Group; effect: Effect; age: number; duration: number }[] = [];
  const animatedCandles: THREE.Group[] = [];
  const projectiles: { mesh: THREE.Mesh; origin: THREE.Vector3; destination: THREE.Vector3; target: string; age: number }[] = [];
  let drag: { id: string; pointer: number; startX: number; startY: number; moved: boolean; frozen: boolean; offset: THREE.Vector3; plane: THREE.Plane } | null = null;
  let looking: { pointer: number; x: number; y: number; angle: number; observation?: boolean; moved?: boolean } | null = null;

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

  scene.add(new THREE.HemisphereLight('#a5dfec', '#182f35', 1.1));
  const key = new THREE.DirectionalLight('#ffdb9e', 2.1);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.normalBias = 0.04;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 9, bottom: -4, near: 0.5, far: 25 });
  key.position.set(-3, 7, 5); scene.add(key);
  const roomLight = new THREE.PointLight(space.light, space.lightIntensity, 14);
  roomLight.position.set(2.2, 2, -1.5); scene.add(roomLight);
  const room = new THREE.Group(); room.scale.set(space.width / 14, 1, space.depth / 16); scene.add(room);
  let study: Awaited<ReturnType<typeof buildStudy>> | undefined;
  if (space.name === 'room') {
    try { study = await buildStudy(room, space, libraryModel); renderer.domElement.dataset.materials = '2k-pbr'; }
    catch { options.onAssetWarning?.('The detailed materials could not open; using the procedural study.'); }
    scene.backgroundIntensity = 0.09; scene.backgroundBlurriness = 0.08;
    renderer.domElement.dataset.scenery = 'live-3d';
  }
  // The other rooms retain their earlier procedural detail until the PBR rollout.
  if (!study) {
  // A shallow dollhouse on a stepped base: modeled thickness, alcoves and a layered wizardly vista.
  mesh(room, new THREE.BoxGeometry(14, 0.4, 16), material('#18323d'), vec(0, -0.35, -3));
  mesh(room, new THREE.BoxGeometry(13.6, 0.15, 15.7), material(space.floor), vec(0, -0.08, -3));
  for (const side of [-1, 1]) {
    mesh(room, new THREE.BoxGeometry(3.5, 6.2, 0.6), material(space.wall), vec(side * 5.15, 3, -7));
    mesh(room, new THREE.BoxGeometry(0.3, 5.6, 8), material(space.wall), vec(side * 6.75, 2.7, -3));
    for (let i = 0; i < 6; i++) mesh(room, new THREE.BoxGeometry(3.4, 0.06, 0.07), material('#42616a'), vec(side * 5.15, i * 1.1 + 0.4, -6.65));
    mesh(room, new THREE.CylinderGeometry(0.2, 0.28, 3.4, 12), material('#b39d76'), vec(side * 3.25, 1.7, -6.6));
    mesh(room, new THREE.BoxGeometry(0.6, 0.18, 0.7), material('#d3bb8d'), vec(side * 3.25, 0.08, -6.6));
  }
  mesh(room, new THREE.BoxGeometry(14, 0.28, 0.8), material('#8a7351'), vec(0, 6.6, -6.8));
  mesh(room, new THREE.TorusGeometry(3.25, 0.2, 8, 48, Math.PI), material('#b39d76'), vec(0, 3.4, -6.6));
  const rug = mesh(room, new THREE.CircleGeometry(2.25, 64), material(space.wall), vec(0, 0.012, 0.3)); rug.rotation.x = -Math.PI / 2;
  for (const radius of [1.85, 2.08]) {
    const trim = mesh(room, new THREE.TorusGeometry(radius, 0.016, 4, 64), material('#b7aa7d'), vec(0, 0.025, 0.3)); trim.rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const rune = mesh(room, new THREE.OctahedronGeometry(0.065), material('#c8ba86'), vec(Math.cos(angle) * 1.94, 0.03, Math.sin(angle) * 1.94 + 0.3)); rune.scale.y = 0.2;
  }
  for (let x = -6; x <= 6; x++) {
    mesh(room, new THREE.BoxGeometry(0.018, 0.005, 15.6), material('#769095'), vec(x, 0, -3));
  }
  for (let z = -10; z <= 4; z++) mesh(room, new THREE.BoxGeometry(13.5, 0.005, 0.018), material('#769095'), vec(0, 0, z));
  if (space.mood === 'moonlit') {
    mesh(room, new THREE.SphereGeometry(0.9, 24, 16), new THREE.MeshBasicMaterial({ color: '#f1e7d0' }), vec(1.8, 1.5, -25));
    for (let i = 0; i < 35; i++) mesh(room, new THREE.OctahedronGeometry(0.02 + i % 3 * 0.008), new THREE.MeshBasicMaterial({ color: '#d6d2fa' }), vec(Math.sin(i * 2.4) * 10, -2 + (i % 13) * 0.45, -27));
    for (const [x, z, h] of [[-2.5, -12, 2.8], [2, -16, 3.5], [-0.6, -20, 2.3], [6, -22, 3], [-6, -18, 3.8]]) {
      const island = mesh(room, new THREE.ConeGeometry(1.5, 2.7, 7), material('#283b50'), vec(x, -1.3, z)); island.rotation.z = Math.PI;
      mesh(room, new THREE.CylinderGeometry(1.5, 1.5, 0.18, 7), material('#4c5c68'), vec(x, 0, z));
      mesh(room, new THREE.CylinderGeometry(0.4, 0.5, h, 12), material('#3b405c'), vec(x, h / 2, z));
      mesh(room, new THREE.ConeGeometry(0.65, 1.2, 12), material('#66567f'), vec(x, h + 0.5, z));
      mesh(room, new THREE.BoxGeometry(0.12, 0.3, 0.03), new THREE.MeshBasicMaterial({ color: '#ffc77d' }), vec(x, h * 0.6, z + 0.5));
    }
  } else if (space.mood === 'ember') {
    for (let i = 0; i < 5; i++) {
      mesh(room, new THREE.BoxGeometry(0.35, 5.5, 0.4), material('#594844'), vec((i - 2) * 1.4, 2.75, -10 - i * 1.4));
    }
    mesh(room, new THREE.BoxGeometry(4.2, 0.25, 3), material('#64534b'), vec(0, 1.2, -11));
    mesh(room, new THREE.CylinderGeometry(1.2, 1.4, 2.4, 12), material('#59423d'), vec(0, 1.2, -17));
    mesh(room, new THREE.SphereGeometry(0.85, 16, 10), material('#ff9f53', { emissive: '#fd6735', emissiveIntensity: 2 }), vec(0, 2.7, -17));
  } else {
    const soil = mesh(room, new THREE.CircleGeometry(12, 48), material('#315043'), vec(0, 0.1, -14)); soil.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 11; i++) {
      const x = Math.sin(i * 2.1) * 9, z = -10 - i * 1.2, h = 3 + i % 3;
      const tree = libraryModel(`assets/models/spell-${i % 2 ? 'oak' : 'pine'}.glb`, h);
      if (tree) { tree.position.set(x, h / 2, z); room.add(tree); }
      else mesh(room, new THREE.ConeGeometry(1, h, 10), material('#4b836c'), vec(x, h / 2, z));
    }
    for (let i = 0; i < 4; i++) mesh(room, new THREE.TorusGeometry(3.2, 0.06, 6, 40, Math.PI), material('#b4b897'), vec(0, 3.5, -9 - i * 2.5));
  }
  const display = space.mood === 'forest' ? 'oak' : space.mood === 'ember' ? 'barrel' : 'bookcase';
  for (const [asset, x, y, z, size] of [[display, -5.1, 1.7, -5.8, 3.5], [display, 5.1, 1.7, -5.8, 3.5], ['table', 4.5, 0.6, -1.6, 2], ['chair', 5.2, 0.7, 0.3, 1.4], ['plant', -5, 0.9, -1.1, 1.8]] as const) {
    const model = libraryModel(`assets/models/spell-${asset}.glb`, size); if (model) { model.position.set(x, y, z); room.add(model); }
  }
  if (space.mood === 'moonlit') for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const books = libraryModel('assets/models/spell-books.glb', 0.6);
    if (books) { books.position.set(side * 5.1 + (i % 2 ? 0.45 : -0.4), 0.6 + Math.floor(i / 2) * 0.85, -5.4); room.add(books); }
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
  }
  // Batch static scenery only. Selectable/animated objects keep their own identities and meshes.
  room.updateMatrixWorld(true);
  const inverse = room.matrixWorld.clone().invert();
  const batches = new Map<string, { material: THREE.Material; geometry: THREE.BufferGeometry[] }>();
  const scenery: THREE.Mesh[] = [];
  room.traverse(child => { if (child instanceof THREE.Mesh && !Array.isArray(child.material)) scenery.push(child); });
  for (const child of scenery) {
    const m = child.material as THREE.MeshStandardMaterial;
    const key = [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness, m.map?.uuid, m.normalMap?.uuid, m.roughnessMap?.uuid,
      m.transparent, m.opacity, m.side, m.alphaTest, m.vertexColors, m.flatShading, child.geometry.index !== null,
      Object.entries(child.geometry.attributes).map(([name, a]) => `${name}:${a.itemSize}:${a.normalized}`).sort().join(',')].join('|');
    let batch = batches.get(key); if (!batch) { batch = { material: m.clone(), geometry: [] }; batches.set(key, batch); }
    batch.geometry.push(child.geometry.clone().applyMatrix4(inverse.clone().multiply(child.matrixWorld)));
    child.removeFromParent(); freeObject(child);
  }
  for (const batch of batches.values()) {
    const combined = mergeGeometries(batch.geometry);
    if (combined) { mesh(room, combined, batch.material); batch.geometry.forEach(g => g.dispose()); }
    else for (const geometry of batch.geometry) mesh(room, geometry, batch.material);
  }
  if (study) {
    study.immersive.scale.copy(room.scale); scene.add(study.immersive);
    study.moon.root.scale.copy(room.scale); scene.add(study.moon.root);
  }
  const moon = space.moonDiscovery && study ? study.moon : undefined;
  const targetMeshes = () => [...objects.values()].map(o => o.mesh as THREE.Object3D).concat(moon ? [moon.target] : []);
  const image = new Image();
  const texture = new THREE.Texture(image); texture.colorSpace = THREE.SRGBColorSpace;
  image.onload = () => { if (!disposed) texture.needsUpdate = true; };
  image.src = oceanImage;
  world.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.12, 4.5).setTranslation(0, -0.14, 0));
  const selection = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.022, 6, 48), new THREE.MeshBasicMaterial({ color: '#fff1b5', depthTest: false }));
  selection.renderOrder = 10; scene.add(selection);
  const shield = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    material('#9df9e5', { transparent: true, opacity: 0.12, side: THREE.DoubleSide, wireframe: true }));
  shield.position.set(0, 0.1, 0); scene.add(shield);

  function restInBackground(value: BodyObject) { value.collider.setEnabled(false); }

  function libraryModel(path: string, size: number) {
    const template = models.get(path); if (!template) return null;
    const copy = template.clone(true); copy.scale.multiplyScalar(size);
    copy.traverse(child => { if (child instanceof THREE.Mesh) {
      child.geometry = child.geometry.clone(); child.material = Array.isArray(child.material) ? child.material.map(m => m.clone()) : child.material.clone();
      child.castShadow = true; child.receiveShadow = true;
    } });
    return copy;
  }
  function objectMesh(kind: ObjectKind, color: string = OBJECTS[kind].color, model = OBJECT_MODELS[kind]): THREE.Group {
    const group = new THREE.Group();
    const library = model && libraryModel(model, OBJECTS[kind].radius * 2);
    if (library) { group.add(library); return group; }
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
      const hinge = new THREE.Group(); hinge.name = 'door-hinge'; hinge.position.x = -0.48; group.add(hinge);
      mesh(hinge, new THREE.BoxGeometry(0.95, 2.4, 0.14), mat, vec(0.48, 0, 0));
      for (const x of [-0.32, -0.1, 0.1, 0.32]) mesh(hinge, new THREE.BoxGeometry(0.016, 2.3, 0.02), material('#b6a180'), vec(x + 0.48, 0, 0.08));
      mesh(hinge, new THREE.SphereGeometry(0.065, 10, 8), material('#e0c17e', { metalness: 0.6 }), vec(0.79, 0, 0.13));
      for (const x of [-0.57, 0.57]) mesh(group, new THREE.BoxGeometry(0.16, 2.66, 0.3), material('#b6a180'), vec(x, 0, -0.08));
      mesh(group, new THREE.BoxGeometry(1.3, 0.16, 0.3), material('#b6a180'), vec(0, 1.25, -0.08));
      const portal = mesh(group, new THREE.PlaneGeometry(0.94, 2.4), new THREE.MeshBasicMaterial({ color: '#f3d19c', side: THREE.DoubleSide }), vec(0, 0, -0.1));
      portal.name = 'portal'; portal.visible = false;
    } else if (kind === 'chest') {
      mesh(group, new THREE.BoxGeometry(0.8, 0.42, 0.56), mat, vec(0, -0.14, 0));
      const lid = new THREE.Group(); lid.name = 'lid'; lid.position.set(0, 0.07, -0.28); group.add(lid);
      mesh(lid, new THREE.BoxGeometry(0.84, 0.16, 0.6), material(color), vec(0, 0.08, 0.28));
      for (const x of [-0.27, 0.27]) mesh(lid, new THREE.BoxGeometry(0.05, 0.18, 0.62), material('#d8ba78'), vec(x, 0.08, 0.28));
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
    } else if (kind !== 'star') {
      mesh(group, new THREE.BoxGeometry(radius * 2, radius * 2, radius * 2), mat);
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

  function spawn(kind: ObjectKind, position: THREE.Vector3, role: BodyObject['role'] = OBJECTS[kind].role, address?: EnvironmentObject): BodyObject {
    const id = address?.id ?? `object-${++sequence}`, spec = OBJECTS[kind];
    const desc = isFixture(kind) ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.6).setCcdEnabled(true);
    const body = world.createRigidBody(desc.setTranslation(position.x, position.y, position.z));
    body.setEnabledRotations(false, false, false, true);
    const descriptor = kind === 'door' ? RAPIER.ColliderDesc.cuboid(0.48, 1.2, 0.08) : kind === 'box' ? RAPIER.ColliderDesc.cuboid(spec.radius, spec.radius, spec.radius) : RAPIER.ColliderDesc.ball(spec.radius);
    const collider = world.createCollider(descriptor.setMass(spec.mass).setRestitution(0.2).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), body);
    const color = kind === 'balloon' ? ['#dc91b9', '#85cfd2', '#ddb982', '#a8a0de'][sequence % 4] : spec.color;
    const visual = objectMesh(kind, color, address?.model); visual.position.copy(position); visual.userData.id = id; scene.add(visual);
    if (address?.yaw) {
      const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(address.yaw));
      visual.quaternion.copy(rotation); body.setRotation(rotation, true);
    }
    if (kind === 'door' && address?.label) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#101b2a'; ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#c5b785'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 508, 124);
      ctx.fillStyle = '#f9e5b6'; ctx.textAlign = 'center'; ctx.font = '28px sans-serif'; ctx.fillText(address.label, 256, 52, 490);
      ctx.font = '22px sans-serif'; ctx.fillText(`Alohomora · level ${unlockLevelOf('alohomora')}`, 256, 92, 490);
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; labelTextures.push(map);
      mesh(visual, new THREE.PlaneGeometry(1.7, 0.43), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }), vec(0, 1.65, 0.12));
    }
    const value: BodyObject = { id, kind, role, body, collider, mesh: visual, age: 0, buoyancy: 1.16, levitated: false, frozen: false, anchor: position.clone(), iri: address?.iri, environmental: !!address, scale: 1,
      materialized: !address, opened: false, opening: 0, entered: false, destination: address?.destination, contents: address?.contents };
    if (address?.scale && address.scale !== 1) {
      value.scale = address.scale; visual.scale.setScalar(value.scale);
      const r = spec.radius * value.scale; collider.setShape(kind === 'door' ? new RAPIER.Cuboid(0.48 * value.scale, 1.2 * value.scale, 0.08 * value.scale) : new RAPIER.Ball(r));
    }
    objects.set(id, value); handles.set(collider.handle, id);
    return value;
  }
  function react(text: string) { reaction = text; reactionUntil = time + 3; }
  function dispatch(event: ObjectiveEvent) {
    const was = objective.status; objective = stepObjective(objective, event);
    // A finished objective freezes its score, not the world. Secrets and exits remain usable.
    if (was === 'running' && objective.status !== 'running') react(objective.status === 'lost' ? objective.message : space.successText);
  }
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
  function magicVisual(effect: Effect, position: THREE.Vector3, color: string) {
    if (magic.length >= 12) { const old = magic.shift()!; scene.remove(old.root); freeObject(old.root); }
    const root = new THREE.Group(); root.position.copy(position); scene.add(root);
    const glow = () => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const ring = (radius: number, y = 0, flat = false) => {
      const r = mesh(root, new THREE.TorusGeometry(radius, 0.025, 5, 40), glow(), vec(0, y, 0));
      if (flat) r.rotation.x = Math.PI / 2; return r;
    };
    const stroke = (points: number[][]) => root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p => new THREE.Vector3(...p))),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false })));
    if (effect === 'freeze' || effect === 'freeze-all') {
      for (let i = 0; i < (effect === 'freeze-all' ? 18 : 8); i++) {
        const a = i * 2.4, r = effect === 'freeze-all' ? 1.8 : 0.65;
        const crystal = mesh(root, new THREE.OctahedronGeometry(0.11), glow(), vec(Math.cos(a) * r, Math.sin(a) * r, Math.sin(i) * 0.4)); crystal.scale.y = 2;
      }
    } else if (['ascend', 'nudge', 'lower', 'sink', 'levitate'].includes(effect)) {
      const down = effect === 'lower' || effect === 'sink', count = effect === 'ascend' ? 3 : 1;
      for (let i = 0; i < count; i++) stroke([[-0.35, i * 0.3, 0], [0, (down ? -0.35 : 0.35) + i * 0.3, 0], [0.35, i * 0.3, 0]]);
      ring(effect === 'levitate' ? 0.75 : 0.45, -0.35, true);
      if (effect === 'sink') ring(0.65, -0.55, true);
    } else if (effect === 'fling' || effect === 'summon' || effect === 'spirit') {
      for (let i = 0; i < (effect === 'spirit' ? 5 : 3); i++) {
        const points = Array.from({ length: 24 }, (_, n) => [Math.sin(n / 6 + i) * 0.25 + (i - 1) * 0.22, n / 16 - 0.5, -n / 10]); stroke(points);
      }
      if (effect === 'summon') ring(0.55);
    } else if (effect === 'unlock' || effect === 'release') {
      for (const side of [-1, 1]) {
        const r = mesh(root, new THREE.TorusGeometry(0.4, 0.035, 6, 24, Math.PI), glow(), vec(side * 0.3, 0, 0)); r.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      if (effect === 'unlock') { ring(0.12, 0.3); stroke([[0, 0.18, 0], [0, -0.4, 0], [0.18, -0.4, 0]]); }
    } else if (effect.startsWith('transfigure:')) {
      ring(0.7).rotation.y = 0.6; ring(0.9).rotation.y = -0.6;
      if (effect.endsWith('rabbit')) for (const x of [-0.15, 0.15]) mesh(root, new THREE.SphereGeometry(0.12, 8, 6), glow(), vec(x, 0.5, 0)).scale.y = 3;
      else if (effect.endsWith('bird')) stroke([[-0.8, 0.3, 0], [-0.3, 0.5, 0], [0, 0, 0], [0.3, 0.5, 0], [0.8, 0.3, 0]]);
      else if (effect.endsWith('star')) mesh(root, new THREE.OctahedronGeometry(0.5), glow());
      else for (let i = 0; i < 3; i++) ring(0.15 + i * 0.09, i * 0.25);
    } else if (effect === 'disintegrate') {
      for (let i = 0; i < 12; i++) mesh(root, new THREE.TetrahedronGeometry(0.08), glow(), vec(Math.sin(i * 2.4) * 0.45, Math.cos(i * 2.4) * 0.45, Math.sin(i) * 0.3));
    } else {
      const count = effect === 'repel' ? 4 : effect === 'blast' || effect === 'bombard' ? 3 : 2;
      for (let i = 0; i < count; i++) { const r = ring(0.35 + i * 0.22, 0, effect === 'shield'); r.rotation.y = effect === 'inflate' ? i * Math.PI / 2 : i * 0.15; }
      if (effect === 'light') for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; stroke([[Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0], [Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0]]); }
      if (effect === 'reset') root.rotation.x = Math.PI / 3;
    }
    magic.push({ root, effect, age: 0, duration: effect.includes('freeze') ? 2.2 : 1.1 });
  }
  function remove(value: BodyObject, cause?: RemovalCause) {
    if (!objects.has(value.id)) return;
    if (cause && protectedObject(value)) return;
    if (cause) burst(value.mesh.position, OBJECTS[value.kind].color);
    if (cause && value.role === 'balloon') dispatch({ type: 'balloon-removed', id: value.id, cause });
    if (cause && value.role === 'hazard') dispatch({ type: 'hazard-removed', id: value.id, cause: cause === 'ground' ? 'ground' : 'magic' });
    handles.delete(value.collider.handle); world.removeRigidBody(value.body);
    scene.remove(value.mesh); freeObject(value.mesh); objects.delete(value.id);
    if (selected === value.id) selected = null;
  }
  function freeze(value: BodyObject, frozen: boolean) {
    // A fixture stays fixed: un-freezing it would hand it to the bounds clamp, which pulls it into the room.
    if (isFixture(value.kind)) { value.frozen = true; value.levitated = false; return; }
    if (frozen && value.materialized && (protectedObject(value) || time < (powerUntil['freeze-guard'] ?? 0))) return;
    value.frozen = frozen; value.levitated = false; value.body.setLinvel(vec(), true);
    value.body.setBodyType(frozen ? RAPIER.RigidBodyType.Fixed : RAPIER.RigidBodyType.Dynamic, true);
  }
  function materialize(value: BodyObject) {
    if (value.materialized) return;
    value.materialized = true; value.mesh.visible = true; value.collider.setEnabled(true);
  }
  function push(value: BodyObject, direction: THREE.Vector3, strength: number) {
    if (isFixture(value.kind)) return;
    materialize(value);
    freeze(value, false); value.body.applyImpulse(direction.multiplyScalar(strength * value.body.mass()), true);
  }
  function protectedObject(value: BodyObject) { return value.materialized && value.kind !== 'door' && time < (powerUntil.ward ?? 0); }
  function useReward(id: Power) {
    if (!playing || paused || !rewards.has(id)) return false;
    const item = treasures.find(t => t.id === id);
    if (!item) return false;
    if (id === 'keep-aloft') {
      const chosen = selected ? objects.get(selected) : undefined;
      const target = chosen && chosen.materialized && chosen.role !== 'prop' ? chosen : [...objects.values()].filter(o => o.materialized && o.role !== 'prop').sort((a, b) => a.mesh.position.y - b.mesh.position.y)[0];
      if (!target) { react('Choose a moving balloon or box for Keep-aloft.'); return false; }
      freeze(target, false); target.heldUntil = time + item.seconds; target.anchor.copy(target.mesh.position); target.anchor.y = Math.max(2.4, target.anchor.y);
    } else if (id === 'bonus-cast') extraCasts++;
    else {
      if (id === 'freeze-guard') for (const obj of objects.values()) if (obj.materialized && obj.role !== 'prop') freeze(obj, false);
      powerUntil[id] = time + item.seconds;
    }
    const body = objects.get(rewards.get(id)!); if (body) remove(body);
    rewards.delete(id); react(`${item.title}: ${item.description}`); publish(); return true;
  }
  function conjure(value: BodyObject, kind: ObjectKind) {
    // CONJURE SLOT: preserve identity/role for hazards; the objective knows what the transformed thing was.
    burst(value.mesh.position, OBJECTS[kind].color);
    if (value.role === 'balloon') { dispatch({ type: 'balloon-removed', id: value.id, cause: 'transfigure' }); value.role = 'prop'; }
    scene.remove(value.mesh); freeObject(value.mesh);
    value.mesh = objectMesh(kind); value.mesh.position.copy(value.body.translation()); value.mesh.userData.id = value.id;
    scene.add(value.mesh); value.kind = kind; value.anchor.copy(value.mesh.position); value.age = 0; value.scale = 1;
    value.collider.setShape(new RAPIER.Ball(OBJECTS[kind].radius)); value.collider.setSensor(false);
    value.opened = false; value.opening = 0; value.destination = undefined; value.contents = undefined;
    freeze(value, false); value.buoyancy = 1; value.body.setGravityScale(0, true);
  }

  // Mechanics are effect functions; new games supply a different table against these same body operations.
  const effects: Record<Effect, (target?: BodyObject) => boolean> = {
    levitate(target) {
      if (!target || isFixture(target.kind)) return false;
      const held = target.levitated; freeze(target, false); target.levitated = !held;
      target.buoyancy = 1.16; target.anchor.copy(target.mesh.position); target.anchor.y = Math.max(3.2, target.anchor.y);
      return true;
    },
    summon(target) {
      if (target?.kind === 'door') return false;
      const prop = target?.iri ? target : [...objects.values()].find(obj => obj.environmental && obj.kind !== 'door');
      if (!prop) return false;
      materialize(prop);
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
      const object = target;
      if (!object || !isUnlockTarget(object.kind)) return false;
      materialize(object);
      if (!object.opened) {
        object.opened = true; burst(object.mesh.position, '#ffe6a1');
        if (object.kind === 'door') { object.collider.setSensor(true); const portal = object.mesh.getObjectByName('portal'); if (portal) portal.visible = true; }
        if (object.kind === 'chest') {
          const at = object.mesh.position.clone().add(vec3(0, 0.8 * object.scale, 0.25));
          const item = drawTreasure(space.treasures, treasures);
          if (item) {
            const treasure = spawn(item.kind, at, 'prop', { id: `${object.id}-treasure`, iri: item.iri, kind: item.kind, position: [at.x, at.y, at.z], scale: 1 });
            materialize(treasure); treasure.environmental = false; treasure.reward = item.id;
            rewards.set(item.id, treasure.id); react(`${item.title} found. Choose a target, then use your gift.`);
          } else react('This chest has no treasures configured.');
          if (!space.custom) options.onDiscovery?.(space.name === 'room' ? 'study-secret' : space.name === 'workshop' ? 'workshop-secret' : 'grove-secret');
        }
      }
      return true;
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
    'freeze-all'() { for (const obj of objects.values()) { materialize(obj); freeze(obj, true); } return true; },
    reset() { reset(objective.kind); return true; },
    'transfigure:rabbit'(target) { if (!target || isFixture(target.kind)) return false; conjure(target, 'rabbit'); return true; },
    'transfigure:bird'(target) { if (!target || isFixture(target.kind)) return false; conjure(target, 'bird'); return true; },
    'transfigure:star'(target) { if (!target || isFixture(target.kind)) return false; conjure(target, 'star'); return true; },
    'transfigure:bubble'(target) { if (!target || isFixture(target.kind)) return false; conjure(target, 'bubble'); return true; },
  };
  function vec3(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z); }
  function cast(spell: Spell): boolean {
    if (!playing || paused || !['supported', 'demo-recorded'].includes(spell.status) || options.canCast?.(spell) === false) return false;
    if (selected === 'moon-window' && spell.effect !== 'light' && spell.effect !== 'reset') { react(space.moonDiscovery!.hint); return false; }
    const target = selected ? objects.get(selected) : undefined;
    // Validate before generic bubble/gift interactions: an incompatible target must stay untouched.
    if (spell.effect === 'unlock' && !isUnlockTarget(target?.kind)) return false;
    if (target?.reward) return useReward(target.reward);
    if (objective.status === 'running' && lesson && casts >= lesson.casts + extraCasts && spell.effect !== 'reset') { react('No casts left. Use a Bonus cast gift or restart the lesson.'); return false; }
    const origin = target?.mesh.position.clone() ?? vec3(0, 3, 0);
    const popsBubble = target?.kind === 'bubble';
    if (target && protectedObject(target) && ['disintegrate', 'bombard', 'blast', 'freeze', 'sink', 'lower'].includes(spell.effect)) { react('Ward protects this object.'); return false; }
    if (popsBubble && !protectedObject(target!)) remove(target!, 'magic');
    else if (!effects[spell.effect]?.(target)) return false;
    if (spell.effect === 'light' && selected === 'moon-window' && moon) {
      if (moon.reveal() && !space.custom) options.onDiscovery?.(space.moonDiscovery!.achievement);
      react(space.moonDiscovery!.message);
    }
    // Selection, dragging and failed spells leave scenery dormant. Reset/removal may replace
    // the addressed body, so only materialize the same still-live object after a successful cast.
    if (target && objects.get(target.id) === target) materialize(target);
    magicVisual(popsBubble ? 'disintegrate' : spell.effect, origin, spell.color);
    if (spell.effect !== 'reset') { castEffects.push(spell.effect); casts++; }
    if (lesson?.difficulty === 'very-easy' && spell.effect === 'freeze-all') { objective = { ...objective, status: 'won', message: 'A quiet start. Very easy complete; Easy is ready whenever you are.' }; react(space.successText); }
    options.onCast(popsBubble ? { ...spell, effect: 'disintegrate', description: 'The bubble popped.' } : spell); publish(); return true;
  }
  function reset(kind: ObjectiveKind, nextLesson: Lesson | undefined = lesson) {
    lesson = nextLesson;
    castEffects = []; casts = 0; extraCasts = 0; dragged = false;
    modified = !!options.practice || space.custom || ['balloonCount', 'buoyancyDecay', 'boxInterval', 'fallHeight'].some(key => settings[key as keyof SpellSettings] !== DEFAULT_SETTINGS[key as keyof SpellSettings]) || space.gravity !== 4.5;
    mode = settings.clickToCast ? 'tap' : 'manual'; rewards.clear(); for (const key of Object.keys(powerUntil)) delete powerUntil[key as Power];
    reaction = ''; reactionUntil = 0; nextNearMiss = 0;
    moon?.reset();
    drag = null; charging = false; accumulator = 0;
    for (const projectile of projectiles) { scene.remove(projectile.mesh); freeObject(projectile.mesh); }
    projectiles.length = 0;
    for (const particle of particles) { scene.remove(particle.points); freeObject(particle.points); }
    particles.length = 0;
    for (const visual of magic) { scene.remove(visual.root); freeObject(visual.root); }
    magic.length = 0;
    for (const obj of [...objects.values()]) remove(obj);
    labelTextures.forEach(t => t.dispose()); labelTextures.length = 0;
    selected = null; shieldUntil = 0; glowUntil = 0; time = 0; droppedAt = kind === 'box-drop' ? -settings.boxInterval : 0;
    const balloons = [];
    const count = space.custom || kind === 'box-drop' ? 0 : settings.balloonCount !== DEFAULT_SETTINGS.balloonCount ? settings.balloonCount : lesson?.count ?? settings.balloonCount;
    for (let i = 0; i < count; i++) {
      const x = count === 1 ? 0 : ((i % 5) - Math.min(4, count - 1) / 2) * 0.9;
      balloons.push(spawn('balloon', vec3(x, 2.8 + Math.floor(i / 5) * 0.8 + (i % 2) * 0.5, 0.4)).id);
    }
    if (space.custom) for (const item of space.customObjects) for (let i = 0; i < item.count; i++) {
      const o = spawn(item.kind, vec3(((sequence % 5) - 2) * 0.95, 2.7 + (i % 3) * 0.75, -0.4 + sequence % 3 * 0.4));
      if (o.role === 'balloon') balloons.push(o.id);
    }
    objective = startObjective(kind, balloons, lesson?.seconds ?? 20); playing = true; publish();
    for (const prop of space.environment) {
      const obj = spawn(prop.kind, new THREE.Vector3(...prop.position), 'prop', prop); freeze(obj, true); restInBackground(obj);
    }
    publish();
  }
  function publish() {
    const targets: GameView['objects'] = [...objects.values()].map(o => ({ id: o.id, kind: o.kind, iri: o.iri, label: space.environment.find(p => p.id === o.id)?.label, environmental: o.environmental, materialized: o.materialized, opened: o.opened,
        position: { ...o.body.translation() }, scale: o.scale, frozen: o.frozen, levitated: o.levitated, solid: o.materialized && !o.collider.isSensor() }));
    if (moon) targets.push({ id: 'moon-window', kind: 'window', label: 'Moonlit willow · Lumos', environmental: true, materialized: false, opened: moon.seen,
      position: moon.target.getWorldPosition(new THREE.Vector3()), scale: 1, frozen: false, levitated: false, solid: false });
    options.onChange({ objective, selected, selectedKind: selected === 'moon-window' ? 'window' : selected ? objects.get(selected)?.kind ?? null : null,
      objects: targets,
      power, shieldSeconds: Math.max(0, shieldUntil - time), playing, effects: [...castEffects], dragged, modified, mode,
      castsLeft: lesson && objective.status === 'running' ? Math.max(0, lesson.casts + extraCasts - casts) : null, rewards: [...rewards.keys()],
      reaction: time < reactionUntil ? reaction : '', powers: Object.entries(powerUntil).filter(([, until]) => until > time).map(([id, until]) => ({ id: id as Power, seconds: until - time })) });
  }

  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function aimRay(event: PointerEvent) {
    const bounds = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, 1 - (event.clientY - bounds.top) / bounds.height * 2);
    raycaster.setFromCamera(pointer, camera);
  }
  function pick(event: PointerEvent) {
    if (paused || drag || !event.isPrimary || event.button !== 0) return;
    aimRay(event);
    // Scenery has an address, but no selection outline or collision before a spell wakes it.
    const hits = raycaster.intersectObjects(targetMeshes(), true);
    const hit = hits[0];
    if (hit && playing) {
      let ancestor: THREE.Object3D | null = hit.object;
      while (ancestor && !ancestor.userData.id) ancestor = ancestor.parent;
      selected = ancestor?.userData.id ?? null;
      const target = selected ? objects.get(selected) : undefined;
      if (selected === 'moon-window') {
        looking = { pointer: event.pointerId, x: event.clientX, y: event.clientY, angle: lookTarget, observation: true };
        renderer.domElement.setPointerCapture(event.pointerId);
      }
      // A fixture can be chosen as a spell's target (Alohomora opens a door) but never dragged.
      if (target && !isFixture(target.kind)) {
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -target.mesh.position.z);
        const hitPoint = raycaster.ray.intersectPlane(plane, new THREE.Vector3()) ?? target.mesh.position;
        drag = { id: target.id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false,
          frozen: target.frozen, plane, offset: target.mesh.position.clone().sub(hitPoint) };
        renderer.domElement.setPointerCapture(event.pointerId);
      }
    } else {
      looking = { pointer: event.pointerId, x: event.clientX, y: event.clientY, angle: lookTarget }; renderer.domElement.setPointerCapture(event.pointerId);
      const point = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
      const target = selected ? objects.get(selected) : undefined;
      if (point && target) aim.copy(point).sub(target.mesh.position).normalize();
    }
    publish();
  }
  function move(event: PointerEvent) {
    if (looking && looking.pointer === event.pointerId) {
      if (Math.hypot(event.clientX - looking.x, event.clientY - looking.y) >= 6) looking.moved = true;
      if (looking.moved) look(looking.angle - (event.clientX - looking.x) * 0.003, true);
      return;
    }
    if (!drag || drag.pointer !== event.pointerId || paused || !playing) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    const target = objects.get(drag.id); if (!target) return;
    drag.moved = true;
    if (!target.materialized) return;
    dragged = true;
    target.environmental = false;
    target.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    aimRay(event);
    const point = raycaster.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!point) return;
    point.add(drag.offset); point.x = Math.max(-2.8, Math.min(2.8, point.x)); point.y = Math.max(0.5, Math.min(7, point.y));
    target.body.setNextKinematicTranslation(point); target.anchor.copy(point);
  }
  function releaseDrag(event: PointerEvent) {
    if (looking?.pointer === event.pointerId) {
      const observe = looking.observation && !looking.moved && event.type === 'pointerup';
      looking = null; if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
      if (observe && settings.clickToCast) options.onTargetTap?.();
      return;
    }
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
    if (renderer.xr.isPresenting) return;
    const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight), aspect = width / height;
    camera.aspect = aspect;
    camera.updateProjectionMatrix(); renderer.setSize(width, height);
    aimCamera();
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
        magicVisual('bombard', p.destination, '#ffb579');
        for (const obj of [...objects.values()]) {
          const distance = obj.mesh.position.distanceTo(p.destination);
          if (distance < 1.5 && obj.kind !== 'door') remove(obj, 'magic');
          else if (distance < 3) push(obj, obj.mesh.position.clone().sub(p.destination).normalize(), 5);
        }
        scene.remove(p.mesh); freeObject(p.mesh); projectiles.splice(i, 1);
      }
    }
    if (!space.custom && objective.kind === 'box-drop' && objective.status === 'running' && time - droppedAt >= settings.boxInterval) {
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
      if (value.levitated || time < (value.heldUntil ?? 0)) {
        value.body.setGravityScale(0, true);
        value.body.setLinvel(vec(0, (value.anchor.y - value.body.translation().y) * 3, 0), true);
      } else if (value.kind === 'balloon') {
        value.buoyancy = Math.max(0, value.buoyancy - settings.buoyancyDecay * dt);
        value.body.setGravityScale(1, true); value.body.addForce(vec(0, space.gravity * value.body.mass() * value.buoyancy, 0), true);
      } else if (value.reward || ['rabbit', 'bird', 'star', 'bubble'].includes(value.kind)) {
        value.body.setGravityScale(0, true);
        const y = value.kind === 'bird' ? Math.cos(value.age * 2) * 0.6 : Math.cos(value.age * 3) * 0.3;
        value.body.setLinvel(vec(value.kind === 'bird' ? Math.sin(value.age * 1.3) * 0.8 : 0, y, 0), true);
      } else value.body.setGravityScale(1, true);
      if (time < (powerUntil['slow-fall'] ?? 0)) {
        value.body.setGravityScale(0.25, true); const v = value.body.linvel(); if (v.y < -0.8) value.body.setLinvel(vec(v.x, -0.8, v.z), true);
      }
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
      if (value.materialized && value.role !== 'prop' && p.y < space.nearMissHeight && !value.nearFloor && time >= nextNearMiss) {
        value.nearFloor = true; nextNearMiss = time + 4; react(space.nearMissText);
      } else if (p.y > space.nearMissHeight + 0.6) value.nearFloor = false;
      if (protectedObject(value) && p.y < OBJECTS[value.kind].radius * value.scale + 0.2) { value.body.setTranslation(vec(p.x, 1.2, p.z), true); value.body.setLinvel(vec(0, 1.2, 0), true); }
      if (value.role === 'hazard' && time < shieldUntil && p.y < 3.2 && value.body.linvel().y < 0) { remove(value, 'magic'); continue; }
      if (value.kind === 'star') value.mesh.rotation.z += dt * 0.5;
      if (drag?.id !== value.id && value.age > 0.5 && p.y <= OBJECTS[value.kind].radius * value.scale + 0.025) {
        if (value.role !== 'prop') remove(value, 'ground');
        else if (['rabbit', 'bird', 'star', 'bubble'].includes(value.kind)) value.body.setTranslation(vec(p.x, 0.6, p.z), true);
      }
    }
    dispatch({ type: 'tick', dt, levitated: [...objects.values()].filter(o => o.role === 'hazard' && o.levitated && drag?.id !== o.id).map(o => o.id) });
  }
  const xr = createSpellXR(renderer, scene, {
    enabled: space.name === 'room',
    targets: targetMeshes,
    onState(state) { renderer.domElement.dataset.xr = state.presenting ? 'presenting' : 'idle'; previous = 0; if (!state.presenting) queueMicrotask(resize); options.onXRState?.(state); },
    onStart() { options.onXRStart?.(); },
    actions: () => [...(options.xrActions?.() ?? []), { id: 'exit', label: 'Exit VR', run: () => { void xr.exit(); } }],
    status: () => options.xrStatus?.() ?? space.title,
    onPoint(ray) {
      if (paused || !playing) return;
      const hit = ray.intersectObjects(targetMeshes(), true)[0];
      if (!hit) return;
      let node: THREE.Object3D | null = hit.object;
      while (node && !node.userData.id) node = node.parent;
      if (node) { selected = node.userData.id; publish(); if (settings.clickToCast) options.onTargetTap?.(); }
    },
  });
  function animate(now: number) {
    if (disposed) return;
    // Up to six fixed physics steps let modest devices keep time at 10 fps without an unbounded catch-up.
    const dt = previous ? Math.min((now - previous) / 1000, 0.1) : 0; previous = now;
    if (!xr.presenting) { lookAngle += (lookTarget - lookAngle) * Math.min(1, dt * 9); aimCamera(); }
    const visible = xr.presenting ? xr.visible : !document.hidden;
    if (charging && visible) power = Math.min(1, power + dt * 0.65);
    if (!paused && visible && playing) {
      accumulator += dt;
      while (accumulator >= fixedStep && playing) { advance(fixedStep); accumulator -= fixedStep; }
    } else accumulator = 0;
    const visualDt = paused || !visible ? 0 : dt;
    moon?.tick(visualDt);
    renderer.domElement.dataset.moonDiscovered = String(moon?.seen ?? false);
    for (let i = magic.length - 1; i >= 0; i--) {
      const visual = magic[i]; visual.age += visualDt;
      const t = visual.age / visual.duration;
      const rise = ['ascend', 'nudge', 'levitate', 'spirit'].includes(visual.effect) ? 1 : ['lower', 'sink'].includes(visual.effect) ? -1 : 0;
      visual.root.position.y += visualDt * rise * (visual.effect === 'ascend' ? 2 : 0.7);
      visual.root.scale.setScalar(1 + t * (['blast', 'bombard', 'repel', 'disintegrate'].includes(visual.effect) ? 3 : 0.4));
      visual.root.rotation.z += visualDt * (visual.effect.includes('freeze') ? 0.1 : visual.effect.startsWith('transfigure:') ? 1.5 : 0);
      visual.root.traverse(child => { if (child instanceof THREE.Mesh || child instanceof THREE.Line) for (const mat of Array.isArray(child.material) ? child.material : [child.material]) mat.opacity = Math.max(0, 0.9 * (1 - t)); });
      if (t >= 1) { scene.remove(visual.root); freeObject(visual.root); magic.splice(i, 1); }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i]; const particleDt = paused || !visible ? 0 : dt; particle.life -= particleDt;
      if (particle.life <= 0) { scene.remove(particle.points); freeObject(particle.points); particles.splice(i, 1); continue; }
      const positions = particle.points.geometry.attributes.position as THREE.BufferAttribute;
      for (let n = 0; n < positions.array.length; n++) (positions.array as Float32Array)[n] += particle.velocity[n] * particleDt;
      positions.needsUpdate = true; (particle.points.material as THREE.PointsMaterial).opacity = particle.life;
    }
    selection.visible = !!selected && objects.get(selected)?.materialized === true;
    if (selected && objects.has(selected)) { selection.position.copy(objects.get(selected)!.mesh.position); selection.quaternion.copy(xr.presenting ? renderer.xr.getCamera().quaternion : camera.quaternion); }
    shield.visible = time < shieldUntil; roomLight.intensity = time < glowUntil ? 35 : space.lightIntensity;
    for (const obj of objects.values()) if (obj.opened) {
      obj.opening = Math.min(1, obj.opening + visualDt / 0.85);
      const eased = 1 - (1 - obj.opening) ** 3;
      const hinge = obj.mesh.getObjectByName(obj.kind === 'door' ? 'door-hinge' : 'lid');
      if (hinge) { if (obj.kind === 'door') hinge.rotation.y = -1.7 * eased; else hinge.rotation.x = -1.45 * eased; }
      if (obj.kind === 'door' && obj.opening === 1 && !obj.entered && obj.destination && !paused && playing) {
        obj.entered = true; if (!space.custom) options.onDiscovery?.('secret-passage'); options.onDoorEnter?.(obj.destination);
      }
    }
    roomLight.color.set(time < glowUntil ? '#fff0ab' : space.light);
    if (study) study.immersive.visible = true;
    xr.update(now);
    renderer.render(scene, xr.presenting ? xr.camera : camera);
    if (now - publishAt > 100) { publish(); publishAt = now; }
  }
  // Show a composed room before the Start gesture without advancing the objective clock.
  reset(space.objective); playing = false; publish(); renderer.setAnimationLoop(animate);
  function look(angle: number, absolute = false) { lookTarget = Math.max(-0.8, Math.min(0.8, absolute ? angle : lookTarget + angle)); }
  return {
    cast, reset, useReward, look, enterVR: () => xr.enter(), exitVR: () => xr.exit(),
    select(id: string) { if (objects.has(id) || id === 'moon-window' && moon) { selected = id; publish(); } },
    pause(value: boolean) { paused = value; },
    charge(value: boolean) { charging = value; if (value) power = 0; publish(); },
    configure(next: SpellSettings) {
      const countChanged = settings.balloonCount !== next.balloonCount;
      if (playing && objective.status === 'running' && ['balloonCount', 'buoyancyDecay', 'boxInterval', 'fallHeight', 'clickToCast'].some(key => settings[key as keyof SpellSettings] !== next[key as keyof SpellSettings])) modified = true;
      settings = { ...next };
      if (countChanged && !space.custom) {
        const wasPlaying = playing;
        reset(objective.kind); playing = wasPlaying; modified = true; publish();
      }
      return countChanged;
    },
    dispose() {
      if (disposed) return; disposed = true; renderer.setAnimationLoop(null); observer.disconnect(); xr.dispose(); study?.dispose();
      renderer.domElement.removeEventListener('pointerdown', pick); renderer.domElement.removeEventListener('pointermove', move);
      renderer.domElement.removeEventListener('pointerup', releaseDrag); renderer.domElement.removeEventListener('pointercancel', releaseDrag);
      image.onload = null; texture.dispose(); environment?.dispose();
      labelTextures.forEach(t => t.dispose());
      freeObject(scene);
      for (const root of uploadedModels) {
        root.traverse(child => {
          if (child instanceof THREE.Mesh) for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
          }
        });
        freeObject(root);
      }
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); events.free(); world.free();
    },
  };
}
export type SpellGame = Awaited<ReturnType<typeof createSpellGame>>;

/** User-gesture mic activation. Sound is analysed locally and never recorded. */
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

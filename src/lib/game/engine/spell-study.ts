import * as THREE from 'three';
import type { SceneSpec } from '../spells/scenes';
import { buildMoonEncounter } from './spell-moon';

// Embedded, reviewed CC0 maps: this chunk is lazy with the game, never a CDN request.
const files = import.meta.glob<string>('../../../../static/assets/materials/spell-*.webp', { eager: true, query: '?url&inline', import: 'default' });

/** One completed environment slice. Workshop/Grove retain their previous art until their own pass. */
export async function buildStudy(room: THREE.Group, spec: SceneSpec, model: (path: string, size: number) => THREE.Group | null) {
  const textures: THREE.Texture[] = [];
  async function load(kind: string, channel: string, repeats: [number, number]) {
    const entry = Object.entries(files).find(([path]) => path.endsWith(`spell-${kind}-${channel}.webp`));
    if (!entry) throw new Error(`Missing bundled ${kind} ${channel} texture.`);
    const texture = await new THREE.TextureLoader().loadAsync(entry[1]); textures.push(texture);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(...repeats); texture.anisotropy = 4;
    if (channel === 'color') texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  async function pbr(kind: string, repeats: [number, number], color: string) {
    const [map, normalMap, arm] = await Promise.all(['color', 'normal', 'arm'].map(c => load(kind, c, repeats)));
    return new THREE.MeshStandardMaterial({ map, normalMap, aoMap: arm, roughnessMap: arm, metalnessMap: arm,
      metalness: 1, roughness: 1, color, normalScale: new THREE.Vector2(0.6, 0.6), aoMapIntensity: 0.7 });
  }
  let brick: THREE.MeshStandardMaterial, wood: THREE.MeshStandardMaterial;
  try { [brick, wood] = await Promise.all([pbr('brick', [3, 2], spec.wall), pbr('wood', [5, 8], spec.floor)]); }
  catch (error) { textures.forEach(t => t.dispose()); throw error; }
  const stone = new THREE.MeshStandardMaterial({ color: '#9f9aab', roughness: 0.82 });
  const gold = new THREE.MeshStandardMaterial({ color: '#b8a06a', metalness: 0.75, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: '#202535', roughness: 0.85 });
  const glow = new THREE.MeshStandardMaterial({ color: '#ffe0a6', emissive: '#f9c173', emissiveIntensity: 2.8 });
  const owned = [brick, wood, stone, gold, dark, glow];
  const immersive = new THREE.Group(); immersive.name = 'study-surround'; immersive.visible = false;
  // Outside room's batching pass; the player stands inside this complete enclosing shell.
  function add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Group = room) {
    const mesh = new THREE.Mesh(geo, mat.clone()); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  add(new THREE.BoxGeometry(16, 0.4, 24), dark, 0, -0.28, -3);
  add(new THREE.BoxGeometry(15.6, 0.12, 23.6), wood, 0, -0.04, -3);
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(4.4, 7.8, 0.45), brick, side * 5.6, 3.85, -8.2);
    // Clear side-wall doorway at z=-0.8. The wall has an actual opening behind the hinged door.
    add(new THREE.BoxGeometry(0.45, 7.8, 6.3), brick, side * 7.7, 3.85, -5.05);
    add(new THREE.BoxGeometry(0.45, 7.8, 6.7), brick, side * 7.7, 3.85, 3.65);
    add(new THREE.BoxGeometry(0.45, 4.2, 2.2), brick, side * 7.7, 5.7, -0.8);
    for (const z of [-7.7, -4.4, 1.8, 4.7]) {
      add(new THREE.CylinderGeometry(0.18, 0.22, 6.7, 16), stone, side * 7.35, 3.35, z);
      for (const y of [0.16, 6.6]) add(new THREE.BoxGeometry(0.65, 0.26, 0.65), stone, side * 7.35, y, z);
      const sconce = add(new THREE.TorusGeometry(0.22, 0.035, 8, 24), gold, side * 7.32, 3.2, z); sconce.rotation.y = Math.PI / 2;
      add(new THREE.CylinderGeometry(0.07, 0.09, 0.5, 12), stone, side * 7.05, 3.3, z);
      add(new THREE.SphereGeometry(0.09, 12, 8), glow, side * 7.05, 3.63, z).scale.y = 1.6;
    }
    for (const z of [-7.5]) {
      const shelf = model('assets/models/spell-bookcase.glb', 3.2); if (shelf) { shelf.position.set(side * 5.9, 1.6, z); room.add(shelf); }
      for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
        const books = model('assets/models/spell-books.glb', 0.65);
        if (books) { books.position.set(side * 5.9 + (col - 1) * 0.6, 0.6 + row * 0.86, z + 0.3); room.add(books); }
      }
    }
    add(new THREE.CylinderGeometry(0.2, 0.27, 4.1, 16), stone, side * 3.3, 2.05, -8.1);
  }
  // An open astronomical window: actual mullions, ribs and depth, no flat scene painted on a wall.
  for (const r of [3.3, 3.55]) add(new THREE.TorusGeometry(r, 0.12, 12, 64, Math.PI), stone, 0, 4.1, -8.1);
  add(new THREE.BoxGeometry(6.6, 0.3, 0.8), stone, 0, 0.12, -8.1);
  for (const x of [-1.7, 0, 1.7]) {
    const top = 4.1 + Math.sqrt(3.3 ** 2 - x ** 2), bottom = 0.25;
    add(new THREE.CylinderGeometry(0.055, 0.055, top - bottom, 10), gold, x, (top + bottom) / 2, -8.15);
  }
  for (const y of [2.6, 4.1]) add(new THREE.BoxGeometry(6.5, 0.065, 0.09), gold, 0, y, -8.1);
  for (let i = 0; i < 70; i++) add(new THREE.OctahedronGeometry(0.025 + i % 3 * 0.01), glow, Math.sin(i * 2.4) * 23, 3 + i % 15, -35 - i % 4);
  // Brass orrery and patterned rug give the floor a readable centre in both projections.
  const rug = add(new THREE.CylinderGeometry(2.7, 2.7, 0.025, 80), new THREE.MeshStandardMaterial({ color: spec.wall, roughness: 1 }), 0, 0.045, 0);
  for (const r of [2.3, 2.45, 2.6]) { const trim = add(new THREE.TorusGeometry(r, 0.015, 6, 80), gold, 0, 0.067, 0); trim.rotation.x = Math.PI / 2; }
  for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12; const inlay = add(new THREE.BoxGeometry(0.02, 0.008, i % 2 ? 0.1 : 0.2), gold, Math.sin(a) * 2.39, rug.position.y + 0.03, Math.cos(a) * 2.39); inlay.rotation.y = a; }
  for (let i = 0; i < 3; i++) { const ring = add(new THREE.TorusGeometry(0.75, 0.025, 8, 64), gold, 0, 2.1, -6.8); ring.rotation.set(i * 0.6, i * 1.1, i * 0.5); }
  add(new THREE.SphereGeometry(0.2, 24, 16), glow, 0, 2.1, -6.8);
  add(new THREE.CylinderGeometry(0.15, 0.3, 1.3, 16), stone, 0, 0.7, -6.8);
  for (const x of [-2.3, 2.5]) {
    add(new THREE.BoxGeometry(1.7, 0.12, 0.75), dark, x, 2.68, -2.7);
    for (const offset of [-0.6, 0.6]) add(new THREE.BoxGeometry(0.08, 1.1, 0.08), gold, x + offset, 2.1, -3);
  }
  for (const [asset, x, y, z, size] of [['table', 4.3, 0.7, 3.3, 2.2], ['chair', 5.2, 0.7, 4.6, 1.5], ['plant', -5.5, 0.8, 1.5, 1.7]] as const) {
    const m = model(`assets/models/spell-${asset}.glb`, size); if (m) { m.position.set(x, y, z); room.add(m); }
  }
  add(new THREE.BoxGeometry(15.5, 7.8, 0.45), brick, 0, 3.85, 7, immersive);
  add(new THREE.BoxGeometry(16, 0.3, 15.5), dark, 0, 7.9, -0.6, immersive);
  for (const z of [-7.7, -4.4, 1.8, 4.7]) {
    // Shallow vaults spring from the column capitals, not from floor level.
    const points = Array.from({ length: 49 }, (_, i) => {
      const angle = i * Math.PI / 48;
      return new THREE.Vector3(Math.cos(angle) * 7.35, 6.6 + Math.sin(angle) * 1.1, z);
    });
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.12, 8, false), stone, 0, 0, 0, immersive);
  }
  owned.forEach(m => m.dispose());
  const moon = buildMoonEncounter();
  return { immersive, moon, dispose: () => textures.forEach(t => t.dispose()) };
}

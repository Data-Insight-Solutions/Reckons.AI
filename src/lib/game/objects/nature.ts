/**
 * Shared low-poly nature object library for the mini-games (fox first; soccer
 * and claw can adopt it later). The geometry comes from the reviewed CC0 Kenney
 * nature kit bundled in `static/assets/models/spell-*.glb` — provenance, license
 * and hashes are recorded in `static/starter-spellbook.ttl` and
 * `static/assets/licenses/`. `bundled-assets.ts` inlines the GLBs as data URLs,
 * so parsing needs no network, no fetch and no loader CDN.
 *
 * Prototypes are normalized to exactly unit height with their base at y=0 and
 * centered on x/z, so callers scale by the height they want and place at ground
 * level. Materials are replaced per scene (flat-shaded Lambert in the scene's
 * tint) — the library owns geometry, the game owns palette.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bundledBytes } from '../spells/data-url';

export type NatureKind = 'pine' | 'oak' | 'rock' | 'plant' | 'flowers';
export type NatureLibrary = Record<NatureKind, THREE.Group>;

/** Only these five: the scanned models of the spell game are far larger. */
const FILES = import.meta.glob<string>('../../../../static/assets/models/spell-{pine,oak,rock,plant,flowers}.glb', { eager: true, query: '?url&inline', import: 'default' });

const KIND_FILE: Record<NatureKind, string> = {
  pine: 'spell-pine.glb',
  oak: 'spell-oak.glb',
  rock: 'spell-rock.glb',
  plant: 'spell-plant.glb',
  flowers: 'spell-flowers.glb',
};

/**
 * Scale an object to exactly `height` tall, base at y=0, centered on x/z.
 * Pure math on the object's world box; mutates and returns the object.
 */
export function normalizePrototype(object: THREE.Object3D, height = 1): THREE.Object3D {
  object.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
  object.scale.multiplyScalar(height / Math.max(size.y, 1e-6));
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  object.position.x -= center.x;
  object.position.z -= center.z;
  object.position.y -= box.min.y;
  return object;
}

/** Clone a prototype and replace every mesh material with `material`. */
export function instanceOf(prototype: THREE.Group, material: THREE.Material): THREE.Object3D {
  const clone = prototype.clone(true);
  clone.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.material = material;
  });
  return clone;
}

let libraryPromise: Promise<NatureLibrary> | null = null;

/** Parse + normalize every nature prototype once. Rejects if any GLB fails. */
export function loadNatureLibrary(): Promise<NatureLibrary> {
  if (!libraryPromise) {
    libraryPromise = Promise.all(
      (Object.keys(KIND_FILE) as NatureKind[]).map(async (kind) => {
        const data = FILES[`../../../../static/assets/models/${KIND_FILE[kind]}`];
        if (!data) throw new Error(`nature-library: missing bundled asset ${KIND_FILE[kind]}`);
        const gltf = await new GLTFLoader().parseAsync(bundledBytes(data), '');
        const group = new THREE.Group();
        group.add(normalizePrototype(gltf.scene));
        return [kind, group] as const;
      }),
    ).then((entries) => Object.fromEntries(entries) as NatureLibrary);
    // A failed parse must not wedge the library: allow a retry on the next call.
    libraryPromise.catch(() => {
      libraryPromise = null;
    });
  }
  return libraryPromise;
}
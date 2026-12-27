/**
 * Procedural low-poly toy builders for prize beds (claw machine first).
 *
 * Every builder returns a Group of faceted parts normalized to exactly unit
 * height with its base at y=0 and centered on x/z — the same contract as the
 * nature library (`normalizePrototype` in ./nature.ts) — so callers scale by
 * the size they want and place the toy on the bed surface.
 *
 * Geometry only: the caller supplies one flat-shaded material, which keeps the
 * clay/gummy monochrome look consistent and the polygon budget tiny. These are
 * assembled figures (a bear has ears, a muzzle, arms and legs; a dinosaur has
 * a neck, head, tail and four legs), not spheres/boxes/cylinders — Matt,
 * 2026-12-21: "small dolls, balls, and random toy objects, not basic shapes."
 */
import * as THREE from 'three';
import { normalizePrototype } from './nature';

export type ToyKind = 'bear' | 'apple' | 'dino' | 'marble' | 'ball' | 'star';

type Builder = (material: THREE.Material) => THREE.Object3D;

/** Shared low-poly sphere: 8x6 segments reads faceted under flat shading. */
const SPH = new THREE.SphereGeometry(0.5, 8, 6);

function part(
  group: THREE.Group,
  material: THREE.Material,
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  scale?: [number, number, number],
  rotation?: [number, number, number],
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  group.add(mesh);
  return mesh;
}

/** Gummy-bear figure: rounded body, head with ears, muzzle, arms, legs. */
function bear(material: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  part(g, material, SPH, 0, 0.4, 0, [0.66, 0.56, 0.5]); // body
  part(g, material, SPH, 0, 0.42, 0.16, [0.4, 0.34, 0.3]); // belly
  part(g, material, SPH, 0, 0.88, 0, [0.46, 0.42, 0.42]); // head
  part(g, material, SPH, -0.17, 1.08, 0, [0.16, 0.16, 0.16]); // ear L
  part(g, material, SPH, 0.17, 1.08, 0, [0.16, 0.16, 0.16]); // ear R
  part(g, material, SPH, 0, 0.84, 0.2, [0.18, 0.13, 0.14]); // muzzle
  part(g, material, SPH, -0.3, 0.56, 0.06, [0.16, 0.22, 0.16]); // arm L
  part(g, material, SPH, 0.3, 0.56, 0.06, [0.16, 0.22, 0.16]); // arm R
  part(g, material, SPH, -0.19, 0.12, 0.08, [0.19, 0.19, 0.22]); // leg L
  part(g, material, SPH, 0.19, 0.12, 0.08, [0.19, 0.19, 0.22]); // leg R
  return normalizePrototype(g);
}

/** Candy apple: squashed body, stem, leaf. */
function apple(material: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  part(g, material, SPH, 0, 0.5, 0, [0.56, 0.52, 0.56]); // body
  part(g, material, new THREE.CylinderGeometry(0.025, 0.035, 0.24, 5), 0.02, 0.86, 0, undefined, [0, 0, -0.18]); // stem
  part(g, material, SPH, 0.14, 0.92, 0, [0.2, 0.05, 0.1]); // leaf
  return normalizePrototype(g);
}

/** Clay dinosaur: boxy body, four legs, raised neck, head, tapering tail. */
function dino(material: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  part(g, material, BOX, 0, 0.42, 0, [0.62, 0.3, 0.3]); // body
  part(g, material, new THREE.CylinderGeometry(0.06, 0.09, 0.46, 5), 0.3, 0.68, 0, undefined, [0, 0, -0.5]); // neck
  part(g, material, BOX, 0.44, 0.9, 0, [0.2, 0.14, 0.15]); // head
  part(g, material, new THREE.ConeGeometry(0.09, 0.5, 5), -0.5, 0.42, 0, undefined, [0, 0, Math.PI / 2 + 0.35]); // tail
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.09, 0.09]) {
      part(g, material, BOX, x, 0.14, z, [0.1, 0.3, 0.1]); // leg
    }
  }
  return normalizePrototype(g);
}

/** Glass marble: faceted icosahedral gem-ball. Caller may make it transparent. */
function marble(material: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  part(g, material, new THREE.IcosahedronGeometry(0.5, 1), 0, 0.5, 0);
  return normalizePrototype(g);
}

/** Bouncy ball: faceted sphere with an equatorial seam ring. */
function ball(material: THREE.Material): THREE.Object3D {
  const g = new THREE.Group();
  part(g, material, new THREE.IcosahedronGeometry(0.5, 1), 0, 0.5, 0);
  part(g, material, new THREE.TorusGeometry(0.5, 0.055, 5, 14), 0, 0.5, 0, undefined, [Math.PI / 2, 0, 0]);
  return normalizePrototype(g);
}

/** Paper star: extruded five-point outline standing upright. */
function star(material: THREE.Material): THREE.Object3D {
  const shape = new THREE.Shape();
  const points = 5;
  const outer = 0.5;
  const inner = 0.21;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / 2) + (i * Math.PI) / points;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const g = new THREE.Group();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  geo.translate(0, 0, -0.08);
  part(g, material, geo, 0, 0.5, 0);
  return normalizePrototype(g);
}

const BUILDERS: Record<ToyKind, Builder> = { bear, apple, dino, marble, ball, star };

/** Build one toy kind as a unit-height, base-at-y=0 group tinted `material`. */
export function buildToy(kind: ToyKind, material: THREE.Material): THREE.Object3D {
  return BUILDERS[kind](material);
}
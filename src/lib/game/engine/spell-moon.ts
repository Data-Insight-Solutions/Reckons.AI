import * as THREE from 'three';

/** An original encounter using Lumos as light. The creature is already outside, never summoned. */
export function buildMoonEncounter() {
  const root = new THREE.Group(); root.name = 'moonlit-garden';
  const discovery = new THREE.Group(); discovery.name = 'moonwatcher-discovery'; discovery.visible = false; root.add(discovery);
  const willow = new THREE.Group(); willow.name = 'weeping-willow'; willow.position.x = 3.8; discovery.add(willow);
  const bark = new THREE.MeshStandardMaterial({ color: '#3d4c4d', roughness: 1 });
  const leaves = new THREE.MeshStandardMaterial({ color: '#354e54', roughness: 1 });
  const fur = new THREE.MeshStandardMaterial({ color: '#637888', roughness: 1 });
  function part(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: number[], scale = [1, 1, 1]) {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(at[0], at[1], at[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]); parent.add(mesh); return mesh;
  }
  function branch(points: THREE.Vector3[], radius: number, material = bark) {
    return part(willow, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, radius, 5, false), material, [0, 0, 0]);
  }
  part(root, new THREE.CylinderGeometry(12, 13, 0.3, 48), new THREE.MeshStandardMaterial({ color: '#14272b', roughness: 1 }), [0, -0.25, -20]);
  branch([new THREE.Vector3(-2.6, 0, -14), new THREE.Vector3(-2.9, 2.2, -14.2), new THREE.Vector3(-2.4, 4.2, -14)], 0.24);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, tip = new THREE.Vector3(-2.6 + Math.cos(a) * 2.8, 3.6 + Math.sin(i * 3) * 0.4, -14 + Math.sin(a) * 2.1);
    branch([new THREE.Vector3(-2.6, 3.2, -14), new THREE.Vector3(-2.6 + Math.cos(a) * 1.7, 4.7, -14 + Math.sin(a)), tip], 0.065);
    for (let j = 0; j < 3; j++) {
      const start = tip.clone().add(new THREE.Vector3((j - 1) * 0.3, 0, (j % 2) * 0.2));
      const end = start.clone().add(new THREE.Vector3(0.2, -2.1 - (i % 3) * 0.28, 0));
      branch([start, start.clone().lerp(end, 0.4).add(new THREE.Vector3(0.2, 0, 0)), end], 0.038, leaves);
      for (let k = 0; k < 5; k++) {
        const at = start.clone().lerp(end, (k + 1) / 6);
        const leaf = part(willow, new THREE.SphereGeometry(0.13, 6, 4), leaves, at.toArray(), [0.75, 2.4, 0.45]);
        leaf.rotation.z = (k % 2 ? 1 : -1) * 0.4;
      }
    }
  }
  // The right window bay clears both the central orrery and the right-hand mullion.
  const wolf = new THREE.Group(); wolf.name = 'werewolf'; wolf.position.set(1.55, 0, -11.4); discovery.add(wolf);
  const oval = (parent: THREE.Object3D, at: number[], scale: number[]) => part(parent, new THREE.SphereGeometry(1, 12, 8), fur, at, scale);
  oval(wolf, [0, 1.05, 0], [0.32, 0.55, 0.25]);
  oval(wolf, [0, 1.45, 0], [0.46, 0.33, 0.3]);
  for (const side of [-1, 1]) {
    oval(wolf, [side * 0.22, 0.4, 0], [0.13, 0.5, 0.17]).rotation.z = side * -0.18;
    oval(wolf, [side * 0.25, 0.08, 0.12], [0.15, 0.09, 0.28]);
    oval(wolf, [side * 0.43, 1, 0.05], [0.1, 0.58, 0.11]).rotation.z = side * 0.15;
  }
  const head = new THREE.Group(); head.position.set(0, 1.8, 0.05); wolf.add(head);
  oval(head, [0, 0, 0], [0.23, 0.29, 0.25]);
  oval(head, [0, -0.02, 0.28], [0.15, 0.12, 0.27]);
  for (const side of [-1, 1]) {
    part(head, new THREE.ConeGeometry(0.11, 0.36, 5), fur, [side * 0.16, 0.3, -0.03]);
    part(head, new THREE.SphereGeometry(0.027, 8, 6), new THREE.MeshBasicMaterial({ color: '#d7c5a1' }), [side * 0.135, 0.08, 0.21]);
  }
  const moon = part(root, new THREE.SphereGeometry(1.25, 40, 24), new THREE.MeshBasicMaterial({ color: '#e6dcbd' }), [3.9, 13.2, -32]);
  for (let i = 0; i < 9; i++) {
    const x = Math.sin(i * 2.4) * 0.7, y = Math.cos(i * 1.7) * 0.75;
    part(moon, new THREE.CircleGeometry(0.09 + i % 3 * 0.04, 14), new THREE.MeshBasicMaterial({ color: '#b4b4a6', transparent: true, opacity: 0.35 }), [x, y, Math.sqrt(1.25 ** 2 - x ** 2 - y ** 2) + 0.01]);
  }
  const moonlight = new THREE.PointLight('#8cadd8', 5, 24, 1); moonlight.position.set(1, 6, -12); root.add(moonlight);
  const wandlight = new THREE.SpotLight('#fff1cf', 0, 26, 0.43, 0.8, 1);
  wandlight.position.set(0, 2, -7.8); wandlight.target = wolf; root.add(wandlight);
  // The open window is addressable by mouse, touch, keyboard target list and XR rays.
  const target = part(root, new THREE.PlaneGeometry(6.4, 6.7), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), [0, 3.6, -8.4]);
  target.userData.id = 'moon-window';
  let lit = 0, elapsed = 0, seen = false;
  return {
    root, target,
    get seen() { return seen; },
    reveal() { const first = !seen; seen = true; discovery.visible = true; lit = 10; elapsed = 0; return first; },
    reset() { seen = false; discovery.visible = false; lit = 0; elapsed = 0; wandlight.intensity = 0; head.rotation.x = 0; },
    tick(dt: number) {
      lit = Math.max(0, lit - dt); elapsed += dt;
      wandlight.intensity = Math.min(1, lit) * 32;
      wolf.rotation.y = seen ? Math.sin(elapsed * 0.6) * 0.13 : 0;
      head.rotation.x = seen ? -0.55 * Math.min(1, elapsed / 1.2) : 0;
    },
  };
}

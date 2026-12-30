import * as THREE from 'three';

/**
 * How much detail a scene is drawn with (F314). A scene of scanned stone that runs at 60 frames a second on a good
 * graphics card ran at 2 when the computer had to draw it without one (measured 2026-12-30; the plain one before it: 5).
 * Below ten frames a second the spells also run in slow motion. So a slow device gets a plainer picture, not a slower game.
 */
export type Detail = 'full' | 'lighter' | 'plain';
const NEXT: Record<Detail, Detail> = { full: 'lighter', lighter: 'plain', plain: 'plain' };
/** Slower than this many seconds for the middle one of the measured frames, and the next plainer step is taken. */
const SLOW = 1 / 24, FRAMES = 24, SKIP = 6;

/** Watches frame times. It only ever steps down: going back up would make the picture change to and fro. */
export function watchDetail(start: Detail = 'full') {
  let level = start, skip = SKIP, seen: number[] = [];
  return {
    get level() { return level; },
    /** Takes the seconds one frame took; true when the scene should now be drawn with less. */
    frame(seconds: number) {
      // A hidden tab, or a pause to load something, is not a slow device.
      if (level === 'plain' || seconds <= 0 || seconds > 1.5) return false;
      if (skip > 0) { skip--; return false; }
      seen.push(seconds); if (seen.length < FRAMES) return false;
      const middle = seen.sort((a, b) => a - b)[FRAMES >> 1]; seen = [];
      if (middle <= SLOW) return false;
      level = NEXT[level]; skip = SKIP; return true;
    },
  };
}

/** True for the names browsers give when the processor draws in place of a graphics card. */
export const isSoftware = (renderer: string) => /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
export function drawsInSoftware(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext(); return isSoftware(name);
}

/** Keeps the color picture of every surface and drops the pictures that only shape its shine and its small bumps. */
export function plainSurfaces(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if (m.bumpMap || (m instanceof THREE.MeshPhysicalMaterial && m.clearcoat)) { m.bumpMap = null; if (m instanceof THREE.MeshPhysicalMaterial) m.clearcoat = 0; m.needsUpdate = true; }
      if (!(m.normalMap || m.roughnessMap || m.metalnessMap || m.aoMap)) continue;
      if (m.metalnessMap) m.metalness = Math.min(m.metalness, 0.1); if (m.roughnessMap) m.roughness = Math.max(m.roughness, 0.8);
      m.normalMap = m.roughnessMap = m.metalnessMap = m.aoMap = null; m.needsUpdate = true;
    }
  });
}

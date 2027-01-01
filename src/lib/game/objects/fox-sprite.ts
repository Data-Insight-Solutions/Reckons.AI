// Side-mode fox sprite: Matt's Gemini / Nano-Banana-3 generated gallop GIFs
// (Fox-20261221T183030Z-1-001, downloaded 2026-12-21) extracted by
// scripts/game/extract-fox-sprites.ts into one 7-cell sheet. Provenance and
// processing receipt: static/img/fox/receipt.json. The procedural 3D fox in
// routes/fox/+page.svelte stays as the fallback if the sheet fails to load.
import * as THREE from 'three';

/** Sheet URL as served from the site root (static/ maps to /). */
export const FOX_SHEET_URL = '/img/fox/gallop-sheet.png';
export const FOX_SHEET_CELLS = 7;
export const FOX_CELL_W = 512;
export const FOX_CELL_H = 288;

// Cell order on the sheet: 0 = stand, 1-3 + 6 = walk cycle, 4-5 = full-stretch leap.
export const FOX_IDLE_CELL = 0;
export const FOX_WALK_CELLS = [1, 2, 3, 6];
export const FOX_LEAP_CELLS = [4, 5];

export type FoxMotion = 'idle' | 'walk' | 'leap';

/** Pure frame mapper: motion + a phase counter -> sheet cell index. */
export function foxSpriteCell(motion: FoxMotion, phase: number): number {
  if (motion === 'idle') return FOX_IDLE_CELL;
  const cells = motion === 'walk' ? FOX_WALK_CELLS : FOX_LEAP_CELLS;
  const i = Math.floor(phase);
  return cells[((i % cells.length) + cells.length) % cells.length];
}

let sheetPromise: Promise<HTMLImageElement> | null = null;

/** Loads the sheet once. On failure the cache resets so a later call retries. */
export function loadFoxSheet(): Promise<HTMLImageElement> {
  if (!sheetPromise) {
    sheetPromise = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => {
        sheetPromise = null;
        reject(new Error('fox gallop sheet failed to load'));
      };
      img.src = FOX_SHEET_URL;
    });
  }
  return sheetPromise;
}

/** World units per sheet pixel: the 288px-tall cell stands 2.4 world units tall. */
export const FOX_SPRITE_WORLD_SCALE = 1 / 120;

export interface FoxSpriteHandle {
  mesh: THREE.Mesh;
  setCell(cell: number): void;
  dispose(): void;
}

/**
 * A DoubleSide billboard plane whose origin sits at the bottom-centre, so
 * mesh.position.y is the ground line (the sheet's feet row) and rotation.y = PI
 * flips the fox to face left without mirroring the UVs twice.
 */
export function buildFoxSpriteMesh(texture: THREE.Texture): FoxSpriteHandle {
  texture.colorSpace = THREE.SRGBColorSpace;
  const s = FOX_SPRITE_WORLD_SCALE;
  const geo = new THREE.PlaneGeometry(FOX_CELL_W * s, FOX_CELL_H * s);
  geo.translate(0, (FOX_CELL_H * s) / 2, 0);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;

  let current = -1;
  const setCell = (cell: number): void => {
    const c = Math.min(FOX_SHEET_CELLS - 1, Math.max(0, Math.floor(cell)));
    if (c === current) return;
    current = c;
    // Half-texel inset keeps neighbouring cells from bleeding at the edges.
    const du = 0.5 / (FOX_SHEET_CELLS * FOX_CELL_W);
    const dv = 0.5 / FOX_CELL_H;
    const u0 = c / FOX_SHEET_CELLS + du;
    const u1 = (c + 1) / FOX_SHEET_CELLS - du;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    // PlaneGeometry vertex order: top-left, top-right, bottom-left, bottom-right.
    uv.setXY(0, u0, 1 - dv);
    uv.setXY(1, u1, 1 - dv);
    uv.setXY(2, u0, dv);
    uv.setXY(3, u1, dv);
    uv.needsUpdate = true;
  };
  setCell(0);

  return {
    mesh,
    setCell,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
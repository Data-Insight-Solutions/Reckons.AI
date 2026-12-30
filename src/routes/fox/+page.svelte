<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  // (onDestroy is unused; cleanup happens in the onMount teardown)
  import * as THREE from 'three';
  import { loadNatureLibrary, instanceOf, type NatureLibrary } from '$lib/game/objects/nature';
  import { buildFoxSpriteMesh, foxSpriteCell, loadFoxSheet, type FoxSpriteHandle } from '$lib/game/objects/fox-sprite';
  import {
    CLEARING_IDS, SCENES, allClues, objectives, sniffFox, startFox, stepFox, toggleFox,
    type ClearingId, type FoxState, type Scene,
  } from '$lib/game/fox/world';

  let engine = $state<FoxState>(startFox());
  let host: HTMLDivElement;

  const TOTAL_CLUES = allClues().length;
  const foundCount = $derived(engine.found.length);
  const mode = $derived(engine.mode);
  const clearingName = $derived(SCENES[engine.clearing].name);
  // Bird mode is mini map, hints, and fast travel (MATT, 2026-12-21): the two
  // story objectives double as the hints panel.
  const objList = $derived(objectives(engine));

  // --- three.js handles ---
  let renderer: THREE.WebGLRenderer;
  let sideScene: THREE.Scene;
  let birdScene: THREE.Scene;
  let sideCam: THREE.OrthographicCamera;
  let birdCam: THREE.OrthographicCamera;
  let raf = 0;
  let last = 0;
  // Nature object library (CC0 Kenney GLBs); null until loaded, or forever if
  // parsing fails — buildClearing then falls back to procedural geometry.
  let nature: NatureLibrary | null = null;
  let mounted = false;

  // Per-clearing side-view content, built once and toggled.
  const clearingGroups = new Map<ClearingId, THREE.Group>();
  // Parallax ridge bands: f is the fraction of camera motion felt on screen.
  const parallaxLayers: { mesh: THREE.Mesh; f: number }[] = [];
  const waterMats: THREE.Material[] = [];
  const glints: { mesh: THREE.Mesh; clueId: string; baseY: number }[] = [];
  // Puzzle visuals (stream clearing): pressure-plate discs and the stone gate slab.
  const plateMeshes: { mesh: THREE.Mesh; id: string; order: number; baseY: number }[] = [];
  let gateSlab: THREE.Mesh | null = null;
  let foxGroup = new THREE.Group();
  // Matt's generated sprite sheet, once loaded; null keeps the procedural fox.
  let foxSprite: FoxSpriteHandle | null = null;
  let legs: THREE.Mesh[] = [];
  let tailPivot = new THREE.Group();
  let shadowBlob: THREE.Mesh;
  let skyTextures = new Map<ClearingId, THREE.Texture>();

  // Bird-map handles.
  let birdCursor = new THREE.Group();
  let birdWings: THREE.Mesh[] = [];
  const labelEls = new Map<ClearingId, HTMLSpanElement>();
  let sittingFox = new THREE.Group();
  let currentRing: THREE.Mesh;
  const ringById = new Map<ClearingId, THREE.Mesh>();
  let mapCanvas: HTMLCanvasElement | null = null;
  let mapTex: THREE.CanvasTexture | null = null;
  let mapPlane: THREE.Mesh | null = null;
  // Side↔bird crossfade: both scenes render to offscreen targets during the
  // transition and a blend quad mixes them (MATT, 2026-12-21: "smooth transition").
  let rtA: THREE.WebGLRenderTarget | null = null;
  let rtB: THREE.WebGLRenderTarget | null = null;
  let blendScene: THREE.Scene | null = null;
  let blendCam: THREE.OrthographicCamera | null = null;
  let blendMat: THREE.ShaderMaterial | null = null;
  let transitionStart = -1;
  const TRANSITION_MS = 520;

  // Input state (keyboard); touch buttons write the same flags.
  const keys = { left: false, right: false, up: false, down: false, jump: false };
  let walkPhase = 0;
  let builtFor: ClearingId | null = null;

  function mulberry32(seed: number) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

  // --- discrete actions ---
  function doSniff() { engine = sniffFox(engine); }
  function doToggle() {
    const before = engine;
    engine = toggleFox(engine);
    if (engine !== before) transitionStart = performance.now(); // crossfade side↔bird
  }
  function doSettle() { if (engine.mode === 'bird') engine = stepFox(engine, 1 / 120, { move: 0, jump: true, lift: 0 }); }
  function doRestart() { engine = startFox(); }

  // Fast travel: clicking a clearing's name drops the bird cursor on it and settles.
  // The settle step reuses the game's own connection rules, so an unconnected
  // clearing answers "No path from here" instead of teleporting.
  function fastTravel(id: ClearingId) {
    if (engine.ended || engine.mode !== 'bird' || engine.phase === 'intro') return;
    if (id === engine.clearing) return;
    const n = SCENES[id].node;
    engine = { ...engine, bird: { x: n.x, y: n.y } };
    doSettle();
  }

  function onKey(e: KeyboardEvent) {
    const k = e.key;
    if (k === ' ' || k === 'Enter') e.preventDefault();
    if (engine.ended) { if (k === ' ' || k === 'Enter' || k.toLowerCase() === 'r') doRestart(); return; }
    if (k.toLowerCase() === 'b') { doToggle(); return; }
    if (engine.mode === 'side') {
      if (k === 'ArrowLeft' || k.toLowerCase() === 'a') keys.left = true;
      else if (k === 'ArrowRight' || k.toLowerCase() === 'd') keys.right = true;
      else if (k === ' ' || k === 'ArrowUp' || k.toLowerCase() === 'w') keys.jump = true;
      else if (k.toLowerCase() === 'f') doSniff();
    } else {
      if (k === 'ArrowLeft' || k.toLowerCase() === 'a') keys.left = true;
      else if (k === 'ArrowRight' || k.toLowerCase() === 'd') keys.right = true;
      else if (k === 'ArrowUp' || k.toLowerCase() === 'w') keys.up = true;
      else if (k === 'ArrowDown' || k.toLowerCase() === 's') keys.down = true;
      else if (k === ' ' || k === 'Enter') doSettle();
    }
  }
  function onKeyUp(e: KeyboardEvent) {
    const k = e.key;
    if (k === 'ArrowLeft' || k.toLowerCase() === 'a') keys.left = false;
    else if (k === 'ArrowRight' || k.toLowerCase() === 'd') keys.right = false;
    else if (k === 'ArrowUp' || k.toLowerCase() === 'w') keys.up = false;
    else if (k === 'ArrowDown' || k.toLowerCase() === 's') keys.down = false;
    else if (k === ' ') keys.jump = false;
  }
  // Touch buttons: hold-to-move flags.
  const hold = (dir: 'left' | 'right' | 'up' | 'down' | 'jump', on: boolean) => { keys[dir] = on; };

  // --- scene construction ---
  function skyTexture(scene: Scene): THREE.Texture {
    const cached = skyTextures.get(scene.id);
    if (cached) return cached;
    const c = document.createElement('canvas');
    c.width = 2; c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, scene.tint.skyTop);
    grad.addColorStop(1, scene.tint.skyBot);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    skyTextures.set(scene.id, tex);
    return tex;
  }

  // Parallax ridge silhouette: a jagged horizon band painted once per layer.
  // The haze is baked into the fill (the material carries fog:false, because at
  // z=-18/-30 the bands sit beyond the scene fog's far plane and would be erased
  // to the fog colour) — distant layers lean toward the clearing's fog tint and
  // lose contrast, which is the whole depth cue. Angular on purpose: the profile
  // is quantized into steps, not smoothed, so it matches the low-poly trees.
  function ridgeTexture(
    scene: Scene, seed: number, haze: number, peak: number, baseFrac: number,
  ): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d')!;
    const rnd = mulberry32(seed);
    const col = new THREE.Color(scene.tint.grass).multiplyScalar(0.5)
      .lerp(new THREE.Color(scene.tint.fog), haze);
    const rim = col.clone().lerp(new THREE.Color(scene.tint.skyBot), 0.3);
    // Faceted skyline: random control points joined by straight segments, so the
    // silhouette breaks in angular facets like the cone trees instead of rolling
    // in sine hills. A few control points become spikes for crags.
    const ctrlN = 16;
    const ctrl: number[] = [];
    for (let i = 0; i <= ctrlN; i++) ctrl.push(rnd());
    for (let s = 0; s < 3; s++) ctrl[1 + Math.floor(rnd() * ctrlN)] = 0.85 + rnd() * 0.15;
    const pts: [number, number][] = [];
    for (let x = 0; x <= 512; x += 8) {
      const t = x / (512 / ctrlN);
      const i = Math.min(ctrlN - 1, Math.floor(t));
      const fr = t - i;
      const h = ctrl[i] * (1 - fr) + ctrl[i + 1] * fr;
      pts.push([x, 256 * (1 - (baseFrac + h * peak))]);
    }
    g.beginPath();
    g.moveTo(0, 256);
    for (const [x, y] of pts) g.lineTo(x, y);
    g.lineTo(512, 256);
    g.closePath();
    g.fillStyle = `#${col.getHexString()}`;
    g.fill();
    g.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.strokeStyle = `#${rim.getHexString()}`;
    g.lineWidth = 2;
    g.globalAlpha = 0.55;
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildClearing(scene: Scene): THREE.Group {
    const g = new THREE.Group();
    const rnd = mulberry32(hash(scene.id));
    const dark = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k);

    // Ground segments: earth box + grass lip.
    for (const seg of scene.ground) {
      const earth = new THREE.Mesh(
        new THREE.BoxGeometry(seg.w, 1.4, 10),
        new THREE.MeshLambertMaterial({ color: scene.tint.ground }),
      );
      earth.position.set(seg.x + seg.w / 2, -0.7, 0);
      const lip = new THREE.Mesh(
        new THREE.BoxGeometry(seg.w, 0.1, 10.1),
        new THREE.MeshLambertMaterial({ color: new THREE.Color(scene.tint.grass).multiplyScalar(1.4) }),
      );
      lip.position.set(seg.x + seg.w / 2, 0.02, 0);
      g.add(earth, lip);
    }

    // One-way platforms: floating ledges with a lit top.
    for (const p of scene.platforms) {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(p.w, 0.5, 3.2),
        new THREE.MeshLambertMaterial({ color: dark(scene.tint.ground, 1.5) }),
      );
      slab.position.set(p.x + p.w / 2, p.top - 0.25, 0);
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(p.w + 0.06, 0.07, 3.3),
        new THREE.MeshLambertMaterial({ color: scene.tint.grass }),
      );
      top.position.set(p.x + p.w / 2, p.top + 0.02, 0);
      g.add(slab, top);
    }

    // Water: two shimmer planes per span.
    for (const wseg of scene.water) {
      for (let layer = 0; layer < 2; layer++) {
        const mat = new THREE.MeshBasicMaterial({
          color: layer === 0 ? '#2a6a8a' : '#4a9ab0',
          transparent: true, opacity: layer === 0 ? 0.85 : 0.3,
        });
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(wseg.w, 7), mat);
        plane.rotation.x = -Math.PI / 2;
        plane.position.set(wseg.x + wseg.w / 2, 0.06 + layer * 0.03, 0);
        g.add(plane);
        waterMats.push(mat);
      }
    }

    // Trees: CC0 Kenney nature-kit geometry (pine/oak), flat-shaded and tinted
    // per scene. The five-sided cone remains as the fallback when the object
    // library fails to parse. Seeded per clearing, far band and near band.
    const treeCount = 26;
    for (let i = 0; i < treeCount; i++) {
      const far = i % 3 !== 0;
      const x = rnd() * scene.width;
      const z = far ? -4 - rnd() * 6 : 4.5 + rnd() * 2.5;
      const h = 1.6 + rnd() * 3.4;
      const mat = new THREE.MeshLambertMaterial({
        color: dark(scene.tint.grass, far ? 0.45 + rnd() * 0.2 : 0.8),
        flatShading: true,
      });
      if (nature) {
        const tree = instanceOf(nature[rnd() < 0.55 ? 'pine' : 'oak'], mat);
        tree.scale.setScalar(h);
        tree.position.set(x, 0, z);
        g.add(tree);
      } else {
        const tree = new THREE.Mesh(new THREE.ConeGeometry(0.5 + h * 0.22, h, 5), mat);
        tree.position.set(x, h / 2, z);
        g.add(tree);
      }
    }

    // Rocks: nature-kit boulders when the library is up, dodecahedra otherwise.
    for (let i = 0; i < 7; i++) {
      const mat = new THREE.MeshLambertMaterial({ color: dark(scene.tint.ground, 1.8), flatShading: true });
      if (nature) {
        const rock = instanceOf(nature.rock, mat);
        rock.scale.setScalar(0.4 + rnd() * 0.7);
        rock.position.set(rnd() * scene.width, -0.08, (rnd() - 0.5) * 8);
        g.add(rock);
      } else {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2 + rnd() * 0.35, 0), mat);
        rock.position.set(rnd() * scene.width, 0.15, (rnd() - 0.5) * 8);
        g.add(rock);
      }
    }

    // Midground undergrowth: nature-kit plants and flowers scattered along the
    // play lane, kept off the fox's walk line (|z| >= 1.2) so they never hide it.
    if (nature) {
      const plantMat = new THREE.MeshLambertMaterial({ color: dark(scene.tint.grass, 0.85), flatShading: true });
      const flowerMat = new THREE.MeshLambertMaterial({ color: dark(scene.tint.grass, 1.25), flatShading: true });
      for (let i = 0; i < 16; i++) {
        const bloom = i % 4 === 3;
        const plant = instanceOf(bloom ? nature.flowers : nature.plant, bloom ? flowerMat : plantMat);
        plant.scale.setScalar(0.3 + rnd() * 0.55);
        plant.position.set(rnd() * scene.width, 0, (rnd() < 0.5 ? -1 : 1) * (1.2 + rnd() * 3));
        g.add(plant);
      }
    }

    // Pressure plates: hexagonal stones that sink and light when answered.
    for (const plate of scene.plates ?? []) {
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.55, 0.14, 6),
        new THREE.MeshLambertMaterial({ color: '#7d8798' }),
      );
      disc.position.set(plate.x, 0.07, 0);
      plateMeshes.push({ mesh: disc, id: plate.id, order: plate.order, baseY: 0.07 });
      g.add(disc);
    }
    // The stone gate: a slab that sinks into the earth once the sequence completes.
    if (scene.gateX !== undefined) {
      gateSlab = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 3.4, 3.4),
        new THREE.MeshLambertMaterial({ color: '#5d6675' }),
      );
      gateSlab.position.set(scene.gateX, 1.7, 0);
      g.add(gateSlab);
    }

    // Exit gates (hidden exits are NOT built in the side view — that is the point).
    for (const exit of scene.exits) {
      if (exit.hidden) continue;
      const gate = new THREE.Group();
      const postMat = new THREE.MeshLambertMaterial({ color: '#e8f0f5' });
      for (const z of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 0.16), postMat);
        post.position.set(0, 1.7, z);
        gate.add(post);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 3.4), postMat);
      lintel.position.set(0, 3.4, 0);
      const veil = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 3.2),
        new THREE.MeshBasicMaterial({ color: '#1a9b8e', transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
      );
      veil.rotation.y = Math.PI / 2;
      veil.position.set(0, 1.7, 0);
      gate.add(lintel, veil);
      gate.position.x = exit.x;
      g.add(gate);
    }

    // Clue glints: side view only (the top-down view withholds content clues).
    for (const clue of scene.clues) {
      const glint = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2, 0),
        new THREE.MeshBasicMaterial({ color: '#ffd76a' }),
      );
      glint.position.set(clue.x, clue.y + 0.4, 0);
      glint.userData.clueId = clue.id;
      glints.push({ mesh: glint, clueId: clue.id, baseY: clue.y + 0.4 });
      g.add(glint);
    }

    // Fireflies.
    const fireflyCount = 34;
    const pos = new Float32Array(fireflyCount * 3);
    for (let i = 0; i < fireflyCount; i++) {
      pos[i * 3] = rnd() * scene.width;
      pos[i * 3 + 1] = 0.4 + rnd() * 3.2;
      pos[i * 3 + 2] = (rnd() - 0.5) * 9;
    }
    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const flies = new THREE.Points(fgeo, new THREE.PointsMaterial({
      color: '#ffe9a0', size: 0.16, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flies.userData.base = pos.slice();
    g.add(flies);

    // Parallax ridge backdrop: two haze-baked silhouette bands behind the trees.
    // The near band slides at 38% of camera motion, the far at 12%, so walking
    // reads as depth instead of a flat backdrop card. Plane width carries the
    // drift margin: scene.width + 64 covers the frustum at every clamp end.
    const ridgeSpecs = [
      { z: -30, y: 3.2, h: 8.5, peak: 0.62, base: 0.16, haze: 0.85, f: 0.12, seed: hash(scene.id) + 11 },
      { z: -18, y: 2.4, h: 6.5, peak: 0.5, base: 0.08, haze: 0.32, f: 0.38, seed: hash(scene.id) + 29 },
    ] as const;
    for (const spec of ridgeSpecs) {
      const mat = new THREE.MeshBasicMaterial({
        map: ridgeTexture(scene, spec.seed, spec.haze, spec.peak, spec.base),
        transparent: true, fog: false, depthWrite: false,
      });
      const band = new THREE.Mesh(new THREE.PlaneGeometry(scene.width + 64, spec.h), mat);
      band.position.set(0, spec.y, spec.z);
      g.add(band);
      parallaxLayers.push({ mesh: band, f: spec.f });
    }

    // Foreground grass silhouettes: a near-black framing band in front of the
    // play plane (z≈+7.5). fog:false keeps them reading as silhouette against
    // the ground line; sparse and low so they never hide the fox's body.
    const tuftMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(scene.tint.grass).multiplyScalar(0.16), fog: false,
    });
    for (let i = 0; i < 26; i++) {
      const x = rnd() * scene.width;
      const z = 7 + rnd() * 1.6;
      const h = 0.5 + rnd() * 0.45;
      const tuft = new THREE.Group();
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.ConeGeometry(0.07, h * (0.7 + b * 0.2), 4), tuftMat);
        blade.position.set((b - 1) * 0.12, h / 2 - 0.15, 0);
        blade.rotation.z = (b - 1) * 0.22;
        tuft.add(blade);
      }
      tuft.position.set(x, 0, z);
      g.add(tuft);
    }

    return g;
  }

  function buildFox(): THREE.Group {
    const g = new THREE.Group();
    const fur = new THREE.MeshLambertMaterial({ color: '#c9663a' });
    const cream = new THREE.MeshLambertMaterial({ color: '#e8d8c8' });
    const darkFur = new THREE.MeshLambertMaterial({ color: '#3a2a24' });

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.42), fur);
    body.position.set(0, 0.55, 0);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.36), cream);
    chest.position.set(0.34, 0.5, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.38), fur);
    head.position.set(0.62, 0.92, 0);
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.34, 4), cream);
    snout.rotation.z = -Math.PI / 2;
    snout.position.set(0.95, 0.86, 0);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), darkFur);
    nose.position.set(1.1, 0.86, 0);
    for (const z of [-0.12, 0.12]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 4), darkFur);
      ear.position.set(0.56, 1.24, z);
      g.add(ear);
    }
    // Legs pivot at the hip so the walk cycle is a rotation.
    legs = [];
    for (const [lx, lz] of [[0.34, 0.14], [0.34, -0.14], [-0.34, 0.14], [-0.34, -0.14]] as const) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.5, 0.13), darkFur);
      leg.geometry.translate(0, -0.25, 0); // pivot at top
      leg.position.set(lx, 0.5, lz);
      legs.push(leg);
      g.add(leg);
    }
    // Tail: pivot group so it sways; cone angled up with a cream tip.
    tailPivot = new THREE.Group();
    tailPivot.position.set(-0.5, 0.62, 0);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.8, 5), fur);
    tail.rotation.z = Math.PI / 2 + 0.5;
    tail.position.set(-0.34, 0.16, 0);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 5), cream);
    tip.rotation.z = Math.PI / 2 + 0.5;
    tip.position.set(-0.66, 0.34, 0);
    tailPivot.add(tail, tip);
    g.add(body, chest, head, snout, nose, tailPivot);
    return g;
  }

  const mapToWorld = (nx: number, ny: number) => new THREE.Vector3((nx - 0.5) * 2.6, 0, (ny - 0.5) * 2.0);

  // Bird-view background: the side-scroll world seen from above (MATT, 2026-12-21,
  // "side palette from above"). Night ground in the same per-clearing tones the side
  // mode uses, faceted hill rims around each clearing, canopy-facet woodland. No
  // parchment and no map furniture — contours and routes fold into the hints panel
  // and fast travel. Drawn in code (no image asset), seeded, and redrawn on resize
  // so every feature stays pinned to its world position — the plane is scaled to
  // exactly fill the ortho frustum, and world coords map through px()/pz() below.
  function drawMapTexture(worldW: number, worldH: number) {
    if (!mapCanvas) return;
    const cw = 1024;
    const ch = Math.max(320, Math.round((cw * worldH) / worldW));
    if (mapCanvas.width !== cw || mapCanvas.height !== ch) {
      mapCanvas.width = cw;
      mapCanvas.height = ch;
    }
    const g = mapCanvas.getContext('2d')!;
    const rnd = mulberry32(0x5eed1);
    const px = (x: number) => ((x + worldW / 2) / worldW) * cw;
    const pz = (z: number) => ((z + worldH / 2) / worldH) * ch;
    const pu = (len: number) => (len / worldW) * cw; // world length → canvas px
    const hexToRgb = (hex: string): [number, number, number] => {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const mixHex = (a: string, b: string, t: number): string => {
      const A = hexToRgb(a), B = hexToRgb(b);
      const c = (v: number) => Math.round(v).toString(16).padStart(2, '0');
      return `#${c(A[0] + (B[0] - A[0]) * t)}${c(A[1] + (B[1] - A[1]) * t)}${c(A[2] + (B[2] - A[2]) * t)}`;
    };
    const alpha = (hex: string, a: number) => {
      const [r, gg, b] = hexToRgb(hex);
      return `rgba(${r}, ${gg}, ${b}, ${a})`;
    };

    // Clearing anchors in canvas space — the same world coords the 3D patches use.
    const spots = CLEARING_IDS.map((id) => {
      const p = mapToWorld(SCENES[id].node.x, SCENES[id].node.y);
      return { x: px(p.x), y: pz(p.z) };
    });
    const nearSpot = (x: number, y: number, r: number) =>
      spots.some((s) => (x - s.x) ** 2 + (y - s.y) ** 2 < r * r);
    const nearestId = (x: number, y: number): ClearingId => {
      let best = CLEARING_IDS[0], bd = Infinity;
      spots.forEach((s, i) => {
        const d = (x - s.x) ** 2 + (y - s.y) ** 2;
        if (d < bd) { bd = d; best = CLEARING_IDS[i]; }
      });
      return best;
    };

    // Night ground: the clearings' own ground tones mixed down toward black, so the
    // whole map sits in the same palette family as the side view.
    const avg = CLEARING_IDS.reduce((acc, id) => {
      const [r, gg, b] = hexToRgb(SCENES[id].tint.ground);
      return [acc[0] + r / CLEARING_IDS.length, acc[1] + gg / CLEARING_IDS.length, acc[2] + b / CLEARING_IDS.length] as [number, number, number];
    }, [0, 0, 0] as [number, number, number]);
    const night = `#${avg.map((v) => Math.round(v * 0.4).toString(16).padStart(2, '0')).join('')}`;
    g.fillStyle = night;
    g.fillRect(0, 0, cw, ch);
    // Broad tonal drift so the ground is not flat: each clearing washes its fog tone
    // over the night around its position.
    spots.forEach((s) => {
      const fogc = SCENES[nearestId(s.x, s.y)].tint.fog;
      const grad = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, pu(1.05));
      grad.addColorStop(0, alpha(fogc, 0.14));
      grad.addColorStop(1, alpha(fogc, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, cw, ch);
    });

    // Woodland: clusters of flat canopy facets — tree crowns seen from above —
    // kept away from the clearing floors. Each cluster takes its tone from the
    // nearest clearing's grass, so the palette stays per-clearing.
    let planted = 0;
    let guard = 0;
    while (planted < 18 && guard++ < 240) {
      const cx = 44 + rnd() * (cw - 88);
      const cy = 44 + rnd() * (ch - 88);
      if (nearSpot(cx, cy, pu(0.62))) continue;
      planted++;
      const canopy = mixHex(SCENES[nearestId(cx, cy)].tint.grass, night, 0.4);
      const glyphs = 4 + Math.floor(rnd() * 5);
      for (let i = 0; i < glyphs; i++) {
        const x = cx + (rnd() - 0.5) * pu(0.5);
        const y = cy + (rnd() - 0.5) * pu(0.34);
        const s = pu(0.05) * (0.7 + rnd() * 0.6);
        g.fillStyle = alpha(canopy, 0.45 + rnd() * 0.35);
        g.beginPath();
        g.moveTo(x, y - s);
        g.lineTo(x + s * 0.9, y + s * 0.7);
        g.lineTo(x - s * 0.9, y + s * 0.7);
        g.closePath();
        g.fill();
      }
    }

    // Faceted hill rims seen from above: each clearing sits in a low-poly bowl —
    // an outer rim polygon in its sky-bot tone, an inner floor in its grass tone.
    spots.forEach((s, i) => {
      const id = CLEARING_IDS[i];
      const { skyBot, grass } = SCENES[id].tint;
      const rimRnd = mulberry32(hash(id) + 7);
      const poly = (baseR: number, jitter: number) => {
        const n = 8;
        g.beginPath();
        for (let k = 0; k <= n; k++) {
          const t = (k / n) * Math.PI * 2 + i * 0.4;
          const r = baseR * (1 - jitter + rimRnd() * jitter * 2);
          const x = s.x + Math.cos(t) * r;
          const y = s.y + Math.sin(t) * r * 0.85;
          if (k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.closePath();
      };
      // Rim: the hillside ring, its facets stroked so the low-poly read holds.
      poly(pu(0.56), 0.16);
      g.fillStyle = alpha(mixHex(skyBot, night, 0.55), 0.85);
      g.fill();
      g.strokeStyle = alpha(skyBot, 0.4);
      g.lineWidth = 1.5;
      g.stroke();
      // Floor: the clearing itself, in its grass tone.
      poly(pu(0.36), 0.1);
      g.fillStyle = alpha(mixHex(grass, night, 0.35), 0.95);
      g.fill();
      g.strokeStyle = alpha(grass, 0.35);
      g.stroke();
    });

    // Routes and contours are no longer drawn here (MATT, 2026-12-21: they fold
    // into the hints panel and fast travel); the 3D path links still show routes.

    // Depth vignette: the night ground darkens toward the frame edge.
    const vg = g.createRadialGradient(
      cw / 2, ch / 2, Math.min(cw, ch) * 0.35,
      cw / 2, ch / 2, Math.max(cw, ch) * 0.75,
    );
    vg.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vg.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
    g.fillStyle = vg;
    g.fillRect(0, 0, cw, ch);

    if (mapTex) mapTex.needsUpdate = true;
  }

  // The sitting fox seen from directly above (MATT, 2026-12-21: "the fox should sit
  // down when changing to bird mode"). The sprite sheet has no sit pose, so this is
  // composed renderer-side from flat shapes laid on the XZ plane: an elongated body,
  // a head with two triangular ears, a muzzle, and a tail curling around the flank.
  // Screen-up in bird mode is world -z (the camera's up vector), so the fox faces -z.
  function buildSittingFox(): THREE.Group {
    const g = new THREE.Group();
    const fur = new THREE.MeshBasicMaterial({ color: '#c9663a' });
    const cream = new THREE.MeshBasicMaterial({ color: '#e8d8c8' });
    const dark = new THREE.MeshBasicMaterial({ color: '#3a2a24' });
    const flat = (m: THREE.Mesh, y: number) => { m.rotation.x = -Math.PI / 2; m.position.y = y; return m; };
    const body = flat(new THREE.Mesh(new THREE.CircleGeometry(0.085, 12), fur), 0.02);
    body.scale.set(0.75, 1.25, 1); // local y maps to world z once flat: longer front-to-back
    body.position.z = 0.02;
    const head = flat(new THREE.Mesh(new THREE.CircleGeometry(0.05, 10), fur), 0.03);
    head.position.z = -0.09;
    const muzzle = flat(new THREE.Mesh(new THREE.CircleGeometry(0.022, 8), cream), 0.035);
    muzzle.position.z = -0.135;
    for (const sx of [-1, 1]) {
      const ear = flat(new THREE.Mesh(new THREE.CircleGeometry(0.026, 3), dark), 0.035);
      ear.position.set(sx * 0.04, 0.035, -0.1);
      ear.rotation.z = sx > 0 ? 0 : Math.PI;
      g.add(ear);
    }
    // Tail: a flat torus arc curling around the right flank, cream tip at its end.
    const tail = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.02, 6, 14, Math.PI * 1.25), fur);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(0.01, 0.02, 0.075);
    const tip = flat(new THREE.Mesh(new THREE.CircleGeometry(0.024, 8), cream), 0.025);
    tip.position.set(-0.034, 0.025, 0.119);
    g.add(body, head, muzzle, tail, tip);
    return g;
  }

  function buildBirdScene(): THREE.Scene {
    const s = new THREE.Scene();
    s.background = new THREE.Color('#05080d');
    s.add(new THREE.HemisphereLight('#8aa4c0', '#0a0f14', 1.2));

    // Background "old survey map": a procedural parchment canvas on a plane that is
    // scaled to exactly fill the ortho frustum (drawMapTexture redraws on resize).
    mapCanvas = document.createElement('canvas');
    mapTex = new THREE.CanvasTexture(mapCanvas);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: mapTex }));
    mapPlane.rotation.x = -Math.PI / 2;
    mapPlane.position.y = -0.05;
    s.add(mapPlane);
    drawMapTexture(3.1, 2.3); // provisional size; onResize redraws at the real frustum

    // Clearing patches + rings.
    for (const id of CLEARING_IDS) {
      const scene = SCENES[id];
      const p = mapToWorld(scene.node.x, scene.node.y);
      // Flat unlit tone mixed toward the night ground: a colored region of the
      // world-from-above, not a hole. Sits on the canvas floor polygon below it.
      const patch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.34, 0.05, 6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(scene.tint.grass).lerp(new THREE.Color('#0c1118'), 0.5) }),
      );
      patch.position.set(p.x, 0, p.z);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.42, 6),
        new THREE.MeshBasicMaterial({ color: '#7a8a9d', transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, 0.04, p.z);
      ringById.set(id, ring);
      // A couple of angular trees on each patch so it reads as terrain from above.
      const rnd = mulberry32(hash(id) + 99);
      for (let i = 0; i < 4; i++) {
        const tree = new THREE.Mesh(
          new THREE.ConeGeometry(0.07 + rnd() * 0.05, 0.22 + rnd() * 0.2, 5),
          // Dark canopy tone from above: reads as woodland crowns on the night ground.
          new THREE.MeshBasicMaterial({ color: new THREE.Color(scene.tint.grass).lerp(new THREE.Color('#0c1118'), 0.45) }),
        );
        const a = rnd() * Math.PI * 2, r = rnd() * 0.24;
        tree.position.set(p.x + Math.cos(a) * r, 0.14, p.z + Math.sin(a) * r);
        s.add(tree);
      }
      s.add(patch, ring);
    }

    // Path links between connected clearings; hidden paths dashed gold.
    const seen = new Set<string>();
    for (const a of CLEARING_IDS) {
      for (const exit of SCENES[a].exits) {
        const key = [a, exit.to].sort().join('|') + (exit.hidden ? ':h' : '');
        if (seen.has(key)) continue;
        seen.add(key);
        const pa = mapToWorld(SCENES[a].node.x, SCENES[a].node.y);
        const pb = mapToWorld(SCENES[exit.to].node.x, SCENES[exit.to].node.y);
        const mid = pa.clone().add(pb).multiplyScalar(0.5);
        mid.y = 0.25;
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(pa.x, 0.03, pa.z), mid, new THREE.Vector3(pb.x, 0.03, pb.z),
        );
        const pts = curve.getPoints(24);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = exit.hidden
          ? new THREE.LineDashedMaterial({ color: '#ffd76a', dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.9 })
          : new THREE.LineBasicMaterial({ color: '#6d93ad', transparent: true, opacity: 0.85 });
        const line = new THREE.Line(geo, mat);
        if (exit.hidden) line.computeLineDistances();
        s.add(line);
      }
    }

    // The sitting fox (top-down avatar) + the flying bird cursor.
    sittingFox = buildSittingFox();
    birdCursor = new THREE.Group();
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: '#f0ece4' }));
    birdCursor.add(body);
    birdWings = [];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.09),
        new THREE.MeshBasicMaterial({ color: '#f0ece4', transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
      );
      wing.position.set(side * 0.16, 0.02, 0);
      birdWings.push(wing);
      birdCursor.add(wing);
    }
    birdCursor.position.y = 0.3;
    s.add(sittingFox, birdCursor);

    currentRing = ringById.get('den')!;
    return s;
  }

  function onResize() {
    if (!renderer) return;
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h);
    if (rtA && rtB) {
      const dbs = renderer.getDrawingBufferSize(new THREE.Vector2());
      rtA.setSize(dbs.x, dbs.y);
      rtB.setSize(dbs.x, dbs.y);
    }
    const aspect = w / h;
    const halfH = 3.6, halfW = halfH * aspect;
    sideCam.left = -halfW; sideCam.right = halfW; sideCam.top = halfH; sideCam.bottom = -halfH;
    sideCam.updateProjectionMatrix();
    // Contain-fit the map: 2.9 wide, 2.2 tall in world units.
    const needW = 3.1, needH = 2.3;
    if (aspect >= needW / needH) {
      birdCam.top = needH / 2; birdCam.bottom = -needH / 2;
      birdCam.left = -needH * aspect / 2; birdCam.right = needH * aspect / 2;
    } else {
      birdCam.left = -needW / 2; birdCam.right = needW / 2;
      birdCam.top = needW / aspect / 2; birdCam.bottom = -needW / aspect / 2;
    }
    birdCam.updateProjectionMatrix();
    // Keep the background map pinned to the world: scale the plane to the frustum
    // and redraw the parchment so drawn features stay on their clearing positions.
    if (mapPlane) {
      const worldW = birdCam.right - birdCam.left;
      const worldH = birdCam.top - birdCam.bottom;
      mapPlane.scale.set(worldW, worldH, 1);
      drawMapTexture(worldW, worldH);
    }
  }

  function sync(t: number) {
    const scene = SCENES[engine.clearing];
    // Swap visible clearing group + sky.
    if (builtFor !== engine.clearing) {
      for (const [id, g] of clearingGroups) g.visible = id === engine.clearing;
      builtFor = engine.clearing;
      sideScene.background = skyTexture(scene);
      sideScene.fog = new THREE.Fog(scene.tint.fog, 14, 34);
    }

    if (engine.mode === 'side') {
      // Fox transform + walk cycle + squash. When the generated sheet has
      // loaded we drive the sprite billboard instead of the procedural fox.
      const moving = (keys.left || keys.right) && engine.onGround;
      walkPhase += moving ? 0.22 : 0;
      const stretch = THREE.MathUtils.clamp(engine.vy * 0.03, -0.18, 0.18);
      if (foxSprite) {
        foxSprite.mesh.position.set(engine.x, engine.y, 0);
        foxSprite.mesh.rotation.y = engine.facing === 1 ? 0 : Math.PI;
        foxSprite.mesh.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
        const motion = !engine.onGround ? 'leap' : moving ? 'walk' : 'idle';
        foxSprite.setCell(foxSpriteCell(motion, motion === 'leap' ? (engine.vy > 0 ? 0 : 1) : walkPhase * 0.25));
        foxGroup.visible = false;
      } else {
        foxGroup.position.set(engine.x, engine.y, 0);
        foxGroup.rotation.y = engine.facing === 1 ? 0 : Math.PI;
        for (let i = 0; i < legs.length; i++) {
          legs[i].rotation.z = moving ? Math.sin(walkPhase + (i % 2) * Math.PI) * 0.6 : 0;
        }
        foxGroup.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
        tailPivot.rotation.y = Math.sin(t * 2.2) * 0.25;
      }
      // Shadow blob.
      shadowBlob.position.set(engine.x, 0.03, 0);
      const shScale = Math.max(0.35, 1 - engine.y * 0.12);
      shadowBlob.scale.setScalar(shScale);
      (shadowBlob.material as THREE.MeshBasicMaterial).opacity = 0.3 * shScale;
      // Side camera follows, clamped to the scene.
      const halfW = sideCam.right;
      const camX = THREE.MathUtils.clamp(engine.x, Math.min(halfW, scene.width / 2), Math.max(scene.width - halfW, scene.width / 2));
      sideCam.position.set(camX, 3.1, 24);
      sideCam.lookAt(camX, 3.1, 0);
      // Parallax drift: each ridge band holds back a fraction of the camera
      // motion, so the far band crawls and the near band walks.
      for (const layer of parallaxLayers) layer.mesh.position.x = camX * layer.f;
      // Water shimmer + firefly drift + glint bob (active clearing only).
      for (let i = 0; i < waterMats.length; i++) {
        (waterMats[i] as THREE.MeshBasicMaterial).opacity = (i % 2 === 0 ? 0.85 : 0.3) * (0.8 + 0.2 * Math.sin(t * 1.7 + i));
      }
      for (const el of labelEls.values()) el.style.display = 'none';
      const group = clearingGroups.get(engine.clearing)!;
      group.traverse((o) => {
        if ((o as THREE.Points).isPoints) {
          const attr = (o as THREE.Points).geometry.getAttribute('position') as THREE.BufferAttribute;
          const base = (o as THREE.Points).userData.base as Float32Array;
          for (let i = 0; i < attr.count; i++) {
            attr.setY(i, base[i * 3 + 1] + Math.sin(t * 1.3 + i * 1.7) * 0.25);
            attr.setX(i, base[i * 3] + Math.sin(t * 0.7 + i) * 0.3);
          }
          attr.needsUpdate = true;
        }
      });
      for (const gl of glints) {
        gl.mesh.visible = !engine.found.includes(gl.clueId);
        gl.mesh.position.y = gl.baseY + Math.sin(t * 3 + gl.baseY) * 0.12;
        gl.mesh.rotation.y = t * 1.5;
      }
      // Puzzle feedback: answered plates glow teal, the plate underfoot sinks and
      // flashes gold; the stone gate sinks into the earth once the sequence completes.
      for (const pm of plateMeshes) {
        const answered = pm.order <= engine.plateProgress;
        const pressed = engine.plateHit === pm.id;
        (pm.mesh.material as THREE.MeshLambertMaterial).color.set(
          pressed ? '#ffd76a' : answered ? '#1a9b8e' : '#7d8798',
        );
        pm.mesh.position.y = pressed ? pm.baseY - 0.05 : pm.baseY;
      }
      if (gateSlab) {
        const targetY = engine.gateOpen ? -1.75 : 1.7;
        gateSlab.position.y += (targetY - gateSlab.position.y) * 0.08;
      }
    } else {
      // Bird map: cursor, wings, current ring.
      const p = mapToWorld(engine.bird.x, engine.bird.y);
      birdCursor.position.set(p.x, 0.3 + Math.sin(t * 4) * 0.05, p.z);
      for (let i = 0; i < birdWings.length; i++) {
        birdWings[i].rotation.z = (i === 0 ? 1 : -1) * Math.sin(t * 10) * 0.7;
      }
      const fp = mapToWorld(SCENES[engine.clearing].node.x, SCENES[engine.clearing].node.y);
      sittingFox.position.set(fp.x, 0, fp.z);
      // 2.4x base so the sitting silhouette reads at map scale; breathing on top.
      sittingFox.scale.setScalar(2.4 * (1 + Math.sin(t * 2) * 0.03));
      const w = host.clientWidth, h = host.clientHeight;
      const proj = new THREE.Vector3();
      for (const [id, el] of labelEls) {
        el.style.display = 'block';
        const p = mapToWorld(SCENES[id].node.x, SCENES[id].node.y);
        proj.set(p.x, 0.6, p.z).project(birdCam);
        el.style.transform = `translate(-50%, -50%) translate(${(proj.x * 0.5 + 0.5) * w}px, ${(0.5 - proj.y * 0.5) * h}px)`;
        el.classList.toggle('here', id === engine.clearing);
      }
      for (const [id, ring] of ringById) {
        const mat = ring.material as THREE.MeshBasicMaterial;
        if (id === engine.clearing) {
          mat.color.set('#1a9b8e');
          const pulse = 1 + Math.sin(t * 3) * 0.08;
          ring.scale.set(pulse, pulse, 1);
        } else {
          mat.color.set('#7a8a9d');
          ring.scale.setScalar(1);
        }
      }
    }
  }

  function loop(now: number) {
    const dtReal = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (!engine.ended && dtReal > 0) {
      const h = 1 / 120;
      let acc = dtReal;
      while (acc > 0 && !engine.ended) {
        const s = Math.min(h, acc);
        const move = ((keys.right ? 1 : 0) - (keys.left ? 1 : 0)) as -1 | 0 | 1;
        const lift = (keys.down ? 1 : 0) - (keys.up ? 1 : 0) as -1 | 0 | 1;
        engine = stepFox(engine, s, {
          move: move as -1 | 0 | 1,
          jump: engine.mode === 'side' && keys.jump,
          lift: engine.mode === 'bird' ? (lift as -1 | 0 | 1) : undefined,
        });
        acc -= s;
      }
    }
    sync(now / 1000);
    if (transitionStart >= 0 && rtA && rtB && blendMat && blendScene && blendCam) {
      const p = (now - transitionStart) / TRANSITION_MS;
      if (p >= 1) {
        transitionStart = -1;
        renderer.setRenderTarget(null);
        renderer.render(engine.mode === 'side' ? sideScene : birdScene, engine.mode === 'side' ? sideCam : birdCam);
      } else {
        blendMat.uniforms.mixT.value = p * p * (3 - 2 * p); // smoothstep
        renderer.setRenderTarget(rtA);
        renderer.render(sideScene, sideCam);
        renderer.setRenderTarget(rtB);
        renderer.render(birdScene, birdCam);
        renderer.setRenderTarget(null);
        renderer.render(blendScene, blendCam);
      }
    } else {
      renderer.render(engine.mode === 'side' ? sideScene : birdScene, engine.mode === 'side' ? sideCam : birdCam);
    }
    raf = requestAnimationFrame(loop);
  }

  // Map labels live in the stage overlay; the ortho bird camera is projected to CSS px.
  function makeLabels() {
    for (const id of CLEARING_IDS) {
      const el = document.createElement('span');
      el.className = 'maplabel';
      el.textContent = SCENES[id].name;
      el.style.display = 'none';
      el.onclick = () => fastTravel(id);
      el.title = `Fast travel to ${SCENES[id].name}`;
      el.tabIndex = 0;
      el.onkeydown = (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fastTravel(id); }
      };
      host.appendChild(el);
      labelEls.set(id, el);
    }
  }

  function setupThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(renderer.domElement);

    // Crossfade machinery: two offscreen targets + a blend quad. three renders into
    // a non-XR render target in the LINEAR working color space (WebGLPrograms picks
    // ColorManagement.workingColorSpace whenever a target is bound), so the targets
    // hold linear values and this shader does the sRGB encode the direct-to-canvas
    // path would otherwise apply in each material's output chunk.
    const dbs = renderer.getDrawingBufferSize(new THREE.Vector2());
    rtA = new THREE.WebGLRenderTarget(dbs.x, dbs.y, { samples: 4 });
    rtB = new THREE.WebGLRenderTarget(dbs.x, dbs.y, { samples: 4 });
    blendMat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: rtA.texture }, tB: { value: rtB.texture }, mixT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tA;
        uniform sampler2D tB;
        uniform float mixT;
        vec3 linearToSRGB(vec3 c) {
          return mix(pow(c, vec3(1.0 / 2.4)) * 1.055 - 0.055, c * 12.92, step(c, vec3(0.0031308)));
        }
        void main() {
          vec3 c = mix(texture2D(tA, vUv).rgb, texture2D(tB, vUv).rgb, mixT);
          gl_FragColor = vec4(linearToSRGB(c), 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    blendScene = new THREE.Scene();
    blendScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blendMat));
    blendCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    sideScene = new THREE.Scene();
    sideScene.add(new THREE.HemisphereLight('#bcd4e6', '#16222c', 1.0));
    const sun = new THREE.DirectionalLight('#fff4e0', 1.5);
    sun.position.set(-8, 12, 10);
    sideScene.add(sun);
    for (const id of CLEARING_IDS) {
      const g = buildClearing(SCENES[id]);
      g.visible = id === engine.clearing;
      clearingGroups.set(id, g);
      sideScene.add(g);
    }
    shadowBlob = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 20),
      new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.3, depthWrite: false }),
    );
    shadowBlob.rotation.x = -Math.PI / 2;
    sideScene.add(shadowBlob);
    foxGroup = buildFox();
    foxGroup.scale.setScalar(1.2);
    sideScene.add(foxGroup);
    // Matt's generated sprite sheet swaps in for the procedural fox once it
    // loads; on failure the procedural fox stays (never a blank stage).
    loadFoxSheet().then(
      (img) => {
        if (!mounted) return;
        const tex = new THREE.Texture(img);
        tex.needsUpdate = true;
        foxSprite = buildFoxSpriteMesh(tex);
        sideScene.add(foxSprite.mesh);
        foxGroup.visible = false;
      },
      () => { foxSprite = null; },
    );

    sideCam = new THREE.OrthographicCamera(-8, 8, 4.6, -4.6, 0.1, 100);
    sideCam.position.set(6, 3.1, 24);

    birdScene = buildBirdScene();
    birdCam = new THREE.OrthographicCamera(-2, 2, 1.2, -1.2, 0.1, 100);
    birdCam.position.set(0, 20, 0);
    birdCam.up.set(0, 0, -1);
    birdCam.lookAt(0, 0, 0);

    onResize();
  }

  onMount(() => {
    mounted = true;
    // Object library first: the nature GLBs are inlined data URLs, so parsing is
    // local and fast. If it ever fails the game still boots on the procedural
    // fallback geometry — never a blank stage.
    const boot = () => {
      if (!mounted) return;
      setupThree();
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    loadNatureLibrary().then(
      (lib) => { nature = lib; boot(); },
      () => { nature = null; boot(); },
    );
    makeLabels();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);
    return () => {
      mounted = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      for (const el of labelEls.values()) el.remove();
      mapTex?.dispose();
      mapTex = null;
      mapPlane = null;
      mapCanvas = null;
      foxSprite?.dispose();
      foxSprite = null;
      rtA?.dispose();
      rtB?.dispose();
      rtA = null;
      rtB = null;
      blendScene = null;
      blendCam = null;
      blendMat = null;
      renderer.dispose();
    };
  });
</script>

<svelte:head>
  <title>Fox adventure · Reckons.AI</title>
</svelte:head>

<main class="fox-page">
  <header>
    <h1>Fox adventure</h1>
    <p class="sub">
      {mode === 'side'
        ? `${clearingName} — platform the ledges, sniff out what the forest is hiding.`
        : 'Bird mode — the fox sits and the world is seen from above. Fly the map, read the hints, or click a clearing name to fast travel.'}
    </p>
    <p class="sub"><a href="/fox/island">Try the island, seen from above</a></p>
  </header>

  <div class="stage" bind:this={host}>
    <div class="vignette" aria-hidden="true"></div>
  </div>

  <p class="message" role="status">{engine.message}</p>

  {#if mode === 'bird' && !engine.ended}
    <div class="bird-hints" aria-label="Objectives">
      {#each objList as o (o.id)}
        <p class="hint-row" class:done={o.done}>
          <span class="hint-mark">{o.done ? '✓' : '◆'}</span>
          <span class="hint-label">{o.label}</span>
          <span class="hint-text">{o.hint}</span>
        </p>
      {/each}
      <p class="hint-note">Click a clearing's name (above the map) to fast travel along a connected path.</p>
    </div>
  {/if}

  <div class="hud" aria-label="Clues found">
    {#each Array(TOTAL_CLUES) as _, i}
      <span class:pip={i < foundCount}>◆</span>
    {/each}
    <span class="tally">{foundCount} / {TOTAL_CLUES} clues</span>
    <span class="where">{mode === 'side' ? clearingName : 'the map'}</span>
  </div>

  {#if engine.ended}
    <button type="button" class="big" onclick={doRestart}>Run again</button>
  {:else if mode === 'side'}
    <div class="controls">
      <button type="button" class="pad" onpointerdown={() => hold('left', true)} onpointerup={() => hold('left', false)}
        onpointerleave={() => hold('left', false)} oncontextmenu={e => e.preventDefault()}>◀</button>
      <button type="button" class="pad" onpointerdown={() => hold('right', true)} onpointerup={() => hold('right', false)}
        onpointerleave={() => hold('right', false)} oncontextmenu={e => e.preventDefault()}>▶</button>
      <button type="button" class="big" onpointerdown={() => hold('jump', true)} onpointerup={() => hold('jump', false)}
        onpointerleave={() => hold('jump', false)}>Jump</button>
      <button type="button" class="big alt" onclick={doSniff}>Sniff</button>
      <button type="button" class="big alt" onclick={doToggle}>Bird</button>
    </div>
  {:else}
    <div class="controls">
      <button type="button" class="pad" onpointerdown={() => hold('left', true)} onpointerup={() => hold('left', false)}
        onpointerleave={() => hold('left', false)} oncontextmenu={e => e.preventDefault()}>◀</button>
      <button type="button" class="pad" onpointerdown={() => hold('right', true)} onpointerup={() => hold('right', false)}
        onpointerleave={() => hold('right', false)} oncontextmenu={e => e.preventDefault()}>▶</button>
      <button type="button" class="pad" onpointerdown={() => hold('up', true)} onpointerup={() => hold('up', false)}
        onpointerleave={() => hold('up', false)} oncontextmenu={e => e.preventDefault()}>▲</button>
      <button type="button" class="pad" onpointerdown={() => hold('down', true)} onpointerup={() => hold('down', false)}
        onpointerleave={() => hold('down', false)} oncontextmenu={e => e.preventDefault()}>▼</button>
      <button type="button" class="big" onclick={doSettle}>Settle</button>
      <button type="button" class="big alt" onclick={doToggle}>Fox</button>
    </div>
  {/if}

  <p class="hint">
    {mode === 'side'
      ? '← → move · Space jump · F sniff · B bird mode'
      : 'arrows fly · Space settle · click a clearing name to fast travel · B back to the fox'}
  </p>
</main>

<style>
  .fox-page {
    min-height: 100dvh;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.6rem;
    padding: 1rem;
  }
  header { text-align: center; }
  h1 { font-family: var(--font-display); font-size: 1.4rem; margin: 0; letter-spacing: 0.04em; }
  .sub { color: var(--muted); font-size: 0.85rem; margin: 0.25rem 0 0; }
  .sub a { color: var(--accent); }
  .stage {
    position: relative;
    width: min(92vw, 720px);
    height: min(52vh, 420px);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    overflow: hidden;
  }
  .stage :global(canvas) { display: block; width: 100%; height: 100%; }
  :global(.maplabel) {
    position: absolute; left: 0; top: 0;
    font-family: var(--font-mono); font-size: 0.7rem;
    letter-spacing: 0.08em; text-transform: uppercase;
    /* Labels are fast-travel buttons now (MATT, 2026-12-21): light ink on a dark
       chip so they read on the night ground, pointer cursor because clicking one
       travels the fox. */
    color: #d8d2c4; pointer-events: auto; cursor: pointer;
    background: rgba(8, 12, 18, 0.72);
    border: 1px solid rgba(216, 210, 196, 0.16);
    padding: 0 6px; border-radius: 3px;
  }
  :global(.maplabel.here) { color: var(--accent); font-weight: 700; border-color: rgba(26, 155, 142, 0.5); }
  :global(.maplabel:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
  .vignette {
    position: absolute; inset: 0; pointer-events: none;
    background: radial-gradient(ellipse at center, transparent 55%, rgba(4, 8, 12, 0.55) 100%);
  }
  .message { color: var(--ink-2); font-size: 0.9rem; min-height: 2.4em; max-width: 640px; text-align: center; margin: 0; }
  .hud { display: flex; gap: 0.4rem; align-items: center; font-size: 1rem; }
  .pip { color: #ffd76a; }
  span.pip:not(.pip) { color: var(--muted-2); }
  .tally { color: var(--accent); font-family: var(--font-mono); margin-left: 0.5rem; }
  .where { color: var(--muted); font-size: 0.8rem; margin-left: 0.5rem; }
  .bird-hints {
    display: flex; flex-direction: column; gap: 0.3rem;
    width: min(92vw, 720px);
    background: var(--surface-2);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    padding: 0.6rem 0.8rem;
  }
  .hint-row { display: flex; gap: 0.5rem; align-items: baseline; margin: 0; font-size: 0.85rem; }
  .hint-row.done { opacity: 0.55; }
  .hint-row.done .hint-label { text-decoration: line-through; }
  .hint-mark { color: #ffd76a; }
  .hint-row.done .hint-mark { color: var(--accent); }
  .hint-label {
    font-family: var(--font-mono); font-size: 0.75rem;
    text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--ink); white-space: nowrap;
  }
  .hint-text { color: var(--muted); }
  .hint-note { margin: 0.2rem 0 0; font-size: 0.72rem; color: var(--muted-2); }
  .controls { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; justify-content: center; }
  button.big {
    min-width: 110px; min-height: 44px;
    background: var(--accent); color: #061312;
    border: none; border-radius: var(--rad-sm);
    font-size: 1rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase;
    cursor: pointer;
  }
  button.big.alt { background: var(--surface-2); color: var(--ink); border: 1px solid var(--line); }
  button.pad {
    min-width: 56px; min-height: 44px;
    background: var(--surface-2); color: var(--ink);
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    font-size: 1.1rem; cursor: pointer;
    touch-action: none;
  }
  button.big:active, button.pad:active { filter: brightness(1.2); }
  .hint { color: var(--muted-2); font-size: 0.75rem; margin: 0; text-align: center; }
</style>
<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  // (onDestroy is unused; cleanup happens in the onMount teardown)
  import * as THREE from 'three';
  import {
    CLEARING_IDS, SCENES, allClues, sniffFox, startFox, stepFox, toggleFox,
    type ClearingId, type FoxState, type Scene,
  } from '$lib/game/fox/world';

  let engine = $state<FoxState>(startFox());
  let host: HTMLDivElement;

  const TOTAL_CLUES = allClues().length;
  const foundCount = $derived(engine.found.length);
  const mode = $derived(engine.mode);
  const clearingName = $derived(SCENES[engine.clearing].name);

  // --- three.js handles ---
  let renderer: THREE.WebGLRenderer;
  let sideScene: THREE.Scene;
  let birdScene: THREE.Scene;
  let sideCam: THREE.OrthographicCamera;
  let birdCam: THREE.OrthographicCamera;
  let raf = 0;
  let last = 0;

  // Per-clearing side-view content, built once and toggled.
  const clearingGroups = new Map<ClearingId, THREE.Group>();
  const waterMats: THREE.Material[] = [];
  const glints: { mesh: THREE.Mesh; clueId: string; baseY: number }[] = [];
  // Puzzle visuals (stream clearing): pressure-plate discs and the stone gate slab.
  const plateMeshes: { mesh: THREE.Mesh; id: string; order: number; baseY: number }[] = [];
  let gateSlab: THREE.Mesh | null = null;
  let foxGroup = new THREE.Group();
  let legs: THREE.Mesh[] = [];
  let tailPivot = new THREE.Group();
  let shadowBlob: THREE.Mesh;
  let skyTextures = new Map<ClearingId, THREE.Texture>();

  // Bird-map handles.
  let birdCursor = new THREE.Group();
  let birdWings: THREE.Mesh[] = [];
  const labelEls = new Map<ClearingId, HTMLSpanElement>();
  let foxMarker: THREE.Mesh;
  let currentRing: THREE.Mesh;
  const ringById = new Map<ClearingId, THREE.Mesh>();
  let mapCanvas: HTMLCanvasElement | null = null;
  let mapTex: THREE.CanvasTexture | null = null;
  let mapPlane: THREE.Mesh | null = null;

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
  function doToggle() { engine = toggleFox(engine); }
  function doSettle() { if (engine.mode === 'bird') engine = stepFox(engine, 1 / 120, { move: 0, jump: true, lift: 0 }); }
  function doRestart() { engine = startFox(); }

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

    // Angular trees: five-sided cones, far band and near band, seeded per clearing.
    const treeCount = 26;
    for (let i = 0; i < treeCount; i++) {
      const far = i % 3 !== 0;
      const x = rnd() * scene.width;
      const z = far ? -4 - rnd() * 6 : 4.5 + rnd() * 2.5;
      const h = 1.6 + rnd() * 3.4;
      const tree = new THREE.Mesh(
        new THREE.ConeGeometry(0.5 + h * 0.22, h, 5),
        new THREE.MeshLambertMaterial({ color: dark(scene.tint.grass, far ? 0.45 + rnd() * 0.2 : 0.8) }),
      );
      tree.position.set(x, h / 2, z);
      g.add(tree);
    }

    // Rocks.
    for (let i = 0; i < 7; i++) {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.2 + rnd() * 0.35, 0),
        new THREE.MeshLambertMaterial({ color: dark(scene.tint.ground, 1.8) }),
      );
      rock.position.set(rnd() * scene.width, 0.15, (rnd() - 0.5) * 8);
      g.add(rock);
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

  // Procedural "old survey map" background for the bird view: parchment, hatched
  // woodland, contour rings around each clearing, dotted routes, a compass rose and
  // a framed border. Drawn in code (no image asset), seeded, and redrawn on resize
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

    // Clearing anchors in canvas space — the same world coords the 3D patches use.
    const spots = CLEARING_IDS.map((id) => {
      const p = mapToWorld(SCENES[id].node.x, SCENES[id].node.y);
      return { x: px(p.x), y: pz(p.z) };
    });
    const nearSpot = (x: number, y: number, r: number) =>
      spots.some((s) => (x - s.x) ** 2 + (y - s.y) ** 2 < r * r);
    const ink = (a: number) => `rgba(76, 58, 38, ${a})`;

    // Parchment base with age blotches.
    g.fillStyle = '#e9dcbd';
    g.fillRect(0, 0, cw, ch);
    for (let i = 0; i < 240; i++) {
      const x = rnd() * cw, y = rnd() * ch, r = 10 + rnd() * 90;
      const blotch = g.createRadialGradient(x, y, 0, x, y, r);
      blotch.addColorStop(0, `rgba(150, 118, 74, ${(0.02 + rnd() * 0.05).toFixed(3)})`);
      blotch.addColorStop(1, 'rgba(150, 118, 74, 0)');
      g.fillStyle = blotch;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // A couple of old coffee rings.
    for (let i = 0; i < 3; i++) {
      g.strokeStyle = 'rgba(122, 86, 50, 0.12)';
      g.lineWidth = 3 + rnd() * 3;
      g.beginPath();
      g.arc(rnd() * cw, rnd() * ch, 26 + rnd() * 40, 0, Math.PI * 2);
      g.stroke();
    }

    // Hatched woodland: clusters of angular tree glyphs, kept away from clearings.
    let planted = 0;
    let guard = 0;
    while (planted < 16 && guard++ < 240) {
      const cx = 44 + rnd() * (cw - 88);
      const cy = 44 + rnd() * (ch - 88);
      if (nearSpot(cx, cy, pu(0.62))) continue;
      planted++;
      const glyphs = 4 + Math.floor(rnd() * 5);
      for (let i = 0; i < glyphs; i++) {
        const x = cx + (rnd() - 0.5) * pu(0.5);
        const y = cy + (rnd() - 0.5) * pu(0.34);
        const s = pu(0.055) * (0.7 + rnd() * 0.6);
        g.strokeStyle = ink(0.4 + rnd() * 0.2);
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(x - s, y + s * 0.8);
        g.lineTo(x, y - s);
        g.lineTo(x + s, y + s * 0.8);
        g.moveTo(x, y - s * 0.2);
        g.lineTo(x, y + s * 0.9);
        g.stroke();
      }
    }

    // Contour rings around each clearing — wobbly, hand-drawn feel.
    spots.forEach((s, i) => {
      for (const [ring, alpha] of [[0.55, 0.4], [0.78, 0.26]] as const) {
        const r = pu(ring);
        g.strokeStyle = ink(alpha);
        g.lineWidth = 2;
        g.beginPath();
        for (let a = 0; a <= 64; a++) {
          const t = (a / 64) * Math.PI * 2;
          const wob = 1 + 0.05 * Math.sin(t * 3 + i * 1.7) + (rnd() - 0.5) * 0.03;
          const x = s.x + Math.cos(t) * r * wob;
          const y = s.y + Math.sin(t) * r * wob;
          if (a === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.closePath();
        g.stroke();
      }
    });

    // Dotted routes between connected clearings — the same links the 3D view draws.
    const seen = new Set<string>();
    g.setLineDash([7, 9]);
    g.lineWidth = 2.2;
    for (const a of CLEARING_IDS) {
      for (const exit of SCENES[a].exits) {
        const key = [a, exit.to].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const pa = mapToWorld(SCENES[a].node.x, SCENES[a].node.y);
        const pb = mapToWorld(SCENES[exit.to].node.x, SCENES[exit.to].node.y);
        const x1 = px(pa.x), y1 = pz(pa.z), x2 = px(pb.x), y2 = pz(pb.z);
        const dx = x2 - x1, dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const bow = pu(0.16) * (exit.hidden ? -1 : 1);
        g.strokeStyle = ink(exit.hidden ? 0.3 : 0.5);
        g.beginPath();
        g.moveTo(x1, y1);
        g.quadraticCurveTo((x1 + x2) / 2 + (-dy / len) * bow, (y1 + y2) / 2 + (dx / len) * bow, x2, y2);
        g.stroke();
      }
    }
    g.setLineDash([]);

    // Compass rose, bottom-right.
    {
      const cx = cw - 96, cy = ch - 96, r = 44;
      g.strokeStyle = ink(0.55);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
        const long = i % 2 === 0;
        const rr = long ? r * 0.78 : r * 0.5;
        g.fillStyle = ink(long ? 0.6 : 0.35);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        g.lineTo(cx + Math.cos(a + 0.16) * r * 0.16, cy + Math.sin(a + 0.16) * r * 0.16);
        g.lineTo(cx + Math.cos(a - 0.16) * r * 0.16, cy + Math.sin(a - 0.16) * r * 0.16);
        g.closePath();
        g.fill();
      }
      g.fillStyle = ink(0.7);
      g.font = '700 20px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', cx, cy - r - 14);
    }

    // Title cartouche, top-left.
    {
      const bw = 260, bh = 66, x = 44, y = 44;
      g.fillStyle = 'rgba(236, 224, 196, 0.92)';
      g.fillRect(x, y, bw, bh);
      g.strokeStyle = ink(0.6);
      g.lineWidth = 2.5;
      g.strokeRect(x, y, bw, bh);
      g.strokeStyle = ink(0.35);
      g.lineWidth = 1;
      g.strokeRect(x + 6, y + 6, bw - 12, bh - 12);
      g.fillStyle = ink(0.8);
      g.font = '700 24px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FOX HOLLOW', x + bw / 2, y + bh / 2 - 9);
      g.font = 'italic 14px Georgia, serif';
      g.fillText('a survey of the clearings', x + bw / 2, y + bh / 2 + 15);
    }

    // Scale bar, bottom-left: four segments of 0.25 world units.
    {
      const x = 60, y = ch - 62, seg = pu(0.25);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 === 0 ? ink(0.55) : ink(0.15);
        g.fillRect(x + i * seg, y, seg, 8);
      }
      g.strokeStyle = ink(0.5);
      g.lineWidth = 1.5;
      g.strokeRect(x, y, seg * 4, 8);
    }

    // Double-line border frame.
    g.strokeStyle = ink(0.55);
    g.lineWidth = 3;
    g.strokeRect(16.5, 16.5, cw - 33, ch - 33);
    g.strokeStyle = ink(0.35);
    g.lineWidth = 1.5;
    g.strokeRect(28.5, 28.5, cw - 57, ch - 57);

    // Vignette: aged-paper darkening toward the corners.
    const vg = g.createRadialGradient(
      cw / 2, ch / 2, Math.min(cw, ch) * 0.35,
      cw / 2, ch / 2, Math.max(cw, ch) * 0.75,
    );
    vg.addColorStop(0, 'rgba(96, 68, 38, 0)');
    vg.addColorStop(1, 'rgba(96, 68, 38, 0.3)');
    g.fillStyle = vg;
    g.fillRect(0, 0, cw, ch);

    if (mapTex) mapTex.needsUpdate = true;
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
      // Flat unlit tone mixed toward parchment: a colored map region, not a hole.
      const patch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.34, 0.05, 6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(scene.tint.grass).lerp(new THREE.Color('#d8cba8'), 0.55) }),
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
          // Mid-tone on the parchment: reads as woodland marks, not holes.
          new THREE.MeshBasicMaterial({ color: new THREE.Color(scene.tint.grass).lerp(new THREE.Color('#d8cba8'), 0.3) }),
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
          : new THREE.LineBasicMaterial({ color: '#3d5a70', transparent: true, opacity: 0.8 });
        const line = new THREE.Line(geo, mat);
        if (exit.hidden) line.computeLineDistances();
        s.add(line);
      }
    }

    // Fox marker + bird cursor.
    foxMarker = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 4), new THREE.MeshBasicMaterial({ color: '#e08a4a' }));
    foxMarker.rotation.x = Math.PI; // point down at its clearing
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
    s.add(foxMarker, birdCursor);

    currentRing = ringById.get('den')!;
    return s;
  }

  function onResize() {
    if (!renderer) return;
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h);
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
      // Fox transform + walk cycle + squash.
      foxGroup.position.set(engine.x, engine.y, 0);
      foxGroup.rotation.y = engine.facing === 1 ? 0 : Math.PI;
      const moving = (keys.left || keys.right) && engine.onGround;
      walkPhase += moving ? 0.22 : 0;
      for (let i = 0; i < legs.length; i++) {
        legs[i].rotation.z = moving ? Math.sin(walkPhase + (i % 2) * Math.PI) * 0.6 : 0;
      }
      const stretch = THREE.MathUtils.clamp(engine.vy * 0.03, -0.18, 0.18);
      foxGroup.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);
      tailPivot.rotation.y = Math.sin(t * 2.2) * 0.25;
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
      foxMarker.position.set(fp.x, 0.3, fp.z);
      foxMarker.rotation.y = t * 1.2;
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
    renderer.render(engine.mode === 'side' ? sideScene : birdScene, engine.mode === 'side' ? sideCam : birdCam);
    raf = requestAnimationFrame(loop);
  }

  // Map labels live in the stage overlay; the ortho bird camera is projected to CSS px.
  function makeLabels() {
    for (const id of CLEARING_IDS) {
      const el = document.createElement('span');
      el.className = 'maplabel';
      el.textContent = SCENES[id].name;
      el.style.display = 'none';
      host.appendChild(el);
      labelEls.set(id, el);
    }
  }

  function setupThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(renderer.domElement);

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
    setupThree();
    makeLabels();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);
    last = performance.now();
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      for (const el of labelEls.values()) el.remove();
      mapTex?.dispose();
      mapTex = null;
      mapPlane = null;
      mapCanvas = null;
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
        : 'Bird mode — fly the map. Settle on a connected clearing to travel.'}
    </p>
  </header>

  <div class="stage" bind:this={host}>
    <div class="vignette" aria-hidden="true"></div>
  </div>

  <p class="message" role="status">{engine.message}</p>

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
      : 'arrows fly · Space settle on a connected clearing · B back to the fox'}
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
    /* Labels sit on the parchment map now: dark ink on a parchment chip, the way
       a survey map plates its place names. */
    color: #4a3a26; pointer-events: none;
    background: rgba(236, 226, 198, 0.82);
    padding: 0 6px; border-radius: 3px;
  }
  :global(.maplabel.here) { color: var(--accent); font-weight: 700; }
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
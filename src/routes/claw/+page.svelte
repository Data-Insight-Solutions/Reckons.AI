<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import {
    CABLE_LEN, PRIZES, TOP_Y, dropClaw, moveClaw, startClaw, step, type ClawState,
  } from '$lib/game/claw/machine';
  import { buildToy } from '$lib/game/objects/toys';

  // Toys are built at unit height and scaled to this; the bed surface is y=0.3,
  // so a resting toy spans 0.3 → 0.3 + TOY_SCALE and a grabbed one hangs with
  // its base at clawY - 0.72 (the old sphere's bottom line).
  const TOY_SCALE = 0.6;

  let engine = $state<ClawState>(startClaw());
  let host: HTMLDivElement;
  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let clawGroup: THREE.Group;
  let cable: THREE.Mesh;
  let prongs: THREE.Mesh[] = [];
  let prizeMeshes = new Map<string, THREE.Object3D>();
  let raf = 0;
  let last = 0;
  let holdDir: -1 | 0 | 1 = 0;

  const phase = $derived(engine.phase);
  const final = $derived(engine.collected.length === PRIZES.length);

  function kick() {
    if (final && engine.phase === 'result') engine = startClaw();
    else if (engine.phase === 'aim' || engine.phase === 'result') engine = dropClaw(engine);
  }


  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); holdDir = -1; }
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); holdDir = 1; }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); kick(); }
  }
  function onKeyUp(e: KeyboardEvent) {
    if (['ArrowLeft', 'a', 'A', 'ArrowRight', 'd', 'D'].includes(e.key)) holdDir = 0;
  }

  function buildScene() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0f14');

    camera = new THREE.PerspectiveCamera(44, host.clientWidth / host.clientHeight, 0.1, 100);
    // Fixed camera — the decided staging for F326, never rotatable.
    camera.position.set(0, 5.4, 13.5);
    camera.lookAt(0, 3.0, 0);

    scene.add(new THREE.HemisphereLight('#bcd4e6', '#16222c', 1.0));
    const lamp = new THREE.PointLight('#ffe9c4', 30, 20);
    lamp.position.set(0, 6.2, 2);
    scene.add(lamp);

    const frameMat = new THREE.MeshLambertMaterial({ color: '#2a3a4d' });
    const glassMat = new THREE.MeshBasicMaterial({ color: '#9ad4d4', transparent: true, opacity: 0.07, side: THREE.DoubleSide });
    const bedMat = new THREE.MeshLambertMaterial({ color: '#1c2a38' });

    // Prize bed + back panel
    const bed = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.3, 3.2), bedMat);
    bed.position.set(0, 0.15, 0);
    scene.add(bed);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 7), new THREE.MeshLambertMaterial({ color: '#141d27' }));
    back.position.set(0, 3.5, -1.6);
    scene.add(back);

    // Glass: front + two sides
    const front = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 7), glassMat);
    front.position.set(0, 3.5, 1.6);
    scene.add(front);
    for (const x of [-4.8, 4.8]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 7), glassMat);
      side.rotation.y = Math.PI / 2;
      side.position.set(x, 3.5, 0);
      scene.add(side);
    }

    // Corner posts + top canopy
    for (const x of [-4.8, 4.8]) {
      for (const z of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 7.2, 0.16), frameMat);
        post.position.set(x, 3.6, z);
        scene.add(post);
      }
    }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.5, 3.8), frameMat);
    canopy.position.set(0, 7.3, 0);
    scene.add(canopy);

    // The claw: head + three prongs + cable, all in one group that moves in x/y
    clawGroup = new THREE.Group();
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.34, 10), new THREE.MeshLambertMaterial({ color: '#c8ccd4' }));
    clawGroup.add(head);
    const prongMat = new THREE.MeshLambertMaterial({ color: '#aab0ba' });
    for (let i = 0; i < 3; i++) {
      const prong = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 0.08), prongMat);
      prong.geometry.translate(0, -0.31, 0); // pivot at the top of the prong
      const arm = new THREE.Group();
      arm.add(prong);
      arm.rotation.y = (i * Math.PI * 2) / 3;
      clawGroup.add(arm);
      prongs.push(prong);
    }
    clawGroup.position.set(0, TOP_Y, 0);
    scene.add(clawGroup);

    cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6), new THREE.MeshBasicMaterial({ color: '#5a6a7d' }));
    scene.add(cable);

    // Prizes: assembled low-poly toys (a bear has ears, a dino has legs),
    // flat-shaded in the prize's colour; the glass marble is translucent.
    for (const prize of PRIZES) {
      const mat = new THREE.MeshLambertMaterial({
        color: prize.color,
        flatShading: true,
        ...(prize.toy === 'marble' ? { transparent: true, opacity: 0.85 } : {}),
      });
      const toy = buildToy(prize.toy, mat);
      toy.scale.setScalar(TOY_SCALE);
      toy.position.set(prize.x, 0.3, 0);
      scene.add(toy);
      prizeMeshes.set(prize.id, toy);
    }
  }

  function syncScene() {
    // The head is the pendulum bob: it hangs off the trolley at clawX by the
    // cable length, offset sideways by the swing angle.
    const headX = engine.clawX + CABLE_LEN * Math.sin(engine.swing);
    clawGroup.position.x = headX;
    clawGroup.position.y = engine.clawY;
    // Cable stretches from the canopy pivot (clawX, topY) to the head.
    const topY = 7.05;
    const dx = headX - engine.clawX;
    const dy = topY - engine.clawY;
    const len = Math.max(0.01, Math.hypot(dx, dy));
    cable.position.set(engine.clawX + dx / 2, engine.clawY + dy / 2, 0);
    cable.scale.y = len;
    cable.rotation.z = -Math.atan2(dx, dy);
    // Prongs splay while dropping, close while lifting.
    const open = engine.phase === 'descend' ? 0.55 : 0.16;
    for (const prong of prongs) prong.rotation.z = open;
    // Prizes: hide collected ones; the grabbed one rides the claw.
    for (const prize of PRIZES) {
      const mesh = prizeMeshes.get(prize.id)!;
      const gone = engine.collected.includes(prize.id);
      mesh.visible = !gone;
      if (gone) continue;
      if (engine.grabbed?.id === prize.id) {
        mesh.position.set(headX, engine.clawY - 0.72, 0);
      } else {
        mesh.position.set(prize.x, 0.3, 0);
      }
    }
    renderer.render(scene, camera);
  }

  function loop(now: number) {
    const dtReal = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (engine.phase === 'aim' && dtReal > 0) {
      // Called every aiming frame, dir 0 included: releasing the keys must let
      // the swing settle, not freeze mid-swing.
      engine = moveClaw(engine, dtReal, holdDir);
    }
    if ((engine.phase === 'descend' || engine.phase === 'lift') && dtReal > 0) {
      const h = 1 / 120;
      let acc = dtReal;
      while (acc > 0 && (engine.phase === 'descend' || engine.phase === 'lift')) {
        const s = Math.min(h, acc);
        engine = step(engine, s);
        acc -= s;
      }
    }
    syncScene();
    raf = requestAnimationFrame(loop);
  }

  function onResize() {
    if (!renderer) return;
    const w = host.clientWidth, h = host.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  onMount(() => {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(renderer.domElement);
    buildScene();
    onResize();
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
      renderer.dispose();
    };
  });
</script>

<svelte:head>
  <title>Claw machine · Reckons.AI</title>
</svelte:head>

<main class="claw-page">
  <header>
    <h1>Claw machine</h1>
    <p class="sub">Fixed camera. Slide, drop — and wait for the swing to settle. The machine keeps its secrets.</p>
  </header>

  <div class="stage" bind:this={host}></div>

  <p class="message" role="status">{engine.message}</p>

  <div class="score" aria-label="Prizes collected">
    {#each PRIZES as prize}
      <span class="chip" class:got={engine.collected.includes(prize.id)}>{prize.label}</span>
    {/each}
  </div>

  <div class="controls">
    <button type="button" class="move" aria-label="Slide left"
      onpointerdown={() => holdDir = -1} onpointerup={() => holdDir = 0} onpointerleave={() => holdDir = 0}
      oncontextmenu={(e) => e.preventDefault()}>◀</button>
    <button type="button" class="drop" onclick={kick} disabled={phase === 'descend' || phase === 'lift'}>
      {final && phase === 'result' ? 'Play again' : phase === 'result' ? 'Drop again' : 'Drop'}
    </button>
    <button type="button" class="move" aria-label="Slide right"
      onpointerdown={() => holdDir = 1} onpointerup={() => holdDir = 0} onpointerleave={() => holdDir = 0}
      oncontextmenu={(e) => e.preventDefault()}>▶</button>
  </div>
</main>

<style>
  .claw-page {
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
    width: min(92vw, 640px);
    height: min(52vh, 420px);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    overflow: hidden;
  }
  .stage :global(canvas) { display: block; width: 100%; height: 100%; }
  .message { color: var(--ink-2); font-size: 0.9rem; min-height: 2.4em; max-width: 640px; text-align: center; margin: 0; }
  .score { display: flex; gap: 0.35rem; flex-wrap: wrap; justify-content: center; }
  .chip {
    font-size: 0.72rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    color: var(--muted-2);
    text-transform: lowercase;
  }
  .chip.got { border-color: var(--accent); color: var(--accent); }
  .controls { display: flex; gap: 0.8rem; align-items: center; }
  button.move, button.drop {
    min-width: 64px;
    min-height: 44px;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    color: var(--ink);
    font-size: 1.1rem;
    cursor: pointer;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  button.drop {
    min-width: 130px;
    background: var(--accent);
    color: #061312;
    border-color: var(--accent);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    font-size: 1rem;
  }
  button.drop:disabled { opacity: 0.5; cursor: default; }
  button.move:active { filter: brightness(1.2); }
</style>
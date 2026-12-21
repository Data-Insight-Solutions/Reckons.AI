<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount, onDestroy } from 'svelte';
  import * as THREE from 'three';
  import {
  AIM_MAX, CROSSBAR, GOAL_HALF_WIDTH, LEVELS,
    continueFinal, levelSpec, nextShot, predictTrajectory, setAim, setPower, shoot, startShootout, step, type ShootoutState,
  } from '$lib/game/soccer/shootout';

  let engine = $state<ShootoutState>(startShootout());
  let host: HTMLDivElement;
  let renderer: THREE.WebGLRenderer;
  let scene: THREE.Scene;
  let camera: THREE.PerspectiveCamera;
  let ball: THREE.Mesh;
  let keeper: THREE.Group;
  let trail: THREE.Line;
  let raf = 0;
  let last = 0;

  const phase = $derived(engine.phase);
  const spec = $derived(levelSpec(engine.level));
  const aimPct = $derived(Math.round((engine.aim / AIM_MAX) * 100));
  const powerPct = $derived(Math.round(engine.power * 100));

  function aimFromSlider(v: number) { engine = setAim(engine, (v / 100) * AIM_MAX); }
  function powerFromSlider(v: number) { engine = setPower(engine, v / 100); }

  function kick() {
    if (engine.phase === 'aim') engine = shoot(engine);
    else if (engine.phase === 'result') engine = nextShot(engine);
    else if (engine.phase === 'final') engine = continueFinal(engine);
  }

  function onKey(e: KeyboardEvent) {
    const stepAim = 0.03, stepPower = 0.05;
    if (e.key === 'ArrowLeft') { e.preventDefault(); engine = setAim(engine, engine.aim - stepAim); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); engine = setAim(engine, engine.aim + stepAim); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); engine = setPower(engine, engine.power + stepPower); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); engine = setPower(engine, engine.power - stepPower); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); kick(); }
  }

  function buildScene() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#0a0f14');
    scene.fog = new THREE.Fog('#0a0f14', 24, 44);

    camera = new THREE.PerspectiveCamera(46, host.clientWidth / host.clientHeight, 0.1, 100);
    // Fixed camera: the decided shape is a fixed-camera diorama, never an orbit.
    camera.position.set(0, 5.6, 17.5);
    camera.lookAt(0, 1.1, 3);

    scene.add(new THREE.HemisphereLight('#bcd4e6', '#16222c', 1.1));
    const sun = new THREE.DirectionalLight('#fff4e0', 1.4);
    sun.position.set(-6, 10, 8);
    scene.add(sun);

    // Pitch
    const pitch = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 40),
      new THREE.MeshLambertMaterial({ color: '#173a26' }),
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.z = 6;
    scene.add(pitch);
    // Penalty spot + goal-line stripe, flat and 2D-readable
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.18, 24), new THREE.MeshBasicMaterial({ color: '#e8f0f5' }));
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(0, 0.01, 11);
    scene.add(spot);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF_WIDTH * 2 + 3, 0.12), new THREE.MeshBasicMaterial({ color: '#e8f0f5' }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, 0.01, 0);
    scene.add(line);

    // Goal frame: posts, crossbar, net
    const postMat = new THREE.MeshLambertMaterial({ color: '#e8f0f5' });
    for (const x of [-GOAL_HALF_WIDTH, GOAL_HALF_WIDTH]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, CROSSBAR, 0.12), postMat);
      post.position.set(x, CROSSBAR / 2, 0);
      scene.add(post);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(GOAL_HALF_WIDTH * 2 + 0.12, 0.12, 0.12), postMat);
    bar.position.set(0, CROSSBAR, 0);
    scene.add(bar);
    const netMat = new THREE.MeshBasicMaterial({ color: '#7a8a9d', transparent: true, opacity: 0.16, side: THREE.DoubleSide });
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF_WIDTH * 2, CROSSBAR), netMat);
    backNet.position.set(0, CROSSBAR / 2, -1.2);
    scene.add(backNet);
    for (const x of [-GOAL_HALF_WIDTH, GOAL_HALF_WIDTH]) {
      const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(1.2, CROSSBAR), netMat);
      sideNet.rotation.y = Math.PI / 2;
      sideNet.position.set(x, CROSSBAR / 2, -0.6);
      scene.add(sideNet);
    }

    // Keeper: a low-poly box figure that shuffles along the line
    keeper = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.4), new THREE.MeshLambertMaterial({ color: '#d4726d' }));
    body.position.y = 0.75;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), new THREE.MeshLambertMaterial({ color: '#e8c8a0' }));
    head.position.y = 1.55;
    keeper.add(body, head);
    keeper.position.set(0, 0, 0.4);
    scene.add(keeper);

    // Ball
    ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), new THREE.MeshLambertMaterial({ color: '#f5f0e6' }));
    ball.position.set(0, 0.11, 11);
    scene.add(ball);

    // Predicted-trajectory trail (aim phase only)
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 400), 3));
    trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: '#1a9b8e', transparent: true, opacity: 0.8 }));
    trail.frustumCulled = false;
    scene.add(trail);
  }

  function syncScene() {
    ball.position.set(engine.ball.x, Math.max(0.11, engine.ball.y + 0.001), engine.ball.z);
    keeper.position.x = engine.keeperX;
    // Trail: the predicted path while aiming; empty once the ball is live.
    const pts = phase === 'aim' ? predictTrajectory(engine) : [];
    const attr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 400; i++) {
      const p = pts[i];
      attr.setXYZ(i, p ? p.x : 0, p ? p.y + 0.02 : -10, p ? p.z : 0);
    }
    attr.needsUpdate = true;
    trail.geometry.setDrawRange(0, Math.max(0, pts.length));
  }

  function loop(now: number) {
    const dtReal = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (engine.phase === 'flight' && dtReal > 0) {
      const h = 1 / 120;
      let acc = dtReal;
      while (acc > 0 && engine.phase === 'flight') {
        const s = Math.min(h, acc);
        engine = step(engine, s);
        acc -= s;
      }
    }
    syncScene();
    renderer.render(scene, camera);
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
    window.addEventListener('resize', onResize);
    last = performance.now();
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  });
</script>

<svelte:head>
  <title>Soccer diorama · Reckons.AI</title>
</svelte:head>

<main class="soccer-page">
  <header>
    <h1>Soccer diorama</h1>
    <p class="sub">Fixed camera. Five levels: aim, set power, beat the keeper — wind joins at level 3.</p>
  </header>

  <div class="stage" bind:this={host}></div>

  <nav class="ladder" aria-label="Levels">
    {#each LEVELS as lvl, i}
      <span class:ladder-chip={true} class:current={i === engine.level} class:done={i < engine.level}
        title={`${lvl.shots} shots, ${lvl.target} to clear`}>{i + 1}</span>
    {/each}
  </nav>

  <p class="levelname">{spec.name} · {spec.shots} shots, {spec.target} to clear{engine.champion ? ' · champion' : ''}</p>

  <p class="message" role="status">{engine.message}</p>

  <div class="score" aria-label="Score">
    {#each Array(spec.shots) as _, i}
      <span class:pip={i < engine.shot}>{i < engine.goals ? '●' : i < engine.shot ? '○' : '·'}</span>
    {/each}
    <span class="tally">{engine.goals} / {spec.shots}</span>
  </div>

  {#if phase === 'aim'}
    <div class="controls">
      <label class="slider">
        <span>Aim</span>
        <input type="range" min="-100" max="100" value={aimPct} oninput={e => aimFromSlider(+e.currentTarget.value)} />
      </label>
      <label class="slider">
        <span>Power</span>
        <input type="range" min="0" max="100" value={powerPct} oninput={e => powerFromSlider(+e.currentTarget.value)} />
      </label>
      <button type="button" class="kick" onclick={kick}>Shoot</button>
    </div>
  {:else if phase === 'result'}
    <button type="button" class="kick" onclick={kick}>Next shot</button>
  {:else if phase === 'final'}
    <button type="button" class="kick" onclick={kick}>{spec.target > engine.goals ? 'Retry level' : engine.level + 1 >= LEVELS.length ? 'New tournament' : 'Next level'}</button>
  {/if}
</main>

<style>
  .soccer-page {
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
    width: min(92vw, 720px);
    height: min(52vh, 420px);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    overflow: hidden;
  }
  .stage :global(canvas) { display: block; width: 100%; height: 100%; }
  .message { color: var(--ink-2); font-size: 0.9rem; min-height: 2.4em; max-width: 640px; text-align: center; margin: 0; }
  .ladder { display: flex; gap: 0.35rem; }
  .ladder-chip {
    width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
    border: 1px solid var(--line); border-radius: var(--rad-sm);
    font-family: var(--font-mono); font-size: 0.8rem; color: var(--muted);
  }
  .ladder-chip.done { color: var(--accent); border-color: var(--accent); }
  .ladder-chip.current { color: #061312; background: var(--accent); border-color: var(--accent); font-weight: 700; }
  .levelname { color: var(--ink-2); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.08em; margin: 0; text-align: center; }
  .score { display: flex; gap: 0.4rem; align-items: center; font-size: 1rem; }
  .pip { color: var(--muted-2); }
  .tally { color: var(--accent); font-family: var(--font-mono); margin-left: 0.5rem; }
  .controls { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; justify-content: center; }
  .slider { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.75rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
  .slider input { width: 180px; height: 44px; accent-color: var(--accent); }
  button.kick {
    min-width: 120px;
    min-height: 44px;
    background: var(--accent);
    color: #061312;
    border: none;
    border-radius: var(--rad-sm);
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
  }
  button.kick:active { filter: brightness(1.15); }
</style>
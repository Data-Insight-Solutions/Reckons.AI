<script lang="ts">
  /**
   * F342 — the hub looks side by side, to choose from. Drawn by the same engine as the 3D view
   * (WebGLRenderer with three's TSL handler), so what is seen here is what that view shows.
   */
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import { HUB_LOOKS, HUB_LOOK_WORDS } from '$lib/3d/hub/names';
  import { reducedMotion } from '$lib/3d/auto-spin';

  let linked = $state(7);
  let quiet = $state(false);
  let trouble = $state('');
  let canvas: HTMLCanvasElement | undefined = $state();
  const boxes: HTMLElement[] = $state([]);
  let rebuild: ((n: number) => void) | undefined = $state();
  let setQuiet: ((q: boolean) => void) | undefined = $state();

  $effect(() => rebuild?.(linked));
  $effect(() => setQuiet?.(quiet));

  onMount(() => {
    let stop = () => {};
    let gone = false;
    (async () => {
      const THREE = await import('three');
      const { makeHub, enableTsl } = await import('$lib/3d/hub/looks');
      if (gone || !canvas) return;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setScissorTest(true);
      await enableTsl(renderer);
      const scenes = HUB_LOOKS.map(() => {
        const scene = new THREE.Scene();
        // The same lamps as the 3D view.
        scene.add(new THREE.AmbientLight('#ffffff', 0.45));
        const sun = new THREE.DirectionalLight('#ffd6b0', 0.9); sun.position.set(6, 10, 4);
        const fill = new THREE.PointLight('#6dd3c4', 0.7); fill.position.set(-8, -4, 6);
        scene.add(sun, fill);
        const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
        return { scene, camera, turn: 0.35, hub: null as ReturnType<typeof makeHub> | null };
      });
      rebuild = (n) => {
        scenes.forEach((s, i) => {
          if (s.hub) { s.scene.remove(s.hub.object); s.hub.dispose(); }
          s.hub = makeHub(HUB_LOOKS[i], n);
          s.hub.dim(quiet ? 1 : 0);
          s.scene.add(s.hub.object);
        });
      };
      setQuiet = (q) => scenes.forEach((s) => s.hub?.dim(q ? 1 : 0));
      const still = reducedMotion();
      const t0 = performance.now();
      let drag: { i: number; x: number } | null = null;
      const down = (e: PointerEvent) => { const i = boxes.indexOf(e.currentTarget as HTMLElement); drag = { i, x: e.clientX }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
      const move = (e: PointerEvent) => { if (drag) { scenes[drag.i].turn -= (e.clientX - drag.x) * 0.01; drag.x = e.clientX; } };
      const up = () => { drag = null; };
      for (const b of boxes) { b.addEventListener('pointerdown', down); b.addEventListener('pointermove', move); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); }
      renderer.setAnimationLoop((now) => {
        const w = innerWidth, h = innerHeight;
        if (canvas!.width !== Math.floor(w * renderer.getPixelRatio()) || canvas!.height !== Math.floor(h * renderer.getPixelRatio())) renderer.setSize(w, h, false);
        renderer.setScissor(0, 0, w, h); renderer.setViewport(0, 0, w, h); renderer.clear();
        scenes.forEach((s, i) => {
          const r = boxes[i]?.getBoundingClientRect();
          if (!r || r.bottom < 0 || r.top > h || !s.hub) return;
          s.hub.update(still ? 0.8 : (now - t0) / 1000);
          s.camera.aspect = r.width / r.height;
          const d = 4.6 / Math.min(1, s.camera.aspect);
          s.camera.position.set(Math.sin(s.turn) * d, d * 0.24, Math.cos(s.turn) * d);
          s.camera.lookAt(0, -0.04, 0);
          s.camera.updateProjectionMatrix();
          renderer.setViewport(r.left, h - r.bottom, r.width, r.height);
          renderer.setScissor(r.left, h - r.bottom, r.width, r.height);
          renderer.render(s.scene, s.camera);
        });
        canvas!.dataset.drawn = '1';
      });
      stop = () => { renderer.setAnimationLoop(null); scenes.forEach((s) => s.hub?.dispose()); renderer.dispose(); };
      if (gone) stop();
    })().catch((e) => { trouble = e instanceof Error ? e.message : String(e); });
    return () => { gone = true; stop(); };
  });
</script>

<svelte:head><title>Hub looks · Reckons.AI</title><meta name="robots" content="noindex" /></svelte:head>

<canvas bind:this={canvas} aria-hidden="true"></canvas>
<main><div class="page">
  <header>
    <h1>Hub looks</h1>
    <p>A hub leads to other spaces. Each look below has one part for every space it leads to. Drag one to see it from another side.</p>
    <div class="controls">
      <label>Linked spaces <input type="range" min="1" max="16" bind:value={linked} /> <output>{linked}</output></label>
      <label><input type="checkbox" bind:checked={quiet} /> Something else is in focus</label>
    </div>
    {#if trouble}<p role="alert">This browser could not draw them: {trouble}</p>{/if}
  </header>
  <div class="looks">
    {#each HUB_LOOKS as look, i (look)}
      <figure>
        <div class="stage" bind:this={boxes[i]} role="img" aria-label="{HUB_LOOK_WORDS[look].name}, {linked} linked spaces"></div>
        <figcaption><b>{HUB_LOOK_WORDS[look].name}</b> {HUB_LOOK_WORDS[look].says}</figcaption>
      </figure>
    {/each}
  </div>
</div></main>

<style>
  canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 1; }
  main { position: fixed; inset: 0; overflow-y: auto; background: var(--bg); }
  .page { max-width: 1100px; margin: 0 auto; padding: 1.5rem 1rem 3rem; color: var(--ink); }
  h1 { font-family: var(--font-display); margin: 0 0 0.4rem; }
  header p { max-width: 60ch; margin: 0 0 0.9rem; color: var(--ink-2); }
  .controls { display: flex; flex-wrap: wrap; gap: 0.6rem 1.6rem; }
  .controls label { display: flex; align-items: center; gap: 0.5rem; min-height: 44px; }
  input { accent-color: var(--accent); }
  .looks { display: grid; grid-template-columns: repeat(2, 1fr); gap: 1rem 1.5rem; margin-top: 0.8rem; }
  figure { margin: 0; }
  .stage { height: min(52vh, 400px); cursor: grab; touch-action: pan-y; }
  figcaption { color: var(--ink-2); max-width: 46ch; }
  figcaption b { color: var(--ink); display: block; }
  @media (max-width: 640px) { .looks { grid-template-columns: 1fr; } .stage { height: 320px; } }
</style>

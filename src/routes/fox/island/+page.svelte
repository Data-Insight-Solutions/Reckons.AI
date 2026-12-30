<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import IslandPage from '$lib/game/fox/IslandPage.svelte';
  import { buildIslandScene, type IslandScene } from '$lib/game/fox/island-scene';
  import { PAGES, doorOpen, startIsland, stepIsland, type IslandState, type PageId } from '$lib/game/fox/island';

  let game = $state.raw<IslandState>(startIsland());
  let canvas: HTMLCanvasElement;
  let stage: HTMLElement;
  let view: IslandScene | null = null;
  let failed = $state(false);
  let ready = $state(false);
  let reading = $state<PageId | null>(null);
  const ids = Object.keys(PAGES) as PageId[];
  const lamps = $derived([game.stonesDone, game.roundDone]);

  const held = new Set<string>();
  const WAYS: Record<string, [number, number]> = {
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  };
  let sitKey = false, sitButton = false;
  let finger: { x: number; y: number } | null = null;

  function press(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (key === 'escape' && reading) { reading = null; return; }
    if (key === 'm' && game.pages.length) { reading = reading ? null : game.pages[game.pages.length - 1]; return; }
    if (WAYS[key]) { held.add(key); e.preventDefault(); }
    // A button in focus keeps this key for itself.
    if (key === ' ' && !(e.target instanceof HTMLButtonElement)) { sitKey = true; e.preventDefault(); }
  }
  function release(e: KeyboardEvent) { held.delete(e.key.toLowerCase()); if (e.key === ' ') sitKey = false; }
  function letGo() { held.clear(); sitKey = sitButton = false; finger = null; }
  const point = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); finger = { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function push(): { x: number; z: number } {
    let x = 0, z = 0;
    for (const key of held) { x += WAYS[key][0]; z += WAYS[key][1]; }
    if (!x && !z && finger && view) {
      const f = view.foxOnScreen(), dx = finger.x - f.x * canvas.clientWidth, dy = finger.y - f.y * canvas.clientHeight;
      // The ground is seen from an angle, so up the screen is further than it looks.
      if (Math.hypot(dx, dy) > 22) { x = dx; z = dy * 1.6; }
    }
    const far = Math.hypot(x, z);
    return far ? { x: x / far, z: z / far } : { x: 0, z: 0 };
  }

  onMount(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    try { view = buildIslandScene(canvas, calm); } catch { failed = true; return; }
    const size = () => view?.resize(stage.clientWidth, stage.clientHeight);
    const watch = new ResizeObserver(size);
    watch.observe(stage); size();
    // ?view=island shows all of it, for a picture to compare with the reference.
    if (new URLSearchParams(location.search).get('view') === 'island') view.zoom(1.95);
    let last = performance.now(), raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!reading && dt > 0) {
        // Small even steps, so a slow computer plays the same game.
        const n = Math.ceil(dt / 0.02), way = push(), had = game.pages.length;
        let next = game;
        for (let i = 0; i < n; i++) next = stepIsland(next, dt / n, { ...way, sit: sitKey || sitButton });
        game = next;
        if (game.pages.length > had) { reading = game.pages[game.pages.length - 1]; letGo(); }
      }
      view?.render(game, dt);
      ready = true;
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); view?.dispose(); view = null; };
  });
</script>

<svelte:window onkeydown={press} onkeyup={release} onblur={letGo} />
<svelte:head><title>Fox island · Reckons.AI</title></svelte:head>

<main bind:this={stage} data-ready={ready} data-x={game.at.x.toFixed(1)} data-z={game.at.z.toFixed(1)} data-bridge={game.bridge} data-lamps={lamps.filter(Boolean).length}>
  <h1 class="sr">Fox island</h1>
  <canvas bind:this={canvas} aria-label="A small island seen from above, with a fox on it"
    onpointerdown={(e) => { canvas.setPointerCapture(e.pointerId); point(e); }} onpointermove={(e) => { if (finger) point(e); }}
    onpointerup={() => (finger = null)} onpointercancel={() => (finger = null)}></canvas>

  {#if failed}<p class="fail">This browser cannot draw the island: it needs WebGL.</p>{/if}

  <div class="top">
    <a href="/fox">Side view</a>
    <span class="lamps" role="img" aria-label="{lamps.filter(Boolean).length} of 2 lamps lit">{#each lamps as lit}<i class:lit></i>{/each}</span>
  </div>

  <div class="bottom">
    <p role="status">{game.message}</p>
    <div class="row">
      {#if game.ended}
        <button type="button" onclick={() => { game = startIsland(); }}>Begin again</button>
      {:else}
        <button type="button" onpointerdown={() => (sitButton = true)} onpointerup={() => (sitButton = false)} onpointerleave={() => (sitButton = false)}
          onkeydown={(e) => { if (e.key === ' ' || e.key === 'Enter') sitButton = true; }} onkeyup={() => (sitButton = false)}>Sit</button>
        <button type="button" disabled={!game.pages.length} onclick={() => (reading = game.pages[game.pages.length - 1])}>Pages {game.pages.length}/{ids.length}</button>
      {/if}
    </div>
    <p class="keys">Arrow keys walk · Spacebar sits · M opens pages · or press where you want to go</p>
  </div>

  {#if reading}
    <div class="book" role="dialog" aria-modal="true" aria-label="Pages found">
      <div class="sheet"><IslandPage id={reading} /></div>
      <div class="row">
        {#each ids as id, i}<button type="button" class:on={id === reading} disabled={!game.pages.includes(id)} aria-label="Page {i + 1}{game.pages.includes(id) ? '' : ', not found'}" onclick={() => (reading = id)}>{game.pages.includes(id) ? i + 1 : '·'}</button>{/each}
        <button type="button" class="on" onclick={() => (reading = null)}>Close</button>
      </div>
    </div>
  {/if}
  {#if game.ended && doorOpen(game)}<div class="glow" aria-hidden="true"></div>{/if}
</main>

<style>
  main { position: fixed; inset: 0; overflow: hidden; background: #1c678e; color: #fff; font-family: var(--font-body); }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .fail { position: absolute; inset: 40% 1rem auto; text-align: center; }
  .top { position: absolute; top: 0.8rem; left: 0.9rem; right: 0.9rem; display: flex; justify-content: space-between; align-items: center; pointer-events: none; }
  .top a { pointer-events: auto; color: #fff; text-decoration: none; background: rgba(8, 40, 52, 0.78); padding: 0.55rem 0.8rem; border-radius: 8px; font-size: 0.85rem; }
  .lamps { display: flex; gap: 0.5rem; background: rgba(8, 40, 52, 0.78); padding: 0.6rem 0.7rem; border-radius: 8px; }
  .lamps i { width: 12px; height: 12px; rotate: 45deg; background: #46606a; }
  .lamps i.lit { background: #ffd35a; box-shadow: 0 0 12px #ffd35a; }
  .bottom { position: absolute; left: 50%; bottom: 0.9rem; translate: -50% 0; width: min(94vw, 34rem); display: grid; justify-items: center; gap: 0.5rem; pointer-events: none; text-align: center; }
  .bottom p { margin: 0; background: rgba(8, 40, 52, 0.78); padding: 0.45rem 0.8rem; border-radius: 8px; font-size: 0.95rem; }
  .bottom p.keys { font-size: 0.75rem; color: #d5e8ec; }
  .row { display: flex; gap: 0.5rem; justify-content: center; }
  button { pointer-events: auto; min-height: 44px; min-width: 52px; padding: 0 1rem; border: 0; border-radius: 8px; background: rgba(8, 40, 52, 0.88); color: #fff; font: inherit; font-weight: 600; cursor: pointer; touch-action: none; }
  button.on { background: #ffd35a; color: #2b2010; }
  button:disabled { color: #93abb2; cursor: default; }
  button:focus-visible, .top a:focus-visible { outline: 3px solid #ffd35a; outline-offset: 2px; }
  .book { position: absolute; inset: 0; background: rgba(6, 26, 34, 0.72); display: grid; place-content: center; gap: 0.8rem; }
  .sheet { width: min(80vw, 54vh, 26rem); rotate: -1.2deg; }
  .glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle at 50% 45%, rgba(255, 211, 90, 0.28), transparent 60%); }
  @media (pointer: coarse) { .keys { display: none; } }
</style>

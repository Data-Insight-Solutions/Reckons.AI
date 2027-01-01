<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import * as THREE from 'three';
  import { heldKeys } from '$lib/game/fox/keys';
  import { around, heard } from '$lib/game/fox/heard';
  import { pack, unpack } from '$lib/game/fox/saved';
  import { keepHere, readHere } from '$lib/game/progress';
  import GameStart from '$lib/game/maker/GameStart.svelte';
  import { CREDITS } from '$lib/game/fox/recorded';
  import { buildSpeaker, type Speaker } from '$lib/game/fox/speaker';
  import { leadingFinger } from '$lib/game/fox/finger';
  import IslandPage from '$lib/game/fox/IslandPage.svelte';
  import { buildIslandView, type IslandView } from '$lib/game/fox/island-scene';
  import { buildSideView, type SideView } from '$lib/game/fox/side-scene';
  import { NEEDED, canCall } from '$lib/game/fox/finale';
  import { PAGES, lampsLit, roundsMade, type PageId } from '$lib/game/fox/island';
  import { SCENES, allClues, objectives } from '$lib/game/fox/world';
  import { call, dig, placeAt, sniff, startGame, stepBird, stepSide, switchView, travel, type FoxGame } from '$lib/game/fox/game';

  let game = $state.raw<FoxGame>(startGame());
  let canvas: HTMLCanvasElement;
  let stage: HTMLElement;
  let island: IslandView | null = null;
  let side: SideView | null = null;
  /** Why the browser would not draw, in its own words. */
  let failed = $state('');
  let speaker: Speaker | null = null;
  let sound = $state(true), played = $state('');
  const wake = () => speaker?.wake();
  let ready = $state(false);
  /** What is open over the game: a page, or the list of what is known. */
  let open = $state<PageId | 'known' | null>(null);
  let veil = $state(false);

  const ids = Object.keys(PAGES) as PageId[];
  const TOTAL = allClues().length;
  const bird = $derived(game.view === 'bird');
  const lamps = $derived(lampsLit(game.island));
  const pages = $derived(game.island.pages);
  const place = $derived(bird ? placeAt(game.island.at) : null);
  const aims = $derived(objectives(game.side));
  const playing = $derived(game.side.phase === 'play' && !game.side.ended);

  const held = heldKeys();
  const WAYS: Record<string, [number, number]> = {
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  };
  const finger = leadingFinger();

  function change(next: (g: FoxGame) => FoxGame) {
    const was = game, now = next(game);
    speaker?.hear(heard(was, now));
    if (now.view !== was.view || (now.view === 'side' && now.side.clearing !== was.side.clearing)) { letGo(); veil = true; setTimeout(() => (veil = false), 220); }
    if (now.view === 'bird' && now !== was && (was.view === 'side' || Math.hypot(now.island.at.x - was.island.at.x, now.island.at.z - was.island.at.z) > 3)) island?.arrive();
    if (now.island.pages.length > was.island.pages.length) { open = now.island.pages[now.island.pages.length - 1]; letGo(); }
    game = now;
  }
  const again = () => { change(() => startGame()); open = null; asking = false; keepHere('fox', null); };
  /** Somebody came back: the game waits until they say to go on, or to start again. */
  let asking = $state(false), keeping = false, keptAt = 0;
  function keepGame() { if (!keeping || asking) return; const p = pack(game); if (p) keepHere('fox', p); else if (game.side.ended) keepHere('fox', null); }
  const ACTS: Record<string, () => void> = { f: () => { if (!bird) speaker?.hear([{ sound: 'sniff' }]); change(sniff); }, g: () => change(dig), c: () => change(call), b: () => change(switchView), e: () => change(switchView), enter: () => change(switchView) };

  function press(e: KeyboardEvent) {
    const key = e.key.toLowerCase(), onButton = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (asking) return;
    if (open) { if (key === 'escape' || key === 'm') open = null; return; }
    // A button in focus keeps these keys for itself.
    if (onButton && (key === ' ' || key === 'enter')) return;
    if (WAYS[key] || key === ' ') { held.down(key); e.preventDefault(); }
    if (e.repeat) return;
    if (key === 'm') { open = pages.length && bird ? pages[pages.length - 1] : 'known'; letGo(); }
    else if (ACTS[key] && playing) ACTS[key]();
  }
  const release = (e: KeyboardEvent) => { held.up(e.key.toLowerCase()); };
  /** Somebody has led the fox with a finger, so the hint about it can go. */
  let led = $state({ bird: false, side: false });
  function letGo() { held.clear(); finger.clear(); }
  const hold = (key: string) => ({
    onpointerdown: (e: PointerEvent) => { e.preventDefault(); held.down(key); }, onpointerup: () => held.up(key), onpointerleave: () => held.up(key), onpointercancel: () => held.up(key),
    oncontextmenu: (e: Event) => e.preventDefault(),
    onkeydown: (e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') held.down(key); }, onkeyup: () => held.up(key),
  });
  function touch(e: PointerEvent, how: 'down' | 'move') {
    const r = canvas.getBoundingClientRect();
    if (how === 'down') { canvas.setPointerCapture(e.pointerId); led[game.view] = true; }
    // A jump counts for one picture, like a tap on the button.
    const line = game.view === 'side' && side ? side.foxOnScreen().above * r.height : -Infinity;
    if (finger[how](e.pointerId, e.clientX - r.left, e.clientY - r.top, e.timeStamp, line) && game.view === 'side') { held.down(' '); held.up(' '); }
  }

  function push(): { x: number; z: number } {
    let x = 0, z = 0;
    for (const key of held.all()) if (WAYS[key]) { x += WAYS[key][0]; z += WAYS[key][1]; }
    const to = finger.at();
    if (!x && !z && to && game.view === 'side') {
      const dx = to.x - (side?.foxOnScreen().x ?? 0.5) * canvas.clientWidth;
      if (Math.abs(dx) > 26) x = dx;
    } else if (!x && !z && to && island) {
      const f = island.foxOnScreen(), dx = to.x - f.x * canvas.clientWidth, dy = to.y - f.y * canvas.clientHeight;
      // The ground is seen from an angle, so up the screen is further than it looks.
      if (Math.hypot(dx, dy) > 22) { x = dx; z = dy * 1.6; }
    }
    const far = Math.hypot(x, z);
    return far ? { x: x / far, z: z / far } : { x: 0, z: 0 };
  }

  onMount(() => {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, asked = new URLSearchParams(location.search).get('view');
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    } catch (e) { failed = e instanceof Error ? e.message : String(e); return; }
    keeping = !asked; const kept = asked ? null : unpack(readHere('fox')); if (kept) { game = kept; asking = true; }
    // ?view=bird starts on the island, past the opening; ?view=island shows all of it, for a picture.
    if (asked === 'bird' || asked === 'island') {
      const g = startGame();
      game = { ...g, view: 'bird', side: { ...g.side, phase: 'play', clearing: 'den', x: SCENES.den.entryX }, message: g.island.message };
    }
    // ?view=den starts in the den, in the side view.
    if (asked === 'den') { const g = startGame(); game = { ...g, side: { ...g.side, phase: 'play', clearing: 'den', x: SCENES.den.entryX }, message: `${SCENES.den.name}.` }; }
    // ?view=cave starts at the door of the mountain, to look at the end without the walk there.
    if (asked === 'cave') { const g = startGame(); game = { ...g, side: { ...g.side, phase: 'play', clearing: 'cave', x: 18 }, island: { ...g.island, stonesDone: true, roundDone: true, callDone: true }, message: `${SCENES.cave.name}.` }; }
    const size = () => { renderer.setSize(stage.clientWidth, stage.clientHeight, false); island?.resize(stage.clientWidth, stage.clientHeight); side?.resize(stage.clientWidth, stage.clientHeight); };
    const watch = new ResizeObserver(size); watch.observe(stage);
    speaker = buildSpeaker(); sound = speaker.on;
    let last = performance.now(), raf = 0, sharp = Math.min(2, window.devicePixelRatio), frames = 0, spent = 0;
    /** A device that draws under 20 pictures a second gets a softer picture, so that it keeps up. */
    const keepUp = (ms: number) => {
      if (asked === 'island' || ms > 1000) return; // a picture to keep, or a page that was in the background
      spent += ms; if (++frames < 20) return;
      if (spent / frames > 50 && sharp > 0.6) { sharp = Math.max(0.6, sharp * 0.7); renderer.setPixelRatio(sharp); size(); }
      frames = spent = 0;
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      keepUp(now - last);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!open && !asking && dt > 0) {
        // Small even steps, so a slow computer plays the same game.
        const n = Math.ceil(dt / 0.012), way = push(), move = Math.sign(way.x) as -1 | 0 | 1, up = [' ', 'arrowup', 'w'].some((k) => held.has(k)), sit = held.has(' ');
        change((g) => { for (let i = 0; i < n; i++) g = g.view === 'bird' ? stepBird(g, dt / n, { ...way, sit }) : stepSide(g, dt / n, { move, jump: up }); return g; });
      }
      // Each view is made when it is first looked at.
      if (game.view === 'bird') { if (!island) { island = buildIslandView(renderer, calm); if (asked === 'island') island.zoom(2.05); size(); } island.render(game.island, dt); }
      else { if (!side) { side = buildSideView(renderer, calm); size(); } side.render(game.side, !game.side.finale && push().x !== 0, dt, roundsMade(game.island)); }
      held.used();
      if (now - keptAt > 3000) { keptAt = now; keepGame(); }
      speaker?.around(around(game)); played = speaker?.last ?? '';
      ready = true;
    };
    raf = requestAnimationFrame(loop);
    addEventListener('pagehide', keepGame);
    return () => { keepGame(); removeEventListener('pagehide', keepGame); cancelAnimationFrame(raf); watch.disconnect(); speaker?.stop(); speaker = null; island?.dispose(); side?.dispose(); island = side = null; renderer.dispose(); };
  });
</script>

<svelte:window onkeydown={(e) => { wake(); press(e); }} onkeyup={release} onblur={letGo} onpointerdown={wake} onpointerup={wake} ontouchend={wake} />
<svelte:head><title>Fox adventure · Reckons.AI</title></svelte:head>

<main bind:this={stage} data-ready={ready} data-view={game.view} data-place={game.side.clearing} data-x={(bird ? game.island.at.x : game.side.x).toFixed(1)} data-z={game.island.at.z.toFixed(1)} data-y={(bird ? 0 : game.side.y).toFixed(1)}
  data-bridge={game.island.bridge} data-heard={played} data-lamps={lamps.filter(Boolean).length}>
  <h1 class="sr">Fox adventure</h1>
  <canvas bind:this={canvas} aria-label={bird ? 'A small island seen from above, with a fox on it' : `A fox seen from the side, in ${SCENES[game.side.clearing].name}`}
    onpointerdown={(e) => touch(e, 'down')} onpointermove={(e) => touch(e, 'move')}
    onpointerup={(e) => finger.up(e.pointerId)} onpointercancel={(e) => finger.up(e.pointerId)}></canvas>
  {#if asking && !failed}<GameStart title="Fox adventure" say="You were {game.view === 'bird' ? 'on the island' : `in ${SCENES[game.side.clearing].name}`}, with {pages.length} of {ids.length} pages" go="Go on" {ready} oncontinue={() => { wake(); asking = false; }} onagain={() => { wake(); again(); }} />{/if}
  <div class="veil" class:on={veil} aria-hidden="true"></div>

  {#if failed}<div class="fail" role="alert"><p><b>This window cannot draw the game.</b> It needs 3D graphics (WebGL), which preview panes inside other programs often switch off.</p><p>Open this page in Chrome, Edge, Firefox or Safari: <b>{location.href}</b></p><p class="why">{failed}</p></div>{/if}

  <div class="top">
    <span class="chip">{bird ? (place ? SCENES[place].name : 'the island') : SCENES[game.side.clearing].name}</span>
    <span class="right"><button type="button" class="sound" aria-pressed={sound} aria-label="Sound" title={sound ? 'Sound is on' : 'Sound is off'} onclick={() => (sound = speaker?.toggle() ?? sound)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />{#if sound}<path d="M16 8.5a5 5 0 0 1 0 7M18.6 6a8.5 8.5 0 0 1 0 12" />{:else}<path d="M16.5 9.5l5 5M21.5 9.5l-5 5" />{/if}</svg></button>
    <span class="chip lamps" role="img" aria-label="{lamps.filter(Boolean).length} of 3 lamps lit">{#each lamps as lit}<i class:lit></i>{/each}</span></span>
  </div>

  <div class="bottom">
    <p role="status">{game.message}</p>
    {#if game.side.ended}<p>You found {game.side.found.length} of {TOTAL} traces and {pages.length} of {ids.length} pages.</p>{/if}
    {#if playing && !game.side.finale && !led[game.view]}<p class="touch">{bird ? 'Hold a finger on the ground to lead the fox there' : 'Hold a finger where the fox should go. Touch higher to jump'}</p>{/if}
    <div class="row">
      {#if game.side.ended}
        <button type="button" onclick={again}>Begin again</button>
      {:else if game.side.finale}
        {#if game.side.finale.calls < NEEDED}<button type="button" class="on voice" disabled={!canCall(game.side.finale)} onclick={ACTS.c}>Call</button>{/if}
      {:else if playing && bird}
        <button type="button" {...hold(' ')}>Sit</button>
        <button type="button" onclick={ACTS.f}>Sniff</button>
        <button type="button" onclick={ACTS.g}>Dig</button>
        <button type="button" onclick={ACTS.c}>Call</button>
        <button type="button" class:on={place !== null} disabled={place === null} onclick={ACTS.b}>Go in</button>
        <button type="button" onclick={() => { open = pages.length ? pages[pages.length - 1] : 'known'; letGo(); }}>Pages {pages.length}/{ids.length}</button>
      {:else if playing}
        <button type="button" class="pad" aria-label="Left" {...hold('arrowleft')}>◀</button>
        <button type="button" class="pad" aria-label="Right" {...hold('arrowright')}>▶</button>
        <button type="button" {...hold(' ')}>Jump</button>
        <button type="button" onclick={ACTS.f}>Sniff</button>
        <button type="button" onclick={ACTS.b}>Bird view</button>
        <button type="button" onclick={() => { open = 'known'; letGo(); }}>Clues {game.side.found.length}/{TOTAL}</button>
      {/if}
    </div>
    {#if playing}<p class="keys">{game.side.finale ? 'C calls' : bird ? 'Arrows walk · Spacebar sits · F sniffs · G digs · C calls · E goes in · M pages' : 'Arrows walk · Spacebar jumps · F sniffs · B bird view · M clues'}</p>{/if}
  </div>

  {#if open}
    <div class="book" role="dialog" aria-modal="true" aria-label="Pages and clues">
      {#if open === 'known'}
        <div class="known">
          {#each aims as o (o.id)}<p><b>{o.done ? '✓' : '◆'} {o.label}</b><br />{o.hint}</p>{/each}
          {#if bird}
            <p><b>Go back to</b></p>
            <div class="row wrap">{#each game.visited as id (id)}<button type="button" onclick={() => { open = null; change((g) => travel(g, id)); }}>{SCENES[id].name.replace(/^the /, '')}</button>{/each}</div>
          {/if}
          <p class="credits"><a href={CREDITS} target="_blank" rel="noopener">Who recorded the sounds</a></p>
        </div>
      {:else}<div class="sheet"><IslandPage id={open} /></div>{/if}
      <div class="row">
        {#each ids as id, i}<button type="button" class:on={id === open} disabled={!pages.includes(id)} aria-label="Page {i + 1}{pages.includes(id) ? '' : ', not found'}" onclick={() => (open = id)}>{pages.includes(id) ? i + 1 : '·'}</button>{/each}
        <button type="button" class:on={open === 'known'} onclick={() => (open = 'known')}>Clues</button>
        <button type="button" class="close" onclick={() => (open = null)}>Close</button>
      </div>
    </div>
  {/if}
</main>

<style>
  main { position: fixed; inset: 0; overflow: hidden; background: #1c678e; color: #fff; font-family: var(--font-body); }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .fail { position: absolute; inset: 30% 1rem auto; margin: auto; max-width: 34rem; text-align: center; line-height: 1.5; }
  .fail .why { font-size: 0.8rem; color: #b9d3da; }
  .credits a { color: inherit; font-size: 0.85rem; display: inline-block; padding: 0.6rem 0; }
  .veil { position: absolute; inset: 0; background: #0b2a36; opacity: 0; pointer-events: none; transition: opacity 0.45s ease-out; }
  .veil.on { opacity: 1; transition: none; }
  .top { position: absolute; top: 0.8rem; left: 0.9rem; right: 0.9rem; display: flex; justify-content: space-between; align-items: center; pointer-events: none; }
  .chip { background: rgba(8, 40, 52, 0.78); padding: 0.5rem 0.8rem; border-radius: 8px; font-size: 0.85rem; }
  .right { display: flex; gap: 0.5rem; align-items: center; }
  .sound { padding: 0; display: grid; place-items: center; }
  .sound path + path { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .lamps { display: flex; gap: 0.5rem; padding: 0.7rem 0.75rem; }
  .lamps i { width: 12px; height: 12px; rotate: 45deg; background: #46606a; }
  .lamps i.lit { background: #ffd35a; box-shadow: 0 0 12px #ffd35a; }
  .bottom { position: absolute; left: 50%; bottom: 0.9rem; translate: -50% 0; width: min(96vw, 44rem); display: grid; justify-items: center; gap: 0.5rem; pointer-events: none; text-align: center; }
  .bottom p { margin: 0; background: rgba(8, 40, 52, 0.8); padding: 0.45rem 0.8rem; border-radius: 8px; font-size: 0.95rem; }
  .bottom p.keys { font-size: 0.75rem; color: #d5e8ec; }
  .row { display: flex; gap: 0.45rem; justify-content: center; flex-wrap: wrap; }
  button { pointer-events: auto; min-height: 44px; min-width: 48px; padding: 0 0.85rem; border: 0; border-radius: 8px; background: rgba(8, 40, 52, 0.9); color: #fff; font: inherit; font-weight: 600; cursor: pointer; touch-action: none; user-select: none; }
  button.voice { min-width: 9rem; min-height: 56px; font-size: 1.15rem; }
  button:active { background: #14566c; }
  button.on { background: #ffd35a; color: #2b2010; }
  button.close { background: #fff; color: #0b2a36; }
  button:disabled { background: rgba(8, 40, 52, 0.9); color: #93abb2; cursor: default; }
  button:focus-visible { outline: 3px solid #ffd35a; outline-offset: 2px; }
  .book { position: absolute; inset: 0; background: rgba(6, 26, 34, 0.74); display: grid; place-content: center; gap: 0.8rem; padding: 1rem; }
  .sheet { width: min(80vw, 54vh, 26rem); rotate: -1.2deg; justify-self: center; }
  .known { max-width: 26rem; background: #0e3442; border-radius: 10px; padding: 1rem 1.2rem; }
  .known p { margin: 0 0 0.8rem; line-height: 1.5; }
  .wrap { justify-content: flex-start; }
  .wrap button { background: #1b5165; text-transform: capitalize; }
  .bottom p.touch { display: none; background: #ffd35a; color: #2b2010; font-weight: 600; }
  @media (pointer: coarse) { .keys { display: none; } .bottom p.touch { display: block; } }
  /* A short screen, such as a phone on its side: the words go to the top, so they never cover the fox. */
  @media (max-height: 560px) {
    .bottom { top: 0.8rem; bottom: 0.5rem; grid-template-rows: 1fr; }
    .bottom p[role='status'] { align-self: start; max-width: calc(100% - 17rem); font-size: 0.88rem; }
    .keys { display: none; }
  }
</style>

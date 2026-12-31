<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import { heldKeys } from '$lib/game/fox/keys';
  import { LOOKS } from '$lib/game/maker/looks';
  import { LEVELS, levelOf, missing, onward, press, startClaw, step, towards, wouldCatch, type Candy, type ClawState, type Want } from '$lib/game/claw/machine';
  import { buildArcade, type Arcade, type ArcadeLook } from '$lib/game/claw/arcade';
  import { buildClips, type Clips } from '$lib/game/clips';
  import MadeGame from '$lib/game/maker/MadeGame.svelte';
  import GameStart from '$lib/game/maker/GameStart.svelte';
  import { NONE, fit, keepHere, readHere, soFar, won as wonLevel, type Progress } from '$lib/game/progress';
  import type { GamePlan } from '$lib/game/maker/plan';

  const CREDITS = '/assets/licenses/claw.txt';
  let canvas: HTMLCanvasElement, main: HTMLElement;
  let game = $state.raw<ClawState>(startClaw()), ready = $state(false), failed = $state(''), sound = $state(true), finger = $state(false), played = $state(''), icon = $state.raw<Record<Candy, string> | null>(null);
  /** A game somebody made with the same machine (F294.9), told before it starts. */
  let made = $state.raw<{ plan: GamePlan; id: string } | null>(null), missingGame = $state(false), told = $state(true);
  /** A developer's jump to one level, which is not kept. */
  let trying = false;
  /** Where the mouse or finger is over the bed; none while the keys are used. */
  let goal: Want | null = null, touching = -1, view: Arcade | null = null, clips: Clips | null = null;


  /** How far the player is; a level that is won is kept at once. */
  let kept = $state.raw<Progress>(NONE), unsaved = $state(false), stored = $state(-1);
  async function keepUp(now: Progress) {
    kept = now; if (missingGame || trying) return;
    try { if (made) await (await import('$lib/game/maker/games')).keepProgress(made.id, now); else if (!keepHere('claw', now)) throw new Error(); unsaved = false; stored = now.level; } catch { unsaved = true; }
  }
  function again() { clips?.wake(); game = startClaw(0, 0, game.kit); void keepUp({ ...kept, level: 0 }); told = true; }
  const level = $derived(levelOf(game)), left = $derived(missing(game)), green = $derived(game.phase === 'aim' && game.level < 2 ? wouldCatch(game) : null);
  /** What the level asks for, in order, each with whether it is in. */
  const wanted = $derived.by(() => { const still = [...left]; return level.needs.map((c) => { const i = still.lastIndexOf(c); if (i < 0) return { c, done: true }; still.splice(i, 1); return { c, done: false }; }); });
  const hint = $derived(game.phase === 'aim' && game.n === 0 ? (finger ? 'Drag to move the claw, then press Drop' : 'Point to move the claw, click to drop it') : game.message);
  const HEARD: Record<string, string> = { down: 'motor', caught: 'grab', miss: 'grab', slip: 'pop', 'let-go': 'pop', chute: 'chute', spare: 'ding', coin: 'ding', won: 'won' };

  function change(now: ClawState) {
    const was = game; game = now; if (now.phase === 'won' && was.phase !== 'won') void keepUp(wonLevel(kept, now.level, now.kit.levels.length)); if (now.n === was.n) return;
    const name = HEARD[now.event]; if (name) clips?.play(name, now.event === 'miss' ? 0.5 : 1); played = clips?.last ?? '';
  }
  const act = () => { clips?.wake(); change(game.phase === 'won' || game.phase === 'out' || game.phase === 'final' ? onward(game) : press(game)); };

  function at(e: PointerEvent): Want { const r = canvas.getBoundingClientRect(), up = e.pointerType === 'mouse' ? 0 : 44; return view!.point(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - up - r.top) / r.height) * 2); }
  function down(e: PointerEvent) { if (!view || !told || e.button) return; clips?.wake(); finger = e.pointerType !== 'mouse'; goal = at(e); if (finger) { touching = e.pointerId; try { canvas.setPointerCapture(e.pointerId); } catch { /* the finger is gone */ } } else if (game.phase === 'aim' || game.phase === 'carry') act(); }
  function move(e: PointerEvent) { if (view && (e.pointerType === 'mouse' || e.pointerId === touching)) { if (e.pointerType === 'mouse') finger = false; goal = at(e); } }
  const held = heldKeys();
  function keydown(e: KeyboardEvent) {
    const k = e.key.toLowerCase(), onButton = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; clips?.wake();
    if (k.startsWith('arrow') || 'wasd'.includes(k)) { if (e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); goal = null; finger = false; held.down(k); } else if ((k === ' ' || k === 'enter') && !onButton && told) { e.preventDefault(); if (!e.repeat) act(); }
  }

  onMount(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches; finger = window.matchMedia('(pointer: coarse)').matches;
    let gone = false, end = () => {};
    void (async () => {
      let look = null;
      if (new URLSearchParams(location.search).has('kb')) {
        const [{ gameToPlay }, { clawKit }] = await Promise.all([import('$lib/game/maker/games'), import('$lib/game/maker/kit')]), found = await gameToPlay('claw');
        if (found.plan) { const k = clawKit(found.plan); look = k.look; kept = fit(found.progress, k.kit.levels.length); game = startClaw(kept.level, kept.level, k.kit); made = { plan: found.plan, id: found.id! }; told = false; } missingGame = found.missing;
      }
      if (!gone) end = start(look);
    })().catch((e) => { failed = e instanceof Error ? e.message : String(e); });
    return () => { gone = true; end(); };

    function start(look: ArcadeLook | null) {
    try { view = buildArcade(canvas, calm, look); } catch (e) { failed = e instanceof Error ? e.message : String(e); return () => {}; }
    clips = buildClips('claw', ['motor', 'grab', 'pop', 'chute', 'ding', 'won'], { name: 'tune', seconds: 33.391 }); sound = clips.on;
    const from = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('level')) : 0; trying = from > 0;
    if (!made && !missingGame && !trying) { kept = fit(readHere('claw') as Progress | null, LEVELS.length); if (kept.level) { game = startClaw(kept.level, kept.level); told = false; } }
    if (made) { /* its own levels */ } else if (from > 1 && from <= LEVELS.length) game = startClaw(from - 1, from - 1); else if (from > LEVELS.length) game = onward({ ...startClaw(LEVELS.length - 1, LEVELS.length), phase: 'won' });
    const watch = new ResizeObserver(() => view?.resize(main.clientWidth, main.clientHeight));
    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
      const go = (a: string[], b: string[]) => (b.some((k) => held.has(k)) ? 1 : 0) - (a.some((k) => held.has(k)) ? 1 : 0), x = go(['arrowleft', 'a'], ['arrowright', 'd']), z = go(['arrowup', 'w'], ['arrowdown', 's']); held.used();
      if (dt && told) change(step(game, x || z ? { x, z } : goal ? towards(game, goal) : { x: 0, z: 0 }, dt)); view!.render(game, dt, goal); main.dataset.sweets = `${view!.sweets()}/${game.on.filter(Boolean).length + (game.loose ? 1 : 0)}`;
    };
    view.ready.then(() => { if (gone) return; icon = view!.icons(); watch.observe(main); view!.resize(main.clientWidth, main.clientHeight); ready = true; last = performance.now(); raf = requestAnimationFrame(loop); }, () => { failed = 'The pictures did not load.'; });
    return () => { gone = true; cancelAnimationFrame(raf); watch.disconnect(); clips?.stop(); view?.dispose(); view = null; };
    }
  });
</script>

<svelte:window onkeydown={keydown} onkeyup={(e) => held.up(e.key.toLowerCase())} onblur={() => held.clear()} ontouchend={() => clips?.wake()} />
<svelte:head><title>{made?.plan.name ?? 'Candy claw'} · Reckons.AI</title></svelte:head>

<main bind:this={main} data-ready={ready} data-stored={stored} data-phase={game.phase} data-level={game.level + 1} data-tries={game.tries} data-coins={game.coins} data-event={game.event} data-n={game.n} data-held={game.held === null ? '' : game.on[game.held]} data-under={green === null ? '' : game.on[green]} data-x={game.x.toFixed(2)} data-z={game.z.toFixed(2)} data-heard={played}>
  <h1 class="sr">{made?.plan.name ?? 'Candy claw'}</h1>
  <canvas bind:this={canvas} aria-label="A claw machine full of {made ? 'things to catch' : 'candy'}. Little carts drive round a track; the chute is at the front, on the left"
    onpointerdown={down} onpointermove={move} onpointerup={(e) => { if (e.pointerId === touching) touching = -1; }} onpointercancel={() => { touching = -1; goal = null; }} oncontextmenu={(e) => e.preventDefault()}></canvas>
  {#if failed}<p class="wait">The game cannot be drawn here. {failed}</p>{:else if !ready}<p class="wait">Filling the machine…</p>{/if}

  <div class="top">
    <div class="board">
      <b>Level {game.level + 1}</b><span class="name">{level.name}</span>
      <span class="wants">
        {#each wanted as w, i (i)}<span class="want" class:done={w.done} role="img" aria-label="{game.kit.names[w.c].name}{w.done ? ', in' : ', still to bring'}">{#if icon}<img src={icon[w.c]} alt="" width="38" height="38" />{/if}</span>{/each}
        <span class="want" class:later={!game.coinOut} class:done={game.phase === 'won' || game.phase === 'final'} role="img" aria-label="{game.kit.names.coin.name}{game.phase === 'won' ? ', in' : game.coinOut ? ', on its cart' : ', comes out last'}">{#if icon}<img src={icon.coin} alt="" width="38" height="38" />{/if}</span>
      </span>
    </div>
    <div class="right">
      <span class="chip" title="Won so far">{#if icon}<img src={icon.coin} alt="{game.kit.names.coin.name}, won" width="28" height="28" />{/if}<b>{game.coins}</b></span>
      <button type="button" class="sound" aria-pressed={sound} aria-label="Sound" title={sound ? 'Sound is on' : 'Sound is off'} onclick={() => (sound = clips?.toggle() ?? sound)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" style="fill:currentColor;stroke:none" />{#if sound}<path d="M16 8.5a5 5 0 0 1 0 7M18.6 6a8.5 8.5 0 0 1 0 12" />{:else}<path d="M16.5 9.5l5 5M21.5 9.5l-5 5" />{/if}</svg></button>
    </div>
  </div>

  <MadeGame plan={made?.plan ?? null} id={made?.id ?? null} missing={missingGame} ready={ready} {told} onstart={() => { clips?.wake(); told = true; }} onagain={kept.level ? again : undefined} saved={soFar(kept)} go={kept.level ? `Go on at level ${kept.level + 1}` : 'Play'} />
  {#if !made && !told}<GameStart title="Candy claw" say={soFar(kept)} go="Go on at level {kept.level + 1}" {ready} oncontinue={() => { clips?.wake(); told = true; }} onagain={again} />{/if}
  {#if unsaved}<p class="unsaved" role="status">This browser could not keep your level. It lasts until the page is closed.</p>{/if}
  {#if game.phase === 'final'}
    <div class="race" class:own={made} style:background-image={made ? `linear-gradient(transparent 45%, #0b1020e0), url('${made.plan.view || LOOKS[made.plan.look].view}')` : null}>
      {#if made && icon}<img class="prize" src={icon.coin} alt="" width="96" height="96" />{/if}
      <div class="end"><h2>{game.message}</h2><button type="button" class="go" onclick={act}>Play again</button><p class="credits"><a href={CREDITS} target="_blank" rel="noopener">Who made the pictures and sounds</a></p></div>
    </div>
  {:else if game.phase === 'won' || game.phase === 'out'}
    <div class="end card" class:won={game.phase === 'won'}>
      <h2 role="status">{game.message}</h2>
      <p>{game.phase === 'won' ? (game.level + 1 < game.kit.levels.length ? `${game.coins} of ${game.kit.levels.length} won. Next: ${game.kit.levels[game.level + 1].name}.` : 'That was the last one.') : 'The carts are the same as before.'}</p>
      <button type="button" class="go" onclick={act}>{game.phase === 'out' ? 'Try again' : game.level + 1 < game.kit.levels.length ? `Level ${game.level + 2}` : made ? 'The end' : 'To the race'}</button>
      <p class="credits"><a href={CREDITS} target="_blank" rel="noopener">Who made the pictures and sounds</a></p>
    </div>
  {:else}
    <div class="bottom">
      {#if game.held !== null}<div class="grip" role="img" aria-label="Grip"><span>Grip</span><i style:width="{Math.max(0, 1 - game.slip) * 100}%" class:low={game.slip > 0.5}></i></div>{/if}
      <p class="hint" role="status">{hint}</p>
      <div class="row">
        <span class="chip tries"><b>{game.tries}</b> {game.tries === 1 ? 'try' : 'tries'} left</span>
        <button type="button" class="go drop" disabled={game.phase !== 'aim' && game.phase !== 'carry'} onclick={act}>{game.phase === 'carry' || game.phase === 'up' ? 'Let go' : 'Drop'}</button>
      </div>
    </div>
  {/if}
</main>

<style>
  main { position: fixed; inset: 0; overflow: hidden; background: #f7a8c4; color: #fff; font-family: var(--font-body); user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .wait { position: absolute; inset: 42% 1rem auto; text-align: center; font-size: 1.1rem; color: #4a1230; }
  .top { position: absolute; inset: max(0.7rem, env(safe-area-inset-top)) 0.8rem auto; display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; pointer-events: none; }
  .board, .chip, .sound { background: rgba(74, 14, 46, 0.86); border-radius: 14px; min-height: 48px; padding: 0.3rem 0.8rem; display: flex; align-items: center; gap: 0.3rem 0.7rem; }
  .board { flex-wrap: wrap; } .right { display: flex; gap: 0.5rem; } .chip { gap: 0.45rem; white-space: nowrap; }
  .wants { display: flex; gap: 0.3rem; } .want { position: relative; width: 38px; height: 38px; } .want.later { opacity: 0.45; }
  .want.done::after { content: ''; position: absolute; right: -2px; bottom: -1px; width: 17px; height: 17px; border-radius: 50%; background: #1f9d4d url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 13l5 5 9-11' fill='none' stroke='white' stroke-width='4'/%3E%3C/svg%3E") center/13px no-repeat; }
  svg { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  button { font: 800 1.1rem var(--font-body); color: #fff; border: 0; cursor: pointer; pointer-events: auto; touch-action: manipulation; }
  button:focus-visible, a:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  .sound { width: 48px; padding: 0; justify-content: center; }
  .bottom { position: absolute; inset: auto 0 max(0.9rem, env(safe-area-inset-bottom)); display: flex; flex-direction: column; align-items: center; gap: 0.5rem; padding: 0 1rem; pointer-events: none; }
  .hint { margin: 0; text-align: center; font-weight: 700; font-size: 1.1rem; min-height: 1.5em; background: rgba(74, 14, 46, 0.86); padding: 0.3rem 1rem; border-radius: 14px; }
  .row { display: flex; align-items: center; gap: 0.7rem; }
  .go { min-width: 170px; min-height: 58px; border-radius: 29px; font-size: 1.3rem; background: #c4124f; box-shadow: inset 0 2px 0 #ff7ba6, inset 0 -5px 0 #8b0a37, 0 6px 18px #4a0e2e80; }
  .go:active { transform: translateY(2px); } .go:disabled { filter: saturate(0.4) brightness(0.8); cursor: default; }
  .grip { position: relative; width: 190px; height: 22px; border-radius: 11px; background: rgba(74, 14, 46, 0.86); overflow: hidden; } .grip i { position: absolute; inset: 3px auto 3px 3px; max-width: calc(100% - 6px); border-radius: 8px; background: #1f9d4d; } .grip i.low { background: #d8481f; } .grip span { position: absolute; z-index: 1; inset: 0; text-align: center; font-size: 0.8rem; font-weight: 700; line-height: 22px; }
  .end { text-align: center; } .end h2 { margin: 0; font: 800 clamp(1.8rem, 7vw, 3rem) var(--font-display); } .end p { margin: 0.5rem 0 1rem; } .end .credits { margin: 0.6rem 0 0; font-size: 0.85rem; } .credits a { color: inherit; display: inline-block; padding: 0.5rem; }
  .card { position: absolute; left: 50%; bottom: 12vh; translate: -50% 0; width: min(92vw, 420px); background: rgba(74, 14, 46, 0.93); border-radius: 22px; padding: 1.2rem 1.4rem 0.6rem; animation: rise 0.45s ease-out; } .card.won { animation-delay: 0.7s; animation-fill-mode: backwards; }
  @keyframes rise { from { transform: translateY(30px); opacity: 0; } }
  .race { position: absolute; inset: 0; background: linear-gradient(transparent 45%, #2a0716e0), url('/assets/claw/race.webp') 57% 30% / cover; display: flex; align-items: flex-end; justify-content: center; padding: 1rem 1rem 6vh; }
  .race.own { background-size: cover; background-position: center; } .prize { position: absolute; top: 18vh; left: 50%; translate: -50% 0; width: min(46vw, 300px); height: auto; filter: drop-shadow(0 18px 30px #0009); }
  @media (max-width: 559px) { .name { display: none; } }
  @media (max-height: 460px) { .bottom { align-items: flex-end; } .grip { width: 170px; } .card { bottom: 3vh; } }
  @media (prefers-reduced-motion: reduce) { .card { animation: none; } }
  .unsaved { position: absolute; z-index: 4; left: 50%; top: 5rem; translate: -50% 0; width: max-content; max-width: 92vw; margin: 0; padding: 0.5rem 0.9rem; color: #fff; background: rgba(10, 14, 28, 0.9); border-radius: 12px; font-size: 0.9rem; }
</style>

<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import { heldKeys } from '$lib/game/fox/keys';
  import { down, idle, lost, move, up, type Hands, type Touch } from '$lib/game/soccer/hands';
  import { ORANGE, PERFECT, YELLOW, aimAt, charge, continueFinal, meter, next, release, specOf, startShootout, step, type ShootoutState } from '$lib/game/soccer/shootout';
  import { buildStadium, type Stadium, type StadiumLook } from '$lib/game/soccer/stadium';
  import { buildClips, type Clips } from '$lib/game/clips';
  import MadeGame from '$lib/game/maker/MadeGame.svelte';
  import GameStart from '$lib/game/maker/GameStart.svelte';
  import { NONE, fit, keepHere, readHere, soFar, won as wonLevel, type Progress } from '$lib/game/progress';
  import type { GamePlan } from '$lib/game/maker/plan';

  const CREDITS = '/assets/licenses/soccer.txt';
  let canvas: HTMLCanvasElement, main: HTMLElement;
  let game = $state.raw<ShootoutState>(startShootout()), hands = $state.raw<Hands>(idle());
  let ready = $state(false), failed = $state(''), sound = $state(true), finger = $state(false), played = $state('');
  /** A game somebody made with the same shootout (F294.9), told before it starts. */
  let made = $state.raw<{ plan: GamePlan; id: string; end: string } | null>(null), missingGame = $state(false), told = $state(true);
  let view: Stadium | null = null, clips: Clips | null = null;

  const spec = $derived(specOf(game)), power = $derived(game.phase === 'charge' ? meter(game.held, spec) : (game.kicked?.power ?? 0));

  /** How far the player is; a level that is won is kept at once. */
  let kept = $state.raw<Progress>(NONE), unsaved = $state(false), stored = $state(-1);
  async function keepUp(now: Progress) {
    kept = now; if (missingGame) return;
    try { if (made) await (await import('$lib/game/maker/games')).keepProgress(made.id, now); else if (!keepHere('soccer', now)) throw new Error(); unsaved = false; stored = now.level; } catch { unsaved = true; }
  }
  function again() { clips?.wake(); game = startShootout(0, game.levels); hands = idle(); void keepUp({ ...kept, level: 0 }); told = true; }
  const cleared = $derived(game.goals >= spec.target);
  /** The colors along the meter, in percent of its length. */
  const zones = $derived.by(() => {
    const at = [0, PERFECT - spec.green - YELLOW - ORANGE, PERFECT - spec.green - YELLOW, PERFECT - spec.green, PERFECT + spec.green, PERFECT + spec.green + YELLOW, PERFECT + spec.green + YELLOW + ORANGE, 1];
    return ['red', 'orange', 'yellow', 'green', 'yellow', 'orange', 'red'].map((band, i) => ({ band, from: at[i] * 100, wide: (at[i + 1] - at[i]) * 100 }));
  });
  const hint = $derived(game.phase === 'charge' ? 'Let go in the green' : game.phase !== 'aim' ? '' : finger ? (hands.placed ? 'Now hold, and let go in the green' : 'Touch where the ball should go') : 'Point, hold the button, and let go in the green');

  function change(now: ShootoutState) {
    const was = game; game = now;
    if (now.phase === 'final' && was.phase !== 'final' && now.goals >= specOf(now).target) void keepUp(wonLevel(kept, now.level, now.levels.length));
    if (was.phase === 'charge' && now.phase === 'flight') clips?.play('kick', 0.5 + now.kicked!.power * 0.5);
    if (was.phase === 'flight' && now.phase === 'after') { const r = now.lastResult!; clips?.play(r === 'goal' ? 'goal' : r === 'short' ? 'aww' : 'ooh'); if (r === 'post' || r === 'saved') clips?.play('thud'); }
    if (now.phase === 'aim' && was.phase !== 'aim' && was.phase !== 'charge') hands = idle();
    played = clips?.last ?? '';
  }
  const onward = () => change(game.phase === 'final' ? continueFinal(game) : next(game));

  function touch(e: PointerEvent, what: 'down' | 'move' | 'up' | 'lost') {
    if (!view || !told) return;
    const kind = e.pointerType === 'mouse' ? 'mouse' : 'finger', r = canvas.getBoundingClientRect();
    if (what === 'down') { if (e.button) return; clips?.wake(); finger = kind === 'finger'; try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is gone */ } if (game.phase === 'after' && game.after > 0.7) return onward(); }
    const t: Touch = { kind, id: e.pointerId, at: view.point(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2) };
    const b = what === 'lost' ? lost({ s: game, h: hands }) : { down, move, up }[what]({ s: game, h: hands }, t); hands = b.h; if (b.s !== game) change(b.s);
  }
  const held = heldKeys();
  function press(e: KeyboardEvent) {
    const k = e.key.toLowerCase(), onButton = e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement; clips?.wake();
    if (!told) return; if (k.startsWith('arrow')) { e.preventDefault(); finger = false; held.down(k); return; }
    if ((k === ' ' || k === 'enter') && !onButton) { e.preventDefault(); if (e.repeat) return; if (game.phase === 'aim') change(charge(game)); else if (game.phase === 'after' || game.phase === 'final') onward(); }
  }
  function lift(e: KeyboardEvent) { const k = e.key.toLowerCase(); held.up(k); if ((k === ' ' || k === 'enter') && game.phase === 'charge' && hands.doing === null) change(release(game)); }

  onMount(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches; finger = window.matchMedia('(pointer: coarse)').matches;
    let gone = false, end = () => {};
    void (async () => {
      let look = null;
      if (new URLSearchParams(location.search).has('kb')) {
        const [{ gameToPlay }, { soccerKit }] = await Promise.all([import('$lib/game/maker/games'), import('$lib/game/maker/kit')]), found = await gameToPlay('soccer');
        if (found.plan) { const k = soccerKit(found.plan); look = k.look; kept = fit(found.progress, k.levels.length); game = startShootout(kept.level, k.levels); made = { plan: found.plan, id: found.id!, end: k.end }; told = false; } missingGame = found.missing;
      }
      if (!made && !missingGame) { kept = fit(readHere('soccer') as Progress | null, game.levels.length); if (kept.level) { game = startShootout(kept.level); told = false; } }
      if (!gone) end = start(look);
    })().catch((e) => { failed = e instanceof Error ? e.message : String(e); });
    return () => { gone = true; end(); };

    function start(look: StadiumLook | null) {
    try { view = buildStadium(canvas, calm, look); } catch (e) { failed = e instanceof Error ? e.message : String(e); return () => {}; }
    clips = buildClips('soccer', ['kick', 'goal', 'ooh', 'aww', 'thud'], { name: 'crowd', seconds: 9.5 }); sound = clips.on;
    const watch = new ResizeObserver(() => view?.resize(main.clientWidth, main.clientHeight)); watch.observe(main);
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const go = (a: string, b: string) => (held.has(b) ? 1 : 0) - (held.has(a) ? 1 : 0), x = go('arrowleft', 'arrowright'), y = go('arrowdown', 'arrowup'); held.used();
      let g = game; if ((x || y) && g.phase === 'aim') g = aimAt(g, g.target.x + x * dt * 3.2, g.target.y + y * dt * 2);
      g = step(g, dt); if (g !== game) change(g);
      view!.render(game, dt, !finger || hands.placed || hands.doing === 'aim');
    };
    view.ready.then(() => { if (gone) return; ready = true; last = performance.now(); raf = requestAnimationFrame(loop); }, () => { failed = 'The pictures of the stadium did not load.'; });
    return () => { gone = true; cancelAnimationFrame(raf); watch.disconnect(); clips?.stop(); view?.dispose(); view = null; };
    }
  });
</script>

<svelte:window onkeydown={press} onkeyup={lift} onblur={() => { held.clear(); const b = lost({ s: game, h: hands }); hands = b.h; if (b.s !== game) change(b.s); }} ontouchend={() => clips?.wake()} />
<svelte:head><title>{made?.plan.name ?? 'Soccer shootout'} · Reckons.AI</title></svelte:head>

<main bind:this={main} data-ready={ready} data-stored={stored} data-phase={game.phase} data-level={game.level + 1} data-goals={game.goals} data-shot={game.shot} data-result={game.lastResult ?? ''} data-band={game.kicked?.band ?? ''} data-x={game.target.x.toFixed(2)} data-y={game.target.y.toFixed(2)} data-power={power.toFixed(2)} data-heard={played}>
  <h1 class="sr">{made?.plan.name ?? 'Soccer shootout'}</h1>
  <canvas bind:this={canvas} aria-label="A {made ? 'goal' : 'stadium at night'}, seen from behind the ball, with a keeper in the goal"
    onpointerdown={(e) => touch(e, 'down')} onpointermove={(e) => touch(e, 'move')} onpointerup={(e) => touch(e, 'up')} onpointercancel={(e) => touch(e, 'lost')} oncontextmenu={(e) => e.preventDefault()}></canvas>
  <div class="shade"></div>
  {#if failed}<p class="wait">The game cannot be drawn here. {failed}</p>{:else if !ready}<p class="wait">Filling the stadium…</p>{/if}

  <MadeGame plan={made?.plan ?? null} id={made?.id ?? null} missing={missingGame} {ready} {told} onstart={() => { clips?.wake(); told = true; }} onagain={kept.level ? again : undefined} saved={soFar(kept)} go={kept.level ? `Go on at level ${kept.level + 1}` : 'Play'} />
  {#if !made && !told}<GameStart title="Soccer shootout" say={soFar(kept)} go="Go on at level {kept.level + 1}" {ready} oncontinue={() => { clips?.wake(); told = true; }} onagain={again} />{/if}
  {#if unsaved}<p class="unsaved" role="status">This browser could not keep your level. It lasts until the page is closed.</p>{/if}

  <div class="top">
    <div class="left"><div class="board">
      <b>Level {game.level + 1}</b><span>{spec.name}</span>
      <span class="need" role="img" aria-label="{game.goals} of {spec.target} goals needed">{#each Array(Math.max(spec.target, game.goals)) as _, i (i)}<i class:on={i < game.goals}></i>{/each}</span>
    </div>
    <div class="shots" role="img" aria-label="Shot {Math.min(game.shot + 1, spec.shots)} of {spec.shots}">{#each Array(spec.shots) as _, i (i)}<i class={game.results[i] === 'goal' ? 'in' : game.results[i] ? 'out' : i === game.shot ? 'now' : ''}></i>{/each}</div>
    {#if game.phase === 'aim' && game.shot === 0}<p class="brief">{game.message}</p>{/if}</div>
    <div class="right">
      {#if spec.wind}<span class="chip" role="img" aria-label="Wind to the {spec.wind > 0 ? 'right' : 'left'}">Wind <svg viewBox="0 0 24 24" width={14 + Math.abs(spec.wind) * 6} height="16" preserveAspectRatio="none" style:transform={spec.wind < 0 ? 'scaleX(-1)' : ''}><path d="M2 12h17M13 5l7 7-7 7" /></svg></span>{/if}
      <button type="button" class="sound" aria-pressed={sound} aria-label="Sound" title={sound ? 'Sound is on' : 'Sound is off'} onclick={() => (sound = clips?.toggle() ?? sound)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" style="fill:currentColor;stroke:none" />{#if sound}<path d="M16 8.5a5 5 0 0 1 0 7M18.6 6a8.5 8.5 0 0 1 0 12" />{:else}<path d="M16.5 9.5l5 5M21.5 9.5l-5 5" />{/if}</svg></button>
    </div>
  </div>

  {#if game.phase === 'after' && game.lastResult}<p class="call" class:goal={game.lastResult === 'goal'}>{game.message}</p>{/if}

  <div class="bottom">
    {#if game.phase === 'final'}
      <div class="end">
        <p role="status">{made && game.champion ? made.end : game.message}</p>
        <div class="row"><button type="button" class="go" onclick={onward}>{game.champion ? 'Play again' : !cleared ? 'Try again' : game.level + 1 < game.levels.length ? `Level ${game.level + 2}` : 'Lift the cup'}</button></div>
        <p class="credits"><a href={CREDITS} target="_blank" rel="noopener">Who made the pictures and sounds</a></p>
      </div>
    {:else}
      <p class="hint" role="status">{hint || (game.phase === 'flight' ? game.message : '')}</p>
      <div class="meter" class:live={game.phase === 'charge'} class:done={game.kicked} role="img" aria-label="Power">
        {#each zones as z, i (i)}<i class={z.band} style:left="{z.from}%" style:width="{z.wide}%"></i>{/each}
        <b style:left="{power * 100}%"></b><span class="low">Short</span><span class="high">Too high</span>
      </div>
    {/if}
  </div>
</main>

<style>
  main { position: fixed; inset: 0; overflow: hidden; background: #05070b; color: #fff; font-family: var(--font-body); user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
  .shade { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0, 0, 0, 0.5)), linear-gradient(transparent 72%, rgba(0, 0, 0, 0.45)); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .wait { position: absolute; inset: 42% 1rem auto; text-align: center; font-size: 1.1rem; }
  .top { position: absolute; inset: max(0.7rem, env(safe-area-inset-top)) 0.8rem auto; display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem; pointer-events: none; }
  .board, .chip { background: rgba(6, 12, 18, 0.78); border-radius: 8px; min-height: 44px; padding: 0.4rem 0.8rem; display: flex; align-items: center; gap: 0.6rem; font-size: 0.95rem; }
  .right { display: flex; gap: 0.5rem; }
  .need { display: flex; gap: 0.3rem; }
  .need i { width: 15px; height: 15px; border-radius: 50%; border: 2px solid #ffffffa0; }
  .need i.on { background: #ffd84a; border-color: #ffd84a; }
  svg { fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  button { font: 700 1rem var(--font-body); color: #fff; border: 0; border-radius: 8px; min-height: 44px; cursor: pointer; pointer-events: auto; }
  button:focus-visible, a:focus-visible { outline: 3px solid #ffd84a; outline-offset: 2px; }
  .sound { width: 48px; background: rgba(6, 12, 18, 0.78); display: grid; place-items: center; }
  .call { position: absolute; inset: 15% 0 auto; margin: 0; text-align: center; font: 800 clamp(1.7rem, 7vw, 3.2rem) var(--font-display); text-shadow: 0 3px 18px #000, 0 0 3px #000; pointer-events: none; animation: pop 0.35s ease-out; }
  .call.goal { font-size: clamp(3.4rem, 17vw, 8rem); color: #ffd84a; }
  @keyframes pop { from { transform: scale(0.4); opacity: 0; } 70% { transform: scale(1.08); } }
  .bottom { position: absolute; inset: auto 0 max(1rem, env(safe-area-inset-bottom)); display: flex; flex-direction: column; align-items: center; gap: 0.55rem; padding: 0 1rem; pointer-events: none; }
  .left { display: grid; gap: 0.5rem; justify-items: start; }
  .hint { margin: 0; text-align: center; font-weight: 700; font-size: 1.1rem; min-height: 1.5em; text-shadow: 0 1px 6px #000, 0 0 2px #000; }
  .brief { margin: 0; max-width: 17rem; font-size: 0.95rem; text-shadow: 0 1px 6px #000, 0 0 2px #000; }
  .meter { position: relative; width: min(94vw, 560px); height: 34px; border-radius: 10px; overflow: hidden; border: 2px solid #ffffffd0; box-shadow: 0 4px 18px #000a; opacity: 0.8; }
  .meter.live, .meter.done { opacity: 1; }
  .meter i { position: absolute; inset: 0 auto; }
  .red { background: #d22d25; } .orange { background: #f07f1b; } .yellow { background: #f6cf35; } .green { background: #1fae4b; }
  .meter b { position: absolute; top: -2px; bottom: -2px; width: 7px; margin-left: -3.5px; background: #fff; border: 1.5px solid #000; border-radius: 3px; }
  .meter span { position: absolute; top: 50%; translate: 0 -50%; font-size: 0.8rem; font-weight: 700; text-shadow: 0 1px 3px #0009; }
  .low { left: 0.7rem; } .high { right: 0.4rem; font-size: 0.7rem !important; display: none; }
  @media (min-width: 560px) { .high { display: block; } }
  .shots { display: flex; gap: 0.45rem; padding: 0.1rem 0.8rem; }
  .shots i { width: 13px; height: 13px; border-radius: 50%; background: #ffffff40; border: 1px solid #000a; }
  .shots .now { background: #fff; } .shots .in { background: #35d267; } .shots .out { background: #e4483f; }
  .end { pointer-events: auto; background: rgba(6, 12, 18, 0.88); border-radius: 14px; padding: 1rem 1.6rem; text-align: center; margin-bottom: 12vh; }
  .end p { margin: 0 0 0.8rem; font-size: 1.25rem; font-weight: 700; }
  .go { background: #1fae4b; min-width: 170px; min-height: 52px; font-size: 1.15rem; }
  .end .credits { margin: 0.7rem 0 0; font-size: 0.85rem; font-weight: 400; } .credits a { color: inherit; display: inline-block; padding: 0.5rem; }
  @media (max-height: 460px) { .brief { display: none; } .hint { position: fixed; top: 1rem; left: 25%; right: 25%; } .meter { height: 26px; } .end { margin-bottom: 2vh; } }
  @media (prefers-reduced-motion: reduce) { .call { animation: none; } }
  .unsaved { position: absolute; z-index: 4; left: 50%; top: 5rem; translate: -50% 0; width: max-content; max-width: 92vw; margin: 0; padding: 0.5rem 0.9rem; color: #fff; background: rgba(10, 14, 28, 0.9); border-radius: 12px; font-size: 0.9rem; }
</style>

<script lang="ts">
  /**
   * Games: play one, or make your own (F294.9). MATT, 2026-12-30: "interact should be a game maker landing … the example
   * list should be available, and we should work on a standard user quiz … with story mode and Shelly".
   * `?make=claw` opens the questions, `?kb=<a made game>` that game, and an old link to the spell game goes on to /spells.
   */
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { statements } from '$lib/stores/kb.svelte';
  import { getCurrentKbId, getRegistry, kbUrl, switchToKb } from '$lib/storage/kb-registry';
  import { isGameSpace } from '$lib/game/spells/navigation';
  import { changeGame, isMadeGame, makeGame, myGames, type MadeGame } from '$lib/game/maker/games';
  import { KINDS, inWords, isEmoji, readPlan, safePlan, startPlan, type GamePlan, type Kind } from '$lib/game/maker/plan';
  import { fit, readHere, soFar, type Progress } from '$lib/game/progress';
  import { LOOKS } from '$lib/game/maker/looks';
  import { inHash, openFile, unpack } from '$lib/send/pack';
  import GameQuiz from '$lib/game/maker/GameQuiz.svelte';
  import GameStudio from '$lib/game/maker/GameStudio.svelte';

  /** A game that somebody sent (F294.14): shown first, and kept when the person wants to play it. */
  let sent = $state<GamePlan | null>(null);
  async function open(from: () => Promise<unknown>) { problem = ''; try { const p = safePlan(await from()); if (!p) throw new Error('There is no game in that link or file.'); sent = p; } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  $effect(() => { const l = inHash('game', page.url.hash); if (l) void open(() => unpack(l)); });
  async function keep() { if (busy || !sent) return; busy = 'Opening it…'; try { const id = await makeGame($state.snapshot(sent) as GamePlan); switchToKb(id, { to: kbUrl(id, KINDS[sent.kind].page) }); } catch (e) { busy = ''; problem = `The game could not be saved. ${e instanceof Error ? e.message : String(e)}`; } }

  const DRAFT = 'reckons:game-draft';
  const GAMES: { href: string; name: string; say: string; picture: string; by: string; make?: Kind }[] = [
    { href: '/fox', name: 'Fox adventure', say: 'Explore an island, follow scents and solve its puzzles.', picture: '/assets/maker/play-fox.webp', by: 'Aspen Roe and Matthew Roe' },
    { href: '/soccer', name: 'Soccer shootout', say: 'Aim, hold for power, let go in the green.', picture: '/assets/maker/play-soccer.webp', by: 'Orion Roe', make: 'soccer' },
    { href: '/claw', name: 'Candy claw', say: 'Lift sweets off moving carts and carry them to the chute.', picture: '/assets/maker/play-claw.webp', by: 'Skylar Roe', make: 'claw' },
    { href: '/spells', name: 'Spell Canvas', say: 'Draw or say a spell in three rooms, which are spaces you can edit.', picture: '/assets/maker/play-spells.webp', by: 'Aspen Roe and Matthew Roe' },
  ];
  /** How far this browser's player is in the games that come with the app. */
  let been = $state<Record<string, string>>({});
  let mine = $state.raw<MadeGame[]>([]), plan = $state<GamePlan>(startPlan()), changing = $state(false), busy = $state(''), problem = $state(''), away = $state(false);
  const making = $derived(page.url.searchParams.get('make')), here = $derived(page.url.searchParams.has('kb')), current = $derived(here ? readPlan(statements()) : null);
  const kindOf = (v: string | null): Kind | null => (v && Object.hasOwn(KINDS, v) ? (v as Kind) : null);

  onMount(() => {
    const q = new URLSearchParams(location.search), space = getRegistry().find((k) => k.id === getCurrentKbId());
    if (q.has('lesson') || q.has('source') || (q.has('kb') && isGameSpace(space?.stableId))) { away = true; location.replace(`/spells${location.search}`); return; }
    if (making !== null) { try { const kept = (JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null') as { make: string; plan: GamePlan } | null), was = kept?.make === making ? kept.plan : null; if (was && Object.hasOwn(KINDS, was.kind) && Object.hasOwn(LOOKS, was.look) && was.things?.length === 5) plan = was; else plan = fresh(kindOf(making)); } catch { plan = fresh(kindOf(making)); } }
    been = { '/soccer': soFar(fit(readHere('soccer') as Progress | null, 999)), '/claw': soFar(fit(readHere('claw') as Progress | null, 999)), '/fox': readHere('fox') ? 'Your walk is kept' : '' };
    void myGames().then((g) => { mine = g; });
  });
  $effect(() => { if (making === null) return; const now = JSON.stringify({ make: making, plan }); try { sessionStorage.setItem(DRAFT, now); } catch { /* too large to keep: the answers stay while the page is open */ } });

  function fresh(kind: Kind | null) { return startPlan(kind ?? 'claw', kind === 'soccer' ? 'dino' : 'moon'); }
  function begin(kind: Kind | null) { plan = fresh(kind); problem = ''; void goto(`/interact?make=${kind ?? 'new'}`); }
  async function done() {
    if (busy) return; busy = 'Making it…'; problem = '';
    try {
      if (changing) { await changeGame(getCurrentKbId(), $state.snapshot(plan) as GamePlan); changing = false; busy = ''; scrollTo(0, 0); return; }
      const id = await makeGame($state.snapshot(plan) as GamePlan); sessionStorage.removeItem(DRAFT); switchToKb(id, { to: kbUrl(id, '/interact') });
    } catch (e) { busy = ''; problem = `The game could not be saved. ${e instanceof Error ? e.message : String(e)}`; }
  }
  const cover = (g: GamePlan) => g.view || LOOKS[g.look].view;
</script>

<svelte:head><title>{current?.name ?? 'Play or make a game'} · Reckons.AI</title></svelte:head>

<div class="arcade" class:broad={!changing && making === null}>
  {#if away}<p>Opening the spell game…</p>
  {:else if changing || making !== null}
    <GameQuiz bind:plan {busy} {problem} last={changing ? 'Save my changes' : 'Make my game'} ondone={done} onleave={() => { if (changing) changing = false; else void goto('/interact'); }} />
  {:else if sent}
    <section class="hero"><div><h1>{sent.name}</h1><p>{sent.story}</p><p>{inWords(sent)}</p><button type="button" class="start" onclick={keep} disabled={!!busy}>{busy || 'Play it'}</button><p class="note">Somebody sent you this game. Playing it keeps it in this browser.</p></div><img src={cover(sent)} alt="" /></section>
    <a class="up" href="/interact" onclick={() => (sent = null)}>All games</a>{#if problem}<p class="note" role="alert">{problem}</p>{/if}
  {:else if current}
    <a class="up" href="/interact">All games</a>
    <GameStudio plan={current} id={getCurrentKbId()} onchange={() => { plan = structuredClone($state.snapshot(current)) as GamePlan; changing = true; }} />
  {:else}
    <section class="hero">
      <div><h1>Make your own game</h1><p>Shelly asks a few questions. You pick what to do, where it happens and what there is to win, and play it a minute later. It works on this device, without an account.</p>
        <button type="button" class="start" onclick={() => begin(null)}>Start</button><p class="also-book"><a href="/book">Or make a picture book</a> · <a href="/meme">Or a meme</a> · <a href="/docs/features/games-and-itch-io">How this compares with itch.io</a></p></div>
      <img src="/assets/maker/moon-alien.webp" alt="" /><img src="/assets/maker/dino-trex.webp" alt="" /><img src="/assets/maker/sea-octopus.webp" alt="" />
    </section>
    {#if here && !current}<p class="note" role="status">This space does not hold a game.</p>{/if}
    {#if mine.length}
      <h2>Your games</h2>
      <ul class="games">{#each mine as g (g.entry.id)}<li><a class="game" href={kbUrl(g.entry.id, KINDS[g.plan.kind].page)}><span class="shot"><img src={cover(g.plan)} alt="" loading="lazy" />{#if isEmoji(g.plan.win.picture)}<i>{g.plan.win.picture}</i>{:else}<img class="prize" src={g.plan.win.picture} alt="" />{/if}</span><b>{g.plan.name}</b><span>{KINDS[g.plan.kind].name}</span>{#if soFar(fit(g.progress, 999))}<em>{soFar(fit(g.progress, 999))}</em>{/if}</a><a class="also" href={kbUrl(g.entry.id, '/interact')}>Change it</a></li>{/each}</ul>
    {/if}
    <p class="also-book"><label class="file">Open a game somebody sent you<input type="file" accept=".html,.htm,text/html" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void open(() => openFile('game', f)); }} /></label></p>{#if problem}<p class="note" role="alert">{problem}</p>{/if}
    <h2>Games to play</h2>
    <ul class="games">{#each GAMES as g (g.href)}<li><a class="game" href={g.href}><span class="shot"><img src={g.picture} alt="" /></span><b>{g.name}</b><span>{g.say}</span><small class="by">Made by {g.by}</small>{#if been[g.href]}<em>{been[g.href]}</em>{/if}</a>{#if g.make}<button type="button" class="also" onclick={() => begin(g.make!)}>Make one like this</button> <a class="also" href="/play/{g.make}.html" download="{g.name}.html">Save it to play offline</a>{/if}</li>{/each}</ul>
  {/if}
</div>

<style>
  .file { position: relative; display: inline-flex; align-items: center; min-height: 44px; color: var(--accent); cursor: pointer; } .file input { position: absolute; opacity: 0; width: 1px; height: 1px; } .file:focus-within { outline: 3px solid var(--accent); outline-offset: 3px; }
  .also-book { margin: 0.6rem 0 0; } .also-book a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent); }
  .game .by { color: var(--ink-2); font-size: 0.9rem; }
  .game em { font-style: normal; font-weight: 700; font-size: 0.9rem; color: var(--accent); }
  .arcade { position: relative; z-index: 1; padding: 3rem 0 2rem; color: var(--ink); }
  /* Wider than the column the app gives a page of text. */
  .broad { width: min(68rem, 100vw - 3rem); margin-left: 50%; translate: -50% 0; }
  @media (max-width: 1023px) { .arcade { padding: 0.5rem 0 1rem; } .broad { width: auto; margin: 0; translate: none; } }
  .hero { display: grid; grid-template-columns: minmax(0, 2.4fr) repeat(3, minmax(0, 1fr)); align-items: center; gap: 0.8rem; } .hero img { width: 100%; border-radius: 50%; } .hero img:nth-of-type(2) { translate: 0 18%; } .hero img:nth-of-type(3) { translate: 0 -14%; }
  h1 { margin: 0; font: 800 clamp(2.1rem, 7.5vw, 3.6rem)/1.05 var(--font-display); } .hero p { max-width: 32rem; margin: 0.9rem 0 1.3rem; font-size: 1.1rem; line-height: 1.55; color: var(--ink-2); }
  .start { min-height: 60px; min-width: 10rem; font: 800 1.35rem var(--font-body); color: #fff; background: #12776d; border: 0; border-radius: 30px; cursor: pointer; }
  h2 { margin: 3rem 0 1rem; font-size: 1.5rem; } ul { list-style: none; margin: 0; padding: 0; } .games { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr)); gap: 1.8rem 1.2rem; }
  .game { display: grid; gap: 0.25rem; color: var(--ink); text-decoration: none; } .game b { font-size: 1.15rem; margin-top: 0.4rem; overflow-wrap: anywhere; } .game > span:not(.shot) { color: var(--ink-2); line-height: 1.45; }
  .shot { position: relative; display: block; aspect-ratio: 16/10; border-radius: 16px; overflow: hidden; background: var(--surface-2); } .shot img { width: 100%; height: 100%; object-fit: cover; transition: scale 0.25s; } .game:hover .shot > img:first-child { scale: 1.04; }
  .shot .prize, .shot i { position: absolute; right: 0.7rem; bottom: 0.7rem; width: 64px; height: 64px; border-radius: 50%; box-shadow: 0 0 0 3px #ffd76a; } .shot i { display: grid; place-items: center; font: 2.2rem system-ui; background: #fff; }
  .also, .up { display: inline-flex; align-items: center; min-height: 44px; padding: 0; font: inherit; color: var(--ink-2); background: none; border: 0; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; } .also:hover { color: var(--ink); }
  .note { color: var(--ink-2); } :is(a, button):focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 16px; }
  @media (max-width: 700px) { .hero { grid-template-columns: repeat(3, 1fr); } .hero div { grid-column: 1 / -1; } .hero img { translate: none !important; } }
  @media (prefers-reduced-motion: reduce) { .shot img { transition: none; } }
</style>

<script lang="ts">
  /** The studio (F294.10): one page about the open knowledge base, the computer it is made on, and what is being made. For a game, also how to play and change it. */
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { sources, statements } from '$lib/stores/kb.svelte';
  import { useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { workspaceName, workspaceState } from '$lib/stores/workspace.svelte';
  import { getCurrentKbId, getRegistry, kbUrl } from '$lib/storage/kb-registry';
  import { askBridge } from '$lib/device/bridge';
  import { ago, type WatchStatus } from '$lib/device/agent-watch-view';
  import { bytes } from '$lib/device/browser-specs';
  import { progressIn } from '$lib/game/maker/games';
  import { fit, soFar } from '$lib/game/progress';
  import { KINDS, inWords, isEmoji, readPlan } from '$lib/game/maker/plan';
  import { LOOKS } from '$lib/game/maker/looks';
  import HardwarePanel from '$lib/studio/HardwarePanel.svelte';
  import GalleryPanel from '$lib/studio/GalleryPanel.svelte';
  import JobsPanel from '$lib/studio/JobsPanel.svelte';
  import { spaceFacts } from '$lib/studio/studio';

  let host = $state<{ cpu: string; cores: number; memoryBytes: number; freeMemoryBytes: number; gpus: { index: number; name: string; memoryMiB: number }[] } | null>(null);
  let watch = $state<WatchStatus | null>(null), now = $state(new Date()), id = $state(''), used = $state<{ usage: number; quota: number } | null>(null);
  const plan = $derived(readPlan(statements())), facts = $derived(spaceFacts(statements(), sources())), live = $derived(watch?.running ? watch.snapshot : null);
  const name = $derived.by(() => { void page.url.search; return plan?.name ?? getRegistry().find((k) => k.id === id)?.name ?? 'Studio'; });
  const level = $derived(plan ? soFar(fit(progressIn(statements()), 999)) : '');

  onMount(() => {
    id = getCurrentKbId(); const release = useGenerationJobs(); let timer: ReturnType<typeof setTimeout> | undefined, gone = false;
    void navigator.storage?.estimate?.().then((e) => (used = { usage: e.usage ?? 0, quota: e.quota ?? 0 }), () => {});
    // The computer is asked only while somebody looks, and not again once it has said there is nobody to ask.
    const ask = async () => {
      now = new Date(); if (!document.hidden) { watch = await askBridge<WatchStatus>('/agent-watch'); if (watch) host = (await askBridge<NonNullable<typeof host>>('/host')) ?? host; }
      if (!gone) timer = setTimeout(ask, watch || document.hidden ? (watch?.running ? 4000 : 10_000) : 60_000);
    };
    void ask(); return () => { gone = true; clearTimeout(timer); release(); };
  });
</script>

<svelte:head><title>Studio: {name} · Reckons.AI</title></svelte:head>

<div class="studio">
  <header>
    {#if plan}{#if isEmoji(plan.win.picture)}<span class="face" aria-hidden="true">{plan.win.picture}</span>{:else}<img class="face" src={plan.win.picture || LOOKS[plan.look].win.picture} alt="" />{/if}{/if}
    <div><h1>{name}</h1><p>{plan ? inWords(plan) : 'Everything about this space, and the computer it is made on.'}{level ? ` ${level}.` : ''}</p></div>
    <nav aria-label="Go to">
      {#if plan}<a class="play" href={kbUrl(id, KINDS[plan.kind].page)}>Play</a><a href={kbUrl(id, '/interact')}>Change the game</a>{/if}
      <a href={kbUrl(id, '/')}>Open the graph</a>
    </nav>
  </header>

  <div class="panels">
    <section aria-labelledby="space" data-testid="studio-space">
      <h2 id="space">This space</h2>
      <dl class="numbers">
        <div><dt>Facts</dt><dd>{facts.facts.toLocaleString()}</dd></div><div><dt>Things</dt><dd>{facts.things.toLocaleString()}</dd></div><div><dt>Sources</dt><dd>{facts.sources.toLocaleString()}</dd></div>
        <div><dt>Pictures</dt><dd>{facts.pictures}{#if facts.pictureBytes}<small>{bytes(facts.pictureBytes)}</small>{/if}</dd></div>
      </dl>
      {#if facts.waiting}<p><a href={kbUrl(id, '/review')}>{facts.waiting} waiting for your yes or no</a></p>{:else}<p class="soft">Nothing waits for review.</p>{/if}
      {#if facts.kinds.length}<h3>What is in it</h3><ul class="kinds">{#each facts.kinds as [k, n] (k)}<li>{k} <b>{n}</b></li>{/each}</ul>{/if}
      <h3>Where it is kept</h3>
      <p>In this browser{workspaceState() === 'connected' ? `, and in the folder ${workspaceName()}` : ''}. {facts.changed ? `Last change ${now.getTime() - facts.changed < 10_000 ? 'just now' : ago(new Date(facts.changed).toISOString(), now)}.` : ''}</p>
      {#if used?.quota}<p class="soft">All your spaces together use {bytes(used.usage)} of the {bytes(used.quota)} this browser allows.</p>{/if}
    </section>
    <HardwarePanel {host} {live} />
    <div class="broad"><GalleryPanel {plan} /></div>
    <div class="broad"><JobsPanel {live} watching={!!watch} {now} /></div>
  </div>
</div>

<style>
  /* A dashboard needs more room than a page of text. */
  :global(main:has(.studio)) { max-width: 1200px; }
  .studio { box-sizing: border-box; width: 100%; max-width: 1200px; margin: 0 auto; padding: 1.5rem clamp(1rem, 4vw, 2.5rem) 9rem; }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 0.8rem 1.2rem; } header > div { flex: 1 1 18rem; min-width: 0; } h1 { margin: 0; font: 800 clamp(1.7rem, 5vw, 2.6rem)/1.15 var(--font-display); overflow-wrap: anywhere; } header p { margin: 0.3rem 0 0; color: var(--ink-2); line-height: 1.5; }
  .face { width: 72px; height: 72px; border-radius: 50%; object-fit: cover; background: var(--surface-2); } span.face { display: grid; place-items: center; font-size: 2.4rem; }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 1rem; } nav a { min-height: 44px; display: inline-flex; align-items: center; color: var(--ink); } nav .play { padding: 0 1.6rem; font-weight: 800; color: #fff; background: #158a3e; border-radius: 22px; text-decoration: none; }
  .panels { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr)); gap: 1rem; margin-top: 1.5rem; align-items: start; } .broad { grid-column: 1 / -1; }
  .panels :global(section) { padding: 1.1rem 1.3rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad-lg); line-height: 1.5; }
  .panels :global(h2) { margin: 0 0 0.7rem; font-size: 1.25rem; } .panels :global(h3) { margin: 1.1rem 0 0.3rem; font-size: 1rem; } .panels :global(p) { margin: 0.3rem 0; }
  .panels :global(ul), .panels :global(ol) { margin: 0.3rem 0; padding: 0; list-style: none; } .panels :global(dl) { margin: 0; } .panels :global(dl > div) { display: flex; gap: 0.8rem; padding: 0.2rem 0; } .panels :global(dt) { flex: 0 0 5.6rem; color: var(--muted); } .panels :global(dd) { margin: 0; min-width: 0; overflow-wrap: anywhere; }
  .panels :global(.soft) { color: var(--muted); font-size: 0.92rem; } .panels :global(.bad) { color: var(--danger); }
  .panels :global(section > button), .panels :global(ol button) { min-height: 44px; padding: 0 1rem; font: inherit; font-weight: 600; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .panels :global(button:disabled) { opacity: 0.55; }
  .panels .numbers { display: grid; grid-template-columns: repeat(auto-fit, minmax(6.2rem, 1fr)); gap: 0.6rem; } .panels .numbers > div { display: grid; gap: 0; padding: 0; } .numbers dd { font-size: 1.6rem; font-weight: 700; line-height: 1.25; font-variant-numeric: tabular-nums; } .numbers small { margin-left: 0.4rem; font-size: 0.85rem; font-weight: 400; color: var(--muted); }
  .kinds, .panels :global(.can) { display: flex; flex-wrap: wrap; gap: 0.3rem 1.1rem; } .panels :global(.can) { margin: 0.7rem 0; } .panels :global(.can li)::before { content: '✓ '; color: var(--accent); } .panels :global(.can .off) { color: var(--muted); } .panels :global(.can .off)::before { content: '– '; color: inherit; }
  .panels :global(.card) { display: grid; grid-template-columns: 1fr auto; gap: 0.1rem 0.8rem; margin-top: 0.7rem; } .panels :global(meter) { width: 100%; height: 0.9rem; align-self: center; }
  .panels :global(.many) { display: inline-grid; place-items: center; min-width: 1.7rem; height: 1.7rem; margin-left: 0.3rem; font-size: 0.95rem; color: var(--bg); background: var(--accent); border-radius: 1rem; }
  .panels :global(ol li) { display: grid; grid-template-columns: 6rem minmax(0, 1fr) auto 7rem; align-items: center; gap: 0.2rem 0.9rem; min-height: 52px; border-top: 1px solid var(--line); } .panels :global(.state) { font-weight: 700; } .panels :global([data-state='failed'] .state) { color: var(--danger); } .panels :global([data-state='running'] .state) { color: var(--accent); }
  .panels :global(.what) { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; } .panels :global(.what em) { display: block; font-style: normal; color: var(--danger); } .panels :global(summary) { min-height: 44px; cursor: pointer; }
  @media (max-width: 640px) { .panels :global(ol li) { grid-template-columns: 1fr auto; padding: 0.6rem 0; } .panels :global(.what) { grid-column: 1 / -1; grid-row: 2; } }
</style>

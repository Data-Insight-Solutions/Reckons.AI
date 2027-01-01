<script lang="ts">
  /** Every type of output with what can make it (F58.14). A gray one can still be opened: it says what to connect. */
  import { onMount } from 'svelte';
  import { useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { OUTPUTS, OUTPUT_IDS, isReady, type OutputId, type OutputKind } from './kinds';
  import Services from './Services.svelte';
  import { connected } from './services.svelte';
  let { current, onpick, href }: { current?: OutputId; onpick?: (id: OutputId) => void; /** Links instead of buttons, for another page. */ href?: (id: OutputId) => string } = $props();
  onMount(() => useGenerationJobs());
  const rows = $derived(OUTPUT_IDS.map((id) => ({ id, k: OUTPUTS[id] as OutputKind, ready: isReady(OUTPUTS[id], connected) })));
  const groups = $derived([{ name: 'You can make these now', items: rows.filter((r) => r.ready) }, { name: 'These need a plugin first', items: rows.filter((r) => !r.ready) }].filter((g) => g.items.length));
</script>

{#snippet inside(k: OutputKind)}<b>{k.name}</b><span>{k.says}</span>{/snippet}
<div class="list">
  {#each groups as g (g.name)}<h3>{g.name}</h3><ul>{#each g.items as { id, k, ready } (id)}<li class:off={!ready} data-type={id} data-ready={ready}>
    {#if href}<a class="pick" href={href(id)}>{@render inside(k)}</a>{:else}<button type="button" class="pick" aria-current={id === current ? 'true' : undefined} onclick={() => onpick?.(id)}>{@render inside(k)}</button>{/if}
    <Services {k} {id} brief /></li>{/each}</ul>{/each}
  <p class="all"><a href="/settings/plugins?kind=make">All plugins that make something</a></p>
</div>

<style>
  .list { display: grid; gap: 0.6rem; min-width: 0; color: var(--ink); } h3 { margin: 0.3rem 0 0; font: 600 0.95rem var(--font-body); } ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)); gap: 0.5rem; margin: 0; padding: 0; list-style: none; }
  li { display: grid; align-content: start; gap: 0.3rem; min-width: 0; padding: 0.35rem 0.8rem 0.7rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; } .off { background: none; border-style: dashed; } .off .pick { color: var(--ink-2); } .off b { font-weight: 600; }
  .pick { display: grid; gap: 0.15rem; width: 100%; min-height: 44px; align-content: center; padding: 0.35rem 0; font: 0.9rem/1.4 var(--font-body); text-align: left; text-decoration: none; color: var(--ink); background: none; border: 0; cursor: pointer; } .pick b { font-size: 1.02rem; } .pick span { color: var(--ink-2); } .pick:hover b { text-decoration: underline; } [aria-current] b { color: var(--accent); }
  .all { margin: 0; font-size: 0.92rem; } .all a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent); } :is(a, button):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

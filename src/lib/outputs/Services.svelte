<script lang="ts">
  /** What can make one type of output, where it runs, and whether it is connected (F58.14). */
  import type { OutputId, OutputKind } from './kinds';
  import { serviceOf } from './services.svelte';
  let { k, id, brief = false }: { k: OutputKind; id: OutputId; brief?: boolean } = $props();
  const ways = $derived(k.ways.map((w) => ({ ...w, by: w.by.map(serviceOf) }))), cloud = $derived(ways.some((w) => !w.on && w.by.some((s) => s.where === 'on the internet')));
</script>

<ul class="ways" aria-label="What can make a {k.name}">
  {#if k.here}<li class="ok"><i aria-hidden="true">✓</i> <span>{k.here}</span></li>{/if}
  {#each ways as w (w.gives)}{@const ready = w.by.every((s) => s.ready)}<li class:ok={ready}><i aria-hidden="true">{ready ? '✓' : '○'}</i> <span>{#each w.by as s, n (s.id)}{n ? ' and ' : ''}<a href="/settings/plugins#{s.id}">{s.name}</a>{s.ready ? '' : `, ${s.why}`}{/each}.{#if !brief}{' '}It gives you {w.gives}. It runs {w.by[0].where}.{/if}{#if w.on}{' '}Used on <a href={w.on.page}>{w.on.name}</a>.{/if}</span></li>{/each}
</ul>
{#if !brief && !k.here}<p>{cloud ? '' : 'No cloud service can do this in Reckons.AI yet, so it needs your own computer. '}<a href="/settings/plugins?makes={id}">Compare the plugins for this</a></p>{/if}

<style>
  .ways { display: grid; gap: 0.25rem; margin: 0; padding: 0; list-style: none; font-size: 0.86rem; line-height: 1.45; color: var(--ink-2); } li { display: flex; gap: 0.45rem; } i { font-style: normal; } .ok i { color: var(--ok); } span { min-width: 0; overflow-wrap: anywhere; } a { color: var(--accent); } p { margin: 0.5rem 0 0; font-size: 0.9rem; color: var(--ink-2); } a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

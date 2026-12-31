<script lang="ts">
  /** The panel beside the canvas in which something is made. Each kind of output brings its own editor (kinds.ts). */
  import AdaptivePanel from '$lib/components/AdaptivePanel.svelte';
  import { isCompact } from '$lib/stores/viewport.svelte';
  import { OUTPUTS, isReady, type OutputId, type OutputKind } from './kinds';
  import OutputList from './OutputList.svelte';
  import Services from './Services.svelte';
  import { connected } from './services.svelte';
  let { id, about = '', aboutName = '', onpick, onclose }: { id: OutputId; about?: string; aboutName?: string; onpick: (id: OutputId) => void; onclose: () => void } = $props();
  const kind = $derived<OutputKind>(OUTPUTS[id]), ready = $derived(isReady(kind, connected));
  let choosing = $state(false);
  const pick = (o: OutputId) => { choosing = false; if (o !== id) onpick(o); };
</script>

{#snippet header()}
  <div class="head"><button type="button" class="what" aria-expanded={choosing} aria-label="Making: {kind.name}. Choose something else to make" onpointerdown={(e) => e.stopPropagation()} onclick={() => (choosing = !choosing)}>{kind.name} <span aria-hidden="true">{choosing ? '▴' : '▾'}</span></button>
    {#if kind.page}<a href={kind.page} title="More room, on a page of its own">Larger</a>{/if}<button type="button" onclick={onclose} aria-label="Close the maker">✕</button></div>
{/snippet}

<AdaptivePanel corner="top-right" width={430} minWidth={320} maxWidth={800} zIndex={320} title="Making: {kind.name}" open={true} onOpenChange={(o) => { if (!o) onclose(); }} {header} extraStyle="max-height: calc(100vh - 128px)">
  <div class="body" class:phone={isCompact()} data-output={id}>
    {#if choosing}<div class="choose"><OutputList current={id} onpick={pick} /></div>{/if}
    <!-- Kept while the list is open, so that looking at the list loses nothing. -->
    <div class:away={choosing}>
    {#if aboutName && kind.fromSelected}<p class="about">From <b>{aboutName}</b></p>{/if}
    {#if kind.ways.length}{#if ready || kind.connectsInside}<details class="with"><summary>What makes it</summary><Services k={kind} {id} /></details>{:else}<section class="needs" aria-label="What this needs"><h3>Nothing that makes this is connected yet</h3><Services k={kind} {id} /></section>{/if}{/if}
    {#key id}{#await kind.editor()}<p role="status">Opening it…</p>{:then e}<e.default {about} {onclose} />{:catch}<p role="alert">This editor could not be loaded. Check the connection, then close and open it again.</p>{/await}{/key}
    </div>
  </div>
</AdaptivePanel>

<style>
  .head { display: flex; align-items: center; gap: 0.8rem; width: 100%; padding: 0.3rem 0.4rem 0.3rem 0.9rem; font: 0.95rem var(--font-body); color: var(--ink); } .head .what { width: auto; min-width: 0; margin-right: auto; padding: 0 0.8rem; font: 700 1rem var(--font-body); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; white-space: nowrap; }
  a { color: var(--ink-2); min-height: 44px; display: inline-flex; align-items: center; } button { width: 44px; height: 44px; font-size: 1rem; color: var(--ink); background: none; border: 0; cursor: pointer; }
  .body { padding: 0.9rem; min-width: 0; } .phone { padding: 0.4rem 0 1.5rem; } .about { margin: 0 0 0.8rem; color: var(--ink-2); overflow-wrap: anywhere; } b { color: var(--ink); } .away { display: none; } .needs { display: grid; gap: 0.4rem; margin-bottom: 1rem; padding: 0.8rem 0.9rem; background: var(--surface-2); border-left: 3px solid var(--warn, #e0a33a); border-radius: 10px; color: var(--ink); } h3 { margin: 0; font: 600 1rem var(--font-body); } .with { margin-bottom: 0.8rem; font-size: 0.9rem; color: var(--ink-2); } summary { display: list-item; padding: 0.4rem 0; cursor: pointer; } :is(a, button, summary):focus-visible { outline: 3px solid var(--accent); outline-offset: -2px; }
</style>

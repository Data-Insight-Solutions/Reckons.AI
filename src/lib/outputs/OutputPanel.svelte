<script lang="ts">
  /** The panel beside the canvas in which something is made. Each kind of output brings its own editor (kinds.ts). */
  import AdaptivePanel from '$lib/components/AdaptivePanel.svelte';
  import { isCompact } from '$lib/stores/viewport.svelte';
  import { OUTPUTS, OUTPUT_IDS, type OutputId, type OutputKind } from './kinds';
  let { id, about = '', aboutName = '', onpick, onclose }: { id: OutputId; about?: string; aboutName?: string; onpick: (id: OutputId) => void; onclose: () => void } = $props();
  const kind = $derived<OutputKind>(OUTPUTS[id]);
</script>

{#snippet header()}
  <div class="head"><label><span>Make a</span><select aria-label="What to make" value={id} onchange={(e) => onpick(e.currentTarget.value as OutputId)} onpointerdown={(e) => e.stopPropagation()}>{#each OUTPUT_IDS as o (o)}<option value={o}>{OUTPUTS[o].name}</option>{/each}</select></label>
    {#if kind.page}<a href={kind.page} title="More room, on a page of its own">Larger</a>{/if}<button type="button" onclick={onclose} aria-label="Close the maker">✕</button></div>
{/snippet}

<AdaptivePanel corner="top-right" width={430} minWidth={320} maxWidth={800} zIndex={320} title="Make a {kind.name.toLowerCase()}" open={true} onOpenChange={(o) => { if (!o) onclose(); }} {header} extraStyle="max-height: calc(100vh - 128px)">
  <div class="body" class:phone={isCompact()} data-output={id}>
    {#if aboutName && kind.fromSelected}<p class="about">From <b>{aboutName}</b></p>{/if}
    {#key id}{#await kind.editor()}<p role="status">Opening it…</p>{:then e}<e.default {about} {onclose} />{:catch}<p role="alert">This editor could not be loaded. Check the connection, then close and open it again.</p>{/await}{/key}
  </div>
</AdaptivePanel>

<style>
  .head { display: flex; align-items: center; gap: 0.8rem; width: 100%; padding: 0.3rem 0.4rem 0.3rem 0.9rem; font: 0.95rem var(--font-body); color: var(--ink); } label { display: flex; align-items: center; gap: 0.5rem; flex: 1; min-width: 0; white-space: nowrap; }
  select { min-height: 40px; min-width: 0; padding: 0 0.5rem; font: 700 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; } a { color: var(--ink-2); min-height: 44px; display: inline-flex; align-items: center; } button { width: 44px; height: 44px; font-size: 1rem; color: var(--ink); background: none; border: 0; cursor: pointer; }
  .body { padding: 0.9rem; min-width: 0; } .phone { padding: 0.4rem 0 1.5rem; } .about { margin: 0 0 0.8rem; color: var(--ink-2); overflow-wrap: anywhere; } b { color: var(--ink); } :is(a, button, select):focus-visible { outline: 3px solid var(--accent); outline-offset: -2px; }
</style>

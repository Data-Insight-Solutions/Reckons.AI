<script lang="ts">
  /** A 3D object is found ready-made in a library (F307.1), or made here by way of a picture (F58.14). */
  import { generationJobs as gen } from '$lib/stores/generation-jobs.svelte';
  import ObjectFinder from '$lib/objects/ObjectFinder.svelte';
  import AssetMaker from './AssetMaker.svelte';
  import { connected } from './services.svelte';
  import type { EditorProps } from './kinds';
  let { about }: EditorProps = $props();
  let picked = $state<'find' | 'make'>();
  const canMake = $derived(connected('make-pictures') && connected('make-splats')), way = $derived(picked ?? (canMake || gen.requests.some((r) => r.stage === 'splat') ? 'make' : 'find'));
</script>

<div class="ways" role="group" aria-label="How do you want to get it?"><button type="button" aria-pressed={way === 'find'} onclick={() => (picked = 'find')}>Find a ready-made one</button><button type="button" aria-pressed={way === 'make'} onclick={() => (picked = 'make')}>Make a new one</button></div>
{#if way === 'find'}<!-- Somebody who is looking stays here, also when a maker connects meanwhile. --><div onfocusin={() => (picked = 'find')}><ObjectFinder {about} /></div>{:else}<AssetMaker goal="model" {about} />{/if}

<style>
  .ways { display: flex; gap: 0.4rem; margin-bottom: 1rem; } button { flex: 1; min-height: 44px; padding: 0.3rem 0.6rem; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; cursor: pointer; } [aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 -3px var(--accent); } button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

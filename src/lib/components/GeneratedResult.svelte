<script lang="ts">
  /**
   * F58.4 / F321.3: one generated picture or 3D model, seen and decided in one place. Everything the job wrote about
   * it (what made it, the licenses, the link to the item) is kept or rejected with it, as one decision; the review
   * page still lists each part for anyone who wants to decide them apart.
   */
  import { statements, setStatuses } from '$lib/stores/kb.svelte';
  import { generationEntity } from '$lib/generation/protocol';
  import { MODEL_PREDICATE } from '$lib/3d/model';
  import ModelPreview from './ModelPreview.svelte';

  let { id, ondecided }: { id: string; ondecided?: () => unknown } = $props();
  const rows = $derived(statements().filter((st) => st.sourceId === `generation-${id}`));
  const own = $derived(rows.filter((st) => st.s.value === generationEntity(id)));
  const model = $derived(own.find((st) => st.p.value === MODEL_PREDICATE)?.o.value);
  const picture = $derived(own.find((st) => st.p.value === 'urn:kbase:predicate/photo')?.o.value);
  const waiting = $derived(rows.filter((st) => st.status === 'pending'));
  const forItem = $derived(rows.some((st) => st.p.value === 'urn:kbase:predicate/generated-asset'));
  const noun = $derived(model ? '3D model' : 'picture');
  const rejected = $derived(own.length > 0 && own.every((st) => st.status === 'rejected'));
  let working = $state(false);

  async function decide(status: 'confirmed' | 'rejected') {
    working = true;
    try { await setStatuses(waiting.map((st) => ({ id: st.id, status }))); await ondecided?.(); }
    finally { working = false; }
  }
</script>

{#if model || picture}
  <div class="result" data-testid="generated-result">
    {#if model}<ModelPreview url={model} />{:else}<img src={picture} alt="The generated one" />{/if}
    {#if waiting.length > 0}
      <p>{forItem ? `The item gets this ${noun} only if you keep it.` : `This ${noun} is waiting for your decision.`}{model ? ' Turn it round: the sides the picture did not show were invented.' : ''}</p>
      <div class="row">
        <button class="keep" data-testid="keep-result" disabled={working} onclick={() => decide('confirmed')}>Keep this {noun}</button>
        <button data-testid="reject-result" disabled={working} onclick={() => decide('rejected')}>Reject</button>
      </div>
    {:else}
      <p role="status">{rejected ? `You rejected this ${noun}.` : `You kept this ${noun}.`}</p>
    {/if}
  </div>
{/if}

<style>
  .result { display: flex; flex-direction: column; gap: 0.4rem; }
  .result p { font-size: 0.8rem; color: var(--ink-2); margin: 0; line-height: 1.5; }
  img { max-width: 100%; max-height: 16rem; align-self: flex-start; border-radius: var(--rad-sm); }
  .row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  button { font-family: var(--font-mono); font-size: 0.75rem; padding: 0.3rem 0.7rem; border: 1px solid var(--border); background: var(--surface); color: var(--ink); cursor: pointer; }
  button:disabled { opacity: 0.5; cursor: default; }
  .keep { border-color: var(--accent); color: var(--accent); }
</style>

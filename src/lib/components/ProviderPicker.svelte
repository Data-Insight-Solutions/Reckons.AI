<script lang="ts">
  /** Choose who does an AI job. A plain select, so a phone shows its own picker (F334). */
  import { MODEL_PROVIDERS, providerHasKey } from '$lib/plugins/model-providers';
  import { goto } from '$app/navigation';
  import { installed } from '$lib/stores/plugins.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  let { value, label, inherit, onchange }: {
    value: string; label: string;
    /** Offers "same as …" as the empty choice. */
    inherit?: string;
    onchange: (value: string) => void;
  } = $props();
  /** Only the providers that were added (F334.5); the last choice leads to the others. */
  const here = $derived(MODEL_PROVIDERS.filter((p) => p.id === value || installed(`model-${p.id}`)));
  const local = $derived(here.filter((p) => p.locality === 'this-device'));
  const cloud = $derived(here.filter((p) => p.locality === 'cloud'));
  const MORE = 'more…';
  function choose(e: Event & { currentTarget: HTMLSelectElement }) {
    if (e.currentTarget.value !== MORE) { onchange(e.currentTarget.value); return; }
    e.currentTarget.value = value;
    void goto('/settings/plugins?kind=model');
  }
</script>

<select aria-label={label} {value} onchange={choose}>
  {#if inherit}<option value="">Same as “{inherit}”</option>{:else if !value}<option value="" disabled>Choose one…</option>{/if}
  <optgroup label="On this device">
    {#each local as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
  </optgroup>
  {#if cloud.length}<optgroup label="Sent to a company">
    {#each cloud as p (p.id)}<option value={p.id}>{p.name}{providerHasKey(p, settings()) ? '' : ' (needs a key)'}</option>{/each}
  </optgroup>{/if}
  {#if value === 'mock' || value === 'manual'}<option {value}>{value === 'mock' ? 'Test reader' : 'Paste from any AI'}</option>{/if}
  <option value={MORE}>Find another…</option>
</select>

<style>
  select { max-width: 100%; min-height: 36px; padding: 0.35rem 0.6rem; font: inherit; font-size: 0.85rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  select:focus-visible { outline: 2px solid var(--accent); }
  @media (pointer: coarse) { select { min-height: 44px; } }
</style>

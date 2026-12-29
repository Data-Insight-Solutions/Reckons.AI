<script lang="ts">
  /** Choose who does an AI job. A plain select, so a phone shows its own picker (F334). */
  import { MODEL_PROVIDERS, providerHasKey } from '$lib/plugins/model-providers';
  import { settings } from '$lib/stores/settings.svelte';
  let { value, label, inherit, onchange }: {
    value: string; label: string;
    /** Offers "same as …" as the empty choice. */
    inherit?: string;
    onchange: (value: string) => void;
  } = $props();
  const local = MODEL_PROVIDERS.filter((p) => p.locality === 'this-device');
  const cloud = MODEL_PROVIDERS.filter((p) => p.locality === 'cloud');
</script>

<select aria-label={label} {value} onchange={(e) => onchange(e.currentTarget.value)}>
  {#if inherit}<option value="">Same as “{inherit}”</option>{:else if !value}<option value="" disabled>Choose one…</option>{/if}
  <optgroup label="On this device">
    {#each local as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
  </optgroup>
  <optgroup label="Sent to a company">
    {#each cloud as p (p.id)}<option value={p.id}>{p.name}{providerHasKey(p, settings()) ? '' : ' (needs a key)'}</option>{/each}
  </optgroup>
  {#if value === 'mock' || value === 'manual'}<option {value}>{value === 'mock' ? 'Test reader' : 'Paste from any AI'}</option>{/if}
</select>

<style>
  select { max-width: 100%; min-height: 36px; padding: 0.35rem 0.6rem; font: inherit; font-size: 0.85rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  select:focus-visible { outline: 2px solid var(--accent); }
  @media (pointer: coarse) { select { min-height: 44px; } }
</style>

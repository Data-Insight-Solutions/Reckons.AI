<script lang="ts" module>
  import { FEATURES, MAKES, PROVIDERS, filterFacets, isFeature, isMake, isProvider, type FacetFilter, type Faceted, type FeatureKey, type MakeKey, type ProviderKey } from '$lib/plugins/facets';

  /** The filter an address asks for: ?q=, ?for= a feature, ?from= a provider, ?makes= a type of output, ?set=1. */
  export function filterFrom(q: Pick<URLSearchParams, 'get' | 'has'>): FacetFilter {
    const f = q.get('for'), p = q.get('from'), m = q.get('makes');
    return { text: q.get('q') ?? '', feature: isFeature(f) ? f : undefined, provider: isProvider(p) ? p : undefined, make: isMake(m) ? m : undefined, setUp: q.has('set') || undefined };
  }
  export function filterTo(f: FacetFilter): URLSearchParams {
    const q = new URLSearchParams();
    if (f.text?.trim()) q.set('q', f.text.trim());
    if (f.feature) q.set('for', f.feature);
    if (f.provider) q.set('from', f.provider);
    if (f.make) q.set('makes', f.make);
    if (f.setUp) q.set('set', '1');
    return q;
  }
</script>

<script lang="ts">
  /**
   * Search plus the filters, for the settings page and the plugin gallery (F334.4). Each choice
   * says how many it would leave, so no choice is a dead end. Plain selects, so a phone shows its own
   * picker however long the lists get.
   */
  import type { Snippet } from 'svelte';
  let { items, filter, onchange, placeholder, label, setLabel = 'Only what is in use', children }: {
    items: readonly Faceted[]; filter: FacetFilter; onchange: (f: FacetFilter) => void; placeholder: string; label: string; setLabel?: string; children?: Snippet;
  } = $props();

  const active = $derived(!!(filter.text?.trim() || filter.feature || filter.provider || filter.make || filter.setUp));
  const features = $derived((Object.keys(FEATURES) as FeatureKey[]).map((k) => ({ k, n: filterFacets(items, { ...filter, feature: k }).length })).filter((x) => x.n || x.k === filter.feature));
  const providers = $derived((Object.keys(PROVIDERS) as ProviderKey[]).map((k) => ({ k, n: filterFacets(items, { ...filter, provider: k }).length })).filter((x) => x.n || x.k === filter.provider));
  const makes = $derived((Object.keys(MAKES) as MakeKey[]).map((k) => ({ k, n: filterFacets(items, { ...filter, make: k }).length })).filter((x) => x.n || x.k === filter.make));
</script>

<div class="bar" role="search" aria-label={label}>
  <input type="search" data-testid="facet-text" {placeholder} aria-label={label} autocomplete="off" value={filter.text ?? ''} oninput={(e) => onchange({ ...filter, text: e.currentTarget.value })} />
  <div class="row">
    <label>For <select data-testid="facet-for" value={filter.feature ?? ''} onchange={(e) => onchange({ ...filter, feature: (e.currentTarget.value || undefined) as FeatureKey | undefined })}>
      <option value="">anything</option>
      {#each features as { k, n } (k)}<option value={k}>{FEATURES[k]} ({n})</option>{/each}
    </select></label>
    <label>From <select data-testid="facet-from" value={filter.provider ?? ''} onchange={(e) => onchange({ ...filter, provider: (e.currentTarget.value || undefined) as ProviderKey | undefined })}>
      <option value="">anyone</option>
      {#each providers as { k, n } (k)}<option value={k}>{PROVIDERS[k]} ({n})</option>{/each}
    </select></label>
    {#if makes.length}<label>To make <select data-testid="facet-makes" value={filter.make ?? ''} onchange={(e) => onchange({ ...filter, make: (e.currentTarget.value || undefined) as MakeKey | undefined })}>
      <option value="">anything</option>
      {#each makes as { k, n } (k)}<option value={k}>{MAKES[k]} ({n})</option>{/each}
    </select></label>{/if}
    {@render children?.()}
    <label class="check"><input type="checkbox" data-testid="facet-set" checked={!!filter.setUp} onchange={(e) => onchange({ ...filter, setUp: e.currentTarget.checked || undefined })} /> {setLabel}</label>
    {#if active}<button type="button" onclick={() => onchange({})}>Clear</button>{/if}
  </div>
</div>

<style>
  .bar { display: grid; gap: 0.7rem; margin-bottom: 1rem; }
  input[type='search'] { width: 100%; min-height: 46px; box-sizing: border-box; padding: 0.6rem 0.9rem; font: inherit; font-size: 1rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); }
  input[type='search']:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1.1rem; font-size: 0.86rem; color: var(--muted); }
  .row :global(label) { display: inline-flex; align-items: center; gap: 0.45rem; white-space: nowrap; }
  .bar :global(select) { max-width: 15rem; min-height: 36px; padding: 0.35rem 0.5rem; font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  .row :global(.check) { cursor: pointer; }
  .row :global(.check input) { width: 1.05rem; height: 1.05rem; accent-color: var(--accent); }
  button { padding: 0.35rem 0.8rem; font-size: 0.84rem; color: var(--accent); background: none; border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  @media (max-width: 640px) {
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem 0.75rem; }
    .row :global(label:not(.check)) { display: grid; gap: 0.15rem; }
    .bar :global(select) { width: 100%; max-width: none; min-height: 44px; }
    .row :global(.check), button { min-height: 44px; }
  }
</style>

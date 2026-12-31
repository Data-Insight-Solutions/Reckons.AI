<script lang="ts">
  /**
   * The plugin library page (F296.1, first slice): one list of every plugin, filtered by kind,
   * locality or text. The two-document compare is the first plugin with its own panel — opening
   * it expands the two-document form here instead of navigating anywhere. Matt, 2026-12-09:
   * "the plugin is required"; it ships only as a plugin in this library.
   */
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import TwoSourceCompare from '$lib/components/TwoSourceCompare.svelte';
  import { PLUGINS, filterPlugins, type PluginKind, type PluginLocality } from '$lib/plugins/library';

  let text = $state('');
  let kind = $state<PluginKind | undefined>(undefined);
  let locality = $state<PluginLocality | undefined>(undefined);
  let twoSourceOpen = $state(false);

  const visible = $derived(filterPlugins(PLUGINS, { kind, locality, text }));
  const kinds = [...new Set(PLUGINS.map((p) => p.kind))];
  const localities = [...new Set(PLUGINS.map((p) => p.locality))];

  function toggleKind(k: PluginKind) {
    kind = kind === k ? undefined : k;
  }
  function toggleLocality(l: PluginLocality) {
    locality = locality === l ? undefined : l;
  }
</script>

<svelte:head><title>Plugin library — Reckons.AI</title></svelte:head>
<main>
  <SettingsHeader />
  <h2 class="page-title">Plugin library</h2>
  <p class="intro">Everything the app can connect to or run, in one place. Filter by what a plugin is, where it runs, or what it is for.</p>

  <div class="filters">
    <input
      type="search"
      data-testid="plugin-filter-text"
      placeholder="filter by name, summary or purpose"
      aria-label="Filter plugins by text"
      bind:value={text}
    />
    <div class="chips" role="group" aria-label="Filter by kind">
      {#each kinds as k (k)}
        <button
          type="button"
          class="chip"
          class:active={kind === k}
          aria-pressed={kind === k}
          data-testid={`plugin-chip-${k}`}
          onclick={() => toggleKind(k)}
        >{k}</button>
      {/each}
    </div>
    <div class="chips" role="group" aria-label="Filter by locality">
      {#each localities as l (l)}
        <button
          type="button"
          class="chip"
          class:active={locality === l}
          aria-pressed={locality === l}
          data-testid={`plugin-chip-${l}`}
          onclick={() => toggleLocality(l)}
        >{l}</button>
      {/each}
    </div>
  </div>

  {#if visible.length === 0}
    <p class="intro" role="status">No plugin matches those filters.</p>
  {/if}

  <div class="cards">
    {#each visible as p (p.id)}
      <article class="plugin" data-testid={`plugin-card-${p.id}`}>
        <div class="head">
          <h3>{p.name}</h3>
          <span class="tag">{p.kind}</span>
          <span class="tag">{p.locality}</span>
        </div>
        <p class="summary">{p.summary}</p>
        {#if p.settingsHref}
          <a class="open" href={p.settingsHref}>open settings →</a>
        {/if}
        {#if p.panel}
          <button
            type="button"
            class="openbtn"
            data-testid="plugin-open-two-source-compare"
            onclick={() => (twoSourceOpen = !twoSourceOpen)}
          >
            {twoSourceOpen ? 'close the two-document form' : 'open the two-document form'}
          </button>
          {#if twoSourceOpen}
            <div class="panel">
              <TwoSourceCompare />
            </div>
          {/if}
        {/if}
      </article>
    {/each}
  </div>
</main>

<style>
  main { max-width: 850px; margin: 1.5rem auto; padding: 0 1rem 5rem; color: var(--ink); }
  .page-title { font-family: var(--font-mono); font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.1em; color: var(--accent); margin: 0 0 0.5rem; }
  .intro { color: var(--muted); font-size: 0.9rem; line-height: 1.6; }
  .filters { display: flex; flex-direction: column; gap: 0.6rem; margin: 1rem 0; }
  input[type='search'] { padding: 0.5rem; background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .chip { font-family: var(--font-mono); font-size: 0.75rem; padding: 0.3rem 0.7rem; background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .chip.active { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
  .cards { display: flex; flex-direction: column; gap: 1rem; margin-top: 1rem; }
  .plugin { border: 1px solid var(--line); border-radius: var(--rad); padding: 1rem; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .head h3 { margin: 0; font-size: 1rem; }
  .tag { font-family: var(--font-mono); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.1em; color: var(--accent); border: 1px solid var(--line); border-radius: var(--rad-sm); padding: 0.1rem 0.4rem; }
  .summary { color: var(--muted); font-size: 0.9rem; line-height: 1.6; margin: 0.5rem 0; }
  .open { color: var(--accent); font-family: var(--font-mono); font-size: 0.9rem; }
  .openbtn { align-self: flex-start; padding: 0.5rem 0.8rem; background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent); border-radius: var(--rad-sm); cursor: pointer; }
  .panel { margin-top: 1rem; }
</style>
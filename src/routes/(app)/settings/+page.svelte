<script lang="ts">
  /**
   * Settings (F334.4): one list, found by searching or by filtering, each setting opened in place.
   *
   * Matt, 2026-12-29: "There will be some duplication of settings if split by those two facets, but we
   * need some text search and filtering options for settings, not a bunch of lengthy tabs". So a
   * setting that belongs to two features, or two providers, is listed under both. What is typed, the
   * filters and the arrangement are in the address, so a view can be linked to: /settings?from=google.
   */
  import { onMount, tick } from 'svelte';
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import FacetBar, { filterFrom, filterTo } from '$lib/components/FacetBar.svelte';
  import SigningKeyCard from '$lib/components/SigningKeyCard.svelte';
  import AiMode from '$lib/components/settings/AiMode.svelte';
  import AiJob from '$lib/components/settings/AiJob.svelte';
  import ConnectionSettings from '$lib/components/settings/ConnectionSettings.svelte';
  import ModelSettings from '$lib/components/settings/ModelSettings.svelte';
  import PublishingSettings from '$lib/components/settings/PublishingSettings.svelte';
  import ShellySettings from '$lib/components/settings/ShellySettings.svelte';
  import SpaceSettings, { type SpaceSection } from '$lib/components/settings/SpaceSettings.svelte';
  import TripleCheckSettings from '$lib/components/settings/TripleCheckSettings.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { installed } from '$lib/stores/plugins.svelte';
  import { galleryItems } from '$lib/plugins/gallery';
  import { aiFeature, type AiFeatureId } from '$lib/plugins/ai-features';
  import { FEATURES, PROVIDERS, filterFacets, groupFacets, type FacetFilter, type FacetKind } from '$lib/plugins/facets';
  import { movedSetting } from '$lib/plugins/moved-settings';
  import { settingsIndex, type SettingEntry } from '$lib/plugins/settings-index';

  let filter = $state<FacetFilter>(filterFrom(page.url.searchParams));
  let by = $state<FacetKind>(page.url.searchParams.get('by') === 'provider' ? 'provider' : 'feature');
  /** Groups opened by hand, and the one setting whose controls are showing: `group:id`. */
  let openGroups = $state<string[]>([]);
  let open = $state<string | null>(null);

  /**
   * Only what is here (Matt, 2026-12-29: "Settings to just list currently installed plugins"): the core
   * and the plugins that were added. A setting opened on this visit stays until the page is left, so
   * a row never vanishes under the switch that turned it off.
   */
  let kept = $state<string[]>([]);
  const all = $derived(settingsIndex(settings()).filter((e) => !e.owner || kept.includes(e.id) || installed(e.owner)));
  const keep = (id: string) => { if (!kept.includes(id)) kept = [...kept, id]; };
  const shown = $derived(filterFacets(all, filter));
  /** Searching or filtering gives one plain list with nothing twice; browsing gives the groups. */
  const found = $derived(!!(filter.text?.trim() || filter.feature || filter.provider || filter.setUp));
  const groups = $derived(found ? [{ key: 'found', label: '', items: shown }] : groupFacets(shown, by));
  const isOpen = (key: string) => found || openGroups.includes(key);

  function save() {
    const q = filterTo(filter);
    if (by === 'provider') q.set('by', 'provider');
    void goto(`/settings${q.size ? `?${q}` : ''}`, { shallow: true, replace: true });
  }
  function change(f: FacetFilter) { filter = f; save(); }
  const arrange = (to: FacetKind) => { by = to; open = null; openGroups = []; save(); };
  const toggle = (key: string) => { openGroups = openGroups.includes(key) ? openGroups.filter((k) => k !== key) : [...openGroups, key]; };

  /** Open the setting an address names, wherever the filters would have hidden it. */
  async function reveal(id: string) {
    keep(id); // a link can lead to a plugin that is not added yet: filling it in adds it
    const entry = all.find((e) => e.id === id);
    if (!entry) return;
    if (found) filter = {};
    const group = (by === 'feature' ? entry.features : entry.providers)[0];
    if (!openGroups.includes(group)) openGroups = [...openGroups, group];
    open = `${group}:${id}`;
    await tick();
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }

  function arrive(url: { pathname: string; hash: string; searchParams: Pick<URLSearchParams, 'get' | 'has'> }) {
    const moved = movedSetting(url.pathname, url.hash);
    if (moved) { void goto(moved, { replace: true }); return; }
    filter = filterFrom(url.searchParams);
    by = url.searchParams.get('by') === 'provider' ? 'provider' : 'feature';
    if (url.hash) void reveal(decodeURIComponent(url.hash.slice(1)));
  }
  // On a first visit this page appears after the space has loaded, when the navigation is already over.
  onMount(() => arrive(page.url));
  afterNavigate(({ to, type }) => { if (to && type !== 'enter') arrive(to.url); });

  /** What the same search would find among the plugins that are not here. */
  const elsewhere = $derived(found && !filter.setUp ? filterFacets(galleryItems(settings()).filter((i) => !installed(i.id)), filter) : []);

  /** An entry listed in two open groups keeps its address on the first one only. */
  const home = $derived.by(() => {
    const first = new Map<string, string>();
    for (const g of groups) if (isOpen(g.key)) for (const e of g.items) if (!first.has(e.id)) first.set(e.id, g.key);
    return first;
  });
  const alsoIn = (e: SettingEntry) => [...e.features.map((k) => FEATURES[k]), ...e.providers.filter((k) => k !== 'builtin').map((k) => PROVIDERS[k])].join(' · ');
</script>

<svelte:head><title>Settings — Reckons.AI</title></svelte:head>
<!-- A link from one setting to another on this page changes only the hash, which is no navigation. -->
<svelte:window onhashchange={() => arrive(new URL(location.href))} />

<main>
  <SettingsHeader title="Settings">
    {#snippet aside()}<a class="gallery" href="/settings/plugins">Discover plugins →</a>{/snippet}
  </SettingsHeader>

  <FacetBar items={all} {filter} onchange={change} label="Search settings" placeholder="Search settings: text size, Claude key, backup…">
    {#if !found}<label>Arrange by <select data-testid="arrange" value={by} onchange={(e) => arrange(e.currentTarget.value as FacetKind)}><option value="feature">what it is for</option><option value="provider">who provides it</option></select></label>{/if}
  </FacetBar>

  <p class="count" role="status">{#if !shown.length}No setting here matches.{:else if found}{shown.length} of {all.length} settings{/if}</p>

  {#each groups as g (g.key)}
    {@const shownNow = isOpen(g.key)}
    <section class="group" data-testid="group-{g.key}">
      {#if g.label}
        <h2><button type="button" class="group-head" aria-expanded={shownNow} onclick={() => toggle(g.key)}>
          <span class="group-name">{g.label}</span>
          {#if !shownNow}<span class="peek">{g.items.map((e) => e.name).join(', ')}</span>{/if}
          <span class="n">{g.items.length}</span>
        </button></h2>
      {/if}
      {#if shownNow}
        <ul>
          {#each g.items as e (e.id)}
            {@const key = `${g.key}:${e.id}`}
            <li id={home.get(e.id) === g.key ? e.id : undefined} data-testid="setting" data-setting={e.id}>
              {#snippet line()}
                <span class="name">{e.name}</span>
                {#if e.state}<span class="state" class:ok={e.setUp} class:warn={e.warn}>{e.warn ? '⚠ ' : ''}{e.state}</span>{/if}
                <span class="summary">{e.summary}{#if found}<br /><span class="where">{alsoIn(e)}</span>{/if}</span>
              {/snippet}
              {#if e.href}
                <a class="setting" href={e.href}>{@render line()}<span class="mark" aria-hidden="true">→</span></a>
              {:else if e.panel}
                <button type="button" class="setting" aria-expanded={open === key} onclick={() => { keep(e.id); open = open === key ? null : key; }}>{@render line()}<span class="mark" aria-hidden="true">{open === key ? '−' : '+'}</span></button>
                {#if open === key}
                  <div class="panel" role="group" aria-label={e.name}>
                    {#if e.panel.in === 'mode'}<AiMode />
                    {:else if e.panel.in === 'job'}<AiJob f={aiFeature(e.panel.section as AiFeatureId)} />
                    {:else if e.panel.in === 'model'}<ModelSettings section={e.panel.section!} />
                    {:else if e.panel.in === 'connection'}<ConnectionSettings section={e.panel.section!} />
                    {:else if e.panel.in === 'space'}<SpaceSettings section={e.panel.section as SpaceSection} />
                    {:else if e.panel.in === 'shelly'}<ShellySettings section={e.panel.section!} />
                    {:else if e.panel.in === 'signing'}<SigningKeyCard />
                    {:else if e.panel.in === 'publishing'}<PublishingSettings />
                    {:else if e.panel.in === 'check'}<TripleCheckSettings />{/if}
                  </div>
                {/if}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/each}

  {#if elsewhere.length}
    <section class="elsewhere" aria-labelledby="elsewhere" data-testid="elsewhere">
      <h2 id="elsewhere">Not added yet</h2>
      <ul>
        {#each elsewhere.slice(0, 6) as i (i.id)}
          <li><a class="setting" href="/settings/plugins#{i.id}"><span class="name">{i.name}</span><span class="summary">{i.summary}</span><span class="mark" aria-hidden="true">→</span></a></li>
        {/each}
      </ul>
      {#if elsewhere.length > 6}<p class="count"><a href="/settings/plugins?{filterTo(filter)}">All {elsewhere.length} in Discover</a></p>{/if}
    </section>
  {/if}

  <footer>
    <a href="https://github.com/Data-Insight-Solutions/Reckons.AI" target="_blank" rel="noopener noreferrer">★ GitHub</a>
    <a href="https://www.paypal.com/ncp/payment/KH5J484QMVFS2" target="_blank" rel="noopener noreferrer">☕ Buy me a coffee</a>
    <p>Reckons.AI is free, open source, and self-funded.</p>
  </footer>
</main>

<style>
  main { max-width: 860px; margin: 0 auto; color: var(--ink); }
  .gallery { display: inline-flex; align-items: center; font-size: 0.88rem; color: var(--accent); }
  .count { min-height: 1.2rem; margin: 0 0 0.5rem; font-size: 0.84rem; color: var(--muted); }
  .group { margin-bottom: 0.5rem; }
  h2 { margin: 0; font-size: 1rem; }
  .elsewhere { margin-top: 1.5rem; }
  .elsewhere h2 { margin-bottom: 0.5rem; }
  .elsewhere .count a { color: var(--accent); }
  .group-head { display: grid; grid-template-columns: 13.5rem 1fr auto; align-items: baseline; gap: 0.9rem; width: 100%; padding: 0.8rem 1rem; font: inherit; text-align: left; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); cursor: pointer; }
  .group-head[aria-expanded='true'] { grid-template-columns: 1fr auto; background: none; border-color: transparent; padding: 0.8rem 0.25rem 0.4rem; }
  .group-head:hover { border-color: var(--accent); }
  .group-name { font-weight: 600; }
  .peek { overflow: hidden; font-size: 0.82rem; font-weight: 400; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
  .n { font-size: 0.8rem; font-weight: 400; color: var(--muted); }
  ul { margin: 0 0 1rem; padding: 0; list-style: none; background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); }
  li { scroll-margin-top: 5rem; }
  li + li { border-top: 1px solid var(--line); }
  .setting { display: grid; grid-template-columns: 1fr auto 1.2rem; align-items: baseline; gap: 0.1rem 0.8rem; width: 100%; box-sizing: border-box; padding: 0.7rem 1rem; font: inherit; text-align: left; text-decoration: none; color: var(--ink); background: none; border: none; cursor: pointer; }
  .setting:hover .name { color: var(--accent); }
  .setting:focus-visible, .group-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .name { grid-column: 1; font-size: 0.94rem; }
  .state { grid-column: 2; font-size: 0.78rem; color: var(--muted); }
  .state.ok { color: var(--ok); }
  .state.warn { color: var(--warn, var(--ink)); }
  .mark { grid-column: 3; grid-row: 1; color: var(--muted); text-align: right; }
  .summary { grid-column: 1 / 3; font-size: 0.82rem; line-height: 1.5; color: var(--muted); }
  .where { font-size: 0.76rem; }
  .panel { padding: 0.4rem 1rem 1.2rem; overflow-wrap: anywhere; }
  /* These two are cards elsewhere; here the row already names and frames them. */
  .panel > :global(section.card) { margin: 0; padding: 0; background: none; border: none; }
  .panel > :global(section.card > h3:first-child) { display: none; }
  footer { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.4rem 1.2rem; margin-top: 2rem; padding: 1.2rem 0; font-size: 0.82rem; border-top: 1px solid var(--line); }
  footer a { color: var(--accent); }
  footer p { flex-basis: 100%; margin: 0; text-align: center; color: var(--muted); }
  @media (max-width: 640px) {
    .group-head { grid-template-columns: 1fr auto; }
    .peek { grid-row: 2; grid-column: 1 / 3; }
    .state { grid-column: 1 / 3; grid-row: 2; }
    .setting { min-height: 44px; }
  }
  @media (pointer: coarse) { .gallery { min-height: 44px; } }
</style>

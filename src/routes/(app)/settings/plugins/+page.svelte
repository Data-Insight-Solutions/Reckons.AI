<script lang="ts">
  /**
   * The plugin gallery (F296, F334): every optional part, whoever makes it: plugins, the jobs AI may
   * do, and the AI providers. Each says what it is for, what it sends and what it needs before it
   * works. It is found from the settings page and is not the settings page.
   *
   * Matt, 2026-12-29: "Plugins is not what I want yet. The plugin gallery is coming along fine but
   * would need to contain filter-able multitudes of providers and features". And 2026-12-09, for the
   * two-document compare: "the plugin is required"; it opens here, in place.
   */
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import FacetBar, { filterFrom, filterTo } from '$lib/components/FacetBar.svelte';
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import TwoSourceCompare from '$lib/components/TwoSourceCompare.svelte';
  import AiJob from '$lib/components/settings/AiJob.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { CORE_DEPENDENCIES, dependenciesOf } from '$lib/plugins/dependencies';
  import { filterFacets, type FacetFilter } from '$lib/plugins/facets';
  import { GALLERY_KINDS, galleryItems, type GalleryKind } from '$lib/plugins/gallery';
  import { LOCALITY_LABELS } from '$lib/plugins/library';

  const WITHOUT_AI = [
    'Keep sources: documents, web pages, notes and pictures',
    'Write statements, link them and check where each came from',
    'Sort into sets, canvas, timeline and lists',
    'Search, compare, review and undo',
    'Back up, share and take everything with you',
  ];

  const kindFrom = (v: string | null) => (v && Object.hasOwn(GALLERY_KINDS, v) ? (v as GalleryKind) : undefined);
  let filter = $state<FacetFilter>(filterFrom(page.url.searchParams));
  let kind = $state<GalleryKind | undefined>(kindFrom(page.url.searchParams.get('kind')));
  let compareOpen = $state(false);

  const all = $derived(galleryItems(settings()));
  const ofKind = $derived(kind ? all.filter((i) => i.kind === kind) : all);
  const visible = $derived(filterFacets(ofKind, filter));

  function save() {
    const q = filterTo(filter);
    if (kind) q.set('kind', kind);
    void goto(`/settings/plugins${q.size ? `?${q}` : ''}`, { shallow: true, replace: true });
  }
  function change(f: FacetFilter) { if (!Object.keys(f).length) kind = undefined; filter = f; save(); }
  afterNavigate(({ to }) => { if (to) { filter = filterFrom(to.url.searchParams); kind = kindFrom(to.url.searchParams.get('kind')); } });
</script>

<svelte:head><title>Plugin gallery — Reckons.AI</title></svelte:head>
<main>
  <SettingsHeader title="Plugin gallery" />
  <p class="lead">Reckons.AI works by itself. Everything here is extra: see first what it does, what it sends and what it needs.</p>

  <FacetBar items={ofKind} {filter} onchange={change} label="Search plugins" placeholder="Search by name, use or company">
    <label>Kind <select data-testid="gallery-kind" value={kind ?? ''} onchange={(e) => { kind = kindFrom(e.currentTarget.value); save(); }}>
      <option value="">any</option>
      {#each Object.entries(GALLERY_KINDS) as [k, name] (k)}<option value={k}>{name}</option>{/each}
    </select></label>
  </FacetBar>
  <p class="note" role="status">{visible.length ? `${visible.length} of ${all.length}` : 'Nothing matches. Try another word, or clear the filters.'}</p>

  <section aria-label="Plugins">
    <div class="cards">
      {#each visible as item (item.id)}
        {#if item.job}
          <article class="card plugin" data-testid="gallery-{item.id}">
            <div class="head"><h3>{item.name}</h3><span class="tag">job for AI</span></div>
            <p class="why">{item.summary}</p>
            <AiJob f={item.job} />
          </article>
        {:else if item.model}
          {@const m = item.model}
          <article class="card plugin" data-testid="gallery-{item.id}">
            <div class="head">
              <h3>{m.name}</h3>
              <span class="tag">AI provider</span><span class="tag">{LOCALITY_LABELS[m.locality]}</span>
              {#if item.setUp}<span class="tag ok">in use or set up</span>{/if}
            </div>
            <p class="why">Runs models made by: {m.maker}</p>
            <p class="note"><strong>Your text goes:</strong> {m.goes}</p>
            <p class="note"><strong>Cost:</strong> {m.cost}</p>
            <p class="warn">⚠ {m.needs}</p>
            <a class="open" href="/settings#s-{m.id}">Set it up →</a>
          </article>
        {:else if item.plugin}
          {@const p = item.plugin}
          {@const packages = dependenciesOf(p.id)}
          <article class="card plugin" data-testid={`plugin-card-${p.id}`}>
            <div class="head">
              <h3>{p.name}</h3>
              <span class="tag">{LOCALITY_LABELS[p.locality]}</span>
              {#if item.setUp}<span class="tag ok">set up</span>{/if}
            </div>
            <p class="why">{p.summary}</p>
            {#if p.sends}<p class="note"><strong>Sends:</strong> {p.sends}</p>{/if}
            {#each p.needs ?? [] as need (need.text)}<p class="warn">⚠ {need.text}</p>{/each}
            {#if packages.length}
              <details>
                <summary>Adds {packages.length} package{packages.length === 1 ? '' : 's'}</summary>
                <ul class="deps">
                  {#each packages as d (d.name)}
                    <li><strong>{d.name}</strong> <span class="tag">{d.license}</span><br />{d.does} {d.browserKb ? `At most ${d.browserKb} KB to download, only when it is used.` : 'Loads only when it is used.'} {d.installMb} MB if you install the code yourself.{#if d.note}<br /><span class="warn">⚠ {d.note}</span>{/if}</li>
                  {/each}
                </ul>
              </details>
            {/if}
            {#if p.settingsHref}<a class="open" href={p.settingsHref}>Set it up →</a>{/if}
            {#if p.panel}
              <button type="button" class="openbtn" data-testid="plugin-open-two-source-compare" aria-expanded={compareOpen} onclick={() => (compareOpen = !compareOpen)}>{compareOpen ? 'Close' : 'Compare two documents'}</button>
              {#if compareOpen}<div class="panel"><TwoSourceCompare /></div>{/if}
            {/if}
          </article>
        {/if}
      {/each}
    </div>
  </section>

  <section class="card" aria-labelledby="core-title">
    <h2 id="core-title">Always here, with no AI</h2>
    <ul class="core">{#each WITHOUT_AI as line (line)}<li>{line}</li>{/each}</ul>
    <details data-testid="core-dependencies">
      <summary>What the core is built on ({CORE_DEPENDENCIES.length} open packages)</summary>
      <p class="note">Each is here because something above stops working without it. None of them is an AI, and none sends anything.</p>
      <ul class="deps">
        {#each CORE_DEPENDENCIES as d (d.name)}
          <li><strong>{d.name}</strong> <span class="tag">{d.license}</span><br />{d.does}{#if d.browserKb}{' '}At most {d.browserKb} KB to download.{/if}{#if d.note}<br /><span class="warn">⚠ {d.note}</span>{/if}</li>
        {/each}
      </ul>
    </details>
  </section>
</main>

<style>
  main { color: var(--ink); }
  section { margin-bottom: 1.75rem; scroll-margin-top: 5rem; }
  .lead { max-width: 65ch; font-size: 0.95rem; line-height: 1.6; color: var(--ink-2); }
  .card { padding: 1.1rem 1.25rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); }
  h2 { margin: 0 0 0.7rem; font-size: 1.05rem; color: var(--ink); }
  h3 { margin: 0; font-size: 1rem; }
  a { color: var(--accent); }
  .core { margin: 0; padding-left: 1.1rem; font-size: 0.88rem; line-height: 1.7; color: var(--ink-2); }
  .cards { display: grid; gap: 0.75rem; }
  .plugin { display: flex; flex-direction: column; align-items: flex-start; gap: 0.35rem; }
  .plugin > * { max-width: 100%; }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; width: 100%; }
  .tag { padding: 0.1rem 0.45rem; font-size: 0.72rem; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; }
  .tag.ok { color: var(--ok); border-color: var(--ok); }
  .why { margin: 0; font-size: 0.9rem; line-height: 1.55; color: var(--ink-2); }
  .note { margin: 0.35rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  .warn { margin: 0.2rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--warn, var(--ink)); }
  summary { padding: 0.35rem 0; font-size: 0.84rem; color: var(--accent); cursor: pointer; }
  .deps { display: grid; gap: 0.6rem; margin: 0.4rem 0; padding: 0; list-style: none; font-size: 0.84rem; line-height: 1.5; color: var(--ink-2); }
  .open { font-size: 0.86rem; }
  .openbtn { padding: 0.5rem 0.9rem; color: var(--accent); background: var(--accent-soft); border: 1px solid var(--accent); border-radius: var(--rad-sm); cursor: pointer; }
  .panel { width: 100%; margin-top: 0.8rem; }
  @media (pointer: coarse) { .open, summary, .openbtn { min-height: 44px; } .open { display: inline-flex; align-items: center; } }
</style>

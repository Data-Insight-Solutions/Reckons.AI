<script lang="ts">
  /**
   * Discover (F296, F334.5): every optional part, whoever makes it: plugins, the jobs AI may do, and
   * the AI providers. Each says what it is for, what it sends, what it needs and, once the person
   * lets the page look, whether this device has that. Adding one puts its settings on /settings.
   *
   * Matt, 2026-12-29: "Plugins is not what I want yet. The plugin gallery is coming along fine but
   * would need to contain filter-able multitudes of providers and features", then "the registry would
   * be like a Discover new plugins ... Alternative services should be presented and warnings about
   * device compatibility clear and accurate after allowing device scan". And 2026-12-09, for the
   * two-document compare: "the plugin is required"; it opens here, in place.
   */
  import { onMount, tick } from 'svelte';
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import FacetBar, { filterFrom, filterTo } from '$lib/components/FacetBar.svelte';
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import TwoSourceCompare from '$lib/components/TwoSourceCompare.svelte';
  import DeviceCheck from '$lib/components/DeviceCheck.svelte';
  import { byHand, settings } from '$lib/stores/settings.svelte';
  import { addPlugin, deviceFacts, installed, removalOf, removePlugin } from '$lib/stores/plugins.svelte';
  import { CORE_DEPENDENCIES, dependenciesOf } from '$lib/plugins/dependencies';
  import { filterFacets, type FacetFilter } from '$lib/plugins/facets';
  import { GALLERY_KINDS, galleryItems, type GalleryItem, type GalleryKind } from '$lib/plugins/gallery';
  import { LOCALITY_LABELS } from '$lib/plugins/library';
  import { VERDICT_LABELS, alternatives, verdict } from '$lib/plugins/requirements';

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

  /** Only what this device can do. Off until it has been checked. */
  let fits = $state(false);
  /** The one whose removal is being confirmed. */
  let removing = $state<string | null>(null);

  const device = $derived(deviceFacts());
  // Here, "set up" means added.
  const all = $derived(galleryItems(settings()).map((i) => ({ ...i, setUp: installed(i.id) })));
  const ofKind = $derived(all.filter((i) => (!kind || i.kind === kind) && (!fits || !device || verdict(i.requires, device).answer !== 'no')));
  const visible = $derived(filterFacets(ofKind, filter));

  const settingsOf = (i: GalleryItem) => i.job ? `/settings#job-${i.job.id}` : i.model ? `/settings#s-${i.model.id}` : i.plugin?.settingsHref;
  const sends = (i: GalleryItem) => (i.job ? undefined : i.model ? i.model.goes : i.plugin?.sends);
  /** What a scan cannot see: an account, a price, a download, a radio. */
  const needs = (i: GalleryItem) => (i.model ? [i.model.needs] : i.plugin?.needs?.map((n) => n.text) ?? []);

  function remove(id: string) {
    if (removalOf(id).loses && removing !== id) { removing = id; return; }
    removing = null;
    void removePlugin(id);
  }

  function save() {
    const q = filterTo(filter);
    if (kind) q.set('kind', kind);
    void goto(`/settings/plugins${q.size ? `?${q}` : ''}`, { shallow: true, replace: true });
  }
  function change(f: FacetFilter) { if (!Object.keys(f).length) { kind = undefined; fits = false; } filter = f; save(); }
  async function show(id: string) {
    filter = {}; kind = undefined; fits = false;
    await tick();
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }
  function arrive(url: { hash: string; searchParams: Pick<URLSearchParams, 'get' | 'has'> }) {
    filter = filterFrom(url.searchParams);
    kind = kindFrom(url.searchParams.get('kind'));
    if (url.hash) void show(decodeURIComponent(url.hash.slice(1)));
  }
  onMount(() => arrive(page.url));
  afterNavigate(({ to, type }) => { if (to && type !== 'enter') arrive(to.url); });
</script>

<svelte:head><title>Discover plugins — Reckons.AI</title></svelte:head>
<svelte:window onhashchange={() => arrive(new URL(location.href))} />
<main>
  <SettingsHeader title="Discover plugins" />
  <p class="lead">Reckons.AI works by itself. Everything here is extra: see first what it does, what it sends and what it needs. What you add shows up in your settings.</p>

  <DeviceCheck />

  <FacetBar items={ofKind} {filter} onchange={change} label="Search plugins" placeholder="Search by name, use or company" setLabel="Only what I have">
    <label>Kind <select data-testid="gallery-kind" value={kind ?? ''} onchange={(e) => { kind = kindFrom(e.currentTarget.value); save(); }}>
      <option value="">any</option>
      {#each Object.entries(GALLERY_KINDS) as [k, name] (k)}<option value={k}>{name}</option>{/each}
    </select></label>
    {#if device}<label class="check"><input type="checkbox" data-testid="fits" bind:checked={fits} /> Hide what cannot work here</label>{/if}
  </FacetBar>
  <p class="note" role="status">{visible.length ? `${visible.length} of ${all.length}` : 'Nothing matches. Try another word, or clear the filters.'}</p>

  <section aria-label="Plugins">
    <div class="cards">
      {#each visible as i (i.id)}
        {@const v = device ? verdict(i.requires, device) : null}
        {@const others = alternatives(i, all, device)}
        {@const packages = i.plugin ? dependenciesOf(i.plugin.id) : []}
        {@const href = settingsOf(i)}
        <article id={i.id} class="card plugin" data-testid="plugin-{i.id}">
          <div class="head">
            <h3>{i.name}</h3>
            {#if i.job}<span class="tag">job for AI</span>{:else if i.model}<span class="tag">AI provider</span>{/if}
            {#if i.locality}<span class="tag">{LOCALITY_LABELS[i.locality]}</span>{/if}
          </div>
          <p class="why">{i.summary}</p>
          {#if sends(i)}<p class="note"><strong>{i.model ? 'Your text goes:' : 'Sends:'}</strong> {sends(i)}</p>{/if}
          {#if i.plugin?.cost}<p class="note"><strong>Cost:</strong> {i.plugin.cost}</p>{/if}
          {#if i.model}<p class="note"><strong>Made by:</strong> {i.model.maker} <strong>Cost:</strong> {i.model.cost}</p>{/if}
          {#if i.job}<p class="note"><strong>Without it:</strong> {i.job.byHand}</p>{/if}

          {#if i.requires?.length}
            <div class="fit" data-answer={v?.answer ?? 'unchecked'} data-testid="fit">
              <p>{#if v}<strong>{{ yes: '✓', no: '✗', missing: '○', unknown: '?' }[v.answer]} {VERDICT_LABELS[v.answer]}</strong>{:else}<strong>Needs on this device</strong>{/if}</p>
              <ul>
                {#if v}
                  {#each v.lines as l (l.text)}<li class={l.answer}><span aria-label={{ yes: 'yes', no: 'no', missing: 'not yet', unknown: 'not known' }[l.answer]}>{{ yes: '✓', no: '✗', missing: '○', unknown: '?' }[l.answer]}</span> {l.text}.{#if l.why}{' '}<span class="because">{l.why}</span>{/if}</li>{/each}
                {:else}
                  {#each i.requires as r (r.text)}<li><span aria-hidden="true">·</span> {r.text}.</li>{/each}
                {/if}
              </ul>
            </div>
          {/if}
          {#each needs(i) as need (need)}<p class="warn">⚠ {need}</p>{/each}

          {#if others.length}
            <p class="note" data-testid="instead"><strong>{v && v.answer !== 'yes' ? 'Instead, you could use:' : 'Does the same job:'}</strong>
              {#each others as o, n (o.id)}{n ? ', ' : ' '}<a href="#{o.id}">{o.name}</a>{/each}</p>
          {:else if v?.answer === 'no' && i.gives}
            <p class="note" data-testid="instead">Nothing else here does this yet.</p>
          {/if}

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

          <div class="acts">
            {#if i.included}
              <span class="have">Part of the app. It loads when you use it.</span>
              {#if href}<a href={href}>Its settings</a>{/if}
            {:else if i.setUp}
              {@const r = removalOf(i.id)}
              <span class="have ok">✓ Added</span>
              {#if i.guide && v?.answer !== 'yes'}<a href={i.guide.href}>{i.guide.label}</a>{/if}
              {#if href}<a href={href}>Its settings</a>{/if}
              {#if i.plugin?.use}<a href={i.plugin.use.href}>{i.plugin.use.label}</a>{/if}
              {#if removing === i.id}
                <span role="alert">{r.loses}</span>
                <button type="button" class="danger" onclick={() => remove(i.id)}>Remove it</button>
                <button type="button" onclick={() => (removing = null)}>Keep it</button>
              {:else if r.blocked}
                <span class="note">{r.blocked}</span>
              {:else}
                <button type="button" onclick={() => remove(i.id)}>Remove</button>
              {/if}
            {:else}
              <button type="button" class="add" onclick={() => addPlugin(i.id)}>{v?.answer === 'no' ? 'Add anyway' : 'Add'}</button>
              {#if i.guide}<a href={i.guide.href}>{i.guide.label}</a>{/if}
            {/if}
            {#if i.job && byHand()}<span class="note">Nothing runs while this space uses <a href="/settings#ai-mode">no AI</a>.</span>{/if}
          </div>
          {#if i.plugin?.panel && i.setUp}
            <button type="button" class="add" data-testid="plugin-open-two-source-compare" aria-expanded={compareOpen} onclick={() => (compareOpen = !compareOpen)}>{compareOpen ? 'Close' : 'Compare two documents'}</button>
            {#if compareOpen}<div class="panel"><TwoSourceCompare /></div>{/if}
          {/if}
        </article>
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
  .why { margin: 0; font-size: 0.9rem; line-height: 1.55; color: var(--ink-2); }
  .note { margin: 0.35rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  .warn { margin: 0.2rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--warn, var(--ink)); }
  summary { padding: 0.35rem 0; font-size: 0.84rem; color: var(--accent); cursor: pointer; }
  .deps { display: grid; gap: 0.6rem; margin: 0.4rem 0; padding: 0; list-style: none; font-size: 0.84rem; line-height: 1.5; color: var(--ink-2); }
  .panel { width: 100%; margin-top: 0.8rem; }
  .plugin { scroll-margin-top: 1rem; }
  .fit { width: 100%; box-sizing: border-box; margin: 0.3rem 0; padding: 0.55rem 0.8rem; font-size: 0.84rem; line-height: 1.55; background: var(--surface-2); border-left: 3px solid var(--line); border-radius: var(--rad-sm); }
  .fit[data-answer='yes'] { border-color: var(--ok); }
  .fit[data-answer='no'] { border-color: var(--danger, #e5484d); }
  .fit[data-answer='missing'], .fit[data-answer='unknown'] { border-color: var(--warn, #e0a33a); }
  .fit p { margin: 0; color: var(--ink); }
  .fit ul { margin: 0.2rem 0 0; padding: 0; list-style: none; color: var(--ink-2); }
  .because { color: var(--muted); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin-top: 0.4rem; font-size: 0.86rem; }
  .acts button, .add { padding: 0.4rem 0.95rem; font-size: 0.86rem; color: var(--ink-2); background: none; border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .add, .acts .add { color: var(--accent); background: var(--accent-soft); border-color: var(--accent); }
  .acts .danger { color: var(--danger, #e5484d); border-color: currentColor; }
  .have { color: var(--muted); }
  .have.ok { color: var(--ok); }
  @media (pointer: coarse) { .acts a, .acts button, .add, summary { min-height: 44px; } .acts a { display: inline-flex; align-items: center; } }
</style>

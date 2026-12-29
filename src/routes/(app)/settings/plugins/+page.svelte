<script lang="ts">
  /**
   * The settings home (F334, on F296.1's library): what always works, what AI may do here, and every
   * other optional part, each with its reason, what it sends and what it needs before it works.
   *
   * Matt, 2026-12-29: "the plugin framework is core, core AI features like ingest are a plugin that
   * is optional, No AI mode is clear ... clear reasons for the AI use". And 2026-12-09, for the
   * two-document compare: "the plugin is required"; it opens here, in place.
   */
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import TwoSourceCompare from '$lib/components/TwoSourceCompare.svelte';
  import ProviderPicker from '$lib/components/ProviderPicker.svelte';
  import { aiOn, byHand, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { startScheduler } from '$lib/stores/auto-analyze.svelte';
  import { AI_FEATURES, aiFeature, backendFor, withAiFeature, type AiFeature } from '$lib/plugins/ai-features';
  import { modelProvider, providerHasKey } from '$lib/plugins/model-providers';
  import { CORE_DEPENDENCIES, dependenciesOf } from '$lib/plugins/dependencies';
  import { integrations } from '$lib/device/integrations';
  import { KIND_LABELS, LOCALITY_LABELS, PLUGINS, filterPlugins, type PluginKind, type PluginLocality } from '$lib/plugins/library';

  const WITHOUT_AI = [
    'Keep sources: documents, web pages, notes and pictures',
    'Write statements, link them and check where each came from',
    'Sort into sets, canvas, timeline and lists',
    'Search, compare, review and undo',
    'Back up, share and take everything with you',
  ];

  let text = $state('');
  let kind = $state<PluginKind | undefined>(undefined);
  let locality = $state<PluginLocality | undefined>(undefined);
  let compareOpen = $state(false);

  const visible = $derived(filterPlugins(PLUGINS, { kind, locality, text }));
  const kinds = Object.keys(KIND_LABELS) as PluginKind[];
  const localities = Object.keys(LOCALITY_LABELS) as PluginLocality[];
  const setUp = $derived(new Map(integrations(settings()).map((i) => [i.id, i.configured])));
  const onCount = $derived(AI_FEATURES.filter((f) => aiOn(f.id)).length);

  const doer = (f: AiFeature) => modelProvider(backendFor(settings(), f.id));
  async function schedule(patch: Parameters<typeof updateSettings>[0]) { await updateSettings(patch); startScheduler(); }
</script>

<svelte:head><title>Plugins — Reckons.AI</title></svelte:head>
<main>
  <SettingsHeader title="Plugins" />
  <p class="lead">Reckons.AI works by itself. Everything on this page is extra: turn on what you want, and see first what it does, what it sends and what it needs.</p>

  <section class="card" aria-labelledby="ai-title">
    <h2 id="ai-title">AI in this space</h2>
    <div class="modes" role="radiogroup" aria-labelledby="ai-title">
      <label class="mode" class:chosen={byHand()}>
        <input type="radio" name="ai-mode" checked={byHand()} onchange={() => updateSettings({ byHandMode: true })} data-testid="ai-mode-off" />
        <span><strong>No AI</strong><br />You do the reading and writing. No AI reads, suggests or summarizes anything, and none is downloaded.</span>
      </label>
      <label class="mode" class:chosen={!byHand()}>
        <input type="radio" name="ai-mode" checked={!byHand()} onchange={() => updateSettings({ byHandMode: undefined })} data-testid="ai-mode-on" />
        <span><strong>AI where I allow it</strong><br />Only the jobs switched on below. What it writes waits for your review.</span>
      </label>
    </div>
    <p class="note">This is for this space only. Three things you start yourself still work with No AI, because they only change the form of your own words: dictation, reading aloud, and reading printed text in a photo.</p>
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

  <section id="ai-jobs" aria-labelledby="jobs-title">
    <h2 id="jobs-title">What AI may do <span class="count">{byHand() ? 'all off' : `${onCount} of ${AI_FEATURES.length} on`}</span></h2>
    {#if byHand()}<p class="note">These are off because this space uses no AI. Each one says how to do the same thing yourself.</p>{/if}
    <div class="cards">
      {#each AI_FEATURES as f (f.id)}
        {@const on = aiOn(f.id)}
        {@const p = doer(f)}
        <article class="card plugin" class:off={!on} data-testid={`ai-feature-${f.id}`}>
          <div class="head">
            <h3 id="f-{f.id}">{f.name}</h3>
            <label class="switch"><input type="checkbox" role="switch" aria-labelledby="f-{f.id}" checked={on} disabled={byHand()}
              onchange={(e) => updateSettings({ aiFeaturesOff: withAiFeature(settings(), f.id, e.currentTarget.checked) })} /><span aria-hidden="true">{on ? 'on' : 'off'}</span></label>
          </div>
          <p class="why">{f.why}</p>
          {#if on}
            <dl>
              <dt>It is shown</dt><dd>{f.shown}</dd>
              <dt>It runs</dt><dd>{f.runs}</dd>
              <dt>Done by</dt>
              <dd>
                {#if f.field}
                  <ProviderPicker label={`Who does “${f.name}”`} value={String(settings()[f.field] ?? (f.inherits ? '' : settings().preferredBackend))}
                    inherit={f.inherits ? aiFeature(f.inherits).name : undefined}
                    onchange={(v) => updateSettings({ [f.field!]: v || undefined })} />
                  {#if p}<span class="note goes">{p.goes} <a href="/settings/models#s-{p.id}">About {p.name}</a></span>{/if}
                {:else}
                  <a href="https://huggingface.co/{f.fixedModel}" target="_blank" rel="noopener">{f.fixedModel} ↗</a>
                  <span class="note goes">Made by the Beijing Academy of Artificial Intelligence, MIT license. A 33 MB download, once.</span>
                {/if}
              </dd>
            </dl>
            {#if p && !providerHasKey(p, settings())}<p class="warn">⚠ {p.name} needs a key first. <a href="/settings/models#s-{p.id}">Add one</a>, or choose another.</p>{/if}
            {#if f.id === 'improve'}
              <div class="line">
                <label><input type="checkbox" checked={settings().autoAnalyzeOnImport ?? false} onchange={(e) => schedule({ autoAnalyzeOnImport: e.currentTarget.checked })} /> After each new source</label>
                <label>Every <input class="minutes" type="number" min="0" step="1" value={settings().autoAnalyzeIntervalMinutes ?? 0} onchange={(e) => schedule({ autoAnalyzeIntervalMinutes: Math.max(0, e.currentTarget.valueAsNumber || 0) })} /> minutes (0 is never)</label>
                <a href="/analyze">What it did before</a>
              </div>
              {#if p?.locality === 'cloud' && ((settings().autoAnalyzeIntervalMinutes ?? 0) > 0 || settings().autoAnalyzeOnImport)}<p class="warn">⚠ Each run sends the statements in this space to {p.name}, and may cost money.</p>{/if}
            {/if}
          {/if}
          <p class="note"><strong>Without it:</strong> {f.byHand}</p>
        </article>
      {/each}
    </div>
  </section>

  <section aria-labelledby="library-title">
    <h2 id="library-title">Everything else you can add</h2>
    <div class="filters">
      <input type="search" data-testid="plugin-filter-text" placeholder="Find by name or use" aria-label="Filter plugins by text" bind:value={text} />
      <div class="chips" role="group" aria-label="Filter by use">
        {#each kinds as k (k)}
          <button type="button" class="chip" class:active={kind === k} aria-pressed={kind === k} data-testid={`plugin-chip-${k}`} onclick={() => (kind = kind === k ? undefined : k)}>{KIND_LABELS[k]}</button>
        {/each}
      </div>
      <div class="chips" role="group" aria-label="Filter by where it runs">
        {#each localities as l (l)}
          <button type="button" class="chip" class:active={locality === l} aria-pressed={locality === l} data-testid={`plugin-chip-${l}`} onclick={() => (locality = locality === l ? undefined : l)}>{LOCALITY_LABELS[l]}</button>
        {/each}
      </div>
    </div>

    {#if visible.length === 0}<p class="note" role="status">No plugin matches those filters.</p>{/if}

    <div class="cards">
      {#each visible as p (p.id)}
        {@const packages = dependenciesOf(p.id)}
        <article class="card plugin" data-testid={`plugin-card-${p.id}`}>
          <div class="head">
            <h3>{p.name}</h3>
            <span class="tag">{LOCALITY_LABELS[p.locality]}</span>
            {#if p.integration && setUp.get(p.integration)}<span class="tag ok">set up</span>{/if}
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
      {/each}
    </div>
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
  .count { font-size: 0.8rem; font-weight: 400; color: var(--muted); }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  .mode { display: flex; align-items: baseline; gap: 0.7rem; padding: 0.9rem; font-size: 0.86rem; line-height: 1.55; color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad); cursor: pointer; }
  .mode.chosen { border-color: var(--accent); background: var(--accent-soft); }
  .mode strong { color: var(--ink); font-size: 0.95rem; }
  .mode:focus-within { outline: 2px solid var(--accent); }
  .core { margin: 0; padding-left: 1.1rem; font-size: 0.88rem; line-height: 1.7; color: var(--ink-2); }
  .cards { display: grid; gap: 0.75rem; }
  .plugin { display: flex; flex-direction: column; align-items: flex-start; gap: 0.35rem; }
  .plugin > * { max-width: 100%; }
  .plugin.off h3 { color: var(--muted); }
  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; width: 100%; }
  .switch { display: inline-flex; align-items: center; gap: 0.4rem; margin-left: auto; font-size: 0.8rem; color: var(--muted); cursor: pointer; }
  .switch input { width: 1.15rem; height: 1.15rem; accent-color: var(--accent); }
  .tag { padding: 0.1rem 0.45rem; font-size: 0.72rem; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; }
  .tag.ok { color: var(--ok); border-color: var(--ok); }
  .why { margin: 0; font-size: 0.9rem; line-height: 1.55; color: var(--ink-2); }
  .note { margin: 0.35rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  .goes { display: block; }
  .warn { margin: 0.2rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--warn, var(--ink)); }
  dl { display: grid; grid-template-columns: 6.5rem 1fr; gap: 0.3rem 0.9rem; width: 100%; margin: 0.4rem 0; font-size: 0.85rem; line-height: 1.5; }
  dt { color: var(--muted); }
  dd { min-width: 0; margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.2rem; font-size: 0.85rem; }
  .minutes { width: 4.5rem; padding: 0.3rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  summary { padding: 0.35rem 0; font-size: 0.84rem; color: var(--accent); cursor: pointer; }
  .deps { display: grid; gap: 0.6rem; margin: 0.4rem 0; padding: 0; list-style: none; font-size: 0.84rem; line-height: 1.5; color: var(--ink-2); }
  .filters { display: grid; gap: 0.6rem; margin-bottom: 1rem; }
  input[type='search'] { min-height: 40px; padding: 0.5rem 0.7rem; font: inherit; font-size: 0.9rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .chip { padding: 0.3rem 0.75rem; font-size: 0.8rem; color: var(--ink-2); background: var(--surface); border: 1px solid var(--line); border-radius: 999px; cursor: pointer; }
  .chip.active { color: var(--accent); background: var(--accent-soft); border-color: var(--accent); }
  .open { font-size: 0.86rem; }
  .openbtn { padding: 0.5rem 0.9rem; color: var(--accent); background: var(--accent-soft); border: 1px solid var(--accent); border-radius: var(--rad-sm); cursor: pointer; }
  .panel { width: 100%; margin-top: 0.8rem; }
  @media (max-width: 640px) {
    .modes, dl { grid-template-columns: 1fr; }
    dl { gap: 0.1rem; }
    dd { margin-bottom: 0.45rem; }
  }
  @media (pointer: coarse) { .chip, .open, summary, .openbtn { min-height: 44px; } .open { display: inline-flex; align-items: center; } .switch { min-height: 44px; } }
</style>

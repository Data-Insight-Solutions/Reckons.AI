<script lang="ts">
  /**
   * One AI model provider at a time, or who does the work (F334.2, F334.4): who makes it, where it
   * runs, where your text goes, what it costs and under what license, next to the key and model it
   * needs. Matt, 2026-12-29: "clear transparent sourcing of the AI models".
   */
  import { onMount } from 'svelte';
  import ProviderPicker from '$lib/components/ProviderPicker.svelte';
  import ModelCachePanel from '$lib/components/ModelCachePanel.svelte';
  import { byHand, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { sources } from '$lib/stores/kb.svelte';
  import { AI_FEATURES, aiFeatureEnabled, backendFor, type Backend } from '$lib/plugins/ai-features';
  import { BROWSER_MODELS, modelProvider, modelUse, providerHasKey, type ModelProvider } from '$lib/plugins/model-providers';
  import { describeOllamaModels, type OllamaModelFacts } from '$lib/ai-setup/ollama-facts';
  import type { SettingsRecord } from '$lib/storage/db';

  /** 'choice', 'use', 'files', or the id of a provider. */
  let { section }: { section: string } = $props();

  const provider = $derived(modelProvider(section));
  const jobsOf = (id: string) => AI_FEATURES.filter((f) => f.field && aiFeatureEnabled(settings(), f.id) && backendFor(settings(), f.id) === id);
  const used = $derived(modelUse(sources()));
  /** One name when every job is done by the same provider. */
  const everyone = $derived.by(() => {
    const all = new Set(AI_FEATURES.filter((f) => f.field).map((f) => backendFor(settings(), f.id)));
    return all.size === 1 ? modelProvider([...all][0]) : undefined;
  });

  async function useForAll(id: string) {
    const b = id as Backend;
    await updateSettings({
      preferredBackend: b, ingestBackend: b, analyzeBackend: b as SettingsRecord['analyzeBackend'], chatBackend: b as SettingsRecord['chatBackend'],
      diffSummaryBackend: undefined, mergeAnalysisBackend: undefined,
    });
  }

  let facts = $state<OllamaModelFacts[] | null | undefined>(undefined);
  const ollamaBase = $derived(settings().ollamaBaseUrl || 'http://localhost:11434');
  async function askOllama() { facts = undefined; facts = await describeOllamaModels(ollamaBase); }
  onMount(() => { if (section === 'ollama') void askOllama(); });

  const text = (field: keyof SettingsRecord) => String(settings()[field] ?? '');
  const put = (field: keyof SettingsRecord, value: string) => updateSettings({ [field]: value.trim() || undefined });
  const JOB_MODELS = [['ingest', 'reading sources'], ['analyze', 'suggestions'], ['chat', 'Shelly']] as const;
  const jobField = (p: ModelProvider, job: string) => `${p.id}${job[0].toUpperCase()}${job.slice(1)}Model` as keyof SettingsRecord;
</script>

{#if section === 'choice'}
<div data-testid="one-for-all">
  <div class="line">
    <span>Use one for everything:</span>
    <ProviderPicker label="Use one AI for everything" value={everyone?.id ?? ''} onchange={useForAll} />
  </div>
  {#if everyone && !providerHasKey(everyone, settings())}
    <p class="warn" role="status">⚠ {everyone.name} needs a key first. <a href="/settings#s-{everyone.id}">Add it</a>. Until then a small AI in this browser stands in, or nothing is read.</p>
  {:else if everyone}
    <p class="note">{everyone.goes}</p>
  {:else}
    <p class="note">Different jobs use different ones. Choose <a href="/settings?for=ai">job by job</a>, or pick one here for all of them.</p>
  {/if}
  <label class="line"><input type="checkbox" checked={settings().preferLocal ?? false} onchange={(e) => updateSettings({ preferLocal: e.currentTarget.checked || undefined })} />
    <span>Use Ollama whenever it is running, for any job I have not given to a particular AI.</span></label>
  <p class="note">New to this? <a href="/settings/local-ai">Set up an AI on this computer, step by step</a>.</p>
</div>
{:else if section === 'use'}
{#if used.length}
<div data-testid="model-use">
    <ul class="used">
      {#each used as u (u.provider + u.model)}
        <li><strong>{u.model}</strong> <span class="note">through {modelProvider(u.provider)?.name ?? u.provider}: {u.sources} source{u.sources === 1 ? '' : 's'}</span></li>
      {/each}
    </ul>
    <p class="note">Every statement also names its own source and model when you open it.</p>
</div>
{:else}
<p class="note">No AI has worked on this space.</p>
{/if}
{:else if section === 'files'}
<ModelCachePanel />
{:else if provider}
  {@const p = provider}
  {@const jobs = jobsOf(p.id)}
  {@const ready = providerHasKey(p, settings())}
  <div data-testid="provider-{p.id}">
    <p class="note">{#if byHand()}Not in use: AI is off in this space.{:else if jobs.length}In use for: {jobs.map((j) => j.name.toLowerCase()).join(', ')}.{:else}Not in use.{/if}</p>
    <dl>
      <dt>Made by</dt><dd>{p.maker}</dd>
      <dt>Your text goes</dt><dd>{p.goes}</dd>
      <dt>Cost</dt><dd>{p.cost}</dd>
      <dt>License</dt><dd>{p.license}</dd>
      <dt>Needs</dt><dd class:warn={p.keyField && !ready}>{p.keyField && ready ? '✓ A key is saved. ' : ''}{p.needs}</dd>
      {#if p.note}<dt>Know that</dt><dd>{p.note}</dd>{/if}
    </dl>
    <p class="links">{#each p.links as l (l.href)}<a href={l.href} target="_blank" rel="noopener">{l.label} ↗</a>{/each}</p>

    {#if p.keyField}
      <label class="field"><span>Key</span>
        <input type="password" autocomplete="off" placeholder={p.keyPlaceholder} value={text(p.keyField)} onchange={(e) => put(p.keyField!, e.currentTarget.value)} /></label>
      <p class="note">Kept in this browser, sent only to {p.name}, and left out of every file you share.</p>
    {/if}
    {#if p.id === 'ollama'}
      <label class="field"><span>Address</span>
        <input type="url" value={ollamaBase} onchange={async (e) => { await put('ollamaBaseUrl', e.currentTarget.value || 'http://localhost:11434'); void askOllama(); }} /></label>
    {/if}
    {#if p.id === 'wasm'}
      <fieldset class="picks">
        <legend>Model</legend>
        {#each BROWSER_MODELS as m (m.id)}
          <label class="pick"><input type="radio" name="browser-model" value={m.id} checked={settings().wasmModel === m.id} onchange={() => put('wasmModel', m.id)} />
            <span><strong>{m.name}</strong> by {m.maker}, {m.size}. {m.note} <a href="https://huggingface.co/{m.id}" target="_blank" rel="noopener">Its page ↗</a></span></label>
        {/each}
      </fieldset>
    {/if}
    {#if p.modelField}
      <label class="field"><span>{p.id === 'wasm' ? 'Or another model' : 'Model'}</span>
        <input type="text" list={p.id === 'ollama' ? 'ollama-installed' : undefined} placeholder={p.id === 'ollama' ? 'Automatic: the best one you have' : ''} value={text(p.modelField)} onchange={(e) => put(p.modelField!, e.currentTarget.value)} /></label>
    {/if}
    {#if p.id === 'ollama' || p.id === 'wasm'}
      <details>
        <summary>A different model for one job</summary>
        {#each JOB_MODELS as [job, name] (job)}
          <label class="field"><span>For {name}</span>
            <input type="text" list={p.id === 'ollama' ? 'ollama-installed' : undefined} placeholder="Same as above" value={text(jobField(p, job))} onchange={(e) => put(jobField(p, job), e.currentTarget.value)} /></label>
        {/each}
      </details>
    {/if}
    {#if p.id === 'ollama'}
      <div class="installed" aria-live="polite">
        {#if facts === undefined}<p class="note">Asking Ollama what it has…</p>
        {:else if facts === null}<p class="warn">⚠ Ollama did not answer at {ollamaBase}. <a href="/settings/local-ai">Find out why</a>, or <button type="button" onclick={askOllama}>try again</button>.</p>
        {:else if !facts.length}<p class="warn">⚠ Ollama is running, but has no model that can read text yet. <a href="/settings/local-ai">Get one</a>.</p>
        {:else}
          <p class="note">Installed on it now, in Ollama’s own words:</p>
          <datalist id="ollama-installed">{#each facts as m (m.name)}<option value={m.name}></option>{/each}</datalist>
          <ul class="used">{#each facts as m (m.name)}<li><strong>{m.name}</strong> <span class="note">{m.details}</span></li>{/each}</ul>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  a, button { color: var(--accent); }
  .installed button { padding: 0; background: none; border: none; font: inherit; text-decoration: underline; cursor: pointer; }
  .note { margin: 0.35rem 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  .warn { font-size: 0.85rem; line-height: 1.55; color: var(--warn, var(--ink)); }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin: 0.5rem 0; font-size: 0.88rem; }
  label.line { flex-wrap: nowrap; }
  dl { display: grid; grid-template-columns: 8.5rem 1fr; gap: 0.35rem 0.9rem; margin: 0.8rem 0; font-size: 0.86rem; line-height: 1.5; }
  dt { color: var(--muted); }
  dd { margin: 0; color: var(--ink-2); }
  .links { display: flex; flex-wrap: wrap; gap: 0.4rem 1.1rem; margin: 0.5rem 0; font-size: 0.84rem; }
  .field { display: grid; grid-template-columns: 8.5rem 1fr; align-items: center; gap: 0.9rem; margin: 0.5rem 0; font-size: 0.84rem; color: var(--muted); }
  .field input { width: 100%; min-width: 0; min-height: 36px; box-sizing: border-box; padding: 0.4rem 0.6rem; font-family: var(--font-mono); font-size: 0.82rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  .picks { margin: 0.6rem 0; padding: 0; border: none; }
  .picks legend { font-size: 0.84rem; color: var(--muted); }
  .pick { display: flex; align-items: baseline; gap: 0.6rem; padding: 0.3rem 0; font-size: 0.85rem; line-height: 1.5; }
  summary { padding: 0.4rem 0; font-size: 0.84rem; color: var(--accent); cursor: pointer; }
  .used { margin: 0.4rem 0; padding: 0; list-style: none; font-size: 0.86rem; }
  .used li { padding: 0.25rem 0; overflow-wrap: anywhere; }
  @media (max-width: 640px) {
    dl, .field { grid-template-columns: 1fr; gap: 0.15rem; }
    dd { margin-bottom: 0.5rem; }
  }
  @media (pointer: coarse) { .field input, summary, .pick { min-height: 44px; } }
</style>

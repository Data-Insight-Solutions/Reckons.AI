<script lang="ts">
  /**
   * One job AI may do in a space (F334.1): why, what it is shown, when it runs, who does it, and how
   * to do it without AI. The settings page and the plugin gallery both show this same control.
   */
  import ProviderPicker from '$lib/components/ProviderPicker.svelte';
  import { aiOn, byHand, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { startScheduler } from '$lib/stores/auto-analyze.svelte';
  import { aiFeature, backendFor, withAiFeature, type AiFeature } from '$lib/plugins/ai-features';
  import { modelProvider, providerHasKey } from '$lib/plugins/model-providers';

  let { f }: { f: AiFeature } = $props();
  const on = $derived(aiOn(f.id));
  const p = $derived(modelProvider(backendFor(settings(), f.id)));
  async function schedule(patch: Parameters<typeof updateSettings>[0]) { await updateSettings(patch); startScheduler(); }
</script>

<div class="job" data-testid={`ai-feature-${f.id}`}>
  <label class="switch"><input type="checkbox" role="switch" aria-label={f.name} checked={on} disabled={byHand()}
    onchange={(e) => updateSettings({ aiFeaturesOff: withAiFeature(settings(), f.id, e.currentTarget.checked) })} />
    <span aria-hidden="true">{on ? 'on' : 'off'}</span>{#if byHand()}<span>because this space uses <a href="/settings#ai-mode">no AI</a></span>{/if}</label>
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
          {#if p}<span class="note goes">{p.goes} <a href="/settings#s-{p.id}">About {p.name}</a></span>{/if}
        {:else}
          <a href="https://huggingface.co/{f.fixedModel}" target="_blank" rel="noopener">{f.fixedModel} ↗</a>
          <span class="note goes">Made by the Beijing Academy of Artificial Intelligence, MIT license. A 33 MB download, once.</span>
        {/if}
      </dd>
    </dl>
    {#if p && !providerHasKey(p, settings())}<p class="warn">⚠ {p.name} needs a key first. <a href="/settings#s-{p.id}">Add one</a>, or choose another.</p>{/if}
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
</div>

<style>
  .job { display: flex; flex-direction: column; align-items: flex-start; gap: 0.35rem; width: 100%; }
  .job > * { max-width: 100%; }
  a { color: var(--accent); }
  .switch { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; color: var(--muted); cursor: pointer; }
  .switch input { width: 1.15rem; height: 1.15rem; accent-color: var(--accent); }
  .note { margin: 0.35rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  .goes { display: block; }
  .warn { margin: 0.2rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--warn, var(--ink)); }
  dl { display: grid; grid-template-columns: 6.5rem 1fr; gap: 0.3rem 0.9rem; width: 100%; margin: 0.4rem 0; font-size: 0.85rem; line-height: 1.5; }
  dt { color: var(--muted); }
  dd { min-width: 0; margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
  .line { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.2rem; font-size: 0.85rem; }
  .minutes { width: 4.5rem; padding: 0.3rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  @media (max-width: 640px) { dl { grid-template-columns: 1fr; gap: 0.1rem; } dd { margin-bottom: 0.45rem; } }
  @media (pointer: coarse) { .switch { min-height: 44px; } }
</style>

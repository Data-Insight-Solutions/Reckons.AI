<script lang="ts">
  /**
   * The choice on a kept source (F333): "Simplify with AI" or "I'll do it by hand".
   *
   * It sits on the source, after the source is safe, so neither answer loses anything and neither is
   * final. "By hand" is a way of working, not one form: it turns AI off for the whole space (F333.1),
   * and the way back stays here. What AI writes waits in Review.
   */
  import { goto } from '$app/navigation';
  import { aiOn, settings, updateSettings } from '$lib/stores/settings.svelte';
  import AiOffNote from './AiOffNote.svelte';
  import { page } from '$app/state';
  import { reading, readWithAI, stopReading } from '$lib/stores/reading.svelte';
  import { chosenReader } from '$lib/ai-setup/reader';
  import type { Source } from '$lib/rdf/types';

  let { source, text, started, onhand } = $props<{
    source: Source; text: string;
    /** Statements exist already, so the choice shrinks to one quiet button. */
    started: boolean;
    onhand: () => void;
  }>();

  const reader = $derived(chosenReader(settings()));
  const setupHref = $derived(`/settings/local-ai?source=${encodeURIComponent(source.id)}`);
  const running = $derived(reading().id === source.id);
  let now = $state(Date.now());
  $effect(() => {
    if (!running) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  async function simplify() {
    if (!reader) { void goto(setupHref); return; }
    const id = source.id;
    const made = await readWithAI($state.snapshot(source), text);
    // Only someone still looking at this source is moved. For anyone else the statements wait in Review.
    if (made && page.url.pathname === '/' && page.url.searchParams.get('sel')?.endsWith(id)) {
      void goto(`/review?view=compare&source=${id}`);
    }
  }
</script>

{#if !aiOn('read')}
  <AiOffNote feature="read" />
{:else}
<div class="reading-choice" class:quiet={started}>
  {#if running}
    <p role="status">Reading “{source.title}”… {Math.max(0, Math.round((now - reading().startedAt) / 1000))}s</p>
    <button type="button" onclick={stopReading}>Stop</button>
  {:else}
    {#if !started}<p class="reading-choice-lead">What next?</p>{/if}
    <div class="reading-choice-row">
      <button type="button" class="ai" onclick={simplify} disabled={!!reading().id}>{reading().id ? 'Reading another source…' : 'Simplify with AI'}</button>
      {#if !started}
        <button type="button" onclick={() => { void updateSettings({ byHandMode: true }); onhand(); }}>I’ll do it by hand</button>
      {/if}
    </div>
    <p class="reading-choice-note">
      {#if reader}{reader.where}{' '}Its statements wait for your review. <a href={setupHref}>Change</a>
      {:else}No AI is set up yet. This opens a short guide.{/if}
      {#if !started}<br />By hand turns AI off in this space. You can turn it back on at any time.{/if}
    </p>
  {/if}
  {#if reading().failedId === source.id}
    <p class="reading-choice-error" role="alert">It was not read, and the source is still here. {reading().error} <a href={setupHref}>Check the AI setup</a></p>
  {/if}
</div>
{/if}

<style>
  .reading-choice { display: grid; gap: 0.4rem; margin: 0.6rem 0; padding: 0.7rem; border: 1px solid var(--accent); border-radius: var(--rad); }
  .reading-choice.quiet { border-color: var(--line); }
  .reading-choice p { margin: 0; font-size: 0.78rem; }
  .reading-choice-lead { color: var(--ink); }
  .reading-choice-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.5rem; }
  .reading-choice button { min-height: 44px; padding: 0.4rem 0.7rem; font-size: 0.82rem; background: var(--surface-2); color: var(--ink); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .reading-choice button:hover { border-color: var(--accent); }
  .reading-choice .reading-choice-note { color: var(--muted); font-size: 0.74rem; }
  .reading-choice .reading-choice-error { color: var(--danger, var(--ink)); overflow-wrap: anywhere; }
  .reading-choice a { color: var(--accent); }
</style>

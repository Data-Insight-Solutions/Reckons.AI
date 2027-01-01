<script lang="ts">
  /**
   * One quiet line wherever an AI feature would be: what is off, and the way back (F333.1, F334.1).
   * Two things can be off: all AI in this space, or only the job this screen would have used.
   */
  import { byHand, settings, updateSettings } from '$lib/stores/settings.svelte';
  import { aiFeature, withAiFeature, type AiFeatureId } from '$lib/plugins/ai-features';
  let { what = 'Nothing is read, suggested or analyzed for you.', feature }: { what?: string; feature?: AiFeatureId } = $props();
  const all = $derived(byHand());
  const one = $derived(feature ? aiFeature(feature) : null);
</script>

{#if all || !one}
  <p class="ai-off">AI is off in this space. {what} <button type="button" onclick={() => updateSettings({ byHandMode: undefined })}>Turn AI on</button></p>
{:else}
  <p class="ai-off">“{one.name}” is turned off in this space. <button type="button" onclick={() => updateSettings({ aiFeaturesOff: withAiFeature(settings(), one.id, true) })}>Turn it on</button></p>
{/if}

<style>
  .ai-off { margin: 0.6rem 0; font-size: 0.78rem; line-height: 1.6; color: var(--muted); }
  .ai-off button { padding: 0; min-height: 0; background: none; border: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
  @media (pointer: coarse) { .ai-off button { min-height: 44px; } }
</style>

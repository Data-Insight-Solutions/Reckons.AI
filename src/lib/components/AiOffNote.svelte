<script lang="ts">
  /** One quiet line wherever an AI feature would be: what is off, and the way back (F333.1). */
  import { updateSettings } from '$lib/stores/settings.svelte';
  let { what = 'Nothing is read, suggested or analyzed for you.' } = $props<{ what?: string }>();
</script>

<p class="ai-off">AI is off in this space. {what} <button type="button" onclick={() => updateSettings({ byHandMode: undefined })}>Turn AI on</button></p>

<style>
  .ai-off { margin: 0.6rem 0; font-size: 0.78rem; line-height: 1.6; color: var(--muted); }
  .ai-off button { padding: 0; min-height: 0; background: none; border: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
  @media (pointer: coarse) { .ai-off button { min-height: 44px; } }
</style>

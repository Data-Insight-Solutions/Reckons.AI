<script lang="ts">
  /** AI on or off for this space (F333.1). It wins over every single AI job. */
  import { byHand, updateSettings } from '$lib/stores/settings.svelte';
</script>

<div class="modes" role="radiogroup" aria-label="AI in this space">
  <label class="mode" class:chosen={byHand()}>
    <input type="radio" name="ai-mode" checked={byHand()} onchange={() => updateSettings({ byHandMode: true })} data-testid="ai-mode-off" />
    <span><strong>No AI</strong><br />You do the reading and writing. No AI reads, suggests or summarizes anything, and none is downloaded.</span>
  </label>
  <label class="mode" class:chosen={!byHand()}>
    <input type="radio" name="ai-mode" checked={!byHand()} onchange={() => updateSettings({ byHandMode: undefined })} data-testid="ai-mode-on" />
    <span><strong>AI where I allow it</strong><br />Only the jobs you leave on. What it writes waits for your review.</span>
  </label>
</div>
<p class="note">This is for this space only. Three things you start yourself still work with No AI, because they only change the form of your own words: dictation, reading aloud, and reading printed text in a photo.</p>

<style>
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  .mode { display: flex; align-items: baseline; gap: 0.7rem; padding: 0.9rem; font-size: 0.86rem; line-height: 1.55; color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad); cursor: pointer; }
  .mode.chosen { border-color: var(--accent); background: var(--accent-soft); }
  .mode strong { color: var(--ink); font-size: 0.95rem; }
  .mode:focus-within { outline: 2px solid var(--accent); }
  .note { margin: 0.6rem 0 0; font-size: 0.82rem; line-height: 1.55; color: var(--muted); }
  @media (max-width: 640px) { .modes { grid-template-columns: 1fr; } }
</style>

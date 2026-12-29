<script lang="ts">
  /**
   * Model-download consent. Uses bits-ui Dialog (like ManualLLMModal) rather than
   * a hand-rolled div overlay — the custom overlay dropped tap/click events on
   * touch devices. bits-ui handles portal, focus trap, Escape, and touch
   * correctly and consistently.
   */
  import { Dialog } from 'bits-ui';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { pendingConsent, resolveConsent } from '$lib/stores/download-consent.svelte';
  import { updateSettings } from '$lib/stores/settings.svelte';
  import { pushNotification } from '$lib/stores/notifications.svelte';
  import { TINY_WASM_MODEL } from '$lib/integrations/llm/device-capability';

  const pending = $derived(pendingConsent());
  // The search and speech models are small and have no better alternative to set up. Only the reading
  // and chat model does (F333).
  const readsText = $derived(!!pending && pending.approxMB > 150);
  const adding = $derived(page.url.pathname === '/ingest');

  function shortName(model: string): string {
    const parts = model.split('/');
    return parts[parts.length - 1] || model;
  }

  // Graceful offer on a constrained device (iOS): switch to the tiny model, then let the user
  // re-trigger. Cancels the big download that would otherwise OOM-crash the tab.
  function tryTiny() {
    updateSettings({ wasmModel: TINY_WASM_MODEL });
    resolveConsent(false);
    pushNotification({
      id: 'switched-tiny-model',
      type: 'info',
      important: true, // must be readable on /ingest, where the stack collapses by default
      title: 'Switched to the tiny model',
      body: 'Tap send again to try it in chat. Heads up: tiny in-browser models are basic chat only and can be slow — they don’t reliably extract facts. For ingest/extraction, connect Ollama or add an API key.',
    });
  }
  function goSettings(path: string) {
    // Leave first: answering lets the waiting work carry on, and it may navigate (F333).
    void goto(path);
    resolveConsent(false);
  }
</script>

<Dialog.Root open={!!pending} onOpenChange={(o) => { if (!o) resolveConsent(false); }}>
  <Dialog.Portal>
    <Dialog.Overlay class="consent-overlay" />
    <Dialog.Content class="consent-dialog">
      {#if pending && pending.constrained}
        <!-- Constrained device (iOS/low-RAM): a ~{pending.approxMB}MB in-browser model can OOM-crash
             the tab, so offer the graceful paths instead of a download that might kill the page. -->
        <Dialog.Title class="consent-title mono">in-browser AI may not fit this device</Dialog.Title>
        <Dialog.Description class="consent-body">
          <strong>{shortName(pending.model)}</strong> is <strong>~{pending.approxMB} MB</strong>.
          On this device (iOS and low-memory browsers share a tight memory limit) loading it can
          crash the tab. Pick a path that fits:
        </Dialog.Description>
        <div class="consent-stack">
          <button type="button" class="consent-btn" onclick={() => goSettings('/settings/local-ai')}>
            Connect your own Ollama server
          </button>
          <button type="button" class="consent-btn" onclick={() => goSettings('/settings/models')}>
            Add an API key (cloud)
          </button>
          <button type="button" class="consent-btn" onclick={tryTiny}>
            Try a tiny model (chat only · ~180 MB)
          </button>
          <button type="button" class="consent-btn danger" onclick={() => resolveConsent(true)}>
            Download anyway ({pending.approxMB} MB — may crash)
          </button>
        </div>
        <p class="consent-hint">
          For extracting facts, connect Ollama or add a cloud key — those stay full-quality. A tiny
          in-browser model is basic chat only, can be slow, and won’t reliably extract; performance
          depends on your device hardware.
        </p>
      {:else if pending}
        <Dialog.Title class="consent-title mono">download model?</Dialog.Title>
        <Dialog.Description class="consent-body">
          <strong>{shortName(pending.model)}</strong> needs to download
          <strong>~{pending.approxMB} MB</strong> on first use.
          The model is cached in your browser after download and works offline.
        </Dialog.Description>
        <div class="consent-actions">
          <button type="button" class="consent-btn primary" onclick={() => resolveConsent(true)}>
            Download ({pending.approxMB} MB)
          </button>
          <button type="button" class="consent-btn" onclick={() => { if (adding && readsText) void updateSettings({ byHandMode: true }); resolveConsent(false); }}>
            {adding && readsText ? 'Not now, I’ll do it by hand' : 'Not now'}
          </button>
        </div>
        {#if readsText}
          <p class="consent-hint">This one is small and misses a lot. <a href="/settings/local-ai" onclick={(e) => { e.preventDefault(); goSettings('/settings/local-ai'); }}>Set up a better AI on your computer</a> instead.</p>
        {/if}
        <p class="consent-hint">
          You can also sideload models from disk in <a href="/settings/models#s-models">Settings</a>.
        </p>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  :global(.consent-overlay) {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.55);
    z-index: 600;
    backdrop-filter: blur(2px);
  }
  :global(.consent-dialog) {
    position: fixed;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    z-index: 601;
    width: calc(100vw - 2rem);
    max-width: 380px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1.5rem;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
  }
  :global(.consent-title) {
    font-size: 0.85rem;
    color: var(--accent);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0 0 0.75rem;
  }
  :global(.consent-body) {
    display: block;
    font-size: 0.82rem;
    color: var(--ink-2);
    line-height: 1.5;
    margin: 0 0 1rem;
  }
  .consent-actions {
    display: flex;
    gap: 0.5rem;
  }
  /* Constrained-device offer: stack the paths vertically so each is a full-width tap target. */
  .consent-stack {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .consent-stack .consent-btn { flex: none; text-align: center; }
  .consent-btn.danger {
    color: var(--danger, #e06c6c);
    border-color: color-mix(in srgb, var(--danger, #e06c6c) 45%, var(--line));
    font-size: 0.78rem;
  }
  .consent-btn.danger:hover { background: color-mix(in srgb, var(--danger, #e06c6c) 12%, var(--surface-2)); }
  .consent-btn {
    flex: 1;
    /* >= 44px touch target (kb:web-uiux-rubric) */
    min-height: 44px;
    padding: 0.6rem 0.75rem;
    font-size: 0.85rem;
    border-radius: var(--rad-sm);
    cursor: pointer;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--ink-2);
    font-family: var(--font-mono);
    transition: background 0.12s;
  }
  .consent-btn:hover { background: var(--surface-3); }
  .consent-btn.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: white;
  }
  .consent-btn.primary:hover { opacity: 0.9; }
  .consent-hint {
    font-size: 0.7rem;
    color: var(--muted);
    margin: 0.75rem 0 0;
    text-align: center;
  }
  .consent-hint a { color: var(--accent); }
</style>

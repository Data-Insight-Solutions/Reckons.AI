<script lang="ts">
  /**
   * The one question that lets a model see the person's facts. Any screen that calls turtleChat shows
   * this where the person asked for the answer, because a refusal with no way to say yes is a wall. It says
   * where the facts go, and it shows nothing once permission is given or when no model would see them.
   */
  import { settings, updateSettings } from '$lib/stores/settings.svelte';
  import { needsAiPermission, resolveChatProvider } from '$lib/integrations/llm/turtle-chat';

  let { who = 'Shelly answers', allowLabel = 'Allow', ongranted, ondeclined }: {
    /** What will be done with the facts, as the start of the sentence: "Shelly answers", "A proposal is written". */
    who?: string;
    allowLabel?: string;
    /** Carry on with what was asked for: saying yes has to do something. */
    ongranted?: () => void;
    ondeclined?: () => void;
  } = $props();

  const provider = $derived(resolveChatProvider(settings()).provider);
  const consent = $derived(settings().aiUsageConsent);
  const where = $derived.by(() => {
    if (provider === 'wasm' || provider === 'chrome-ai') return 'runs on this device — nothing leaves it';
    if (provider === 'ollama') return `sends to Ollama at ${settings().ollamaBaseUrl || 'http://localhost:11434'}`;
    return `sends to ${provider}`;
  });

  /** Bring the buttons clear of the navigation bar, which would otherwise cover them at the foot of a page. */
  const reveal = (node: HTMLElement) => { node.scrollIntoView({ block: 'nearest' }); };

  async function answer(granted: boolean) {
    await updateSettings({ aiUsageConsent: granted ? 'granted' : 'declined' });
    if (granted) ongranted?.(); else ondeclined?.();
  }
</script>

{#if needsAiPermission(provider, consent)}
  <div class="ai-consent" use:reveal role="group" aria-label="Allow a model to see your facts" data-testid="ai-permission">
    {#if consent === 'declined'}
      <p class="ai-consent-q">You said no to showing your facts to a language model, so answers are unavailable. Everything that needs no model still works.</p>
    {:else}
      <p class="ai-consent-q">{who} by sending the relevant parts of your graph to a language model.</p>
    {/if}
    <p class="ai-consent-where mono">{where}</p>
    <div class="ai-consent-actions">
      <button type="button" class="primary" onclick={() => answer(true)}>{consent === 'declined' ? 'Turn it on' : allowLabel}</button>
      {#if consent !== 'declined'}<button type="button" onclick={() => answer(false)}>Not now</button>{/if}
    </div>
  </div>
{/if}

<style>
  /* A question about what the person wants, not a warning that something went wrong. */
  .ai-consent { scroll-margin-bottom: 8rem; padding: 0.85rem 1rem; border-bottom: 1px solid var(--surface-3, #2a3a4d); background: var(--surface-2, #131c26); }
  .ai-consent-q { font-size: 0.85rem; margin: 0 0 0.35rem; color: var(--ink-2); line-height: 1.45; }
  .ai-consent-where { font-size: 0.72rem; color: var(--muted); margin: 0 0 0.7rem; overflow-wrap: anywhere; }
  .ai-consent-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .ai-consent-actions button { min-height: 44px; padding: 0 1rem; border-radius: var(--rad, 8px); border: 1px solid var(--surface-3, #2a3a4d); background: var(--surface-3, #1b2734); color: var(--ink-2); cursor: pointer; font-size: 0.85rem; }
  .ai-consent-actions button.primary { background: var(--accent); border-color: var(--accent); color: #05231f; font-weight: 600; }
</style>

<script lang="ts">
  /** Telling Shelly what to change. Everyday wishes need no model; a free wish goes to the one the person chose. */
  import { tick } from 'svelte';
  import { needsAiPermission, resolveChatProvider, turtleChat } from '$lib/integrations/llm/turtle-chat';
  import { settings } from '$lib/stores/settings.svelte';
  import { HELP, fromModel, modelRules, understand, type Change } from './ask';
  import type { Book } from './plan';
  let { book, at, onchange, onundo }: { book: Book; at: number; onchange: (c: Change) => void; onundo?: () => void } = $props();
  let wish = $state(''), busy = $state(false), log = $state<{ who: 'you' | 'shelly'; text: string }[]>([{ who: 'shelly', text: `What should I change? ${HELP}` }]), end: HTMLElement;
  const add = async (who: 'you' | 'shelly', text: string) => { log.push({ who, text }); await tick(); end?.scrollIntoView({ block: 'nearest' }); };
  async function tell() {
    const said = wish.trim(); if (!said || busy) return; wish = ''; await add('you', said); if (onundo && /^(undo|go back|take that back)[.!]?$/i.test(said)) { onundo(); return add('shelly', 'It is as it was before.'); }
    const now = $state.snapshot(book) as Book, c = understand(said, now, at); if (c) { if (c.book !== now) onchange(c); return add('shelly', c.say); }
    const s = settings(), p = resolveChatProvider(s);
    if (p.provider === 'wasm' || needsAiPermission(p.provider, s.aiUsageConsent)) return add('shelly', `I did not understand that, so nothing changed. ${HELP} For free wishes, like “write a story about a lost kite”, I need a language model. You can choose one in Settings.`);
    busy = true;
    try {
      const r = await turtleChat({ ...p, ollamaBaseUrl: s.ollamaBaseUrl, reckonsBaseUrl: s.reckonsBaseUrl, consent: s.aiUsageConsent, purpose: 'structured', customPrompt: modelRules(now), messages: [{ role: 'user', content: said }], kbContext: { statementCount: 0, sourceCount: 0, typesPresent: [], untypedEntityCount: 0, manualStatementCount: 0, sampleEntities: [] } }), m = fromModel(r.message, now, at);
      if (m && JSON.stringify(book) !== JSON.stringify(now)) await add('shelly', 'You changed the book while I was thinking, so I left it alone. Say it once more.'); else if (m) { onchange(m); await add('shelly', `${m.say} (Written by ${p.model ?? p.provider}. Read it before you keep it.)`); } else await add('shelly', 'The answer was not a book I can use, so nothing changed. Say it another way.');
    } catch (e) { await add('shelly', `That did not work, and nothing changed. ${e instanceof Error ? e.message : String(e)}`); } finally { busy = false; }
  }
</script>

<section class="chat" aria-label="Tell Shelly what to change">
  <div class="log" role="log">{#each log as l, i (i)}<p class={l.who}>{#if l.who === 'shelly'}<img src="/svg/head1.svg" alt="Shelly" width="34" height="34" />{/if}<span>{l.text}</span></p>{/each}{#if busy}<p class="shelly"><img src="/svg/head1.svg" alt="Shelly" width="34" height="34" /><span>Thinking…</span></p>{/if}<i bind:this={end}></i></div>
  <form onsubmit={(e) => { e.preventDefault(); void tell(); }}><input type="text" maxlength="400" aria-label="What should change?" placeholder="Page 3 at the lake, running" bind:value={wish} autocomplete="off" /><button type="submit" class="go" disabled={busy || !wish.trim()}>Tell Shelly</button>{#if onundo}<button type="button" onclick={() => { onundo!(); void add('shelly', 'It is as it was before.'); }}>Undo</button>{/if}</form>
</section>

<style>
  .chat { display: grid; gap: 0.9rem; padding: clamp(0.9rem, 3vw, 1.4rem); background: var(--surface); border: 1px solid var(--line); border-radius: 18px; } .log { display: grid; gap: 0.6rem; max-height: 15rem; overflow-y: auto; } p { display: flex; gap: 0.6rem; margin: 0; line-height: 1.45; color: var(--ink); } p span { padding: 0.55rem 0.9rem; border-radius: 14px; background: var(--surface-2); overflow-wrap: anywhere; min-width: 0; } .you { justify-content: flex-end; } .you span { background: #12776d; color: #fff; } img { flex: none; }
  form { display: flex; flex-wrap: wrap; gap: 0.6rem; } input { flex: 1 1 14rem; min-width: 0; min-height: 48px; padding: 0 1rem; font: 1.1rem var(--font-body); color: var(--ink); background: var(--bg, transparent); border: 1px solid var(--line); border-radius: 24px; } button { min-height: 48px; padding: 0 1.2rem; font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.5; cursor: default; } :is(input, button):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

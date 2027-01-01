<script lang="ts">
  /** Two ways to send what somebody made: a link, or a file. No account, and nothing is put on a public list. */
  import { onMount } from 'svelte';
  import { linkFor, pack, type Made } from './pack';
  let { kind, title, what, file }: { kind: Made; title: string; /** Everything the other person needs. */ what: unknown; file: (letters: string) => Promise<File> } = $props();
  let link = $state<string | null>(''), ready = $state<File | null>(null), said = $state(''), problem = $state('');
  // Both are made first: a phone opens its messengers only right after a tap.
  onMount(() => { void (async () => { try { const l = await pack(what); link = linkFor(kind, l, location.origin); ready = await file(l); } catch (e) { problem = e instanceof Error ? e.message : String(e); } })(); });
  const can = (d: ShareData) => typeof navigator.share === 'function' && !!navigator.canShare?.(d);
  async function hand(d: ShareData) { try { await navigator.share(d); said = 'Handed over.'; } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) throw e; } }
  async function copy() { problem = ''; try { await navigator.clipboard.writeText(link!); said = 'Copied. Paste it into a message.'; } catch { problem = 'This browser did not allow copying. Select the link and copy it.'; shown = true; } }
  let shown = $state(false);
  function keep() { const a = document.createElement('a'); a.href = URL.createObjectURL(ready!); a.download = ready!.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); said = 'Saved with your downloads. Attach it to a message.'; }
  const act = (f: () => Promise<void>) => () => { problem = ''; f().catch((e) => { problem = e instanceof Error ? e.message : String(e); }); };
</script>

<section class="send" aria-label="Send this {kind}">
  <div><h3>A link</h3>
    {#if link === null}<p>This {kind} has a picture of your own in it, which does not fit in a link. Send the file.</p>
    {:else}<p>The whole {kind} is inside the link. It is not kept on a website, and only people who have the link can open it. They need the internet for it.</p>
      <div class="do">{#if link && can({ url: link })}<button type="button" class="go" onclick={act(() => hand({ title, url: link! }))}>Send the link</button>{/if}<button type="button" onclick={copy} disabled={!link}>Copy the link</button></div>
      {#if shown}<input readonly value={link} aria-label="The link" onfocus={(e) => e.currentTarget.select()} />{/if}{/if}
  </div>
  <div><h3>A file</h3><p>{kind === 'game' ? 'It opens in a browser on a computer and plays there, also without the internet, with your own pictures in it. On an iPhone or iPad, send the link. Anybody can open the file here to change the game.' : 'It opens in any browser, also without the internet, and can be opened here again to change it.'}{#if kind === 'game'} <a href="/docs/features/play-a-downloaded-game" target="_blank" rel="noopener">How to play it</a>{/if}</p>
    <div class="do">{#if ready && can({ files: [ready] })}<button type="button" class="go" onclick={act(() => hand({ title, files: [ready!] }))}>Send the file</button>{/if}<button type="button" onclick={keep} disabled={!ready}>{ready ? 'Save the file' : problem ? 'Not ready' : 'Getting it ready…'}</button></div></div>
  {#if said}<p role="status">{said}</p>{/if}{#if problem}<p class="bad" role="alert">{problem}</p>{/if}
</section>

<style>
  .send { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 1.2rem 2rem; padding: clamp(1rem, 3vw, 1.6rem); background: var(--surface); border: 1px solid var(--line); border-radius: 18px; color: var(--ink); } .send > div { display: grid; align-content: start; gap: 0.7rem; min-width: 0; }
  h3 { margin: 0; font-size: 1.15rem; } p { margin: 0; line-height: 1.5; color: var(--ink-2); } .bad { color: var(--danger); } .do { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  button { min-height: 48px; padding: 0 1.2rem; font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.5; cursor: default; } input { min-height: 44px; width: 100%; padding: 0 0.8rem; font: 0.9rem var(--font-mono); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; }
  button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

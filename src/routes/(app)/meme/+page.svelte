<script lang="ts">
  /** Memes on a page of their own, and the place where a sent one opens (F161). The same maker opens beside the canvas with ?make=meme. */
  import { page } from '$app/state';
  import MemeMaker from '$lib/meme/MemeMaker.svelte';
  import { drawMeme } from '$lib/meme/draw';
  import { said, safeMeme, type Meme } from '$lib/meme/plan';
  import { refused } from '$lib/meme/keep';
  import { inHash, openFile, unpack } from '$lib/send/pack';
  let sent = $state.raw<Meme | null>(null), changing = $state(false), problem = $state(''), canvas = $state<HTMLCanvasElement>();
  async function open(from: () => Promise<unknown>) { problem = ''; try { const m = safeMeme(await from()); if (!m) throw new Error('There is no meme in that link or file.'); const no = refused(m); if (no) throw new Error('This meme is against the content rules of Reckons.AI, so it is not shown.'); sent = m; changing = false; } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  $effect(() => { const l = inHash('meme', page.url.hash); if (l) void open(() => unpack(l)); });
  $effect(() => { if (sent && canvas) void drawMeme(canvas, sent).catch((e) => { problem = String(e); }); });
</script>

<svelte:head><title>Make a meme · Reckons.AI</title></svelte:head>

<div class="memes">
  {#if sent && !changing}
    <canvas bind:this={canvas} role="img" aria-label={said(sent) || 'A meme somebody sent you'}></canvas>
    {#if sent.news || sent.means || sent.link}<details><summary>What this is about</summary>{#if sent.news}<p><b>What happened.</b> {sent.news}</p>{/if}{#if sent.means}<p><b>What they mean.</b> {sent.means}</p>{/if}{#if sent.link}<p><a href={sent.link} target="_blank" rel="noopener noreferrer nofollow">{sent.link}</a></p>{/if}</details>{/if}
    <div class="do"><button type="button" class="go" onclick={() => (changing = true)}>Answer with your own words</button><a href="/meme" onclick={() => (sent = null)}>Make a new one</a></div>
  {:else}
    <h1>Make a meme</h1><p>Pick a picture or bring your own, say what it is about, then change the words until they fit. Whoever gets it can also see what you meant.</p>
    {#key sent}<MemeMaker start={sent} hash={page.url.hash} />{/key}
    <label class="file">Open a meme somebody sent you<input type="file" accept=".html,.htm,text/html" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void open(() => openFile('meme', f)); }} /></label>
  {/if}
  {#if problem}<p class="bad" role="alert">{problem}</p>{/if}
</div>

<style>
  .memes { position: relative; z-index: 1; display: grid; gap: 1.1rem; width: min(68rem, 100vw - 3rem); margin-left: 50%; translate: -50% 0; padding: 1.2rem 0 8rem; color: var(--ink); } @media (max-width: 1023px) { .memes { width: auto; margin: 0; translate: none; padding-top: 0.5rem; } }
  h1 { margin: 0; font: 800 clamp(2.1rem, 6.5vw, 3.4rem)/1.05 var(--font-display); } p { margin: 0; max-width: 42rem; font-size: 1.05rem; line-height: 1.55; color: var(--ink-2); overflow-wrap: anywhere; } b { color: var(--ink); } .bad { color: var(--danger); } a { color: var(--accent); }
  canvas { display: block; justify-self: center; max-width: 100%; max-height: 76vh; border-radius: 14px; } details { display: grid; gap: 0.6rem; } summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600; } details p { padding: 0.3rem 0; }
  .do { display: flex; flex-wrap: wrap; align-items: center; gap: 0.8rem 1.4rem; } .go { min-height: 52px; padding: 0 1.5rem; font: 700 1.1rem var(--font-body); color: #fff; background: #12776d; border: 0; border-radius: 26px; cursor: pointer; } .do a { display: inline-flex; align-items: center; min-height: 44px; }
  .file { position: relative; justify-self: start; display: inline-flex; align-items: center; min-height: 48px; padding: 0 1.3rem; font-weight: 600; background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } .file input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  :is(button, a, summary):focus-visible, .file:focus-within { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

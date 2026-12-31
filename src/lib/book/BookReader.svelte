<script lang="ts">
  /** Reads a book: page by page, by touch, keys or voice. The sentence being read lights up. */
  import PagePicture from './PagePicture.svelte';
  import { deviceVoice, readAloud, type Voice } from './voice';
  import { sentences, type Book } from './plan';
  let { book, at = $bindable(-1) }: { book: Book; /** -1 is the cover. */ at?: number } = $props();
  let voice = $state<Voice>('device'), reading = $state(false), now = $state(-1), note = $state(''), problem = $state(''), whole: HTMLElement, wide = $state(false), stop: AbortController | null = null, from = 0;
  const last = $derived(book.pages.length - 1), page = $derived(book.pages[at]), lines = $derived(page ? sentences(page.text) : []);
  $effect(() => { const pick = () => { if (!deviceVoice()) voice = 'shelly'; }; if (typeof speechSynthesis === 'undefined') { voice = 'shelly'; return; } const t = setTimeout(pick, 1200); return () => clearTimeout(t); });
  $effect(() => () => stop?.abort());
  function hush() { stop?.abort(); stop = null; reading = false; now = -1; note = ''; }
  function go(to: number) { hush(); at = Math.max(-1, Math.min(last, to)); }
  async function read() {
    if (reading) return hush(); problem = ''; reading = true; const mine = (stop = new AbortController());
    if (voice === 'shelly') note = 'Getting Shelly’s voice ready. The first time, this downloads about 88 MB.';
    try {
      if (at < 0) { await readAloud([book.title, ...(book.by ? [`By ${book.by}.`] : [])], voice, () => { note = ''; }, mine.signal); if (!mine.signal.aborted) at = 0; }
      while (!mine.signal.aborted) { await readAloud(sentences(book.pages[at].text), voice, (i) => { now = i; note = ''; }, mine.signal); now = -1; if (mine.signal.aborted || at >= last) break; await new Promise((r) => setTimeout(r, 900)); if (!mine.signal.aborted) at++; }
    } catch (e) { if (!mine.signal.aborted) problem = e instanceof Error ? e.message : String(e); }
    if (stop === mine) hush();
  }
  function keys(e: KeyboardEvent) { if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select')) return; if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); } }
  function up(e: PointerEvent) { const by = e.clientX - from; if (e.pointerType !== 'mouse' && Math.abs(by) > 60) go(at + (by < 0 ? 1 : -1)); }
</script>

<svelte:window onkeydown={keys} />
<svelte:document onfullscreenchange={() => (wide = !!document.fullscreenElement)} />

<section class="reader" class:wide bind:this={whole} aria-label={book.title}>
  <div class="spread" class:cover={at < 0} role="group" aria-label={at < 0 ? 'Cover' : `Page ${at + 1} of ${last + 1}`} onpointerdown={(e) => (from = e.clientX)} onpointerup={up}>
    {#if at < 0}
      <div class="words"><h1>{book.title}</h1>{#if book.by}<p class="by">by {book.by}</p>{/if}</div><PagePicture page={book.pages[0]} hero={book.hero} {book} />
    {:else if page}
      <PagePicture {page} hero={book.hero} {book} />
      <div class="words"><p class="text" aria-live="off">{#each lines as l, i}<span class:now={now === i}>{l}</span>{' '}{:else}<span class="blank">This page has no words yet.</span>{/each}</p></div>
    {/if}
  </div>
  <div class="turn">
    <button type="button" onclick={() => go(at - 1)} disabled={at < 0} aria-label="Page before">←</button>
    <span aria-live="polite">{at < 0 ? 'Cover' : `${at + 1} of ${last + 1}`}</span>
    <button type="button" onclick={() => go(at + 1)} disabled={at >= last} aria-label="Next page">→</button>
    <button type="button" class="read" aria-pressed={reading} onclick={read}>{reading ? 'Stop' : 'Read it to me'}</button>
    <label>Voice <select bind:value={voice} onchange={hush}><option value="device">This device</option><option value="shelly">Shelly</option></select></label>
    <button type="button" onclick={() => (wide ? document.exitFullscreen() : whole.requestFullscreen?.())}>{wide ? 'Leave full screen' : 'Full screen'}</button>
  </div>
  {#if note}<p class="note" role="status">{note}</p>{/if}{#if problem}<p class="note bad" role="alert">{problem}</p>{/if}
</section>

<style>
  .reader { display: grid; gap: 1.2rem; } .wide { padding: 3vh 4vw; align-content: center; overflow: auto; background: var(--bg, #f6efe2); }
  .spread { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); align-items: center; gap: clamp(1.2rem, 4vw, 3.5rem); touch-action: pan-y; } .cover { grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); }
  /* The picture leaves room for the buttons above the bar at the bottom of the app. */
  @media (min-width: 761px) { .spread :global(.picture) { width: min(100%, max(19rem, 100svh - 24rem)); margin-inline: auto; } .wide .spread :global(.picture) { width: min(100%, 100svh - 9rem); } }
  .wide .spread { width: min(100%, 150vh); margin: 0 auto; }
  h1 { margin: 0; font: 800 clamp(2.1rem, 6vw, 4rem)/1.08 var(--font-display); text-wrap: balance; color: var(--ink); } .by { margin: 1rem 0 0; font-size: 1.2rem; color: var(--ink-2); }
  .text { margin: 0; font: clamp(1.35rem, 2.7vw, 2.1rem)/1.5 var(--font-body); color: var(--ink); text-wrap: pretty; } .text span { border-radius: 6px; box-decoration-break: clone; -webkit-box-decoration-break: clone; transition: background 0.2s; } .now { background: #ffd76a; color: #221704; box-shadow: 0 0 0 0.18em #ffd76a; } .blank { color: var(--ink-2); }
  .turn { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.7rem; color: var(--ink-2); } .turn span { min-width: 4.5rem; text-align: center; font-variant-numeric: tabular-nums; }
  button, select { min-height: 48px; min-width: 48px; padding: 0 1.1rem; font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } button:disabled { opacity: 0.4; cursor: default; } .read { background: #12776d; border-color: transparent; color: #fff; }
  button:focus-visible, select:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; } label { display: inline-flex; align-items: center; gap: 0.5rem; }
  .note { margin: 0; text-align: center; color: var(--ink-2); } .bad { color: var(--danger); }
  @media (max-width: 760px) { .spread, .cover { grid-template-columns: minmax(0, 1fr); } .cover .words { order: 2; } }
  @media (prefers-reduced-motion: reduce) { .text span { transition: none; } }
</style>

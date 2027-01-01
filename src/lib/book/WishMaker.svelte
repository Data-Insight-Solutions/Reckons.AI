<script lang="ts">
  /** One sentence becomes a book with a character of its own, made by the runner on this computer (F294.15). */
  import { doorIn, forget, hello, known, remember, type RunnerInfo } from '$lib/runner/client';
  import { bookFromWish, type Draft, type Step } from './wish';
  import { LIMITS, type Book } from './plan';
  let { hash, onbook }: { /** The part of the address after the #, where the runner puts its code. */ hash: string; onbook: (b: Book) => Promise<void> } = $props();
  let info = $state<RunnerInfo | null>(null), looking = $state(false), wish = $state(''), by = $state(''), step = $state<Step | null>(null), draft = $state<Draft | null>(null), problem = $state(''), copied = $state(false), stop: AbortController | null = null;
  const text = (e: unknown) => (e instanceof Error ? e.message : String(e)), can = $derived(!!info && ['picture', 'story'].every((j) => info!.plugins.some((p) => p.jobs.includes(j)))), windows = typeof navigator !== 'undefined' && /Win/.test(navigator.userAgent);
  const site = typeof location === 'undefined' ? '' : location.origin, command = $derived(`curl${windows ? '.exe' : ''} -o runner.mjs ${site}/runner.mjs\nnode runner.mjs --page=${site}/book`);
  async function look() { looking = true; problem = ''; try { info = await hello(); } catch (e) { info = null; problem = text(e); } finally { looking = false; } }
  $effect(() => { const d = doorIn(hash); if (d) { remember(d); history.replaceState(history.state, '', location.pathname + location.search); } if (d || known()) void look(); });
  $effect(() => () => stop?.abort());
  async function make() {
    if (stop || !wish.trim()) return; const mine = (stop = new AbortController()); problem = ''; draft = null;
    try { const b = await bookFromWish(wish.trim(), by.trim(), Math.floor(Math.random() * 1e9), (s) => { step = s; }, mine.signal, (d) => { draft = d; }); await onbook(b); } catch (e) { if (!mine.signal.aborted) problem = text(e); } finally { if (stop === mine) stop = null; step = null; }
  }
  async function copy() { try { await navigator.clipboard.writeText(command); copied = true; } catch { copied = false; } }
</script>

<section class="wish" aria-label="A book from one sentence">
  <h2>A new character, from one sentence</h2>
  {#if step}
    <p role="status"><b>{step.say}</b>{step.state?.state === 'queued' && step.state.ahead ? `, ${step.state.ahead} before it` : step.state?.seconds ? `, ${Math.round(step.state.seconds)} seconds` : ''}</p><progress max={step.of} value={step.done} aria-label="How far it is"></progress>
    {#if draft}<div class="draft"><h3>{draft.title}</h3>{#each draft.pages as p, i (i)}<p>{p.text}</p>{/each}</div><p>You can read it while the pictures are made.</p>{/if}
    <div class="do"><button type="button" onclick={() => stop?.abort()}>Stop</button></div>
  {:else if can}
    <form onsubmit={(e) => { e.preventDefault(); void make(); }}>
      <label>What is it about?<textarea rows="2" maxlength="400" placeholder="A tiny dragon who has lost his flame" bind:value={wish}></textarea></label>
      <label>Who made it?<input type="text" maxlength={LIMITS.by} placeholder="Your names" bind:value={by} /></label>
      <div class="do"><button type="submit" class="go" disabled={!wish.trim()}>Make the book</button></div>
    </form>
    <p class="small">Written and drawn on this computer{info!.graphics[0] ? ` by ${info!.graphics[0].name}` : ''}. Read it before a child does: a small model writes it, and it can be odd. <button type="button" class="plain" onclick={() => { forget(); info = null; }}>Disconnect</button></p>
  {:else}
    <p>Your own computer can write the story and draw the character and the places. Nothing you type leaves it. It needs a graphics card with about 8 GB, 8 GB free on the drive, and <a href="https://nodejs.org" target="_blank" rel="noopener noreferrer">Node.js</a> 20 or newer.</p>
    <ol><li>Open {windows ? 'PowerShell' : 'a terminal'} and run these two lines. It shows what it downloads, about 7 GB, and asks first.<pre><code>{command}</code></pre><button type="button" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></li><li>It opens this page again, connected. When the browser asks about your local network, say yes. Use Chrome, Edge or Firefox.</li></ol>
    <p class="small">Tried on Linux. On Windows and on a Mac nobody has tried it yet.</p>
    {#if known()}<div class="do"><button type="button" onclick={look} disabled={looking}>{looking ? 'Looking…' : 'Look for it again'}</button></div>{/if}
  {/if}
  {#if problem}<p class="bad" role="alert">{problem}</p>{/if}
</section>

<style>
  .wish { display: grid; gap: 1rem; padding: clamp(1rem, 3vw, 1.8rem); background: var(--surface); border: 1px solid var(--line); border-radius: 18px; color: var(--ink); min-width: 0; } h2 { margin: 0; font-size: 1.5rem; } h3 { margin: 0; } p, ol { margin: 0; max-width: 46rem; line-height: 1.55; color: var(--ink-2); } ol { display: grid; gap: 0.8rem; padding-left: 1.4rem; } b { color: var(--ink); } .small { font-size: 0.95rem; } .bad { color: var(--danger); } a { color: var(--accent); }
  form { display: grid; gap: 0.9rem; } label { display: grid; gap: 0.35rem; color: var(--ink-2); min-width: 0; } textarea, input { min-width: 0; padding: 0.8rem 1rem; font: 1.15rem/1.45 var(--font-body); color: var(--ink); background: var(--bg, transparent); border: 1px solid var(--line); border-radius: 12px; } .do { display: flex; gap: 0.7rem; flex-wrap: wrap; }
  button { min-height: 48px; padding: 0 1.3rem; font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.5; cursor: default; } .plain { min-height: 0; padding: 0; background: none; border: 0; color: var(--accent); text-decoration: underline; font-size: inherit; }
  pre { margin: 0.6rem 0; padding: 0.8rem 1rem; overflow-x: auto; background: var(--surface-2); border-radius: 10px; font: 0.9rem/1.6 var(--font-mono); color: var(--ink); } progress { width: 100%; height: 12px; accent-color: #12776d; } .draft { display: grid; gap: 0.5rem; padding: 1rem; background: var(--surface-2); border-radius: 12px; max-height: 22rem; overflow-y: auto; }
  :is(button, input, textarea):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

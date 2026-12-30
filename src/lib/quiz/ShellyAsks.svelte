<script lang="ts" generics="A">
  import { tick, type Snippet } from 'svelte';
  import { asked, beside, said, type Question } from './quiz';
  let { questions, answers = $bindable(), at = $bindable(), so = '', last = 'Done', ondone, onleave, onhelp, own }: {
    questions: readonly Question<A>[]; answers: A; /** The question shown. */ at: string; /** The answers so far, in a sentence. */ so?: string; last?: string;
    ondone: () => void; onleave: () => void; /** Offered only where Shelly can answer. */ onhelp?: (question: string) => void; own?: Snippet<[string]>;
  } = $props();
  const list = $derived(asked(questions, answers)), q = $derived(list.find((x) => x.id === at) ?? list[0]), n = $derived(list.indexOf(q)), ask = $derived(said(q.ask, answers)), why = $derived(said(q.why, answers));
  let heading: HTMLElement, reading = $state(false);
  const speaks = typeof speechSynthesis !== 'undefined';
  async function go(by: 1 | -1) { hush(); const to = beside(questions, answers, q.id, by); if (!to) return by > 0 ? ondone() : onleave(); at = to; await tick(); heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'nearest' }); }
  function pick(v: string) { answers = q.write!(answers, v); void go(1); }
  function hush() { if (speaks) speechSynthesis.cancel(); reading = false; }
  /** A voice on this device reads the question and its answers aloud, for someone who cannot read yet. Voices that send the words away are not used. */
  function read() {
    if (reading) return hush(); const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('en')); if (!voice) { silent = true; return; }
    const u = new SpeechSynthesisUtterance([ask, why, ...(q.choices ?? []).map((c) => c.label)].filter(Boolean).join('. ')); u.voice = voice; u.onend = u.onerror = () => { reading = false; }; reading = true; speechSynthesis.speak(u);
  }
  let silent = $state(false);
  $effect(() => hush);
</script>

<section class="asks" data-question={q.id} aria-label="Questions">
  <div class="dots" role="img" aria-label="Question {n + 1} of {list.length}">{#each list as x, i (x.id)}<i class:on={i <= n}></i>{/each}</div>
  <div class="shelly">
    <img src="/svg/head1.svg" alt="Shelly asks" width="72" height="72" />
    <div class="bubble">
      <h2 bind:this={heading} tabindex="-1">{ask}</h2>
      {#if why}<p>{why}</p>{/if}
      <div class="tools">
        {#if speaks}<button type="button" class="quiet" aria-pressed={reading} onclick={read}>{reading ? 'Stop reading' : 'Read it to me'}</button>{/if}
        {#if onhelp}<button type="button" class="quiet" onclick={() => onhelp!(ask)}>Ask Shelly for ideas</button>{/if}
        {#if silent}<span role="status">This browser has no voice of its own on this device.</span>{/if}
      </div>
    </div>
  </div>

  {#if q.kind === 'pick'}
    <div class="picks" class:pictures={q.choices?.some((c) => c.picture)}>
      {#each q.choices ?? [] as c (c.value)}
        <button type="button" class="pick" aria-pressed={q.read?.(answers) === c.value} onclick={() => pick(c.value)}>{#if c.picture}<img src={c.picture} alt="" loading="lazy" />{/if}<b>{c.label}</b>{#if c.hint}<span>{c.hint}</span>{/if}</button>
      {/each}
    </div>
  {/if}
  {@render own?.(q.id)}

  {#if so}<p class="so" role="status"><span>So far</span> {so}</p>{/if}
  <div class="go"><button type="button" class="back" onclick={() => go(-1)}>Back</button><button type="button" class="next" onclick={() => go(1)}>{n === list.length - 1 ? last : q.optional ? 'Next, or skip' : 'Next'}</button></div>
</section>

<style>
  .asks { display: grid; gap: 1.2rem; }
  .dots { display: flex; gap: 0.35rem; } .dots i { height: 6px; flex: 1; max-width: 4rem; border-radius: 3px; background: var(--surface-3); } .dots .on { background: var(--accent); }
  .shelly { display: grid; grid-template-columns: auto 1fr; align-items: start; gap: 1rem; } .shelly > img { width: clamp(48px, 12vw, 84px); height: auto; }
  .bubble { position: relative; padding: 1rem 1.2rem; background: var(--surface-2); border: 1px solid var(--line); border-radius: 18px; border-top-left-radius: 4px; }
  h2 { margin: 0; font: 700 clamp(1.25rem, 4.6vw, 1.75rem)/1.25 var(--font-body); color: var(--ink); } h2:focus { outline: none; }
  .bubble p { margin: 0.4rem 0 0; color: var(--ink-2); line-height: 1.5; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 0 1.2rem; margin-top: 0.3rem; font-size: 0.9rem; color: var(--ink-2); }
  button { font: inherit; cursor: pointer; } button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .quiet { min-height: 44px; padding: 0; background: none; border: 0; color: var(--ink-2); text-decoration: underline; text-underline-offset: 3px; }
  .picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: 0.8rem; }
  .pick { display: grid; gap: 0.15rem; align-content: start; padding: 1rem 1.1rem; min-height: 64px; text-align: left; color: var(--ink); background: var(--surface); border: 2px solid var(--line); border-radius: 16px; }
  .pick:hover { border-color: var(--ink-2); } .pick[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-soft); }
  .pick b { font-size: 1.1rem; } .pick span { color: var(--ink-2); font-size: 0.95rem; line-height: 1.4; } .pick img { width: 100%; aspect-ratio: 16/9; object-fit: cover; border-radius: 10px; margin-bottom: 0.4rem; }
  .pictures { grid-template-columns: repeat(auto-fill, minmax(min(46%, 13rem), 1fr)); }
  .so { margin: 0; color: var(--ink-2); line-height: 1.5; } .so span { font-weight: 700; color: var(--ink); }
  .go { display: flex; justify-content: space-between; gap: 1rem; } .go button { min-height: 52px; min-width: 7rem; padding: 0 1.4rem; font-weight: 700; border-radius: 26px; }
  .back { color: var(--ink); background: none; border: 1px solid var(--line); } .next { color: #fff; background: #12776d; border: 0; }
</style>

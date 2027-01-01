<script lang="ts">
  /** Changes one page: its words, where it is, and what the character does there. Or a drawing of their own. */
  import { smallPicture } from '$lib/game/picture';
  import { NUDGES, PLACES, POSES, type Place, type Pose } from './kit';
  import { LIMITS, okPicture, placeOf, poseOf, type Book, type BookPage } from './plan';
  let { page = $bindable(), number, of, book, onmove, onadd, onremove }: { page: BookPage; number: number; of: number; book: Book; onmove: (by: 1 | -1) => void; onadd: () => void; onremove: () => void } = $props();
  const hero = $derived(book.hero), places = $derived<BookPage['place'][]>([...(book.places ?? []).map((p) => p.id), ...(Object.keys(PLACES) as Place[])]);
  let problem = $state(''); const id = $props.id();
  async function mine(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; problem = '';
    try { let p = await smallPicture(f, 1024, 1024); if (!okPicture(p)) p = await smallPicture(f, 640, 640); if (!okPicture(p)) throw new Error('That picture is too large to keep. Try another one.'); page = { ...page, own: p }; } catch (x) { problem = x instanceof Error ? x.message : String(x); }
  }
</script>

<section class="edit" aria-label="Change page {number}">
  <label class="words" for="{id}-t">What does page {number} say?</label>
  <textarea id="{id}-t" rows="3" maxlength={LIMITS.text} placeholder={NUDGES[(number - 1) % NUDGES.length]} bind:value={page.text}></textarea>
  {#if page.own}
    <p>This page shows a picture of your own. <button type="button" class="plain" onclick={() => (page = { ...page, own: '' })}>Use {hero} and a place instead</button></p>
  {:else}
    <fieldset><legend>Where is it?</legend><div class="row">{#each places as p (p)}<button type="button" class="pick" aria-pressed={page.place === p} onclick={() => (page = { ...page, place: p })}><img src={placeOf(book, p).picture} alt="" loading="lazy" />{placeOf(book, p).name}</button>{/each}</div></fieldset>
    <fieldset><legend>What does {hero} do?</legend><div class="row">{#each Object.keys(POSES) as Pose[] as p (p)}<button type="button" class="pick pose" aria-pressed={page.pose === p} onclick={() => (page = { ...page, pose: p })}><img src={poseOf(book, p)} alt="" loading="lazy" />{POSES[p]}</button>{/each}<button type="button" class="pick pose" aria-pressed={page.pose === 'nobody'} onclick={() => (page = { ...page, pose: 'nobody' })}><span class="none"></span>Is not there</button></div></fieldset>
  {/if}
  <div class="tools">
    {#if !page.own && page.pose !== 'nobody'}<button type="button" onclick={() => (page = { ...page, flip: !page.flip })}>Turn {hero} around</button>{/if}
    <label class="file">Use my own drawing<input type="file" accept="image/*" onchange={mine} /></label>
    <button type="button" onclick={() => onmove(-1)} disabled={number === 1}>Move earlier</button><button type="button" onclick={() => onmove(1)} disabled={number === of}>Move later</button>
    <button type="button" onclick={onadd} disabled={of >= LIMITS.pages}>Add a page after this</button><button type="button" onclick={onremove} disabled={of === 1}>Take this page out</button>
  </div>
  {#if problem}<p role="alert" class="bad">{problem}</p>{/if}
</section>

<style>
  .edit { display: grid; gap: 1rem; padding: clamp(1rem, 3vw, 1.6rem); background: var(--surface); border: 1px solid var(--line); border-radius: 18px; min-width: 0; } .words, legend { font-weight: 700; color: var(--ink); }
  textarea { width: 100%; padding: 0.8rem 1rem; font: 1.15rem/1.5 var(--font-body); color: var(--ink); background: var(--bg, transparent); border: 1px solid var(--line); border-radius: 12px; resize: vertical; }
  fieldset { min-width: 0; margin: 0; padding: 0; border: 0; } legend { padding: 0 0 0.5rem; } .row { display: grid; grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr)); gap: 0.6rem; }
  .pick { display: grid; gap: 0.3rem; justify-items: center; align-content: start; padding: 0.4rem 0.4rem 0.6rem; font: 0.95rem/1.25 var(--font-body); color: var(--ink); background: var(--surface-2); border: 2px solid transparent; border-radius: 14px; cursor: pointer; } .pick[aria-pressed='true'] { border-color: var(--accent); }
  .pick img, .none { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 9px; } .pose img { object-fit: contain; background: #e9e2d3; padding: 0.3rem; } .none { border: 2px dashed var(--line); }
  .tools { display: flex; flex-wrap: wrap; gap: 0.6rem; } .tools button, .file { position: relative; display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; font: 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .tools button:disabled { opacity: 0.4; cursor: default; }
  .file input { position: absolute; opacity: 0; width: 1px; height: 1px; } .plain { padding: 0; min-height: 44px; font: inherit; color: var(--accent); background: none; border: 0; text-decoration: underline; cursor: pointer; } p { margin: 0; color: var(--ink-2); } .bad { color: var(--danger); }
  button:focus-visible, .file:focus-within, textarea:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

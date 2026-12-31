<script lang="ts">
  /** A picture book beside the canvas (F294.11): the page on top, its editor below. Books are kept on their own, as on /book. */
  import { kbUrl } from '$lib/storage/kb-registry';
  import { bookIn, keepBook, makeBook, myBooks } from '$lib/book/books';
  import { STORIES } from '$lib/book/kit';
  import { LIMITS, emptyPage, startBook, type Book } from '$lib/book/plan';
  import BookChat from '$lib/book/BookChat.svelte';
  import PageEditor from '$lib/book/PageEditor.svelte';
  import PagePicture from '$lib/book/PagePicture.svelte';
  import type { EditorProps } from './kinds';
  let { about: _ }: EditorProps = $props();
  let mine = $state.raw<{ entry: { id: string }; book: Book }[]>([]), book = $state<Book | null>(null), id = $state(''), at = $state(0), busy = $state(false), saved = $state(''), problem = $state(''), past = $state.raw<{ book: Book; at: number }[]>([]);
  const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
  let before = '', timer: ReturnType<typeof setTimeout> | undefined, line: Promise<unknown> = Promise.resolve();
  function save() { clearTimeout(timer); timer = undefined; const to = id, now = before; if (!to || !now) return line; return (line = line.then(() => keepBook(to, JSON.parse(now) as Book)).then(() => { if (now === before) saved = 'Saved'; }, (e) => { problem = `The last change was not saved. ${text(e)}`; })); }
  $effect(() => { if (!book) return; const now = JSON.stringify(book); if (now === before) return; before = now; saved = 'Saving…'; clearTimeout(timer); timer = setTimeout(save, 600); });
  $effect(() => () => { if (timer) void save(); });
  $effect(() => { if (!book) void line.then(myBooks).then((b) => (mine = b)); });
  function show(b: Book, to: string) { before = JSON.stringify(b); id = to; at = 0; past = []; saved = ''; book = b; }
  async function begin(story: string) { if (busy) return; busy = true; problem = ''; try { const to = await makeBook(startBook(story)); show((await bookIn(to))!, to); } catch (e) { problem = `The book could not be saved. ${text(e)}`; } finally { busy = false; } }
  function leave() { if (timer) void save(); book = null; id = ''; }
  function move(by: 1 | -1) { if (!book) return; const p = [...book.pages], [x] = p.splice(at, 1); p.splice(at + by, 0, x); book.pages = p; at += by; }
  function add() { if (!book) return; book.pages = [...book.pages.slice(0, at + 1), emptyPage(book.pages[at]), ...book.pages.slice(at + 1)]; at++; }
  function remove() { if (!book || (book.pages[at].text && !confirm('Take this page out of the book?'))) return; book.pages = book.pages.filter((_p, i) => i !== at); at = Math.min(at, book.pages.length - 1); }
</script>

<div class="book">
  {#if book}
    <div class="do"><button type="button" class="plain" onclick={leave}>All books</button><span role="status">{saved}</span><a href={kbUrl(id, '/book')} onclick={() => { if (timer) void save(); }}>Read, print or send it</a></div>
    <label>Title<input type="text" maxlength={LIMITS.title} bind:value={book.title} /></label>
    <PagePicture page={book.pages[at]} hero={book.hero} {book} size={768} />
    <div class="turn"><button type="button" aria-label="Page before" disabled={at === 0} onclick={() => at--}>←</button><span>Page {at + 1} of {book.pages.length}</span><button type="button" aria-label="Next page" disabled={at === book.pages.length - 1} onclick={() => at++}>→</button></div>
    <PageEditor bind:page={book.pages[at]} number={at + 1} of={book.pages.length} {book} onmove={move} onadd={add} onremove={remove} />
    <BookChat {book} {at} onchange={(c) => { past = [...past.slice(-29), { book: $state.snapshot(book) as Book, at }]; book = c.book; at = Math.max(0, c.at); }} onundo={past.length ? () => { const was = past.at(-1)!; past = past.slice(0, -1); book = was.book; at = was.at; } : undefined} />
  {:else}
    <h3>Start a new one</h3><div class="list">{#each STORIES as s (s.id)}<button type="button" disabled={busy} onclick={() => begin(s.id)}><b>{s.name}</b><span>{s.hint}</span></button>{/each}</div>
    <p>A book with a character of your own, from one sentence, starts on <a href="/book">the page for books</a>.</p>
    {#if mine.length}<h3>Your books</h3><div class="shelf">{#each mine as b (b.entry.id)}<button type="button" onclick={() => show(b.book, b.entry.id)}><PagePicture page={b.book.pages[0]} hero={b.book.hero} book={b.book} size={256} />{b.book.title}</button>{/each}</div>{/if}
  {/if}
  {#if problem}<p role="alert" class="bad">{problem}</p>{/if}
</div>

<style>
  .book { display: grid; gap: 0.9rem; min-width: 0; color: var(--ink); } h3 { margin: 0; font: 700 1.05rem var(--font-body); } p, span { margin: 0; color: var(--ink-2); line-height: 1.45; } .bad { color: var(--danger); } a { color: var(--accent); }
  .do, .turn { display: flex; align-items: center; gap: 0.8rem; flex-wrap: wrap; } .do span, .turn span { flex: 1; text-align: center; } .do a { min-height: 44px; display: inline-flex; align-items: center; } button { font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; cursor: pointer; } button:disabled { opacity: 0.45; cursor: default; } .turn button { width: 56px; height: 44px; } .plain { min-height: 44px; padding: 0; background: none; border: 0; color: var(--ink-2); text-decoration: underline; }
  label { display: grid; gap: 0.3rem; font-weight: 600; } input { min-width: 0; min-height: 44px; padding: 0 0.8rem; font: 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; }
  .list, .shelf { display: grid; gap: 0.5rem; } .list button { display: grid; gap: 0.15rem; padding: 0.7rem 0.9rem; text-align: left; } .list span { font-weight: 400; font-size: 0.92rem; } .shelf { grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr)); } .shelf button { display: grid; gap: 0.4rem; padding: 0.4rem; overflow-wrap: anywhere; min-width: 0; }
  :is(button, input, a):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

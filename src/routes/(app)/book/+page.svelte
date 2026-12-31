<script lang="ts">
  /**
   * Picture books: make one, read one (F294.11). MATT, 2026-12-30: "plan for a future storybook creator, similar to the
   * game creation process". `?make` opens the questions, `?kb=` a book of this browser, `?read=puddles` the example.
   */
  import { goto } from '$app/navigation';
  import { page as here } from '$app/state';
  import { getRegistry, kbUrl } from '$lib/storage/kb-registry';
  import ShellyAsks from '$lib/quiz/ShellyAsks.svelte';
  import type { Question } from '$lib/quiz/quiz';
  import BookReader from '$lib/book/BookReader.svelte';
  import PageEditor from '$lib/book/PageEditor.svelte';
  import PagePicture from '$lib/book/PagePicture.svelte';
  import { STORIES } from '$lib/book/kit';
  import BookChat from '$lib/book/BookChat.svelte';
  import WishMaker from '$lib/book/WishMaker.svelte';
  import SendIt from '$lib/send/SendIt.svelte';
  import { inHash, openFile, tag, unpack } from '$lib/send/pack';
  import { safeBook } from '$lib/book/ask';
  import { bookIn, keepBook, makeBook, myBooks } from '$lib/book/books';
  import { bookFile, fileName } from '$lib/book/file';
  import { drawPage } from '$lib/book/picture';
  import { LIMITS, emptyPage, startBook, type Book } from '$lib/book/plan';

  interface Answers { story: string; hero: string; title: string; by: string }
  const QUESTIONS: readonly Question<Answers>[] = [
    { id: 'story', kind: 'pick', ask: 'What kind of story is it?', why: 'You get eight pages to begin with. Every word and every picture can be changed afterwards.', choices: STORIES.map((s) => ({ value: s.id, label: s.name, hint: s.hint })), read: (a) => a.story, write: (a, story) => ({ ...a, story }) },
    { id: 'hero', kind: 'own', ask: 'What is the badger called?', why: 'The one with the orange hat and the red boots.', optional: true },
    { id: 'title', kind: 'own', ask: 'What goes on the cover?', why: 'You can leave these empty and decide later.', optional: true },
  ];
  let answers = $state<Answers>({ story: '', hero: '', title: '', by: '' }), asking = $state('story'), mine = $state.raw<{ entry: { id: string }; book: Book }[]>([]);
  let book = $state<Book | null>(null), at = $state(-1), changing = $state(false), talking = $state(false), sending = $state(false), sent = $state(false), past = $state.raw<{ book: Book; at: number }[]>([]), busy = $state(''), problem = $state(''), saved = $state(''), missing = $state(false), id = '';
  const making = $derived(here.url.searchParams.has('make')), example = $derived(here.url.searchParams.get('read')), wanted = $derived(here.url.searchParams.get('kb'));
  /** A book that somebody sent is shown at once, and kept only when the reader says so. */
  async function open(from: () => Promise<unknown>) { problem = ''; try { const b = safeBook(await from()); if (!b) throw new Error('There is no book in that link or file.'); book = b; at = -1; sent = true; } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  $effect(() => { const l = inHash('book', here.url.hash); if (l && !wanted) void open(() => unpack(l)); });
  async function keep() { if (busy || !book) return; busy = 'Keeping it…'; try { await goto(kbUrl(await makeBook($state.snapshot(book) as Book), '/book')); } catch (e) { problem = `The book could not be saved. ${e instanceof Error ? e.message : String(e)}`; } finally { busy = ''; } }
  $effect(() => {
    const want = wanted, read = example; book = null; missing = false; sent = false; talking = false; sending = false; past = []; at = -1; changing = false; saved = ''; problem = '';
    if (read) { book = startBook(read, '', 'Reckons.AI'); return; } if (!want) return;
    id = getRegistry().find((k) => k.id === want)?.id ?? ''; if (!id) { missing = true; return; }
    void bookIn(id).then((b) => { if (wanted !== want) return; if (b) { book = b; before = JSON.stringify(b); } else missing = true; });
  });
  /** Kept a moment after the last change, one save at a time. */
  let before = '', timer: ReturnType<typeof setTimeout> | undefined, line: Promise<unknown> = Promise.resolve();
  $effect(() => { if (!book || !wanted) return; const text = JSON.stringify(book); if (text === before) return; before = text; saved = 'Saving…'; clearTimeout(timer); timer = setTimeout(save, 600); });
  function save() { clearTimeout(timer); timer = undefined; if (!before || !id) return line; const to = id, text = before; return (line = line.then(() => keepBook(to, JSON.parse(text) as Book)).then(() => { if (text === before) saved = 'Saved in this browser'; }, (e) => { saved = ''; problem = `The last change was not saved. ${e instanceof Error ? e.message : String(e)}`; })); }
  $effect(() => () => { if (timer) void save(); });
  /** Read again each time the list is shown, after the last change was written. */
  $effect(() => { if (wanted || making || example) return; void line.then(() => myBooks()).then((b) => (mine = b)); });

  async function make() { if (busy) return; busy = 'Making it…'; problem = ''; try { const made = await makeBook(startBook(answers.story || 'puddles', answers.hero, answers.by, answers.title)); answers = { story: '', hero: '', title: '', by: '' }; asking = 'story'; await goto(kbUrl(made, '/book')); } catch (e) { problem = `The book could not be saved. ${e instanceof Error ? e.message : String(e)}`; } finally { busy = ''; } }
  function move(by: 1 | -1) { if (!book) return; const p = [...book.pages], [x] = p.splice(at, 1); p.splice(at + by, 0, x); book.pages = p; at += by; }
  function add() { if (!book) return; book.pages = [...book.pages.slice(0, at + 1), emptyPage(book.pages[at]), ...book.pages.slice(at + 1)]; at++; }
  function remove() { if (!book || (book.pages[at].text && !confirm('Take this page out of the book?'))) return; book.pages = book.pages.filter((_, i) => i !== at); at = Math.min(at, book.pages.length - 1); }
  async function whole(): Promise<string[]> { const b = $state.snapshot(book) as Book, pictures: string[] = []; for (const [i, p] of b.pages.entries()) { busy = `Drawing page ${i + 1} of ${b.pages.length}…`; pictures.push((await drawPage(p, 1024, b)).toDataURL('image/jpeg', 0.86)); await new Promise((r) => setTimeout(r, 0)); } return pictures; }
  async function packed(letters: string): Promise<File> { try { return new File([bookFile($state.snapshot(book) as Book, await whole(), tag('book', letters))], fileName(book!.title), { type: 'text/html' }); } finally { busy = ''; } }
  async function print() {
    if (busy || !book) return; problem = '';
    try {
      const html = bookFile($state.snapshot(book) as Book, await whole());
      const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0'; f.title = 'The book, for printing'; f.onload = () => { const w = f.contentWindow; if (!w || w.location.href === 'about:blank') return; w.onafterprint = () => f.remove(); w.focus(); w.print(); }; f.srcdoc = html; document.body.append(f);
    } catch (e) { problem = `The book could not be put together. ${e instanceof Error ? e.message : String(e)}`; } finally { busy = ''; }
  }
</script>

<svelte:head><title>{book?.title ?? 'Make a picture book'} · Reckons.AI</title></svelte:head>

<div class="shelf">
  {#if missing}<h1>That book is not here</h1><p>Books stay in the browser they were made in. <a href="/book">See the books on this device</a></p>
  {:else if making}
    <ShellyAsks questions={QUESTIONS} bind:answers bind:at={asking} last={busy || 'Make my book'} ondone={make} onleave={() => goto('/book')}>
      {#snippet own(q)}
        {#if q === 'hero'}<label class="ask">Name<input type="text" maxlength={LIMITS.hero} placeholder="Bramble" bind:value={answers.hero} /></label>
        {:else if q === 'title'}<div class="two"><label class="ask">Title<input type="text" maxlength={LIMITS.title} placeholder={startBook(answers.story || 'puddles', answers.hero).title} bind:value={answers.title} /></label><label class="ask">Who made it?<input type="text" maxlength={LIMITS.by} placeholder="Your names" bind:value={answers.by} /></label></div>{/if}
      {/snippet}
    </ShellyAsks>
    {#if problem}<p class="bad" role="alert">{problem}</p>{/if}
  {:else if book}
    <div class="top"><a class="up" href="/book" onclick={() => { if (sent) { book = null; sent = false; } }}>All books</a>{#if saved}<span role="status">{saved}</span>{/if}</div>
    <BookReader {book} bind:at />
    {#if wanted}
      <div class="tools">
        <button type="button" aria-expanded={changing} onclick={() => { changing = !changing; }}>{changing ? 'Done changing' : at < 0 ? 'Change the cover' : 'Change this page'}</button>
        <button type="button" aria-expanded={talking} onclick={() => (talking = !talking)}>Tell Shelly what to change</button><button type="button" aria-expanded={sending} onclick={() => (sending = !sending)}>Send it</button><button type="button" onclick={print} disabled={!!busy}>Print</button>{#if busy}<span role="status">{busy}</span>{/if}
      </div>
      {#if sending}{#key JSON.stringify(book)}<SendIt kind="book" title={book.title} what={$state.snapshot(book)} file={packed} />{/key}{/if}
      {#if talking}<BookChat {book} {at} onchange={(c) => { past = [...past.slice(-29), { book: $state.snapshot(book) as Book, at }]; book = c.book; at = c.at; }} onundo={past.length ? () => { const was = past.at(-1)!; past = past.slice(0, -1); book = was.book; at = was.at; } : undefined} />{/if}
      {#if changing}
        {#if at < 0}<section class="two edit" aria-label="Change the cover"><label class="ask">Title<input type="text" maxlength={LIMITS.title} bind:value={book.title} /></label><label class="ask">Who made it?<input type="text" maxlength={LIMITS.by} bind:value={book.by} /></label></section><p>To change a page, turn to it.</p>
        {:else if book.pages[at]}<PageEditor bind:page={book.pages[at]} number={at + 1} of={book.pages.length} {book} onmove={move} onadd={add} onremove={remove} />{/if}
      {/if}
    {:else if sent}<div class="tools"><button type="button" onclick={keep} disabled={!!busy}>Keep it here, to read again or change</button><a class="up" href="/book?make">Make your own</a></div>
    {:else}<div class="tools"><a class="start" href="/book?make">Make your own</a></div>{/if}
    {#if problem}<p class="bad" role="alert">{problem}</p>{/if}
  {:else if !wanted}
    <section class="hero">
      <div><h1>Make a picture book together</h1><p>Pick a story, give the badger a name, and change every page until it is yours. Then read it, let it read to you, print it or send it.</p>
        <div class="tools"><a class="start" href="/book?make">Start</a><a class="up" href="/book?read=puddles">Read an example first</a></div><p class="small">It works without an account and without AI. Your words and drawings stay in this browser.</p></div>
      <PagePicture page={startBook('lantern').pages[4]} hero="Bramble" size={768} />
    </section>
    <WishMaker hash={here.url.hash} onbook={async (b) => { await goto(kbUrl(await makeBook(b), '/book')); }} />
    {#if mine.length}<h2>Your books</h2><ul>{#each mine as b (b.entry.id)}<li><a href={kbUrl(b.entry.id, '/book')}><PagePicture page={b.book.pages[0]} hero={b.book.hero} book={b.book} size={384} /><b>{b.book.title}</b>{#if b.book.by}<span>by {b.book.by}</span>{/if}</a></li>{/each}</ul>{/if}
    <div class="tools"><label class="file">Open a book somebody sent you<input type="file" accept=".html,.htm,text/html" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void open(() => openFile('book', f)); }} /></label><a class="up" href="/interact">You can make a game too</a></div>{#if problem}<p class="bad" role="alert">{problem}</p>{/if}
  {/if}
</div>

<style>
  .shelf { position: relative; z-index: 1; display: grid; gap: 1.1rem; width: min(68rem, 100vw - 3rem); margin-left: 50%; translate: -50% 0; padding: 1.2rem 0 8rem; color: var(--ink); } @media (max-width: 1023px) { .shelf { width: auto; margin: 0; translate: none; padding-top: 0.5rem; } }
  h1 { margin: 0; font: 800 clamp(2.1rem, 6.5vw, 3.6rem)/1.05 var(--font-display); text-wrap: balance; } h2 { margin: 1.4rem 0 0; font-size: 1.5rem; } p { margin: 0; max-width: 40rem; font-size: 1.1rem; line-height: 1.55; color: var(--ink-2); } .small { font-size: 1rem; }
  .hero { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); align-items: center; gap: clamp(1.4rem, 5vw, 4rem); } .hero > div:first-child { display: grid; gap: 1.1rem; } @media (max-width: 760px) { .hero { grid-template-columns: minmax(0, 1fr); } }
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 0.8rem 1.2rem; } .start { display: inline-grid; place-items: center; min-height: 60px; min-width: 10rem; padding: 0 1.8rem; font: 800 1.35rem var(--font-body); color: #fff; background: #12776d; border-radius: 30px; text-decoration: none; }
  .file { position: relative; cursor: pointer; } .file input { position: absolute; opacity: 0; width: 1px; height: 1px; } .file:focus-within { outline: 3px solid var(--accent); outline-offset: 3px; }
  .tools :is(button, .file) { display: inline-flex; align-items: center; min-height: 48px; padding: 0 1.3rem; font: 600 1rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 24px; cursor: pointer; } .tools button:disabled { opacity: 0.5; cursor: default; } .tools span, .top span { color: var(--ink-2); }
  .top { display: flex; justify-content: space-between; align-items: center; } .up { display: inline-flex; align-items: center; min-height: 44px; color: var(--ink-2); text-underline-offset: 3px; } p a { color: var(--accent); display: inline-block; padding: 0.6rem 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr)); gap: 1.6rem 1.2rem; } li a { display: grid; gap: 0.3rem; color: var(--ink); text-decoration: none; } li b { margin-top: 0.4rem; font-size: 1.15rem; overflow-wrap: anywhere; } li span { color: var(--ink-2); }
  .ask { display: grid; gap: 0.35rem; color: var(--ink-2); min-width: 0; } .ask input { min-height: 52px; min-width: 0; padding: 0 1rem; font: 1.15rem var(--font-body); color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 12px; } .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: 1rem; } .edit { padding: 1.2rem; background: var(--surface); border: 1px solid var(--line); border-radius: 18px; }
  .bad { color: var(--danger); } :is(a, button, input):focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
</style>

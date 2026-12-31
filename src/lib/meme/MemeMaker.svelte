<script lang="ts">
  /**
   * Makes a meme (F161): first a picture and what it is about, then the words, which stay words until it is saved or sent.
   * The same maker opens beside the canvas, from a story step or from Reckoning, and on a page of its own.
   */
  import { untrack } from 'svelte';
  import { sources, statements } from '$lib/stores/kb.svelte';
  import { smallPicture } from '$lib/game/picture';
  import { doorIn, hello, known, remember, work } from '$lib/runner/client';
  import SendIt from '$lib/send/SendIt.svelte';
  import { tag } from '$lib/send/pack';
  import { SITUATIONS, isSituation, situationFile, situationOf, type SituationId } from './kit';
  import { LIMITS, memesIn, nameOf, okLink, okOwn, pictureUrl, place, readMeme, safeMeme, said, type Meme } from './plan';
  import { byModel, byRule } from './words';
  import { drawMeme, picture, type Box } from './draw';
  import { keepMeme, refused } from './keep';
  import { memeFile, memeFileName } from './file';
  let { about = '', start = null, hash = '' }: { /** The entity that is selected. */ about?: string; /** A meme that somebody sent. */ start?: Meme | null; hash?: string } = $props();

  const EMPTY: Meme = { picture: '', words: [], look: 'outline', news: '', link: '', means: '', from: 'ours' };
  let m = $state<Meme>(untrack(() => ($state.snapshot(start) as Meme | null) ?? structuredClone(EMPTY))), made = $state(untrack(() => !!start)), had = $state(''), kept = $state(''), on = $state('');
  let ideas = $state<string[][]>([]), held = $state(-1), busy = $state(''), said1 = $state(''), problem = $state(''), wish = $state(''), describing = $state(false), sending = $state(false), can = $state({ picture: false, story: false }), stop: AbortController | null = null;
  let canvas = $state<HTMLCanvasElement>(), boxes: Box[] = [];
  const text = (e: unknown) => (e instanceof Error ? e.message : String(e)), now = () => $state.snapshot(m) as Meme, same = $derived(kept === JSON.stringify(m)), slots = $derived(situationOf(m.picture).slots);
  const label = (iri: string) => statements().find((s) => s.s.value === iri && s.p.value.endsWith('#label') && s.status !== 'rejected' && s.status !== 'superseded')?.o.value ?? '';
  const mine = $derived(memesIn(statements())), subject = $derived(about && !mine.includes(about) ? label(about) : '');
  /** What is already known about the selected thing, ready to use as the context. */
  const facts = $derived(subject ? statements().filter((s) => s.s.value === about && s.o.kind === 'literal' && !s.o.value.startsWith('data:') && (s.status === 'confirmed' || s.status === 'refined') && /(description|summary|comment|text|note)$/i.test(s.p.value)).map((s) => s.o.value).slice(0, 3) : []);
  const pages = $derived(sources().filter((s) => /^https?:/.test(s.uri)).slice(0, 12));
  const pictures = $derived([...new Set(statements().filter((s) => s.p.value === 'urn:kbase:predicate/photo' && (s.status === 'confirmed' || s.status === 'refined') && !mine.includes(s.s.value) && (okOwn(s.o.value) || /^\/(?!\/)/.test(s.o.value))).map((s) => s.o.value))].slice(0, 12));

  $effect(() => { const d = doorIn(hash); if (d) { remember(d); history.replaceState(history.state, '', location.pathname + location.search); } if (d || known()) void hello().then((i) => { const has = (j: string) => i.plugins.some((p) => p.jobs.includes(j)); can = { picture: has('picture'), story: has('story') }; }, () => {}); });
  $effect(() => () => stop?.abort());
  // A meme that is selected is the one that is open here.
  $effect(() => { const iri = about; untrack(() => { if (iri && iri !== had && mine.includes(iri) && (!made || same)) open(iri); }); });
  // One drawing at a time, and always the newest.
  let drawing = false, again = false;
  $effect(() => { JSON.stringify(m); void held; void canvas; if (made) void draw(); });
  async function draw() { if (drawing) { again = true; return; } drawing = true; try { do { again = false; if (canvas) boxes = await drawMeme(canvas, now(), 1080, held); } while (again); } catch (e) { problem = text(e); } finally { drawing = false; } }

  function open(iri: string) { const was = readMeme(statements(), iri); if (!was) return; m = was; had = iri; on = statements().find((s) => s.s.value === iri && s.p.value === 'urn:kbase:predicate/about' && (s.status === 'confirmed' || s.status === 'refined'))?.o.value ?? ''; made = true; ideas = []; held = -1; kept = JSON.stringify(m); sending = false; problem = said1 = ''; }
  function fresh() { stop?.abort(); m = structuredClone(EMPTY); made = false; had = kept = on = ''; ideas = []; held = -1; sending = false; problem = said1 = ''; }
  /** Another picture keeps the words that were typed, in the places of the new one. */
  function use(p: string, from: Meme['from'] = 'ours') { const were = m.words.map((w) => w.text); m.picture = p; m.from = from; if (made) m.words = place(p, were); problem = ''; }
  async function own(from: Blob, by: Meme['from'] = 'own') { problem = ''; try { const b = await createImageBitmap(from).catch(() => { throw new Error('This browser cannot open that file as a picture. Try a JPEG, PNG or WebP.'); }), r = Math.min(2, Math.max(0.5, b.width / b.height)); b.close(); for (const most of [1080, 760, 480]) { const p = await smallPicture(from, Math.round(r >= 1 ? most : most * r), Math.round(r >= 1 ? most / r : most)); if (okOwn(p)) return use(p, by); } throw new Error('That picture is too large to keep. Try another one.'); } catch (e) { problem = text(e); } }
  async function long(say: string, f: (signal: AbortSignal) => Promise<void>) { if (stop) return; const it = (stop = new AbortController()); busy = say; problem = said1 = ''; try { await f(it.signal); } catch (e) { if (!it.signal.aborted) problem = text(e); } finally { if (stop === it) stop = null; busy = ''; } }
  const paint = () => long('Drawing it…', async (signal) => { const { blob } = await work({ kind: 'picture', prompt: `${wish.trim()}. Bold colorful cartoon illustration, thick clean ink outlines, flat bright colors, funny expressive faces, simple uncluttered background. No text, no letters.`, width: 1024, height: 1024, seed: Math.floor(Math.random() * 1e9) }, (s) => { busy = `Drawing it… ${Math.round(s.seconds)} seconds`; }, signal); signal.throwIfAborted(); await own(blob, 'drawn'); });
  function make() { const no = refused(m); if (no) { problem = no; return; } m.link = okLink(m.link); ideas = byRule(m); m.words = place(m.picture, ideas[0] ?? []); made = true; problem = ''; if (can.story) void think(); }
  /** The first words are there at once. What the model writes is offered beside them, and never put on the picture by itself. */
  const think = () => long('Thinking of words…', async (signal) => { const from = m.picture, more = await byModel(now(), Math.floor(Math.random() * 1e9), (s) => { busy = `Thinking of words… ${Math.round(s.seconds)} seconds`; }, signal); if (!signal.aborted && m.picture === from) ideas = [...more, ...byRule(m)]; });

  const at = (e: PointerEvent) => { const r = canvas!.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  let grip: { dx: number; dy: number } | null = null;
  function down(e: PointerEvent) { const p = at(e), i = boxes.reduce((was, b, j) => (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h ? j : was), -1); held = i; if (i < 0) return; e.preventDefault(); canvas!.setPointerCapture(e.pointerId); grip = { dx: boxes[i].x + boxes[i].w / 2 - p.x, dy: boxes[i].y + boxes[i].h / 2 - p.y }; }
  function drag(e: PointerEvent) { if (!grip || held < 0) return; const p = at(e), w = m.words[held]; w.x = Math.min(1, Math.max(0, p.x + grip.dx)); w.y = Math.min(1, Math.max(0, p.y + grip.dy)); }
  function nudge(e: KeyboardEvent, i: number) { const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const w = m.words[i]; w.x = Math.min(1, Math.max(0, w.x + d[0] * 0.02)); w.y = Math.min(1, Math.max(0, w.y + d[1] * 0.02)); }

  const act = (say: string, f: () => Promise<string>) => async () => { if (busy) return; problem = said1 = ''; const no = refused(m); if (no) { problem = no; return; } busy = say; held = -1; try { said1 = await f(); } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) problem = text(e); } finally { busy = ''; } };
  const keep = act('Keeping it…', async () => { const it = now(), topic = had ? on : subject ? about : ''; had = await keepMeme(it, had, topic); on = topic; kept = JSON.stringify(it); return 'Kept, with what it is about.'; });
  const file = async () => new File([await picture(now(), 1080, 'image/png')], memeFileName(m).replace(/html$/, 'png'), { type: 'image/png' });
  const save = act('Saving…', async () => { const f = await file(), a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); return 'Saved with your downloads.'; });
  const copy = act('Copying…', async () => { await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture(now(), 1080, 'image/png') })]); return 'Copied. Paste it into a message.'; });
  const hand = act('Getting it ready…', async () => { await navigator.share({ files: [await file()], title: nameOf(m) }); return 'Handed over.'; });
  const shares = typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [new File([], 'a.png', { type: 'image/png' })] });
  async function packed(letters: string): Promise<File> { const b = await picture(now(), 1080, 'image/jpeg', 0.88), data = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); }); return new File([memeFile(now(), data, tag('meme', letters))], memeFileName(m), { type: 'text/html' }); }
</script>

{#snippet choose()}
  <div class="grid" role="group" aria-label="Pictures">
    {#each Object.keys(SITUATIONS) as SituationId[] as id (id)}<button type="button" class="pic" aria-pressed={m.picture === id} onclick={() => use(id)}><img src={situationFile(id)} alt="" loading="lazy" />{SITUATIONS[id].name}</button>{/each}
    {#each pictures as p (p)}<button type="button" class="pic" aria-pressed={m.picture === p} onclick={async () => { if (okOwn(p)) use(p, 'own'); else try { await own(await (await fetch(p)).blob()); } catch (e) { problem = text(e); } }}><img src={p} alt="" loading="lazy" />Kept here</button>{/each}
  </div>
  <div class="do"><label class="file">Use my own picture<input type="file" accept="image/*" onchange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void own(f); }} /></label>{#if can.picture}<button type="button" aria-expanded={describing} onclick={() => (describing = !describing)}>Describe one</button>{/if}</div>
  {#if m.picture && m.from !== 'ours'}<p class="note">{m.from === 'own' ? 'A photo belongs to whoever took it, and a face to the person. Use one you may use, and ask the person in it. There is no public list of memes here: only the people you send it to see it.' : 'Drawn on this computer.'}</p>{/if}
  {#if describing && can.picture}<form class="do" onsubmit={(e) => { e.preventDefault(); if (wish.trim()) void paint(); }}><input class="grow" type="text" maxlength="400" aria-label="What is in the picture?" placeholder="A goose with a megaphone in a library. No real people" bind:value={wish} /><button type="submit" disabled={!!busy || !wish.trim()}>Draw it here</button></form>{/if}
{/snippet}
{#snippet context()}
  <label>What happened?<textarea rows="3" maxlength={LIMITS.news} placeholder="Paste a headline, or say it yourself" bind:value={m.news}></textarea></label>
  {#if subject || facts.length || pages.length}<div class="do small">{#if subject}<button type="button" onclick={() => (m.news = subject)}>{subject.slice(0, 40)}</button>{/if}{#each facts as f (f)}<button type="button" onclick={() => (m.news = f.slice(0, LIMITS.news))}>{f.slice(0, 40)}…</button>{/each}
    {#if pages.length}<select aria-label="Take a page that is kept here" onchange={(e) => { const s = pages.find((x) => x.id === e.currentTarget.value); if (s) { m.news = s.title.slice(0, LIMITS.news); m.link = okLink(s.uri); } e.currentTarget.value = ''; }}><option value="">A page kept here…</option>{#each pages as s (s.id)}<option value={s.id}>{s.title.slice(0, 60)}</option>{/each}</select>{/if}</div>{/if}
  <label>What do you want to say with it?<textarea rows="2" maxlength={LIMITS.means} placeholder="We saw it coming, and nobody listened" bind:value={m.means}></textarea></label>
  <label>Where can people read about it? <span>You can leave this empty.</span><input type="url" maxlength={LIMITS.link} placeholder="https://" bind:value={m.link} /></label>
{/snippet}

<div class="meme"><div class="cols">
  {#if !made}
    <section aria-label="The picture"><h3>Pick a picture</h3>{@render choose()}{#if okOwn(m.picture)}<img class="chosen" src={m.picture} alt="The one you picked" />{/if}</section>
    <section aria-label="What it is about"><h3>What is it about?</h3>{@render context()}
      <div class="do"><button type="button" class="go" disabled={!m.picture || !!busy} onclick={make}>{m.picture ? 'Make the meme' : 'Pick a picture first'}</button></div>
      <p class="note">You can change every word afterwards. {can.story ? 'The small model on this computer suggests more.' : 'It works without AI.'}</p></section>
  {:else}
    <section class="stage"><canvas bind:this={canvas} width="1080" height="1080" role="img" aria-label="{situationOf(m.picture).name}. {said(m) || 'No words yet'}" class:grab={m.words.length} onpointerdown={down} onpointermove={drag} onpointerup={() => (grip = null)} onpointercancel={() => (grip = null)}></canvas>
      <div class="do">{#if shares}<button type="button" class="go" onclick={hand} disabled={!!busy}>Send the picture</button>{/if}<button type="button" class:go={!shares} onclick={save} disabled={!!busy}>Save the picture</button><button type="button" onclick={copy} disabled={!!busy}>Copy it</button><button type="button" onclick={keep} disabled={!!busy || same}>{same ? 'Kept in this space' : had ? 'Keep the changes' : 'Keep it in this space'}</button></div></section>
    <section aria-label="The words"><h3>The words</h3><p class="note">Drag them on the picture, or change them here.</p>
      {#each m.words as w, i (i)}
        <div class="line" class:held={held === i}><input type="text" class="grow" maxlength={LIMITS.text} aria-label={slots[i]?.hint ?? `Text ${i + 1}`} placeholder={slots[i]?.hint ?? 'More words'} bind:value={w.text} onfocus={() => (held = i)} onblur={() => (held = -1)} />
          <button type="button" class="sq" aria-label="Smaller" onclick={() => (w.size = Math.max(0.4, w.size - 0.15))}>A−</button><button type="button" class="sq" aria-label="Bigger" onclick={() => (w.size = Math.min(2.5, w.size + 0.15))}>A+</button>
          <button type="button" class="sq" aria-label="Move with the arrow keys" title="Move with the arrow keys" onfocus={() => (held = i)} onblur={() => (held = -1)} onkeydown={(e) => nudge(e, i)}>✥</button><button type="button" class="sq" aria-label="Take these words out" onclick={() => { m.words = m.words.filter((_, j) => j !== i); held = -1; }}>✕</button></div>
      {/each}
      <div class="do">{#if m.words.length < LIMITS.words}<button type="button" onclick={() => (m.words = [...m.words, { text: '', x: 0.5, y: 0.5, w: 0.9, size: 1 }])}>Add words</button>{/if}<button type="button" onclick={() => (m.look = m.look === 'strip' ? 'outline' : 'strip')}>{m.look === 'strip' ? 'White letters' : 'Letters on white'}</button>{#if can.story}<button type="button" onclick={think} disabled={!!busy}>Suggest words</button>{/if}</div>
      {#if ideas.length}<div class="ideas" role="group" aria-label="Words to try">{#each ideas as idea, i (i)}<button type="button" onclick={() => (m.words = place(m.picture, idea))}>{idea.filter(Boolean).join(' / ')}</button>{/each}</div>{/if}
      <details><summary>What it is about</summary>{@render context()}</details>
      <details><summary>Another picture</summary>{@render choose()}</details>
      <div class="do"><button type="button" aria-expanded={sending} onclick={() => (sending = !sending)}>Send it with what it is about</button><button type="button" onclick={() => { if (same || !said(m) || confirm('Start a new one? This one is not kept.')) fresh(); }}>Start a new one</button></div>
      {#if sending}{#key JSON.stringify(m)}<SendIt kind="meme" title={nameOf(m)} what={safeMeme(now())} file={packed} />{/key}{/if}</section>
  {/if}
  {#if busy}<p class="note wide" role="status">{busy} {#if stop}<button type="button" class="plain" onclick={() => stop?.abort()}>Stop</button>{/if}</p>{:else if said1}<p class="note wide" role="status">{said1}</p>{/if}{#if problem}<p class="bad wide" role="alert">{problem}</p>{/if}
  {#if !made && mine.length}<section class="wide" aria-label="Your memes"><h3>Your memes</h3><div class="grid">{#each mine as iri (iri)}<button type="button" class="pic" onclick={() => open(iri)}><img src={statements().filter((s) => s.s.value === iri && s.p.value === 'urn:kbase:predicate/photo' && (s.status === 'confirmed' || s.status === 'refined')).at(-1)?.o.value ?? pictureUrl({ picture: 'surprise' })} alt="" />{label(iri)}</button>{/each}</div></section>{/if}
</div></div>

<style>
  .meme { container-type: inline-size; color: var(--ink); } .cols { display: grid; gap: 1.1rem; } section { display: grid; align-content: start; gap: 0.8rem; min-width: 0; } @container (min-width: 700px) { .cols { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 2rem; } .wide { grid-column: 1 / -1; } .stage { position: sticky; top: 1rem; align-self: start; } }
  h3 { margin: 0; font: 700 1.05rem var(--font-body); } .note { margin: 0; color: var(--ink-2); font-size: 0.92rem; line-height: 1.45; } .bad { margin: 0; color: var(--danger); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(6.4rem, 1fr)); gap: 0.5rem; } .pic { display: grid; gap: 0.25rem; align-content: start; min-width: 0; padding: 0.3rem 0.3rem 0.5rem; font: 0.85rem/1.25 var(--font-body); color: var(--ink); background: var(--surface-2); border: 2px solid transparent; border-radius: 12px; cursor: pointer; overflow-wrap: anywhere; } .pic[aria-pressed='true'] { border-color: var(--accent); } .pic img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; }
  .chosen { width: 100%; max-height: 16rem; object-fit: contain; border-radius: 10px; background: var(--surface-2); }
  canvas { display: block; width: 100%; height: auto; max-height: 72vh; object-fit: contain; border-radius: 12px; touch-action: pan-y; } .grab { cursor: grab; touch-action: none; }
  label { display: grid; gap: 0.3rem; font-weight: 600; min-width: 0; } label span { font-weight: 400; color: var(--ink-2); } input, textarea, select { min-width: 0; width: 100%; padding: 0.6rem 0.8rem; font: 1rem/1.4 var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; } textarea { resize: vertical; } select { width: auto; max-width: 100%; }
  .do { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; } .do > button, .file { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .small > button { font-weight: 400; } .do > .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.55; cursor: default; }
  .file { position: relative; } .file input { position: absolute; opacity: 0; width: 1px; height: 1px; } .grow { flex: 1 1 11rem; }
  .line { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0.3rem; border-radius: 12px; } .held { background: var(--surface-2); } .sq { width: 44px; height: 44px; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; cursor: pointer; }
  .ideas { display: grid; gap: 0.4rem; } .ideas button { min-height: 44px; padding: 0.5rem 0.8rem; text-align: left; font: 0.95rem/1.35 var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; cursor: pointer; }
  details { border-top: 1px solid var(--line); } summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; font-weight: 600; } details[open] { display: grid; gap: 0.8rem; padding-bottom: 0.6rem; } .plain { padding: 0; font: inherit; color: var(--accent); background: none; border: 0; text-decoration: underline; cursor: pointer; }
  :is(button, input, textarea, select, summary):focus-visible, .file:focus-within { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

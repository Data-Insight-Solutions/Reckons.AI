<script lang="ts">
  /** Pictures of this knowledge base, every version side by side: look at them large, use one, ask for more (F294.10). */
  import { statements, setStatuses } from '$lib/stores/kb.svelte';
  import { generationJobs as gen, submitJobs } from '$lib/stores/generation-jobs.svelte';
  import { askFor, firstWords, partsOf } from '$lib/game/maker/pictures';
  import { isEmoji, type GamePlan } from '$lib/game/maker/plan';
  import { choose, putAway, shelves, type Shelf, type Version } from './gallery';
  let { plan }: { plan: GamePlan | null } = $props();
  const STANDS = { used: 'In use', new: 'New', before: 'Earlier' }, parts = $derived(plan ? partsOf(plan) : []), can = $derived(gen.available('image'));
  const found = $derived(shelves(statements(), Object.fromEntries(parts.map((p) => [p.iri, p.name]))));
  /** A game shows all its parts, also one that is still an emoji. */
  const all = $derived<(Shelf & { emoji?: string })[]>([...parts.map((p) => ({ ...(found.find((f) => f.iri === p.iri) ?? { iri: p.iri, one: true, versions: [] }), name: p.name, emoji: isEmoji(p.picture) ? p.picture : undefined })), ...found.filter((f) => !parts.some((p) => p.iri === f.iri)).sort((a, b) => b.versions.length - a.versions.length)]);
  let some = $state(true), asking = $state(''), words = $state(''), many = $state(4), problem = $state(''), busy = $state(false), open = $state<{ iri: string; at: number } | null>(null), large: HTMLDialogElement | undefined = $state();
  const shown = $derived(some ? all.slice(0, Math.max(parts.length, 12)) : all), looking = $derived(open && all.find((f) => f.iri === open!.iri)), one = $derived(looking && looking.versions[Math.min(open!.at, looking.versions.length - 1)]);
  const requests = (f: Shelf) => gen.requests.filter((r) => r.stage === 'image' && (f.one ? r.forEntity === f.iri : !r.forEntity && f.name === r.prompt.slice(0, 80)));
  const working = (f: Shelf) => requests(f).filter((r) => !gen.isFinished(r.id)).length;
  const lastWords = (f: Shelf) => requests(f).at(-1)?.prompt ?? f.name;
  async function run(what: () => Promise<unknown>) { problem = ''; busy = true; try { await what(); return true; } catch (e) { problem = e instanceof Error ? e.message : String(e); return false; } finally { busy = false; } }
  const use = (f: Shelf, v: Version) => run(async () => { const id = v.picture; await setStatuses(choose(statements(), f, v)); if (open) open = { iri: f.iri, at: Math.max(0, all.find((x) => x.iri === f.iri)?.versions.findIndex((x) => x.picture === id) ?? 0) }; });
  function begin(f: Shelf) { asking = asking === f.iri ? '' : f.iri; const part = parts.find((p) => p.iri === f.iri); words = part && plan ? firstWords(plan, part.iri, part.name) : lastWords(f); }
  async function more(f: Shelf) {
    const part = parts.find((p) => p.iri === f.iri), prompt = (part && plan ? askFor(plan, part.iri, part.name, words) : words.trim()).slice(0, 2000); if (!prompt) return;
    if (await run(() => submitJobs(Array.from({ length: many }, () => ({ stage: 'image' as const, prompt, ...(f.one ? { forEntity: f.iri } : {}) })), 'story'))) asking = '';
  }
  function look(f: Shelf, at: number) { open = { iri: f.iri, at }; large?.showModal(); }
  function turn(by: number) { if (looking && open) open = { iri: open.iri, at: (open.at + by + looking.versions.length) % looking.versions.length }; }
</script>

<section aria-labelledby="gal" data-testid="studio-gallery">
  <h2 id="gal">Pictures</h2>
  <p class="soft">Every version stays here. Choosing another puts the old one away, and you can always go back.{can ? '' : ' To make new ones, connect a computer that can draw, under Jobs.'}</p>
  <div class="shelves">
  {#each shown as f (f.iri)}
    {@const waits = f.versions.filter((v) => v.standing === 'new')}
    <div class="shelf" class:broad={f.versions.length + working(f) > 1 || asking === f.iri} data-shelf={f.name}>
      <div class="top"><h3>{f.name}</h3>
        {#if waits.length > 1}<button type="button" disabled={busy} onclick={() => run(() => setStatuses(putAway(statements(), f.versions)))}>Put {waits.length} new ones away</button>{/if}
        {#if can}<button type="button" aria-expanded={asking === f.iri} onclick={() => begin(f)}>Make more</button>{/if}</div>
      {#if asking === f.iri}
        <form onsubmit={(e) => { e.preventDefault(); void more(f); }}>
          <label>What should it look like?<textarea rows="2" maxlength="900" bind:value={words}></textarea></label>
          <div><label class="n">How many <select bind:value={many}>{#each [1, 2, 4, 8] as n (n)}<option value={n}>{n}</option>{/each}</select></label><button type="submit" class="go" disabled={busy || gen.busy || !words.trim()}>Make {many}</button></div>
        </form>
      {/if}
      <ul class="versions">
        {#if f.emoji && !f.versions.some((v) => v.standing === 'used')}<li><span class="tile emoji">{f.emoji}</span><span class="stand used">In use</span></li>{/if}
        {#each f.versions as v, i (f.one ? v.picture : v.rows[0].id)}
          <li data-standing={v.standing}><button type="button" class="tile" onclick={() => look(f, i)} aria-label="Look at version {i + 1} of {f.name}, {STANDS[v.standing].toLowerCase()}"><img src={v.picture} alt="" loading="lazy" /></button>
            <span class="stand {v.standing}">{STANDS[v.standing]}</span>{#if v.standing !== 'used'}<button type="button" class="use" disabled={busy} onclick={() => use(f, v)}>Use it</button>{/if}</li>
        {/each}
        {#each Array(working(f)) as _, i (i)}<li><span class="tile wait" role="status">Drawing…</span></li>{/each}
      </ul>
    </div>
  {:else}<p>There are no pictures yet.</p>{/each}
  </div>
  {#if all.length > shown.length}<button type="button" onclick={() => (some = false)}>Show all {all.length}</button>{/if}
  {#if problem}<p class="bad" role="alert">{problem}</p>{/if}

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <dialog bind:this={large} aria-label="Pictures of {looking?.name ?? ''}" onclose={() => (open = null)} onkeydown={(e) => { if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1); }}>
    {#if looking && one}
      <img src={one.picture} alt="{looking.name}, version {open!.at + 1}" />
      <div class="bar"><button type="button" aria-label="The one before" onclick={() => turn(-1)} disabled={looking.versions.length < 2}>‹</button>
        <p><b>{looking.name}</b> {open!.at + 1} of {looking.versions.length}, {STANDS[one.standing].toLowerCase()}{#if one.seed}<span class="soft"> Made on your computer{one.took ? ` in ${one.took}` : ''}, number {one.seed}</span>{/if}</p>
        <button type="button" aria-label="The next one" onclick={() => turn(1)} disabled={looking.versions.length < 2}>›</button>
        {#if one.standing !== 'used'}<button type="button" class="go" disabled={busy} onclick={() => use(looking!, one!)}>Use it</button>{/if}<button type="button" onclick={() => large?.close()}>Close</button></div>
    {/if}
  </dialog>
</section>

<style>
  .shelves { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr)); grid-auto-flow: dense; gap: 0.4rem 1rem; } .shelf { min-width: 0; border-top: 1px solid var(--line); padding: 0.7rem 0; } .shelf.broad { grid-column: 1 / -1; } .top { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.8rem; } h3 { flex: 1 1 5rem; margin: 0; font-size: 1.05rem; overflow-wrap: anywhere; }
  .shelf .versions { display: flex; gap: 0.8rem; margin: 0.4rem 0 0; padding: 6px; list-style: none; overflow-x: auto; } li { flex: 0 0 auto; display: grid; gap: 0.35rem; justify-items: center; align-content: start; }
  .tile { display: grid; place-items: center; width: 132px; height: 132px; padding: 0; overflow: hidden; background: var(--surface-2); border: 0; border-radius: 14px; } button.tile { cursor: zoom-in; } .tile img { width: 100%; height: 100%; object-fit: cover; } .emoji { font-size: 4rem; } .wait { color: var(--muted); animation: breathe 1.6s ease-in-out infinite alternate; }
  li[data-standing='used'] .tile, li:has(.emoji) .tile { outline: 3px solid var(--accent); outline-offset: 2px; } li[data-standing='before'] .tile img { opacity: 0.6; } li[data-standing='before'] .tile:is(:hover, :focus-visible) img { opacity: 1; }
  .stand { font-size: 0.88rem; color: var(--muted); } .stand.used, .stand.new { color: var(--accent); font-weight: 700; }
  button:not(.tile) { min-height: 44px; padding: 0 1rem; font: inherit; font-weight: 600; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } button.go { color: #fff; background: #12776d; border-color: transparent; } button:disabled { opacity: 0.55; cursor: default; } button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  form { display: grid; gap: 0.6rem; max-width: 44rem; margin-top: 0.6rem; } form > div { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; align-items: center; } label { display: grid; gap: 0.3rem; color: var(--ink-2); } .n { display: flex; align-items: center; } textarea, select { font: inherit; padding: 0.6rem; min-height: 44px; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 12px; }
  dialog { width: min(96vw, 60rem); max-height: 94dvh; margin: auto; padding: 0.8rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad-lg); } dialog::backdrop { background: rgba(0, 0, 0, 0.75); } dialog > img { display: block; width: 100%; max-height: 72dvh; object-fit: contain; border-radius: 12px; background: var(--surface-2); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; margin-top: 0.7rem; } .bar p { flex: 1 1 14rem; margin: 0; } .bar .soft { display: block; }
  @keyframes breathe { to { opacity: 0.45; } } @media (prefers-reduced-motion: reduce) { .wait { animation: none; } }
</style>

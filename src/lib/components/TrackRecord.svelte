<script lang="ts">
  /**
   * How close is it? (F336.3) A real example on one side, a version of your own on the other, and for each
   * way it should be alike what an instrument read and what the person says. No AI runs here.
   */
  import { aspectEntity, cleanAspects, shares, type TargetReference } from '$lib/rdf/reckoning-references';
  import { VERDICTS, type Verdict, type Version } from '$lib/rdf/track-record';

  let { reckoning, references, versions, readOnly = false, onjudge }: {
    reckoning: string;
    references: TargetReference[];
    versions: Version[];
    readOnly?: boolean;
    /** The person's verdict on one aspect of one version; null takes it back. */
    onjudge: (version: Version, aspect: string, verdict: Verdict | null) => Promise<void>;
  } = $props();

  const uid = $props.id();
  // The heaviest example first, because that is where the work goes first.
  const byWeight = $derived([...references].sort((a, b) => b.weight - a.weight));
  const share = $derived(shares(references));
  let picked = $state<string | null>(null);
  const reference = $derived(byWeight.find((r) => r.key === picked) ?? byWeight[0]);
  let chosen = $state<number | null>(null);
  const at = $derived(Math.min(chosen ?? versions.length - 1, versions.length - 1));
  const version = $derived(versions[at]);
  let view = $state<string | null>(null);
  const picture = $derived(version.pictures.find((p) => p.view === view) ?? version.pictures[version.pictures.length - 1]);
  /** Examples whose pictures the person asked for: until then nothing is fetched from their pages. */
  let asked = $state<string[]>([]);
  let shown = $state(0);
  let missing = $state<string[]>([]);
  const theirs = $derived((reference.pictures ?? []).filter((p) => !missing.includes(p)));
  const host = $derived.by(() => { try { return new URL(reference.address).hostname; } catch { return ''; } });
  let busy = $state(false);
  let strip = $state<HTMLElement>();
  // The chosen version is kept in sight, sideways only, so the page itself never jumps.
  $effect(() => {
    const item = strip?.children[at] as HTMLElement | undefined;
    if (strip && item) strip.scrollLeft = item.offsetLeft - strip.offsetLeft - (strip.clientWidth - item.clientWidth) / 2;
  });

  const SAID: Record<Verdict, string> = { like: 'Like it', nearly: 'Nearly', 'not yet': 'Not yet' };
  const READ: Record<Verdict, string> = { like: 'sees it', nearly: 'sees it in part', 'not yet': 'does not see it' };
  const rows = $derived(cleanAspects(reference.aspects).map((aspect) => ({ aspect, iri: aspectEntity(reckoning, reference.key, aspect) })));
  const settled = $derived(rows.filter((r) => version.judged.has(r.iri)).length);
  async function judge(iri: string, verdict: Verdict) {
    if (busy) return;
    busy = true;
    try { await onjudge(version, iri, version.judged.get(iri) === verdict ? null : verdict); } finally { busy = false; }
  }
</script>

<div class="record" data-testid="track-record">
  <div class="tabs" role="group" aria-label="Which example to compare with">
    {#each byWeight as r (r.key)}
      <button type="button" aria-pressed={r.key === reference.key} onclick={() => { picked = r.key; shown = 0; }}>{r.name} <small>{share[references.indexOf(r)]}%</small></button>
    {/each}
  </div>

  <div class="pair">
    <figure>
      <div class="frame">
        {#if asked.includes(reference.key) && theirs.length}
          <img src={theirs[Math.min(shown, theirs.length - 1)]} alt="{reference.name}, from its own page" referrerpolicy="no-referrer" onerror={(e) => (missing = [...missing, (e.currentTarget as HTMLImageElement).src])} />
        {:else if theirs.length}
          <div class="ask">
            <p>Its pictures belong to its makers, so they are not kept here.</p>
            <button type="button" onclick={() => (asked = [...asked, reference.key])}>Show them from the web</button>
            <p class="hint">Your browser will fetch them from {new URL(theirs[0]).hostname}.</p>
          </div>
        {:else}
          <div class="ask"><p>{missing.length ? 'Its pictures could not be fetched.' : 'No picture is noted for it.'}</p></div>
        {/if}
      </div>
      <figcaption>
        <b>The example</b> {#if host}<a href={reference.address} target="_blank" rel="noopener noreferrer">{reference.name} at {host}</a>{:else}{reference.name}{/if}
        {#if asked.includes(reference.key) && theirs.length > 1}<button type="button" class="more" onclick={() => (shown = (shown + 1) % theirs.length)}>Next picture ({(shown % theirs.length) + 1} of {theirs.length})</button>{/if}
      </figcaption>
    </figure>
    <figure>
      <div class="frame">
        {#if picture}<img data-testid="version-picture" src={picture.src} alt="{version.name}, {picture.view}" />{:else}<div class="ask"><p>No picture of this version.</p></div>{/if}
      </div>
      <figcaption>
        <b>Yours</b> <span>{version.name}{#if version.made}, {version.made}{/if}</span>
        {#if version.pictures.length > 1}
          <span class="views" role="group" aria-label="View">
            {#each version.pictures as p (p.view)}<button type="button" class="more" aria-pressed={p.view === picture.view} onclick={() => (view = p.view)}>{p.view}</button>{/each}
          </span>
        {/if}
      </figcaption>
    </figure>
  </div>

  <div class="strip" bind:this={strip} role="group" aria-label="Versions, the oldest first">
    {#each versions as v, i (v.iri)}
      {@const small = v.pictures.find((p) => p.view === picture?.view) ?? v.pictures[0]}
      <button type="button" data-testid="version" aria-pressed={i === at} onclick={() => (chosen = i)}>
        {#if small}<img src={small.src} alt="" loading="lazy" />{/if}
        <span>{i + 1}. {v.name}</span>
      </button>
    {/each}
  </div>
  {#if version.changed}<p class="changed" data-testid="version-changed">{version.changed}</p>{/if}

  <ul class="ways">
    {#each rows as r (r.iri)}
      {@const read = version.read.get(r.iri)}
      <li data-testid="way">
        <div class="what">
          <p id="{uid}-{r.iri}">{r.aspect}</p>
          <div class="trail" role="img" aria-label="Over the versions: {versions.map((v, i) => `${i + 1} ${v.judged.has(r.iri) ? `you: ${SAID[v.judged.get(r.iri)!].toLowerCase()}` : v.read.has(r.iri) ? READ[v.read.get(r.iri)!] : 'not looked at'}`).join(', ')}">
            {#each versions as v, i (v.iri)}<i class={(v.judged.get(r.iri) ?? v.read.get(r.iri) ?? 'none').replace(' ', '-')} class:person={v.judged.has(r.iri)} class:now={i === at}></i>{/each}
          </div>
          <p class="hint">{read ? `The checking model ${READ[read]} in this version.` : 'No check can tell this yet, so it is for you to say.'}</p>
        </div>
        <div class="say" role="group" aria-labelledby="{uid}-{r.iri}">
          {#each VERDICTS as v (v)}<button type="button" disabled={readOnly || busy} aria-pressed={version.judged.get(r.iri) === v} onclick={() => judge(r.iri, v)}>{SAID[v]}</button>{/each}
        </div>
      </li>
    {/each}
  </ul>
  <p class="hint" data-testid="track-note">
    You have judged {settled} of {rows.length} for this version.
    {#if at === versions.length - 1}What you call “Like it” here counts as met.{:else}Only the newest version can count as met; what you say here is kept as its history.{/if}
    {#if reference.notWanted}Not wanted from it: {reference.notWanted}.{/if}
  </p>
</div>

<style>
  .record { display: grid; gap: 0.9rem; min-width: 0; }
  button { min-height: 36px; padding: 0.35rem 0.8rem; font: inherit; font-size: 0.84rem; color: var(--ink-2); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  button[aria-pressed='true'] { color: var(--accent); background: var(--accent-soft); border-color: var(--accent); }
  button:disabled { opacity: 0.6; cursor: default; }
  .tabs, .views, .say { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .tabs small { color: var(--muted); }
  .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: 0.8rem; }
  figure { display: grid; gap: 0.4rem; margin: 0; min-width: 0; align-content: start; }
  .frame { aspect-ratio: 16 / 9; display: grid; overflow: hidden; background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  .frame img { width: 100%; height: 100%; min-height: 0; object-fit: cover; }
  figcaption { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.4rem; font-size: 0.84rem; color: var(--ink-2); }
  .more { min-height: 30px; padding: 0.15rem 0.6rem; font-size: 0.78rem; }
  .ask { display: grid; place-content: center; justify-items: center; gap: 0.5rem; padding: 0.8rem; text-align: center; font-size: 0.85rem; }
  .ask p, .changed, .what p { margin: 0; }
  .strip { display: flex; gap: 0.5rem; overflow-x: auto; padding-bottom: 0.4rem; }
  .strip button { flex: 0 0 7.4rem; display: grid; gap: 0.3rem; align-content: start; padding: 0.3rem; text-align: left; font-size: 0.76rem; }
  .strip img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 3px; }
  .changed { font-size: 0.9rem; line-height: 1.5; }
  .ways { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
  .ways li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; padding: 0.7rem 0; border-top: 1px solid var(--line); }
  .what { flex: 1 1 15rem; display: grid; gap: 0.3rem; font-size: 0.9rem; }
  .trail { display: flex; gap: 5px; }
  .trail i { width: 13px; height: 13px; box-sizing: border-box; border: 2px solid var(--line); border-radius: 50%; }
  .trail .like { background: var(--accent); border-color: var(--accent); }
  .trail .nearly { background: linear-gradient(90deg, var(--accent) 50%, transparent 50%); border-color: var(--accent); }
  .trail .not-yet { border-color: var(--muted); }
  .trail .none { border-style: dotted; }
  .trail .person { border-radius: 3px; }
  .trail .now { outline: 2px solid var(--ink); outline-offset: 1px; }
  .hint { margin: 0; font-size: 0.78rem; line-height: 1.5; color: var(--muted); }
  @media (pointer: coarse) { button, .more { min-height: 44px; } }
</style>

<script lang="ts">
  /** One game somebody made, in its own space (F294.9): play it, change an answer, or have this computer draw new pictures for it. */
  import { onMount } from 'svelte';
  import RunnerConnect from '$lib/components/RunnerConnect.svelte';
  import { statements, setStatuses } from '$lib/stores/kb.svelte';
  import { generationJobs as gen, submitJobs, useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { kbUrl } from '$lib/storage/kb-registry';
  import { KINDS, PLACE, WIN, inWords, isEmoji, planRows, thingIri, type GamePlan } from './plan';
  import { LOOKS } from './looks';
  let { plan, id, onchange }: { plan: GamePlan; id: string; onchange: () => void } = $props();
  onMount(() => useGenerationJobs());
  const P = 'urn:kbase:predicate/photo', view = $derived(plan.view || LOOKS[plan.look].view), can = $derived(gen.available('image'));
  const parts = $derived([{ iri: PLACE, name: 'The place', picture: view, wide: true }, ...(plan.kind === 'claw' ? plan.things : plan.things.slice(0, 1)).map((t, i) => ({ iri: thingIri(i), name: t.name, picture: t.picture, wide: false })), { iri: WIN, name: plan.win.name, picture: plan.win.picture, wide: false }]);
  let words = $state<Record<string, string>>({}), open = $state(''), problem = $state(''), copied = $state(false);
  const first = (iri: string, name: string) => (iri === PLACE ? `A wide place ${LOOKS[plan.look].where}` : `A cute glossy toy: ${name}`);
  /** The words for the model: what the person typed, what they like, and what every picture here needs. Never the name of what they like. */
  const prompt = (iri: string, name: string) => [words[iri]?.trim() || first(iri, name), ...plan.likes.flatMap((l) => l.aspects).map((a) => a.trim()).filter(Boolean), iri === PLACE ? 'eye level, wide open ground in front, soft light, rich detail, no people, no text' : 'one single toy in the middle, whole toy visible, plain smooth background, soft studio light, no text'].join(', ').slice(0, 1800);
  async function draw(iri: string, name: string) { problem = ''; try { await submitJobs([{ stage: 'image', prompt: prompt(iri, name), forEntity: iri }], 'story'); open = ''; } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  /** New pictures wait for a yes: they are pending statements, as anything a model made. */
  const waiting = (iri: string) => statements().filter((s) => s.s.value === iri && s.p.value === P && s.status === 'pending');
  const working = (iri: string) => gen.requests.filter((r) => r.forEntity === iri && !gen.isFinished(r.id)).length;
  const failed = (iri: string) => gen.requests.filter((r) => r.forEntity === iri).slice(-1).find((r) => gen.jobOf(r.id)?.state === 'failed');
  async function decide(sourceId: string, iri: string, yes: boolean) {
    const all = statements(), old = yes ? all.filter((s) => s.s.value === iri && s.p.value === P && (s.status === 'confirmed' || s.status === 'refined')).map((s) => ({ id: s.id, status: 'superseded' as const })) : [];
    await setStatuses([...old, ...all.filter((s) => s.sourceId === sourceId && s.status === 'pending').map((s) => ({ id: s.id, status: yes ? 'confirmed' as const : 'rejected' as const }))]);
  }
  async function copy() { await navigator.clipboard.writeText(planRows(plan).filter((r) => !r.o.startsWith('data:')).map((r) => `${r.s.split('/').at(-1)} · ${r.p.split(/[/#]/).at(-1)} · ${r.o.split('/').at(-1)}`).join('\n')); copied = true; }
</script>

<header style:background-image="linear-gradient(90deg, #0a0f14f0 10%, #0a0f1440), url('{view}')">
  <div><h1>{plan.name}</h1><p>{inWords(plan)}</p>
    <div class="do"><a class="play" href={kbUrl(id, KINDS[plan.kind].page)}>Play</a><button type="button" onclick={onchange}>Change my answers</button><a class="plain" href={kbUrl(id, '/?story')}>See it as a space, with Shelly</a></div></div>
  {#if isEmoji(plan.win.picture)}<span class="win" aria-hidden="true">{plan.win.picture}</span>{:else}<img class="win" src={plan.win.picture} alt="" />{/if}
</header>

<h2>Its pictures</h2>
<p class="lead">{can ? 'This computer can draw new ones. A new picture is used once you say yes to it.' : 'The game works with these on any device. Drawing new ones needs a computer with a good graphics card, and takes about a minute for each.'}</p>
<RunnerConnect />
<ul>
  {#each parts as p (p.iri)}
    <li class:wide={p.wide}>
      <span class="face">{#if isEmoji(p.picture)}<span aria-hidden="true">{p.picture}</span>{:else}<img src={p.picture} alt="" loading="lazy" />{/if}</span>
      <b>{p.name}</b>
      {#each waiting(p.iri) as s (s.id)}
        <div class="new"><img src={s.o.value} alt="New picture for {p.name}" /><div><button type="button" class="yes" onclick={() => decide(s.sourceId, p.iri, true)}>Use it</button><button type="button" onclick={() => decide(s.sourceId, p.iri, false)}>No</button></div></div>
      {/each}
      {#if working(p.iri)}<span role="status">Drawing…</span>
      {:else if can && open === p.iri}
        <label>What should it look like?<textarea rows="3" maxlength="600" placeholder={first(p.iri, p.name)} bind:value={words[p.iri]}></textarea></label><div><button type="button" class="yes" onclick={() => draw(p.iri, p.name)}>Draw it</button><button type="button" onclick={() => (open = '')}>Cancel</button></div>
      {:else if can}<button type="button" onclick={() => (open = p.iri)}>Draw a new one</button>{/if}
      {#if failed(p.iri) && !working(p.iri)}<span class="bad">The last one failed: {gen.jobOf(failed(p.iri)!.id)?.error ?? 'no reason was given'}</span>{/if}
    </li>
  {/each}
</ul>
{#if problem || gen.error}<p class="bad" role="alert">{problem || gen.error}</p>{/if}
<details><summary>Everything this game knows about itself</summary><p>These are statements in its space. Change one there, or here with your answers, and the game follows.</p>
  <table><tbody>{#each planRows(plan) as r, i (i)}<tr><td>{r.s.split('/').at(-1)}</td><td>{r.p.split(/[/#]/).at(-1)}</td><td>{r.o.startsWith('data:') ? 'a picture kept in this space' : r.o.startsWith('urn:') ? r.o.split('/').at(-1) : r.o}</td></tr>{/each}</tbody></table>
  <button type="button" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button></details>

<style>
  header { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 1rem; padding: clamp(1.3rem, 5vw, 3rem); background-size: cover; background-position: center; border-radius: var(--rad-lg); }
  h1 { margin: 0; font: 800 clamp(1.9rem, 7vw, 3.2rem)/1.1 var(--font-display); color: #fff; overflow-wrap: anywhere; } header p { max-width: 34rem; color: #e6edf4; line-height: 1.5; }
  .win { width: clamp(84px, 20vw, 190px); aspect-ratio: 1; border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 6px #ffd76a; } span.win { display: grid; place-items: center; font-size: 4rem; background: #fff; }
  .do { display: flex; flex-wrap: wrap; align-items: center; gap: 0.7rem 1rem; margin-top: 1.1rem; }
  .play { display: inline-grid; place-items: center; min-height: 56px; min-width: 9rem; font: 800 1.3rem var(--font-body); color: #fff; background: #158a3e; border-radius: 28px; text-decoration: none; } .plain { color: #fff; padding: 0.7rem 0; }
  button { min-height: 44px; padding: 0 1rem; font: inherit; font-weight: 600; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .yes { color: #fff; background: #12776d; border-color: transparent; } :is(button, a, textarea, summary):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  h2 { margin: 2rem 0 0.3rem; font-size: 1.4rem; } .lead { margin: 0; color: var(--ink-2); line-height: 1.5; max-width: 44rem; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 11rem), 1fr)); gap: 1.4rem 1rem; padding: 0; margin: 1.2rem 0; list-style: none; } li { display: grid; gap: 0.5rem; justify-items: start; align-content: start; min-width: 0; } li b { overflow-wrap: anywhere; } .wide { grid-column: 1 / -1; }
  .face { width: 110px; height: 110px; display: grid; place-items: center; font-size: 3.6rem; border-radius: 50%; overflow: hidden; background: var(--surface-3); } .wide .face { width: min(100%, 22rem); height: auto; border-radius: 14px; } .face img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .new { display: grid; gap: 0.4rem; } .new img { width: 100%; max-width: 16rem; border-radius: 14px; outline: 3px solid var(--accent); } li label { display: grid; gap: 0.3rem; width: 100%; color: var(--ink-2); font-size: 0.92rem; } textarea { font: inherit; padding: 0.6rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
  .bad { color: var(--danger); font-size: 0.92rem; overflow-wrap: anywhere; } details { margin: 1.5rem 0; } summary { min-height: 44px; cursor: pointer; font-weight: 600; } details p { color: var(--ink-2); } table { width: 100%; border-collapse: collapse; font-size: 0.92rem; table-layout: fixed; } td { padding: 0.4rem 0.6rem 0.4rem 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; vertical-align: top; } details button { margin-top: 0.8rem; }
  @media (max-width: 480px) { header { grid-template-columns: 1fr; } .win { width: 96px; } }
</style>

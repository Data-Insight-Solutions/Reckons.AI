<script lang="ts">
  /**
   * Makes a picture, or a 3D object or a clip by way of a picture (F58.14). MATT, 2026-12-30: "picture and 3d model should be seperate,
   * 3d model should just include that image generation also, as a means to develop the 3d, similar to developing the game
   * with intermediate images."
   */
  import { onMount } from 'svelte';
  import RunnerConnect from '$lib/components/RunnerConnect.svelte';
  import { cancelJob, clearJobsError, generationJobs as gen, retryJob, submitJobs, useGenerationJobs } from '$lib/stores/generation-jobs.svelte';
  import { setStatuses, statements } from '$lib/stores/kb.svelte';
  import type { GenerationRequest } from '$lib/generation/protocol';
  import { NEXT, ask, resultOf, verdict, wishOf, type Goal } from './assets';
  let { goal, about }: { goal: Goal; about: string } = $props();
  onMount(() => useGenerationJobs());
  /** The stage after the picture, if there is one. */
  const next = $derived(goal === 'picture' ? null : NEXT[goal]);
  let wish = $state(''), moves = $state(''), chosen = $state(''), problem = $state('');
  const live = (id: string) => !gen.isFinished(id), failed = (r: GenerationRequest) => gen.jobOf(r.id)?.state === 'failed';
  const newest = $derived([...gen.requests].reverse()), pictures = $derived(newest.filter((r) => r.stage === 'image').slice(0, 12)), done = $derived(pictures.filter((r) => resultOf(statements(), r.id)));
  /** The picture that was pointed at, or else the newest one. */
  const picked = $derived(done.find((r) => r.id === chosen) ?? done[0]), from = $derived(picked && resultOf(statements(), picked.id)), shapes = $derived(picked ? newest.filter((r) => r.stage === next && r.parentId === picked.id) : []);
  const working = $derived(newest.filter((r) => live(r.id) && (r.stage === 'image' || r.stage === next)));
  const step = $derived(!picked ? 1 : shapes.length ? 3 : 2);
  async function run(f: () => Promise<unknown>) { problem = ''; try { await f(); } catch (e) { problem = e instanceof Error ? e.message : String(e); } }
  // A picture on the way to 3D is not offered as the picture of the selected thing. Only what was asked for is.
  const draw = () => run(async () => { const [r] = await submitJobs([{ stage: 'image', prompt: ask(wish, goal), ...(goal === 'picture' && about ? { forEntity: about } : {}) }], 'story'); chosen = r.id; });
  const shape = () => run(() => submitJobs([{ stage: next!, prompt: goal === 'video' ? moves.trim() : picked!.prompt, parentId: picked!.id, ...(about ? { forEntity: about } : {}) }], 'story'));
  const decide = (r: GenerationRequest, yes: boolean) => run(() => setStatuses(verdict(statements(), r, yes)));
  const doing = (r: GenerationRequest) => (gen.jobOf(r.id)?.state === 'running' ? ({ splat: 'Giving it a shape…', video: 'Making it move…' }[r.stage as string] ?? 'Drawing it…') : gen.jobOf(r.id)?.state === 'completed' ? 'Checking it…' : 'Waiting for its turn…');
</script>

{#snippet yesno(r: GenerationRequest, what: string)}
  {#if resultOf(statements(), r.id)?.kept}<p class="note" role="status">Kept. You can find it here again later.</p>{:else}<div class="do"><button type="button" class="go" onclick={() => decide(r, true)}>Keep {what}</button><button type="button" onclick={() => decide(r, false)}>Throw it away</button></div>{/if}
{/snippet}

<div class="maker" data-goal={goal}>
  {#if next}<ol class="steps" aria-label="Steps">{#each ['Say what it is', 'Pick the picture', goal === 'model' ? 'Make it 3D' : 'Make it move'] as s, i (s)}<li aria-current={step === i + 1 ? 'step' : undefined}>{s}</li>{/each}</ol>{/if}
  {#if !gen.available('image')}<RunnerConnect />{#if gen.capabilities}<p class="note">{gen.reason('image')}</p>{/if}{/if}

  <form onsubmit={(e) => { e.preventDefault(); void draw(); }}>
    <label>{goal === 'model' ? 'What thing should it be?' : goal === 'video' ? 'What does the clip show?' : 'What should be in the picture?'}<textarea rows="3" maxlength="1800" placeholder={goal === 'model' ? 'A small brass lantern with a green glass' : 'A tiny lighthouse on a floating island, watercolor'} bind:value={wish}></textarea></label>
    <div class="do"><button type="submit" class:go={!picked} disabled={gen.busy || !wish.trim() || !gen.available('image')}>{picked ? 'Draw another one' : next ? 'Draw it first' : 'Draw it'}</button></div>
    {#if next && !picked}<p class="note">{goal === 'model' ? 'The 3D object is made from a picture, so you see and change the picture before anything gets a shape.' : 'The clip begins with a picture, so you see and change the picture before anything moves.'}</p>{/if}
  </form>

  {#each working as r (r.id)}<p class="note" role="status">{doing(r)} <button type="button" class="plain" onclick={() => cancelJob(r)}>Stop</button></p>{/each}

  {#if picked && from}
    <section aria-label="The picture">
      {#if done.length > 1}<div class="grid" role="group" aria-label="Pictures made here">{#each done as r (r.id)}<button type="button" class="pic" aria-pressed={r.id === picked.id} aria-label={wishOf(r)} title={wishOf(r)} onclick={() => (chosen = r.id)}><img src={resultOf(statements(), r.id)?.url} alt="" /></button>{/each}</div>{/if}
      <img class="big" src={from.url} alt={wishOf(picked)} /><p class="note">{wishOf(picked)} <button type="button" class="plain" onclick={() => (wish = wishOf(picked))}>Change these words</button></p>
      {#if goal === 'picture'}{@render yesno(picked, 'this picture')}
      {:else if next}{#if goal === 'video'}<label>What should move?<textarea rows="2" maxlength="1800" placeholder="The lantern sways and the light flickers" bind:value={moves}></textarea></label>{/if}<div class="do"><button type="button" class:go={!shapes.length} disabled={gen.busy || !gen.available(next) || (goal === 'video' && !moves.trim()) || shapes.some((r) => live(r.id))} onclick={shape}>{goal === 'video' ? (shapes.length ? 'Make another clip' : 'Make the clip') : shapes.length ? 'Make it 3D once more' : 'Make this one 3D'}</button></div>{#if gen.capabilities && !gen.available(next)}<p class="note">{gen.reason(next)}</p>{/if}{/if}
    </section>
  {/if}

  {#if next}{#each shapes as r, i (r.id)}{@const got = resultOf(statements(), r.id)}
    {#if got && i === shapes.findIndex((x) => resultOf(statements(), x.id))}
      {#if goal === 'video'}<section aria-label="The clip">
        <!-- The clips have no sound, so there is nothing to caption. -->
        <!-- svelte-ignore a11y_media_has_caption -->
        <video class="big" src={got.url} controls loop aria-label={r.prompt}></video>{@render yesno(r, 'this clip')}</section>
      {:else}<section aria-label="The 3D object"><div class="view">{#key got.url}{#await import('$lib/components/AssetSplatViewer.svelte') then v}<v.default url={got.url} />{/await}{/key}</div>
        <p class="note">Turn it with your finger or the mouse. The back is a guess, because the picture does not show it.</p>{@render yesno(r, 'this object')}
        <p class="note">It is a Gaussian splat: good to look at here and in a scene. A printer or a game engine needs a mesh (GLB), which cannot be made here yet.</p></section>{/if}
    {/if}{/each}{/if}

  {#each newest.filter((r) => failed(r) && (r.stage === 'image' || r.stage === next)).slice(0, 1) as r (r.id)}<p class="bad" role="alert">{gen.jobOf(r.id)?.error || 'That did not work.'} <button type="button" class="plain" onclick={() => run(() => retryJob(r, 'story'))}>Try again</button></p>{/each}
  {#if problem || gen.error}<p class="bad" role="alert">{problem || gen.error} <button type="button" class="plain" onclick={() => { problem = ''; clearJobsError(); }}>Close</button></p>{/if}
</div>

<style>
  .maker, section, form { display: grid; gap: 0.8rem; min-width: 0; color: var(--ink); } .note, .bad { margin: 0; color: var(--ink-2); font-size: 0.92rem; line-height: 1.45; overflow-wrap: anywhere; } .bad { color: var(--danger); }
  .steps { display: flex; gap: 0.4rem; margin: 0; padding: 0; list-style: none; counter-reset: s; } .steps li { flex: 1; padding: 0.45rem 0.2rem 0; border-top: 3px solid var(--line); color: var(--ink-2); font-size: 0.86rem; counter-increment: s; } .steps li::before { content: counter(s) '. '; } .steps [aria-current] { border-color: var(--accent); color: var(--ink); font-weight: 700; }
  label { display: grid; gap: 0.3rem; font-weight: 600; } textarea { min-width: 0; width: 100%; padding: 0.6rem 0.8rem; font: 1rem/1.4 var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; resize: vertical; }
  .do { display: flex; flex-wrap: wrap; gap: 0.5rem; } .do button { min-height: 44px; padding: 0 1rem; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .do .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.55; cursor: default; }
  .plain { padding: 0.3rem 0; font: inherit; color: var(--accent); background: none; border: 0; text-decoration: underline; cursor: pointer; } .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(4.6rem, 1fr)); gap: 0.4rem; } .pic { padding: 0.2rem; background: var(--surface-2); border: 2px solid transparent; border-radius: 10px; cursor: pointer; } .pic[aria-pressed='true'] { border-color: var(--accent); } .pic img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 7px; }
  .big { display: block; width: 100%; max-height: 24rem; object-fit: contain; border-radius: 12px; } .view { position: relative; height: 20rem; border-radius: 12px; overflow: hidden; background: var(--surface-2); touch-action: none; } :is(button, textarea):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

<script lang="ts">
  /** The questions of the game maker, asked by Shelly (F294.9). Answers are kept in this tab until the game is made. */
  import ShellyAsks from '$lib/quiz/ShellyAsks.svelte';
  import { requestShellyChat } from '$lib/stores/shelly-bridge.svelte';
  import { aiOn } from '$lib/stores/settings.svelte';
  import type { TargetReference } from '$lib/rdf/reckoning-references';
  import { LOOKS } from './looks';
  import { LIMITS, inWords, suggestName, type GamePlan } from './plan';
  import { QUESTIONS } from './questions';
  import ThingField from './ThingField.svelte';
  let { plan = $bindable(), last, ondone, onleave, busy = '', problem = '' }: { plan: GamePlan; last: string; ondone: () => void; onleave: () => void; busy?: string; problem?: string } = $props();
  let at = $state('kind');
  const look = $derived(LOOKS[plan.look]), shown = $derived(plan.kind === 'claw' ? plan.things : plan.things.slice(0, 1));
  const like = $derived(plan.likes[0] ?? ({ key: '1', name: '', shownBy: null, address: '', weight: 100, aspects: [], notWanted: '' } satisfies TargetReference));
  let aspects = $state((plan.likes[0]?.aspects ?? []).join('\n'));
  const setLike = (patch: Partial<TargetReference>) => { plan = { ...plan, likes: [{ ...like, ...patch }] }; };
</script>

<ShellyAsks questions={QUESTIONS} bind:answers={plan} bind:at so={inWords(plan)} last={busy || last} {ondone} {onleave}
  onhelp={aiOn('chat') ? (q) => requestShellyChat(`I am making a small game. ${inWords(plan)} The question now is: "${q}" Give me three short ideas.`) : undefined}>
  {#snippet own(id)}
    {#if id === 'place'}
      <ThingField wide words={false} label="Or a place of your own: a room, a garden, a drawing" ready={{ name: '', picture: '' }} bind:thing={() => ({ name: '', picture: plan.view }), (t) => (plan = { ...plan, view: t.picture })} />
    {:else if id === 'things'}
      <div class="things">{#each shown as _, i (i)}<ThingField label={plan.kind === 'claw' ? `Thing ${i + 1}${i === 0 ? ', the lightest' : i === 4 ? ', the heaviest' : ''}` : 'Name'} ready={look.things[i]} bind:thing={plan.things[i]} />{/each}</div>
    {:else if id === 'win'}
      <ThingField label="The prize" ready={look.win} bind:thing={plan.win} />
    {:else if id === 'likes'}
      <div class="form">
        <label>Like what?<input type="text" maxlength="120" value={like.name} oninput={(e) => setLike({ name: e.currentTarget.value })} /></label>
        <label>What do you like about it? One thing on each line.<textarea rows="3" bind:value={aspects} oninput={() => setLike({ aspects: aspects.split('\n') })}></textarea></label>
        <label>What should be left out?<input type="text" maxlength="200" value={like.notWanted} oninput={(e) => setLike({ notWanted: e.currentTarget.value })} /></label>
        {#if like.name.trim() && !aspects.trim()}<p>Say one thing you like about it, or it is not kept.</p>{/if}
      </div>
    {:else if id === 'name'}
      <div class="form">
        <label>Name<input type="text" maxlength={LIMITS.name} placeholder={suggestName(plan)} bind:value={plan.name} /></label>
        <label>Its story, in a sentence or two<textarea rows="3" maxlength={LIMITS.story} placeholder="Somewhere {look.where}, a {plan.win.name || look.win.name} is waiting. Can you win it?" bind:value={plan.story}></textarea></label>
        {#if problem}<p role="alert" class="bad">{problem}</p>{/if}
      </div>
    {/if}
  {/snippet}
</ShellyAsks>

<style>
  .things { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); gap: 1.3rem; }
  .form { display: grid; gap: 0.9rem; max-width: 40rem; } label { display: grid; gap: 0.35rem; color: var(--ink-2); }
  input, textarea { min-height: 48px; padding: 0.6rem 0.9rem; font: inherit; font-size: 1.05rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 12px; resize: vertical; } :is(input, textarea):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  p { margin: 0; color: var(--ink-2); } .bad { color: var(--danger); }
</style>

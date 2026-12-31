<script lang="ts">
  /** A game beside the canvas (F294.9): the questions, or, when what is open is a game already, its studio. */
  import { statements } from '$lib/stores/kb.svelte';
  import { getCurrentKbId, kbUrl, switchToKb } from '$lib/storage/kb-registry';
  import { changeGame, makeGame, myGames, type MadeGame } from '$lib/game/maker/games';
  import { KINDS, readPlan, startPlan, type GamePlan } from '$lib/game/maker/plan';
  import GameQuiz from '$lib/game/maker/GameQuiz.svelte';
  import GameStudio from '$lib/game/maker/GameStudio.svelte';
  import type { EditorProps } from './kinds';
  let { about: _ }: EditorProps = $props();
  const current = $derived(readPlan(statements()));
  let plan = $state<GamePlan>(startPlan()), asking = $state(false), busy = $state(''), problem = $state(''), mine = $state.raw<MadeGame[]>([]);
  void myGames().then((g) => (mine = g), () => {});
  function ask(from: GamePlan) { plan = structuredClone($state.snapshot(from)) as GamePlan; problem = ''; asking = true; }
  async function done() {
    if (busy) return; busy = 'Making it…'; problem = '';
    try { const p = $state.snapshot(plan) as GamePlan; if (current) { await changeGame(getCurrentKbId(), p); asking = false; busy = ''; } else { const id = await makeGame(p); switchToKb(id, { to: kbUrl(id, '/?make=game') }); } }
    catch (e) { busy = ''; problem = `The game could not be saved. ${e instanceof Error ? e.message : String(e)}`; }
  }
</script>

<div class="game">
  {#if asking}<GameQuiz bind:plan {busy} {problem} last={current ? 'Save my changes' : 'Make my game'} ondone={done} onleave={() => (asking = false)} />
  {:else if current}<GameStudio plan={current} id={getCurrentKbId()} onchange={() => ask(current)} />
  {:else}
    <p>Shelly asks a few questions, and you play it a minute later. It is kept on its own.</p><button type="button" class="go" onclick={() => ask(startPlan())}>Start</button>
    {#if mine.length}<h3>Your games</h3><ul>{#each mine as g (g.entry.id)}<li><a href={kbUrl(g.entry.id, '/?make=game')}>{g.plan.name}</a><span>{KINDS[g.plan.kind].name}</span></li>{/each}</ul>{/if}
  {/if}
</div>

<style>
  .game { display: grid; gap: 0.9rem; min-width: 0; color: var(--ink); } p, span { margin: 0; color: var(--ink-2); line-height: 1.5; } h3 { margin: 0; font: 700 1.05rem var(--font-body); } ul { margin: 0; padding: 0; list-style: none; } li { display: flex; align-items: center; gap: 1rem; min-height: 44px; border-bottom: 1px solid var(--line); } a { flex: 1; color: var(--accent); }
  .go { justify-self: start; min-height: 48px; padding: 0 1.6rem; font: 700 1.05rem var(--font-body); color: #fff; background: #12776d; border: 0; border-radius: 24px; cursor: pointer; } :is(button, a):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>

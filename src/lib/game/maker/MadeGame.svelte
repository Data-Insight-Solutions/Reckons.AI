<script lang="ts">
  /** What stands before and beside a game that somebody made (F294.9): its story and a start button, then a way back to change it. */
  import { kbUrl } from '$lib/storage/kb-registry';
  import { alone, at } from '../alone/files';
  import { isEmoji, type GamePlan } from './plan';
  let { plan, id, missing, ready, told, saved = '', go = 'Play', onstart, onagain }: { plan: GamePlan | null; id: string | null; missing: boolean; ready: boolean; told: boolean; /** How far the player was, in words; empty on the first visit. */ saved?: string; go?: string; onstart: () => void; onagain?: () => void } = $props();
  let hidden = $state(false);
</script>

{#if plan && id && !told}
  <div class="tell" role="dialog" aria-labelledby="made-name">
    {#if isEmoji(plan.win.picture)}<span class="big" aria-hidden="true">{plan.win.picture}</span>{:else}<img src={at(plan.win.picture)} alt="" width="112" height="112" />{/if}
    <h2 id="made-name">{plan.name}</h2>
    <p>{plan.story}</p>
    {#if saved}<p class="saved">{saved}.</p>{/if}
    <button type="button" onclick={onstart} disabled={!ready}>{ready ? go : 'Getting it ready…'}</button>
    {#if saved && onagain}<button type="button" class="again" onclick={onagain} disabled={!ready}>Start again</button>{/if}
    {#if alone()}<a href={alone()!.edit} target="_blank" rel="noopener">Change this game in Reckons.AI</a>{:else}<a href={kbUrl(id, '/interact')}>Change this game</a>{/if}
  </div>
{:else if missing && !hidden}
  <div class="note" role="status"><p>That game is not in this browser, so here is the first one. A game somebody made stays where it was made until its space is exported and opened here.</p><a href="/interact">All games</a><button type="button" onclick={() => (hidden = true)}>OK</button></div>
{/if}

<style>
  .tell { position: absolute; z-index: 5; inset: 0; display: grid; justify-items: center; align-content: center; gap: 0.7rem; padding: 1.2rem; text-align: center; color: #fff; background: radial-gradient(ellipse at center, rgba(10, 14, 28, 0.9), rgba(10, 14, 28, 0.55)); }
  img { border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 5px #ffd76a, 0 14px 40px #000a; } .big { font-size: 5rem; line-height: 1.1; }
  h2 { margin: 0.3rem 0 0; font: 800 clamp(1.9rem, 8vw, 3.4rem)/1.1 var(--font-display); overflow-wrap: anywhere; } p { margin: 0; max-width: 32rem; font-size: 1.1rem; line-height: 1.5; overflow-wrap: anywhere; }
  button { min-width: 180px; min-height: 56px; margin-top: 0.6rem; font: 800 1.3rem var(--font-body); color: #fff; background: #158a3e; border: 0; border-radius: 28px; cursor: pointer; } button:disabled { opacity: 0.6; } .saved { font-weight: 700; color: #ffd76a; } .again { margin-top: 0; min-height: 48px; font-size: 1.05rem; background: rgba(255, 255, 255, 0.16); }
  a { color: #fff; padding: 0.7rem; } button:focus-visible, a:focus-visible { outline: 3px solid #ffd76a; outline-offset: 2px; }
  .note { position: absolute; z-index: 5; left: 50%; top: 5.2rem; translate: -50% 0; width: min(94vw, 34rem); display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.8rem; padding: 0.7rem 1rem; color: #fff; background: rgba(10, 14, 28, 0.92); border-radius: 14px; } .note p { flex: 1 1 16rem; font-size: 0.95rem; } .note button { min-width: 64px; min-height: 44px; margin: 0; font-size: 1rem; }
</style>

<script lang="ts">
  /** A name and a picture: one of the ready-made ones, an emoji, or a photo from this device. */
  import { smallPicture } from '$lib/game/picture';
  import { LIMITS, isEmoji } from './plan';
  import type { Thing } from './looks';
  let { thing = $bindable(), label, ready, wide = false, words = true }: { thing: Thing; label: string; /** The look's own, to go back to. */ ready: Thing; wide?: boolean; words?: boolean } = $props();
  let problem = $state(''), emoji = $state(''); const id = $props.id();
  async function photo(e: Event & { currentTarget: HTMLInputElement }) { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (!f) return; problem = ''; try { thing = { ...thing, picture: await smallPicture(f, wide ? 1280 : 256, wide ? 768 : 256) }; } catch (x) { problem = x instanceof Error ? x.message : String(x); } }
  function typed() { const v = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(emoji.trim())].at(-1)?.segment ?? ''; if (!v) return; if (isEmoji(v)) { thing = { ...thing, picture: v }; problem = ''; } else problem = 'Type an emoji here, such as 🚀.'; emoji = ''; }
</script>

<div class="thing" class:wide>
  <span class="face">{#if isEmoji(thing.picture)}<span aria-hidden="true">{thing.picture}</span>{:else if thing.picture}<img src={thing.picture} alt="" />{/if}</span>
  <div class="fields">
    {#if words}<label for="{id}-n">{label}</label><input id="{id}-n" type="text" maxlength={LIMITS.thing} placeholder={ready.name} bind:value={thing.name} />{:else}<span class="label">{label}</span>{/if}
    <div class="how">
      <label class="file">Photo<input type="file" accept="image/*" onchange={photo} aria-label="Photo for {label}" /></label>
      {#if !wide}<input class="emoji" type="text" aria-label="Emoji for {label}" placeholder="Emoji 🙂" bind:value={emoji} oninput={typed} />{/if}
      {#if thing.picture !== ready.picture}<button type="button" onclick={() => (thing = { ...thing, picture: ready.picture })}>Undo picture</button>{/if}
    </div>
    {#if problem}<p role="alert">{problem}</p>{/if}
  </div>
</div>

<style>
  .thing { display: grid; grid-template-columns: 84px 1fr; gap: 0.9rem; align-items: start; }
  .face { width: 84px; height: 84px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; background: var(--surface-3); font-size: 3rem; } .wide .face { border-radius: 12px; height: 56px; } .face img { width: 100%; height: 100%; object-fit: cover; }
  .fields { display: grid; gap: 0.35rem; min-width: 0; } label, .label { font-size: 0.92rem; color: var(--ink-2); }
  input[type='text'] { min-width: 0; min-height: 44px; padding: 0 0.8rem; font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
  .how { display: flex; flex-wrap: wrap; gap: 0.5rem; } .how input[type='text'] { width: 7rem; }
  .file, .how button { display: inline-flex; align-items: center; min-height: 44px; padding: 0 0.9rem; font: inherit; font-size: 0.95rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; cursor: pointer; }
  .file input { position: absolute; opacity: 0; width: 1px; height: 1px; } .file:focus-within, input:focus-visible, button:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  p { margin: 0; color: var(--danger); font-size: 0.92rem; }
</style>

<script lang="ts">
  /** The map layout's own controls (F175.1): which picture, closer and farther, the scale, and what has no place. */
  import { MAP_CREDIT, type MapPicture } from '$lib/geo/basemap';

  let { picture, scale, placed, missing, failed, onpicture, onzoom, onfit, onselect }: {
    picture: MapPicture; scale: { px: number; metric: string; us: string } | null; placed: number;
    missing: { key: string; label: string }[]; failed: boolean;
    onpicture: (p: MapPicture) => void; onzoom: (by: number) => void; onfit: () => void; onselect: (key: string) => void;
  } = $props();
  const CHOICES: [MapPicture, string][] = [['lines', 'Lines only'], ['map', 'Map'], ['satellite', 'Satellite']];
</script>

<section class="map-panel" aria-label="Map">
  <div class="row" role="group" aria-label="Map picture">
    {#each CHOICES as [value, label] (value)}<button type="button" aria-pressed={picture === value} onclick={() => onpicture(value)}>{label}</button>{/each}
  </div>
  <div class="row">
    <button type="button" aria-label="Closer" onclick={() => onzoom(1.6)}>+</button>
    <button type="button" aria-label="Farther" onclick={() => onzoom(1 / 1.6)}>−</button>
    <button type="button" onclick={onfit}>Show all</button>
    {#if scale}<span class="scale" data-testid="map-scale"><i style:width="{scale.px}px"></i>{scale.metric} · {scale.us}</span>{/if}
  </div>
  <div class="words" class:needed={picture === 'lines' || failed}>
  {#if picture === 'lines'}<p>A map picture comes from the US Geological Survey and NASA. They can see which area you look at.</p>
  {:else}<p>{failed ? 'Some map pictures did not load. ' : ''}{MAP_CREDIT}. Close-up detail is for the United States only.</p>{/if}
  </div>
  <p data-testid="map-coverage">{placed} on the map. North is up.</p>
  {#if missing.length}
    <details><summary>{missing.length} without a place</summary>
      <ul>{#each missing.slice(0, 200) as m (m.key)}<li><button type="button" class="link" onclick={() => onselect(m.key)}>{m.label}</button></li>{/each}</ul>
      {#if missing.length > 200}<p>And {missing.length - 200} more.</p>{/if}
    </details>
  {/if}
</section>

<style>
  .map-panel { display: grid; gap: 0.5rem; width: min(290px, calc(100vw - 2rem)); padding: 0.7rem; font-size: 0.8rem; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); box-shadow: 0 4px 18px rgb(0 0 0 / 0.35); }
  .row { display: flex; flex-wrap: wrap; gap: 0.35rem; align-items: center; }
  button { min-height: 36px; min-width: 36px; padding: 0 0.6rem; font: inherit; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  p { margin: 0; line-height: 1.45; color: var(--muted); }
  .scale { display: grid; gap: 0.15rem; margin-left: 0.3rem; font-size: 0.72rem; }
  .scale i { display: block; height: 5px; border: solid var(--ink); border-width: 0 1.5px 1.5px; }
  ul { list-style: none; margin: 0.3rem 0 0; padding: 0; max-height: 30vh; overflow: auto; }
  .link { width: 100%; text-align: left; background: none; border: 0; }
  summary { min-height: 32px; line-height: 32px; cursor: pointer; }
  /* On a phone the map matters more than its credits, which stay with the picture choice and when something is wrong. */
  @media (max-width: 640px) { .map-panel { width: auto; max-width: calc(100vw - 1rem); padding: 0.4rem; gap: 0.3rem; } .words:not(.needed) p { font-size: 0.65rem; line-height: 1.3; max-width: 17rem; } .words.needed { max-width: 17rem; } }
  @media (pointer: coarse) { button { min-height: 44px; min-width: 44px; } }
</style>

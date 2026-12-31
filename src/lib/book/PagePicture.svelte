<script lang="ts">
  /** The picture of one page, drawn here from its place and pose. */
  import { drawPage } from './picture';
  import { PLACES, POSES } from './kit';
  import type { BookPage } from './plan';
  let { page, hero, size = 1024 }: { page: BookPage; hero: string; size?: number } = $props();
  let box: HTMLCanvasElement, wrong = $state(false), drawn = $state(false), turn = 0;
  const what = $derived(page.own ? 'A picture of your own' : page.pose === 'nobody' ? PLACES[page.place].name : `${hero}. ${POSES[page.pose]}. ${PLACES[page.place].name}`);
  $effect(() => { const mine = ++turn, p = { ...page }; void drawPage(p, size).then((c) => { if (mine !== turn || !box) return; box.getContext('2d')!.drawImage(c, 0, 0); wrong = false; drawn = true; }, () => { if (mine === turn) wrong = true; }); });
</script>

<div class="picture" role="img" aria-label={what} data-drawn={drawn}><canvas bind:this={box} width={size} height={size}></canvas></div>{#if wrong}<p role="alert">This picture could not be opened.</p>{/if}

<style>
  .picture { position: relative; aspect-ratio: 1; border-radius: 18px; overflow: hidden; background: var(--surface-2); } canvas { display: block; width: 100%; height: 100%; } p { margin: 0.5rem 0 0; padding: 0.6rem 0.9rem; border-radius: 10px; background: var(--surface); color: var(--danger); }
</style>

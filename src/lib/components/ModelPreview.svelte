<script module lang="ts">
  /** Each open viewer holds a WebGL context and the browser allows few, so only the first two open by themselves. */
  let open3d = 0;
</script>

<script lang="ts">
  /** F58.4: a waiting 3D model shown where it is judged. It can be turned; nothing here changes any data. */
  import AssetGlbViewer from './AssetGlbViewer.svelte';
  let { url }: { url: string } = $props();
  let shown = $state(open3d < 2);
  $effect(() => {
    if (!shown) return;
    open3d++;
    return () => { open3d--; };
  });
</script>

{#if shown}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <!-- Turning the model must not swipe or select the card it sits in. -->
  <div class="model-preview" role="img" aria-label="The 3D model, drag to turn it" data-testid="model-preview"
    onpointerdown={(e) => e.stopPropagation()} onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
    <AssetGlbViewer {url} snug />
  </div>
{:else}
  <button class="show-model" onclick={(e) => { e.stopPropagation(); shown = true; }}>Show the 3D model</button>
{/if}

<style>
  .model-preview { height: 16rem; margin: 0.5rem 0; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface-2); touch-action: none; }
  .show-model { margin: 0.4rem 0; font-size: 0.78rem; padding: 0.3rem 0.7rem; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface); color: var(--ink); cursor: pointer; }
</style>

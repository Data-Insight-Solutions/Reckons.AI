<script lang="ts">
  /**
   * A camera entity's picture on its marker: the latest still frame from the user's go2rtc, not the
   * live stream. Live playback starts only when the person opens the entity (CameraPlayer), so a
   * knowledge base with many cameras holds one stream open at most, the same rule as Three.js examples.
   *
   * The still is fetched and shown through an object URL because the app's CSP allows connect-src
   * but not img-src to localhost. A still is an image, not proof the camera is live, so it carries
   * the time it was taken; a failure says so in the tile instead of leaving it blank.
   */
  import { stillFor, watchStill, STILL_REFRESH_MS } from '$lib/cameras/stills.svelte';

  let { base, name, refreshMs = STILL_REFRESH_MS }: { base: string; name: string; refreshMs?: number } = $props();

  // The fetch lives in the module cache, not here: this tile is redrawn more often than a still
  // takes to arrive, and an unmount must not cancel it (measured 2026-12-09).
  $effect(() => watchStill(base, name, refreshMs));
  const still = $derived(stillFor(base, name));
  const url = $derived(still?.url ?? null);
  const failed = $derived(still?.failed ?? false);
  const takenAt = $derived(still?.takenAt ? new Date(still.takenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
</script>

<span class="camera-still" class:failed data-testid="camera-still">
  {#if url}<img src={url} alt="" />{/if}
  {#if failed && !url}
    <span class="camera-still-note">camera offline</span>
  {/if}
  <span class="camera-still-badge mono">{failed ? '○' : '●'} {takenAt || name}</span>
</span>

<style>
  .camera-still {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    background: var(--surface);
  }
  .camera-still img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .camera-still-note {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    font-size: 0.65rem;
    color: var(--text-dim, var(--muted));
  }
  .camera-still-badge {
    position: absolute;
    left: 2px;
    bottom: 2px;
    padding: 0 3px;
    border-radius: 3px;
    font-size: 0.55rem;
    line-height: 1.3;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
  }
  .camera-still.failed .camera-still-badge {
    color: var(--danger, #e66);
  }
</style>

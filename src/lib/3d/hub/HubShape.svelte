<script lang="ts">
  /**
   * F342 — a hub's moving object, in place of the marker. The code for it (and three's TSL) is only
   * fetched when a hub asks for a look. Until it is ready, or if it fails, `onready`
   * has not said true and the ordinary marker is drawn.
   */
  import { T, useTask, useThrelte } from '@threlte/core';
  import type { WebGLRenderer } from 'three';
  import { reducedMotion } from '$lib/3d/auto-spin';
  import type { HubLook } from './names';
  import type { HubObject } from './looks';

  let { look, parts, quiet = false, onready }: {
    look: HubLook;
    parts: number;
    /** Something else is in focus: pushed back, like every other dimmed entity. */
    quiet?: boolean;
    onready: (drawn: boolean) => void;
  } = $props();

  const { renderer } = useThrelte();
  const still = reducedMotion();
  let hub = $state.raw<HubObject | null>(null);
  let seconds = 0.8;

  $effect(() => {
    const [want, of] = [look, parts];
    let gone = false;
    let made: HubObject | null = null;
    import('./looks')
      .then(async ({ makeHub, enableTsl }) => {
        await enableTsl(renderer as unknown as WebGLRenderer);
        if (gone) return;
        made = makeHub(want, of);
        made.update(seconds);
        hub = made;
        const canvas = (renderer as unknown as WebGLRenderer).domElement; // a test, or a person in devtools, can see it was drawn
        canvas.dataset.hubs = String(Number(canvas.dataset.hubs ?? 0) + 1);
        canvas.dataset.hubParts = String(of);
        onready(true);
      })
      .catch((e) => console.warn('[hub] kept the ordinary marker:', e));
    return () => { gone = true; hub = null; made?.dispose(); onready(false); };
  });

  $effect(() => hub?.dim(quiet ? 1 : 0));

  useTask((delta) => {
    if (still || !hub) return;
    seconds += Math.min(delta, 0.1);
    hub.update(seconds);
  });
</script>

{#if hub}<T is={hub.object} dispose={false} />{/if}

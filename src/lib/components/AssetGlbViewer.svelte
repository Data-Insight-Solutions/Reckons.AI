<script lang="ts">
  /**
   * Standalone GLB/3D asset viewer for the large/fullscreen asset viewer — an orbitable model on its
   * own threlte canvas. Reuses the shared GLTF loader/cache from GraphNode so models load once.
   *
   * F328 (Matt, 2026-12-27): it no longer turns on its own. Motion is opt-in via `?spin=<rate>`.
   */
  import { Canvas, T } from '@threlte/core';
  import { OrbitControls } from '@threlte/extras';
  import { loadGltfTemplate } from './GraphNode.svelte';
  import { Box3, Vector3 } from 'three';
  import { currentSpinRate } from '$lib/3d/auto-spin';

  /** `snug` fills a frame at least as wide as it is high; the default leaves room for a narrow phone screen. */
  let { url, snug = false }: { url: string; snug?: boolean } = $props();
  const spin = currentSpinRate();

  let scene = $state<import('three').Object3D | null>(null);
  let dist = $state(3);

  $effect(() => {
    let cancelled = false;
    scene = null;
    loadGltfTemplate(url)
      .then((template) => {
        if (cancelled) return;
        const s = template.clone(true);
        // Center at the origin and frame the camera to the model's size.
        const box = new Box3().setFromObject(s);
        const center = box.getCenter(new Vector3());
        const size = box.getSize(new Vector3());
        s.position.sub(center);
        dist = snug ? (size.length() || 1) * 1.35 : (Math.max(size.x, size.y, size.z) || 1) * 2.4;
        scene = s;
      })
      .catch(() => { scene = null; });
    return () => { cancelled = true; };
  });
</script>

<Canvas>
  <T.PerspectiveCamera makeDefault position={[0, dist * 0.25, dist]} fov={45}>
    <OrbitControls enableDamping autoRotate={spin !== 0} autoRotateSpeed={spin} target={[0, 0, 0]} />
  </T.PerspectiveCamera>
  <T.AmbientLight intensity={1.3} />
  <T.DirectionalLight position={[6, 8, 6]} intensity={1.6} />
  <T.DirectionalLight position={[-6, -2, -4]} intensity={0.5} />
  {#if scene}
    <T is={scene} />
  {/if}
</Canvas>

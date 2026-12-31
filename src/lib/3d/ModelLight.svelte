<script lang="ts">
  /** Lights one model on the canvas it stands in. */
  import { useThrelte } from '@threlte/core';
  import type { Object3D, WebGLRenderer } from 'three';
  import { lightModel } from './model-light';
  let { model }: { model: Object3D } = $props();
  const { renderer, invalidate } = useThrelte();
  $effect(() => { void lightModel(renderer as WebGLRenderer, model).then(() => invalidate()).catch(() => { /* it stays as it was */ }); });
</script>

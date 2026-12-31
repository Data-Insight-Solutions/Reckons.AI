<script lang="ts">
  /** Pictures, video and 3D from the person's own computer: what was only reachable inside a Shelly story. */
  import GenerationStory from '$lib/components/GenerationStory.svelte';
  import type { EditorProps } from './kinds';
  let { about, onclose }: EditorProps = $props();
</script>
<GenerationStory onexit={onclose} leave="Close" forEntity={about || undefined} />

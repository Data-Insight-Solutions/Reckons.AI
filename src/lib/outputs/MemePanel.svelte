<script lang="ts">
  import MemeMaker from '$lib/meme/MemeMaker.svelte';
  import type { EditorProps } from './kinds';
  let { about }: EditorProps = $props();
</script>
<MemeMaker {about} />

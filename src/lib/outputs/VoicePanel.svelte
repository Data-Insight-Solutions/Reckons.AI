<script lang="ts">
  import SoundMaker from '$lib/sound/SoundMaker.svelte';
  import type { EditorProps } from './kinds';
  let {}: EditorProps = $props();
</script>
<SoundMaker only="voice" />

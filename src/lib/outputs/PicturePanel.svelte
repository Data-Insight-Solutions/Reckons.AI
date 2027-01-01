<script lang="ts">
  import AssetMaker from './AssetMaker.svelte';
  import type { EditorProps } from './kinds';
  let { about }: EditorProps = $props();
</script>
<AssetMaker goal="picture" {about} />

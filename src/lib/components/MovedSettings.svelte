<script lang="ts">
  /** An old settings address (F334.4): goes to where that setting is now. */
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { movedSetting } from '$lib/plugins/moved-settings';

  const to = $derived(movedSetting(page.url.pathname, page.url.hash) ?? '/settings');
  $effect(() => { void goto(to, { replace: true }); });
</script>

<svelte:head><title>Settings — Reckons.AI</title></svelte:head>
<p>This is on the <a href={to}>settings page</a> now.</p>

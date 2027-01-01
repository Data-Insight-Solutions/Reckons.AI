<script lang="ts">
  import SettingsHeader from '$lib/components/SettingsHeader.svelte';
  import AiSetup from '$lib/components/AiSetup.svelte';
  import { page } from '$app/state';
  import { sources } from '$lib/stores/kb.svelte';

  const waiting = $derived(sources().find((s) => s.id === page.url.searchParams.get('source')));
</script>

<svelte:head><title>Set up AI — Reckons.AI</title></svelte:head>
<main>
  <SettingsHeader title="Set up an AI on this computer" />
  <AiSetup {waiting} />
</main>

<style>
  main { max-width: 760px; margin: 1.5rem auto; padding: 0 1rem 6rem; color: var(--ink); }
</style>

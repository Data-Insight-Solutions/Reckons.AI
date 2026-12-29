<script lang="ts">
  /**
   * The header every settings page shares: the title, and one way back to the searchable list.
   * It had a row of tabs until F334.4. Matt, 2026-12-29: "text search and filtering options for
   * settings, not a bunch of lengthy tabs". A new setting goes in plugins/settings-index.ts.
   */
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';

  let { title = 'Settings', aside }: { title?: string; aside?: Snippet } = $props();
  const home = $derived(page.url.pathname.replace(/\/$/, '') === '/settings');
</script>

<header>
  {#if !home}<p><a href="/settings">← All settings</a></p>{/if}
  <div class="row">
    <h1>{title}</h1>
    {@render aside?.()}
  </div>
</header>

<style>
  header { margin-bottom: 1.25rem; }
  p { margin: 0 0 0.4rem; font-size: 0.86rem; }
  a { display: inline-flex; align-items: center; color: var(--accent); }
  .row { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.5rem 1rem; }
  @media (pointer: coarse) { a { min-height: 44px; } }
</style>

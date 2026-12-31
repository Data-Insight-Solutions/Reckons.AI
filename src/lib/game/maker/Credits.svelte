<script lang="ts">
  /** Who made the pictures and sounds: a page in the app, the words themselves in a game that is one file. */
  import { alone } from '../alone/files';
  let { href }: { href: string } = $props();
  const said = alone()?.credits;
</script>

{#if said}<details><summary>Who made the pictures and sounds</summary><pre>{said}</pre></details>
{:else}<a {href} target="_blank" rel="noopener">Who made the pictures and sounds</a>{/if}

<style>
  a { color: inherit; display: inline-block; padding: 0.5rem; } summary { padding: 0.5rem; cursor: pointer; text-decoration: underline; } a:focus-visible, summary:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  pre { max-height: 32vh; max-width: min(80vw, 34rem); margin: 0 auto; overflow: auto; text-align: left; white-space: pre-wrap; font: 0.8rem/1.45 var(--font-body); }
</style>

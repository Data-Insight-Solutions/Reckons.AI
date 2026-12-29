<script lang="ts">
  /**
   * "Will it work here?" (F334.5): asks before it looks, says what it will look at, shows what it
   * found, and lets the person fill in what no browser can see.
   */
  import { SCAN_LOOKS_AT } from '$lib/device/device-scan';
  import { deviceFacts, deviceTold, forgetDevice, scanThisDevice, tellDevice } from '$lib/stores/plugins.svelte';
  import type { GpuMake, Os } from '$lib/plugins/requirements';

  let busy = $state(false);
  const d = $derived(deviceFacts());
  const OS: Record<Os, string> = { linux: 'Linux', mac: 'Mac', windows: 'Windows', mobile: 'Phone or tablet' };
  const MAKES: Record<GpuMake, string> = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple' };
  const SIZES = [4, 6, 8, 10, 12, 16, 20, 24, 32, 48];
  async function look() { busy = true; try { await scanThisDevice(); } finally { busy = false; } }
</script>

<section aria-labelledby="device-title" data-testid="device-check">
  {#if !d}
    <h2 id="device-title">Will it work on this device?</h2>
    <p>Some plugins need a certain system, browser or graphics card. If you allow it, this page looks at:</p>
    <ul>{#each SCAN_LOOKS_AT as line (line)}<li>{line}</li>{/each}</ul>
    <p>The answers stay in this browser. Nothing is sent anywhere.</p>
    <button type="button" class="go" onclick={look} disabled={busy}>{busy ? 'Looking…' : 'Check this device'}</button>
  {:else}
    <div class="head">
      <h2 id="device-title">This device</h2>
      <button type="button" onclick={look} disabled={busy}>{busy ? 'Looking…' : 'Check again'}</button>
      <button type="button" onclick={forgetDevice}>Forget it</button>
    </div>
    <p data-testid="device-facts">
      {OS[d.os]}{d.memoryGb ? `, ${d.exact ? '' : 'about '}${Math.round(d.memoryGb)} GB of memory` : ''}.
      Graphics: {d.gpuName ?? (d.gpuMake ? MAKES[d.gpuMake] : 'not told by the browser')}{d.gpuMemoryGb ? `, ${Math.round(d.gpuMemoryGb)} GB` : ''}.
      Ollama {d.ollama ? 'answers' : 'does not answer'}.
      <span class="note">Checked {new Date(d.at).toLocaleString()}, {d.exact ? 'by the program that runs Reckons.AI on this computer' : 'by the browser, which rounds some of this'}.</span>
    </p>
    {#if !d.exact && d.os !== 'mobile'}
      <div class="tell">
        <p>A browser cannot see the memory of a graphics card, and shows only one card. If you know yours, fill it in:</p>
        <label>Made by <select value={deviceTold().gpuMake ?? ''} onchange={(e) => tellDevice({ gpuMake: (e.currentTarget.value || undefined) as GpuMake | undefined })}>
          <option value="">what the browser says</option>{#each Object.entries(MAKES) as [k, v] (k)}<option value={k}>{v}</option>{/each}</select></label>
        <label>Its memory <select value={String(deviceTold().gpuMemoryGb ?? '')} onchange={(e) => tellDevice({ gpuMemoryGb: e.currentTarget.value ? Number(e.currentTarget.value) : undefined })}>
          <option value="">not known</option>{#each SIZES as n (n)}<option value={String(n)}>{n} GB</option>{/each}</select></label>
      </div>
    {/if}
  {/if}
</section>

<style>
  section { margin-bottom: 1.25rem; padding: 1rem 1.25rem; font-size: 0.88rem; line-height: 1.6; color: var(--ink-2); background: var(--surface); border: 1px solid var(--line); border-radius: var(--rad); }
  h2 { margin: 0; font-size: 1rem; color: var(--ink); }
  p { margin: 0.4rem 0; }
  ul { margin: 0.3rem 0; padding-left: 1.2rem; }
  .head, .tell { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; }
  .head h2 { margin-right: auto; }
  .tell p { flex-basis: 100%; }
  .note { color: var(--muted); }
  label { white-space: nowrap; display: inline-flex; align-items: center; gap: 0.45rem; color: var(--muted); }
  select { min-height: 36px; padding: 0.35rem 0.5rem; font: inherit; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  button { min-height: 34px; padding: 0.3rem 0.8rem; font-size: 0.84rem; color: var(--accent); background: none; border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .go { margin-top: 0.4rem; background: var(--accent-soft); border-color: var(--accent); }
  @media (pointer: coarse) { button, select { min-height: 44px; } }
</style>

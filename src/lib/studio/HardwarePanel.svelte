<script lang="ts">
  /** What this computer has, and what is plugged into it (F294.10). Names come from the scan the person allows; the live bars only from their own computer. */
  import { onMount } from 'svelte';
  import { deviceFacts, scanThisDevice } from '$lib/stores/plugins.svelte';
  import { SCAN_LOOKS_AT } from '$lib/device/device-scan';
  import type { WebSnapshot } from '$lib/device/agent-watch-view';
  import { controllerName } from './studio';
  type Host = { cpu: string; cores: number; memoryBytes: number; freeMemoryBytes: number; gpus: { index: number; name: string; memoryMiB: number }[] };
  let { host, live }: { host: Host | null; live: WebSnapshot | null } = $props();
  let busy = $state(false), pads = $state<string[]>([]), headset = $state(false), radios = $state(0);
  const d = $derived(deviceFacts()), SYSTEM = { linux: 'Linux computer', mac: 'Mac', windows: 'Windows computer', mobile: 'Phone or tablet' };
  const cards = $derived((host?.gpus ?? []).map((g) => { const now = live?.gpus.find((x) => x.index === g.index); return { ...g, util: now?.util, used: now?.usedMiB }; }));
  const gb = (mib: number) => `${Math.round(mib / 1024)} GB`;
  async function look() { busy = true; try { await scanThisDevice(); } finally { busy = false; } }
  const count = () => { try { pads = [...navigator.getGamepads()].filter((p) => p?.connected).map((p) => controllerName(p!.id)); } catch { pads = []; } };
  onMount(() => {
    count(); addEventListener('gamepadconnected', count); addEventListener('gamepaddisconnected', count);
    const n = navigator as Navigator & { xr?: { isSessionSupported(m: string): Promise<boolean> }; serial?: { getPorts(): Promise<unknown[]> } };
    void n.xr?.isSessionSupported('immersive-vr').then((y) => (headset = y), () => {}); void n.serial?.getPorts().then((p) => (radios = p.length), () => {});
    return () => { removeEventListener('gamepadconnected', count); removeEventListener('gamepaddisconnected', count); };
  });
</script>

<section aria-labelledby="hw" data-testid="studio-hardware">
  <h2 id="hw">Hardware</h2>
  {#if host}
    <dl><div><dt>Processor</dt><dd>{host.cpu}, {host.cores} threads</dd></div>
      <div><dt>Memory</dt><dd>{Math.round(host.memoryBytes / 2 ** 30)} GB, {Math.round(host.freeMemoryBytes / 2 ** 30)} GB free</dd></div></dl>
    {#each cards as g (g.index)}
      <div class="card"><b>{g.name}</b><span>{g.used === undefined ? gb(g.memoryMiB) : `${(g.used / 1024).toFixed(1)} of ${gb(g.memoryMiB)} used`}</span>
        {#if g.used !== undefined}<meter min="0" max="100" high="90" value={(g.used / g.memoryMiB) * 100} aria-label="Memory used on {g.name}"></meter><span class="soft">{g.util}% busy</span>{/if}</div>
    {:else}<p>No NVIDIA graphics card answers here.</p>{/each}
  {:else if d}
    <dl><div><dt>Computer</dt><dd>{SYSTEM[d.os]}{d.memoryGb ? `, about ${Math.round(d.memoryGb)} GB of memory` : ''}</dd></div>
      <div><dt>Graphics</dt><dd>{d.gpuName ?? 'not told by the browser'}{d.gpuMemoryGb ? `, ${Math.round(d.gpuMemoryGb)} GB` : ''}</dd></div></dl>
    <button type="button" onclick={look} disabled={busy}>{busy ? 'Looking…' : 'Check again'}</button>
  {:else}
    <p>If you allow it, this page looks at {SCAN_LOOKS_AT.slice(0, 2).join(' and ')}, {SCAN_LOOKS_AT[2]}, and {SCAN_LOOKS_AT[3]}. The answers stay in this browser.</p>
    <button type="button" onclick={look} disabled={busy}>{busy ? 'Looking…' : 'Check this device'}</button>
  {/if}
  <h3>Plugged in</h3>
  <ul>
    {#each pads as p, i (i)}<li>{p}</li>{/each}
    {#if headset}<li>A headset this browser can use</li>{/if}
    {#if radios}<li>{radios} USB {radios === 1 ? 'device' : 'devices'} you allowed, such as a mesh radio</li>{/if}
    {#if !pads.length && !headset && !radios}<li class="soft">Nothing yet. Press a button on a game controller to see it here.</li>{/if}
  </ul>
  {#if !host}<p class="soft">A browser sees one graphics card and rounds the rest. How busy each card is shows only when Reckons.AI runs from this computer.</p>{/if}
</section>

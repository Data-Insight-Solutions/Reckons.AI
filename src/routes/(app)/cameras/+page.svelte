<script lang="ts">
  /**
   * Camera wall — live view of the user's LAN cameras via their own go2rtc restreamer.
   *
   * Route only: no top-level nav tab is added (product shape is Matt's decision). The page
   * polls go2rtc's /api/streams so cameras added to the private go2rtc config show up
   * without reloading the app, and it degrades to an honest "go2rtc not reachable" state
   * instead of pretending to be empty. Camera URLs and credentials live only in
   * ~/.config/go2rtc/config.yml (private, outside this repo); the app stores just the base URL.
   */
  import { onDestroy } from 'svelte';
  import CameraPlayer from '$lib/components/CameraPlayer.svelte';
  import { settings } from '$lib/stores/settings.svelte';
  import { DEFAULT_GO2RTC_BASE, listStreams, maskCredentials, type CameraStream } from '$lib/cameras/go2rtc';

  const POLL_MS = 10_000;

  let streams = $state<CameraStream[]>([]);
  let status = $state<'loading' | 'ok' | 'error'>('loading');
  let lastError = $state('');
  let lastCheck = $state('');

  let timer: ReturnType<typeof setInterval> | undefined;

  async function refresh() {
    const base = settings().go2rtcBaseUrl || DEFAULT_GO2RTC_BASE;
    try {
      const next = await listStreams(base);
      streams = next;
      status = 'ok';
      lastError = '';
      lastCheck = new Date().toLocaleTimeString();
    } catch (err) {
      status = 'error';
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  $effect(() => {
    // settings().go2rtcBaseUrl is a rune read: changing it in Settings re-polls immediately.
    void settings().go2rtcBaseUrl;
    void refresh();
    timer = setInterval(refresh, POLL_MS);
    onDestroy(() => clearInterval(timer));
    return () => clearInterval(timer);
  });
</script>

<svelte:head>
  <title>Cameras — Reckons.AI</title>
</svelte:head>

<main class="cameras-page">
  <header class="page-head">
    <h1>Cameras</h1>
    {#if status === 'ok'}
      <p class="page-sub">
        {streams.length} stream{streams.length === 1 ? '' : 's'} from go2rtc
        {#if lastCheck}<span class="page-sub-dim">(checked {lastCheck})</span>{/if}
      </p>
    {/if}
  </header>

  {#if status === 'error'}
    <div class="wall-error">
      <p><strong>go2rtc not reachable.</strong></p>
      <p class="wall-error-detail">{lastError}</p>
      <p class="wall-error-detail">
        The camera wall needs your local go2rtc restreamer running (it is an optional, per-user
        integration — the rest of the app works without it). Base URL:
        <code>{settings().go2rtcBaseUrl || DEFAULT_GO2RTC_BASE}</code>
      </p>
      <button onclick={refresh}>Retry</button>
    </div>
  {:else if status === 'loading'}
    <p class="wall-dim">Connecting to go2rtc…</p>
  {:else if streams.length === 0}
    <div class="wall-empty">
      <p>go2rtc is reachable but has no streams configured.</p>
      <p class="wall-dim">
        Add cameras to <code>~/.config/go2rtc/config.yml</code> (private — camera URLs and
        credentials never go in this repository) and they will appear here within {POLL_MS / 1000}s.
      </p>
    </div>
  {:else}
    <div class="wall-grid">
      {#each streams as s (s.name)}
        <CameraPlayer base={settings().go2rtcBaseUrl || DEFAULT_GO2RTC_BASE} name={s.name} sources={s.sources} />
      {/each}
    </div>
  {/if}

  <footer class="wall-foot wall-dim">
    Source URLs are masked for display (passwords never rendered). Streams stay on your network:
    go2rtc restreams locally; no frames leave this machine unless you expose go2rtc yourself.
  </footer>
</main>

<style>
  .cameras-page {
    padding: 1.5rem;
    max-width: 1200px;
    margin: 0 auto;
  }
  .page-head h1 {
    font-family: var(--font-display, inherit);
    font-size: 1.4rem;
    margin: 0 0 0.25rem;
  }
  .page-sub {
    color: var(--text-dim, #999);
    font-family: var(--font-mono, monospace);
    font-size: 0.85rem;
    margin: 0 0 1rem;
  }
  .page-sub-dim,
  .wall-dim {
    opacity: 0.7;
  }
  .wall-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 1rem;
  }
  .wall-error,
  .wall-empty {
    border: 1px dashed var(--border, #444);
    border-radius: 8px;
    padding: 1rem 1.25rem;
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .wall-error {
    border-color: var(--danger, #c55);
  }
  .wall-error-detail {
    color: var(--text-dim, #999);
    font-family: var(--font-mono, monospace);
    font-size: 0.8rem;
  }
  .wall-error button {
    margin-top: 0.5rem;
    padding: 0.3rem 0.9rem;
    border: 1px solid var(--border, #444);
    border-radius: 6px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  code {
    font-family: var(--font-mono, monospace);
    font-size: 0.85em;
  }
  .wall-foot {
    margin-top: 1.5rem;
    font-size: 0.75rem;
    max-width: 70ch;
  }
</style>
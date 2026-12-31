<script lang="ts">
  /**
   * One live camera: go2rtc's MSE mode. A WebSocket to the user's own go2rtc asks for the codecs
   * this browser can play; go2rtc answers with a MIME type, then sends fMP4 fragments that are
   * appended to the browser's MSE buffer. Browsers cannot play RTSP themselves; go2rtc (an optional, per-user
   * local restreamer) is what makes the pixels reachable, per the integration boundary rules.
   * Why not WebRTC: measured 2026-12-09 against a loopback-only go2rtc, it never connected (see
   * wsEndpoint in $lib/cameras/go2rtc).
   *
   * Failure is shown, not hidden: if go2rtc is not running, or no picture arrives, the tile says
   * so and offers a retry, because an always-green wall is not a record (CLAUDE.md, honest status).
   */
  import { wsEndpoint, mseCodecs, maskCredentials } from '$lib/cameras/go2rtc';

  let {
    base,
    name,
    sources = [],
    maxHeight = 'none'
  }: {
    base: string;
    name: string;
    sources?: string[];
    /** CSS length the tile may not exceed in height; the width follows the video's own shape. */
    maxHeight?: string;
  } = $props();

  // Cameras are not all 16:9: a dual-lens panorama is about 8:3 and a fisheye is square. The tile
  // starts at 16:9 and takes the stream's real shape once the first frame's size is known.
  let ratio = $state(16 / 9);
  function measure() {
    if (videoEl?.videoWidth && videoEl.videoHeight) ratio = videoEl.videoWidth / videoEl.videoHeight;
  }

  let videoEl = $state<HTMLVideoElement | null>(null);
  let status = $state<'connecting' | 'live' | 'error'>('connecting');
  let detail = $state('');
  let attempt = $state(0);
  // "Live" means pixels are playing, not that a connection opened: measured 2026-12-09, a
  // session can open and then deliver nothing, and calling that live would be the always-green
  // tile this component exists not to be.
  const PICTURE_TIMEOUT_MS = 20_000;
  /** Fragments held while the buffer is busy; past this the browser has fallen hopelessly behind. */
  const MAX_QUEUED = 300;
  let pictureTimer: ReturnType<typeof setTimeout> | undefined;
  let socket: WebSocket | null = null;

  function teardown() {
    clearTimeout(pictureTimer);
    const open = socket;
    socket = null; // before close(), so its onclose knows the ending was ours
    open?.close();
    if (videoEl) {
      videoEl.removeAttribute('src');
      videoEl.load();
    }
  }

  function fail(message: string) {
    if (status === 'error') return;
    teardown();
    status = 'error';
    detail = message;
  }

  function onPlaying() {
    measure();
    clearTimeout(pictureTimer);
    if (status === 'connecting') status = 'live';
  }

  /** Stay at the live edge: a background tab or a slow decode must not leave the picture minutes behind. */
  function keepLive() {
    const v = videoEl;
    if (!v || !v.buffered.length) return;
    const start = v.buffered.start(0);
    const end = v.buffered.end(v.buffered.length - 1);
    if (v.currentTime < start || end - v.currentTime > 3) v.currentTime = Math.max(start, end - 0.3);
  }

  function connect() {
    teardown();
    status = 'connecting';
    detail = '';
    const video = videoEl;
    if (!video) return;
    if (typeof MediaSource === 'undefined') {
      fail('this browser cannot play the stream (no MSE support)');
      return;
    }
    const media = new MediaSource();
    const objectUrl = URL.createObjectURL(media);
    video.src = objectUrl;
    media.addEventListener(
      'sourceopen',
      () => {
        URL.revokeObjectURL(objectUrl);
        const ws = new WebSocket(wsEndpoint(base, name));
        ws.binaryType = 'arraybuffer';
        socket = ws;
        let buffer: SourceBuffer | null = null;
        const queue: ArrayBuffer[] = [];
        const pump = () => {
          if (!buffer || buffer.updating) return;
          const next = queue.shift();
          try {
            if (next) buffer.appendBuffer(next);
            else if (buffer.buffered.length) {
              // Keep about ten seconds: a camera left open for hours must not grow without bound.
              const start = buffer.buffered.start(0);
              const end = buffer.buffered.end(buffer.buffered.length - 1);
              if (end - start > 20) buffer.remove(start, end - 10);
            }
          } catch (err) {
            fail(err instanceof Error ? err.message : String(err));
          }
          keepLive();
          if (video.paused) void video.play().catch(() => {});
        };
        ws.onopen = () => {
          const codecs = mseCodecs((mime) => MediaSource.isTypeSupported(mime));
          if (!codecs) fail('this browser can play none of the codecs go2rtc offers');
          else ws.send(JSON.stringify({ type: 'mse', value: codecs }));
        };
        ws.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            let msg: { type?: string; value?: string } = {};
            try { msg = JSON.parse(ev.data); } catch { return; }
            if (msg.type === 'mse' && msg.value && !buffer) {
              try {
                buffer = media.addSourceBuffer(msg.value);
                buffer.mode = 'segments';
                buffer.addEventListener('updateend', pump);
              } catch {
                fail(`this browser cannot play ${msg.value}`);
                return;
              }
              pump();
            } else if (msg.type === 'error') fail(`go2rtc: ${msg.value ?? 'error'}`);
            return;
          }
          queue.push(ev.data as ArrayBuffer);
          if (queue.length > MAX_QUEUED) fail('the browser fell behind the stream');
          else pump();
        };
        ws.onerror = () => fail(`could not reach go2rtc at ${base}`);
        ws.onclose = () => { if (socket === ws) fail('the stream closed'); };
      },
      { once: true }
    );
    pictureTimer = setTimeout(() => {
      if (status === 'connecting') fail('go2rtc answered but no picture arrived (the camera may be asleep or unreachable)');
    }, PICTURE_TIMEOUT_MS);
  }

  $effect(() => {
    // Re-run when the stream name or base changes, and on each manual retry (attempt).
    attempt;
    void base;
    void name;
    const t = setTimeout(() => connect(), 0);
    return () => {
      clearTimeout(t);
      teardown();
    };
  });
</script>

<div
  class="camera-tile"
  class:live={status === 'live'}
  class:error={status === 'error'}
  style="aspect-ratio: {ratio}; {maxHeight === 'none' ? '' : `width: min(100%, calc(${maxHeight} * ${ratio}));`}"
  data-testid="camera-player"
  data-status={status}
>
  <video bind:this={videoEl} autoplay muted playsinline onloadedmetadata={measure} onresize={measure} onplaying={onPlaying} ontimeupdate={keepLive}></video>
  {#if status !== 'live'}
    <div class="tile-status">
      {#if status === 'connecting'}
        <span>Connecting to {name}…</span>
      {:else}
        <span>{name}: {detail || 'no stream'}</span>
        <button onclick={() => (attempt += 1)}>Retry</button>
      {/if}
    </div>
  {/if}
  <div class="tile-label">
    <span class="tile-name">{name}</span>
    {#if sources.length}
      <span class="tile-source" title={maskCredentials(sources[0])}>{maskCredentials(sources[0])}</span>
    {/if}
  </div>
</div>

<style>
  .camera-tile {
    position: relative;
    width: 100%;
    margin: 0 auto;
    background: var(--surface, #111);
    border: 1px solid var(--border, #333);
    border-radius: 8px;
    overflow: hidden;
  }
  .camera-tile.live {
    border-color: var(--accent, #4a7);
  }
  .camera-tile.error {
    border-color: var(--danger, #c55);
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .tile-status {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    gap: 0.5rem;
    text-align: center;
    color: var(--text-dim, #999);
    font-family: var(--font-mono, monospace);
    font-size: 0.8rem;
    padding: 1rem;
  }
  .tile-status button {
    justify-self: center;
    padding: 0.25rem 0.75rem;
    border: 1px solid var(--border, #333);
    border-radius: 6px;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .tile-label {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.35rem 0.6rem;
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.65));
    color: #eee;
    font-family: var(--font-mono, monospace);
    font-size: 0.75rem;
    pointer-events: none;
  }
  .tile-source {
    opacity: 0.7;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
  }
</style>
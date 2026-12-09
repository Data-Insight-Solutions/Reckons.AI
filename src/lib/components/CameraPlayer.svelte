<script lang="ts">
  /**
   * One live camera tile on the camera wall. Speaks go2rtc's WebRTC signaling directly:
   * POST an SDP offer to /api/webrtc?src=<name>, the answer comes back as the response
   * body. No MediaSource, no HLS.js — RTCPeerConnection is in every browser this app
   * supports. Browsers cannot play RTSP themselves; go2rtc (an optional, per-user local
   * restreamer) is what makes the pixels reachable, per the integration boundary rules.
   *
   * Failure is shown, not hidden: if go2rtc is not running the tile says so and offers a
   * retry, because an always-green wall is not a record (CLAUDE.md, honest status).
   */
  import { webrtcEndpoint, maskCredentials } from '$lib/cameras/go2rtc';

  let {
    base,
    name,
    sources = []
  }: {
    base: string;
    name: string;
    sources?: string[];
  } = $props();

  let videoEl = $state<HTMLVideoElement | null>(null);
  let status = $state<'connecting' | 'live' | 'error'>('connecting');
  let detail = $state('');
  let pc: RTCPeerConnection | null = null;
  let attempt = $state(0);

  async function connect() {
    status = 'connecting';
    detail = '';
    try {
      pc?.close();
      const conn = new RTCPeerConnection({
        // Localhost go2rtc needs no stun/turn; host candidates are enough and faster.
        iceServers: []
      });
      pc = conn;
      conn.addTransceiver('video', { direction: 'recvonly' });
      conn.addTransceiver('audio', { direction: 'recvonly' });
      conn.ontrack = (ev) => {
        if (videoEl) videoEl.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
        status = 'live';
      };
      conn.onconnectionstatechange = () => {
        if (conn.connectionState === 'failed') {
          status = 'error';
          detail = 'WebRTC connection failed';
        }
      };
      const offer = await conn.createOffer();
      await conn.setLocalDescription(offer);
      const res = await fetch(webrtcEndpoint(base, name), {
        method: 'POST',
        headers: { 'content-type': 'application/sdp' },
        body: offer.sdp
      });
      if (!res.ok) throw new Error(`go2rtc responded ${res.status}`);
      const answerSdp = await res.text();
      await conn.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    } catch (err) {
      status = 'error';
      detail = err instanceof Error ? err.message : String(err);
    }
  }

  $effect(() => {
    // Re-run when the stream name or base changes, and on each manual retry (attempt).
    attempt;
    void base;
    void name;
    const t = setTimeout(() => void connect(), 0);
    return () => {
      clearTimeout(t);
      pc?.close();
      pc = null;
    };
  });
</script>

<div class="camera-tile" class:live={status === 'live'} class:error={status === 'error'}>
  <video bind:this={videoEl} autoplay muted playsinline></video>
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
    aspect-ratio: 16 / 9;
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
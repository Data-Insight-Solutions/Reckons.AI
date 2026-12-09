/**
 * go2rtc integration helpers for the camera wall (agent/local-camera-wall, 2026-12-08).
 *
 * go2rtc is an optional, per-user, LOCAL restreamer: it pulls RTSP from the user's
 * cameras and republishes them as WebRTC/HLS/fMP4 for the browser. Per the integration
 * boundary rules in CLAUDE.md this is never a hard dependency of the core app — the
 * camera page degrades to an honest "go2rtc not reachable" state when it is not running.
 *
 * Everything here is pure (no DOM, no fetch side effects beyond `listStreams`) so the
 * parsing/masking rules are unit-testable at the script tier.
 */

export const DEFAULT_GO2RTC_BASE = 'http://localhost:1984';

/** One named camera stream as go2rtc knows it. */
export type CameraStream = {
  /** Stream name (the go2rtc config key), used as ?src= for playback. */
  name: string;
  /** Source URLs (usually rtsp://…). Credentials are masked for display, never logged. */
  sources: string[];
};

/**
 * Mask user:password in a source URL for display. RTSP URLs routinely embed camera
 * credentials; the UI must not render them, and nothing here writes them anywhere.
 * Keeps the user (who identifies the account) but replaces the password with ***.
 */
export function maskCredentials(url: string): string {
  return url.replace(/(rtsp|rtmp|http|https|MMS|mms):\/\/([^:@\/?#]*)(:[^@\/?#]*)?@/i, (_m, scheme, user, pass) => {
    const cred = pass ? `${user ? user + ':' : ''}***` : user ? `${user}:***` : '';
    return `${scheme.toLowerCase()}://${cred}@`;
  });
}

/**
 * Parse a go2rtc `/api/streams` response into a stable, display-ready list.
 * go2rtc returns either `{ name: { producers: [{ url }], consumers } }` (current)
 * or `{ name: [ "url", ... ] }` (older/simpler); handle both without throwing.
 */
export function parseStreams(json: unknown): CameraStream[] {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return [];
  const out: CameraStream[] = [];
  for (const [name, value] of Object.entries(json as Record<string, unknown>)) {
    const sources: string[] = [];
    if (Array.isArray(value)) {
      for (const v of value) if (typeof v === 'string') sources.push(v);
    } else if (value && typeof value === 'object') {
      const producers = (value as { producers?: unknown }).producers;
      if (Array.isArray(producers)) {
        for (const p of producers) {
          if (p && typeof p === 'object' && typeof (p as { url?: unknown }).url === 'string') {
            sources.push((p as { url: string }).url);
          }
        }
      }
    }
    out.push({ name, sources });
  }
  // Stable order regardless of go2rtc's JSON key order.
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Endpoint that accepts an SDP offer (POST body) and returns an SDP answer. */
export function webrtcEndpoint(base: string, name: string): string {
  return `${trimBase(base)}/api/webrtc?src=${encodeURIComponent(name)}`;
}

/** HLS playlist endpoint (fallback / debugging in any HLS-capable player). */
export function hlsEndpoint(base: string, name: string): string {
  return `${trimBase(base)}/api/stream.m3u8?src=${encodeURIComponent(name)}`;
}

// NOTE: /api/stream.frame was probed against go2rtc v1.10.0 and returns 404 — this
// version has no per-frame JPEG endpoint. If a snapshot tile is ever wanted, verify the
// endpoint empirically first (probe → confirm 200 + content-type → then use it).

function trimBase(base: string): string {
  return base.replace(/\/+$/, '');
}

/**
 * Fetch the stream list from a go2rtc instance. Throws on any non-2xx or unreachable
 * server; the caller renders the failure honestly rather than showing an empty grid
 * as if there were no cameras.
 */
export async function listStreams(base: string, signal?: AbortSignal): Promise<CameraStream[]> {
  const res = await fetch(`${trimBase(base)}/api/streams`, { signal });
  if (!res.ok) throw new Error(`go2rtc ${base} responded ${res.status}`);
  return parseStreams(await res.json());
}
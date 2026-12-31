/**
 * go2rtc integration helpers for the camera wall (agent/local-camera-wall, 2026-12-08).
 *
 * go2rtc is an optional, per-user, LOCAL restreamer: it pulls RTSP from the user's
 * cameras and republishes them for the browser (here: fMP4 over a WebSocket, and JPEG stills). Per the integration
 * boundary rules in CLAUDE.md this is never a hard dependency of the core app — the
 * camera page degrades to an honest "go2rtc not reachable" state when it is not running.
 *
 * Everything here is pure (no DOM, no fetch side effects beyond `listStreams`) so the
 * parsing/masking rules are unit-testable at the script tier.
 */

export const DEFAULT_GO2RTC_BASE = 'http://localhost:1984';

/** One named camera stream as go2rtc knows it. */
export type CameraStream = {
  /** Stream name (the go2rtc config key), used as ?src= for playback and stills. */
  name: string;
  /** Camera input URLs (usually rtsp://…). Credentials are masked for display, never logged. */
  sources: string[];
};

/**
 * Mask user:password in a camera URL for display. RTSP URLs routinely embed camera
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

/**
 * Live video over a WebSocket (go2rtc's MSE mode): fMP4 fragments the browser appends to its MSE
 * buffer. Chosen over WebRTC on 2026-12-09 after measuring both against a loopback-only go2rtc:
 * WebRTC's browser side gathers candidates on the LAN interface, and a socket bound to 127.0.0.1
 * cannot answer them, so it never connected (it had only worked through go2rtc's
 * default public STUN lookup and a temporary socket on every interface). A WebSocket to
 * localhost needs no ICE, no STUN, and nothing outside this machine.
 */
export function wsEndpoint(base: string, name: string): string {
  return `${trimBase(base).replace(/^http/i, 'ws')}/api/ws?src=${encodeURIComponent(name)}`;
}

/** Codecs offered to go2rtc, best first; it answers with the subset it will send. */
export const MSE_CODECS = [
  'avc1.640029', // H.264 High 4.1
  'avc1.64002A', // H.264 High 4.2
  'avc1.640033', // H.264 High 5.1
  'hvc1.1.6.L153.B0', // H.265 Main 5.1: only where the browser can decode it
  'mp4a.40.2', // AAC LC
  'mp4a.40.5', // AAC HE
  'flac',
  'opus'
] as const;

/** The comma list go2rtc's `{type:"mse"}` request expects, keeping only what this browser plays. */
export function mseCodecs(isTypeSupported: (mime: string) => boolean): string {
  return MSE_CODECS.filter((codec) => isTypeSupported(`video/mp4; codecs="${codec}"`)).join(',');
}

/**
 * One JPEG still of the stream. Measured against go2rtc v1.10.0 on 2026-12-09: 200 image/jpeg in
 * 2–4 s for a 1536×576 sub stream (go2rtc opens the camera's RTSP stream and decodes one frame, so it costs
 * a connection each time; poll it slowly). The earlier note that go2rtc had no still endpoint
 * probed `/api/stream.frame`, which is the wrong path.
 */
export function frameEndpoint(base: string, name: string): string {
  return `${trimBase(base)}/api/frame.jpeg?src=${encodeURIComponent(name)}`;
}

/**
 * Fetch one still as a Blob. The app's Content-Security-Policy allows `connect-src` to localhost
 * but not `img-src`, so an <img src="http://localhost:1984/…"> would be blocked; the caller shows
 * the Blob through an object URL instead (img-src allows blob:). Throws on anything that is not
 * an image, so a go2rtc error page never renders as a picture.
 */
export async function fetchFrame(base: string, name: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(frameEndpoint(base, name), { signal });
  if (!res.ok) throw new Error(`go2rtc responded ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`go2rtc sent ${type || 'no content type'}, not an image`);
  return res.blob();
}

function trimBase(base: string): string {
  return base.replace(/\/+$/, '');
}

/** What `normalizeGo2rtcBase` accepted (a value to save, or nothing = the default) or refused. */
export type Go2rtcBaseResult =
  | { ok: true; value: string | undefined }
  | { ok: false; reason: string };

/**
 * Check and canonicalize the go2rtc address a person typed into Integrations settings.
 *
 * Pure and total: it never throws, so the settings field can call it on every keystroke commit.
 * An empty or whitespace-only answer means "use DEFAULT_GO2RTC_BASE" and yields `undefined`,
 * which is what the settings store keeps for an unset address rather than an empty string.
 *
 * Refused, with the reason naming what is wrong: anything that is not an absolute http(s) URL,
 * and any URL carrying a username or password — camera credentials belong in go2rtc's own
 * private config, never in this app's settings, which are readable by anyone with the browser.
 * The result keeps the origin plus any path (go2rtc can be served under a prefix) with
 * trailing slashes removed, so `http://localhost:1984/` and `http://localhost:1984` are the same
 * setting and the endpoint helpers below never build a doubled slash.
 */
export function normalizeGo2rtcBase(input: string): Go2rtcBaseResult {
  const typed = (input ?? '').trim();
  if (!typed) return { ok: true, value: undefined };

  let url: URL;
  try {
    url = new URL(typed);
  } catch {
    return { ok: false, reason: 'That is not a URL. Enter the address of your go2rtc restreamer, for example http://localhost:1984' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, reason: `The address must start with http:// or https://, not ${url.protocol}//` };
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'An address carrying a user or password was refused. Credentials stay in go2rtc’s own config, never in app settings.' };
  }
  if (url.search) {
    return { ok: false, reason: 'An address with a query string was refused. The app adds the stream name itself; enter the address only.' };
  }
  if (url.hash) {
    return { ok: false, reason: 'An address with a # fragment was refused. Enter the address only, with no fragment.' };
  }

  const path = url.pathname.replace(/\/+$/, '');
  return { ok: true, value: `${url.origin}${path}` };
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

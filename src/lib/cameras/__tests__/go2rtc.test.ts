import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GO2RTC_BASE,
  fetchFrame,
  frameEndpoint,
  maskCredentials,
  mseCodecs,
  normalizeGo2rtcBase,
  parseStreams,
  wsEndpoint
} from '$lib/cameras/go2rtc';

describe('maskCredentials', () => {
  it('masks the password but keeps the user', () => {
    expect(maskCredentials('rtsp://admin:secret123@192.0.2.50:554/live')).toBe(
      'rtsp://admin:***@192.0.2.50:554/live'
    );
  });

  it('handles a URL with only a user', () => {
    expect(maskCredentials('rtsp://viewer@192.0.2.50/stream')).toBe('rtsp://viewer:***@192.0.2.50/stream');
  });

  it('handles a URL with no credentials at all', () => {
    expect(maskCredentials('rtsp://192.0.2.50:554/live')).toBe('rtsp://192.0.2.50:554/live');
  });

  it('handles http/https camera URLs (go2rtc also proxies those)', () => {
    expect(maskCredentials('http://user:pass@cam.local/snapshot')).toBe('http://user:***@cam.local/snapshot');
  });

  it('does not touch a URL whose @ is part of the hostless path', () => {
    expect(maskCredentials('rtsp://192.0.2.50/live')).toBe('rtsp://192.0.2.50/live');
  });
});

describe('parseStreams', () => {
  it('parses the current go2rtc shape: {name: {producers: [{url}], consumers}}', () => {
    const json = {
      front: { producers: [{ url: 'rtsp://user:pw@10.0.0.2:554/stream1' }], consumers: 0 },
      back: { producers: [{ url: 'rtsp://10.0.0.3:554/stream' }], consumers: 1 }
    };
    expect(parseStreams(json)).toEqual([
      { name: 'back', sources: ['rtsp://10.0.0.3:554/stream'] },
      { name: 'front', sources: ['rtsp://user:pw@10.0.0.2:554/stream1'] }
    ]);
  });

  it('parses the older/simpler shape: {name: ["url"]}', () => {
    expect(parseStreams({ porch: ['rtsp://10.0.0.4/live', 'rtmp://other/live'] })).toEqual([
      { name: 'porch', sources: ['rtsp://10.0.0.4/live', 'rtmp://other/live'] }
    ]);
  });

  it('returns an empty list, never throws, on garbage', () => {
    expect(parseStreams(null)).toEqual([]);
    expect(parseStreams(undefined)).toEqual([]);
    expect(parseStreams('not json')).toEqual([]);
    expect(parseStreams([])).toEqual([]);
    expect(parseStreams({ weird: 42 })).toEqual([{ name: 'weird', sources: [] }]);
  });

  it('drops malformed producers instead of failing the whole wall', () => {
    expect(parseStreams({ ok: { producers: [{ url: 'rtsp://a' }, null, 7, {}, { url: 'rtsp://b' }] } })).toEqual([
      { name: 'ok', sources: ['rtsp://a', 'rtsp://b'] }
    ]);
  });
});

describe('normalizeGo2rtcBase', () => {
  it('reads an empty or whitespace-only answer as "use the default"', () => {
    expect(normalizeGo2rtcBase('')).toEqual({ ok: true, value: undefined });
    expect(normalizeGo2rtcBase('   ')).toEqual({ ok: true, value: undefined });
  });

  it('keeps a plain localhost address', () => {
    expect(normalizeGo2rtcBase('http://localhost:1984')).toEqual({ ok: true, value: 'http://localhost:1984' });
  });

  it('removes trailing slashes, so a typed slash is not a different setting', () => {
    expect(normalizeGo2rtcBase('http://localhost:1984/')).toEqual({ ok: true, value: 'http://localhost:1984' });
    expect(normalizeGo2rtcBase('http://localhost:1984///')).toEqual({ ok: true, value: 'http://localhost:1984' });
  });

  it('keeps a path for an https address served under a prefix', () => {
    expect(normalizeGo2rtcBase('https://cams.example/go2rtc/')).toEqual({ ok: true, value: 'https://cams.example/go2rtc' });
  });

  it('refuses credentials, which belong in go2rtc’s own config', () => {
    const result = normalizeGo2rtcBase('http://admin:secret@localhost:1984');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/password/i);
  });

  it('refuses a scheme that is not http or https', () => {
    const result = normalizeGo2rtcBase('ftp://localhost:1984');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/http:\/\/ or https:\/\//);
  });

  it('refuses a query string and a fragment', () => {
    expect(normalizeGo2rtcBase('http://localhost:1984/api?src=front').ok).toBe(false);
    expect(normalizeGo2rtcBase('http://localhost:1984/#top').ok).toBe(false);
  });

  it('refuses garbage without throwing', () => {
    expect(normalizeGo2rtcBase('not a url').ok).toBe(false);
    expect(normalizeGo2rtcBase('localhost:1984').ok).toBe(false);
    expect(normalizeGo2rtcBase('rtsp://192.0.2.50:554/live').ok).toBe(false);
  });
});

describe('endpoints', () => {
  it('builds the WebSocket endpoint with an encoded src', () => {
    expect(wsEndpoint(DEFAULT_GO2RTC_BASE, 'back door')).toBe('ws://localhost:1984/api/ws?src=back%20door');
  });

  it('uses wss for an https base and tolerates a trailing slash', () => {
    expect(wsEndpoint('https://cams.example/', 'front')).toBe('wss://cams.example/api/ws?src=front');
  });

  it('offers only the codecs the browser says it can play, in preference order', () => {
    const playable = ['avc1.640029', 'mp4a.40.2', 'opus'];
    expect(mseCodecs((mime) => playable.includes(/codecs="([^"]+)"/.exec(mime)![1]))).toBe('avc1.640029,mp4a.40.2,opus');
  });
});

describe('still frames', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds the frame.jpeg endpoint (the path go2rtc v1.10.0 answers; stream.frame is a 404)', () => {
    expect(frameEndpoint('http://localhost:1984/', 'back door')).toBe('http://localhost:1984/api/frame.jpeg?src=back%20door');
  });

  it('returns the image as a Blob', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } })));
    const blob = await fetchFrame(DEFAULT_GO2RTC_BASE, 'yard');
    expect(blob.size).toBe(3);
  });

  it('refuses a non-image answer, so an error page never shows as a picture', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('stream not found', { headers: { 'content-type': 'text/plain' } })));
    await expect(fetchFrame(DEFAULT_GO2RTC_BASE, 'yard')).rejects.toThrow(/not an image/);
  });

  it('reports a non-2xx status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await expect(fetchFrame(DEFAULT_GO2RTC_BASE, 'yard')).rejects.toThrow(/500/);
  });
});

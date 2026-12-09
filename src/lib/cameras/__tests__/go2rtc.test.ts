import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GO2RTC_BASE,
  hlsEndpoint,
  maskCredentials,
  parseStreams,
  webrtcEndpoint
} from '$lib/cameras/go2rtc';

describe('maskCredentials', () => {
  it('masks the password but keeps the user', () => {
    expect(maskCredentials('rtsp://admin:secret123@192.168.1.50:554/live')).toBe(
      'rtsp://admin:***@192.168.1.50:554/live'
    );
  });

  it('handles a URL with only a user', () => {
    expect(maskCredentials('rtsp://viewer@192.168.1.50/stream')).toBe('rtsp://viewer:***@192.168.1.50/stream');
  });

  it('handles a URL with no credentials at all', () => {
    expect(maskCredentials('rtsp://192.168.1.50:554/live')).toBe('rtsp://192.168.1.50:554/live');
  });

  it('handles http/https sources (go2rtc also proxies those)', () => {
    expect(maskCredentials('http://user:pass@cam.local/snapshot')).toBe('http://user:***@cam.local/snapshot');
  });

  it('does not touch a URL whose @ is part of the hostless path', () => {
    expect(maskCredentials('rtsp://192.168.1.50/live')).toBe('rtsp://192.168.1.50/live');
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

describe('endpoints', () => {
  it('builds a webrtc endpoint with an encoded src', () => {
    expect(webrtcEndpoint(DEFAULT_GO2RTC_BASE, 'back door')).toBe(
      'http://localhost:1984/api/webrtc?src=back%20door'
    );
  });

  it('tolerates a trailing slash on the base URL', () => {
    expect(hlsEndpoint('http://localhost:1984/', 'front')).toBe(
      'http://localhost:1984/api/stream.m3u8?src=front'
    );
  });
});
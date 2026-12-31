import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStillsForTest, stillFor, watchStill, STILL_RETRY_MS } from '$lib/cameras/stills.svelte';

const BASE = 'http://localhost:1984';
const jpeg = () => new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('camera stills cache', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetStillsForTest();
    fetchMock = vi.fn(async () => jpeg());
    vi.stubGlobal('fetch', fetchMock);
    let n = 0;
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: () => `blob:still-${++n}`, revokeObjectURL: vi.fn() }));
  });
  afterEach(() => { resetStillsForTest(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('a release before the answer does not cancel it: the still still arrives (the remount bug, 2026-12-09)', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { answer = r; }));
    const release = watchStill(BASE, 'yard');
    release(); // the canvas redrew the thumbnail
    answer(jpeg());
    await settle(); await settle();
    expect(stillFor(BASE, 'yard')).toMatchObject({ url: 'blob:still-1', failed: false });
  });

  it('remounts within the refresh interval reuse the picture instead of fetching again', async () => {
    for (let i = 0; i < 5; i++) watchStill(BASE, 'yard')();
    await settle(); await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('two views of one camera make one request', async () => {
    const a = watchStill(BASE, 'yard');
    const b = watchStill(BASE, 'yard');
    await settle(); await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    a(); b();
  });

  it('a failure is reported, keeps the last picture, and is retried only after the back-off', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    watchStill(BASE, 'yard')();
    await settle(); await settle();
    fetchMock.mockImplementation(async () => new Response('', { status: 500 }));
    now += 61_000;
    watchStill(BASE, 'yard')();
    await settle(); await settle();
    expect(stillFor(BASE, 'yard')).toMatchObject({ url: 'blob:still-1', failed: true });
    const calls = fetchMock.mock.calls.length;
    watchStill(BASE, 'yard')();
    expect(fetchMock.mock.calls.length).toBe(calls); // inside the back-off
    now += STILL_RETRY_MS;
    watchStill(BASE, 'yard')();
    expect(fetchMock.mock.calls.length).toBe(calls + 1);
  });
});

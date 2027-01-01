import { describe, expect, it, vi } from 'vitest';
import { allowSteps, checkOllama, detectPlatform, localAccess, pullModel, recommendModel, textModels, MODEL_CHOICES } from '../ollama-setup';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const noAnswer = async () => undefined;
const run = (fetchFn: unknown, access: () => Promise<PermissionState | undefined> = noAnswer) =>
  checkOllama('http://localhost:11434/', { fetch: fetchFn as typeof fetch, access, timeoutMs: 50 });

describe('checkOllama tells the causes apart', () => {
  it('ready, naming only models that can read text', async () => {
    const f = vi.fn(async () => json({ models: [{ name: 'gemma3:4b', size: 3 }, { name: 'nomic-embed-text:latest', size: 1 }] }));
    expect(await run(f)).toEqual({ state: 'ready', models: [{ name: 'gemma3:4b', bytes: 3 }] });
    expect(f).toHaveBeenCalledWith('http://localhost:11434/api/tags', expect.anything());
  });
  it('running with only an embedding model is "no-model"', async () => {
    expect(await run(async () => json({ models: [{ name: 'x', capabilities: ['embedding'] }] }))).toEqual({ state: 'no-model', models: [] });
  });
  it('a refused read that still connects is "blocked", not "off"', async () => {
    const f = async (_: string, init?: RequestInit) => { if (init?.mode === 'no-cors') return new Response(null); throw new TypeError('Failed to fetch'); };
    expect(await run(f)).toEqual({ state: 'blocked' });
    expect(await run(async () => new Response(null, { status: 403 }))).toEqual({ state: 'blocked' });
  });
  it('nothing there is "off", and a browser refusal is "denied"', async () => {
    const dead = async () => { throw new TypeError('Failed to fetch'); };
    expect(await run(dead)).toEqual({ state: 'off' });
    expect(await run(dead, async () => 'denied')).toEqual({ state: 'denied' });
  });
  it('a server that never answers does not hang the page', async () => {
    const stuck = (_: string, init?: RequestInit) => new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))));
    expect(await run(stuck)).toEqual({ state: 'off' });
  });
});

describe('localAccess', () => {
  it('treats a permission name the browser does not know as no answer', async () => {
    expect(await localAccess({ query: async () => { throw new TypeError('unknown'); } }, 'reckons.ai')).toBeUndefined();
    expect(await localAccess({ query: async (d: PermissionDescriptor) => { if ((d.name as string) !== 'local-network-access') throw new TypeError(); return { state: 'prompt' } as PermissionStatus; } }, 'reckons.ai')).toBe('prompt');
    expect(await localAccess({ query: async () => ({ state: 'prompt' }) as PermissionStatus }, 'localhost')).toBe('granted');
  });
});

describe('the fix for each system', () => {
  it('names this one site and never a wildcard', () => {
    for (const p of ['mac', 'windows', 'linux'] as const) {
      const commands = allowSteps(p, 'https://reckons.ai/settings?x="; rm').map((s) => s.command ?? '').join('\n');
      expect(commands).toContain('https://reckons.ai"');
      expect(commands).not.toMatch(/\*|rm|settings/);
    }
  });
  it('an iPad that says it is a Mac is still a tablet', () => {
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe('mobile');
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe('mac');
    expect(detectPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)' })).toBe('windows');
  });
});

it('recommends the largest model that fits, and the smallest when none does', () => {
  expect([4, 8, 24, 64].map((g) => recommendModel(g).name)).toEqual(['gemma3:4b', 'gemma3:4b', 'gemma3:12b', 'gemma3:27b']);
  expect(MODEL_CHOICES.every((m) => m.gb < m.memoryGb)).toBe(true);
  expect(textModels(null)).toEqual([]);
});

describe('pullModel', () => {
  const stream = (chunks: string[]) => async () => new Response(new ReadableStream({
    start(c) { chunks.forEach((x) => c.enqueue(new TextEncoder().encode(x))); c.close(); },
  }));
  it('reads progress lines split across chunks', async () => {
    const seen: (number | null)[] = [];
    await pullModel('http://x', 'm', (p) => seen.push(p.percent), { fetch: stream(['{"status":"pulling","total":200,"comp', 'leted":50}\n{"status":"success"}\n']) as typeof fetch });
    expect(seen).toEqual([25, null]);
  });
  it('reports an error line, and a stream that just ends', async () => {
    await expect(pullModel('http://x', 'm', () => {}, { fetch: stream(['{"error":"no space left"}\n']) as typeof fetch })).rejects.toThrow('no space left');
    await expect(pullModel('http://x', 'm', () => {}, { fetch: stream(['{"status":"pulling"}\n']) as typeof fetch })).rejects.toThrow(/stopped before/);
  });
});

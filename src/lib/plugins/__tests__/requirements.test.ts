import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type SettingsRecord } from '../../storage/db';
import { gpuMakeOf, gpuNameOf, isOwnServer } from '../../device/device-scan';
import { galleryItems } from '../gallery';
import { isInstalled, removal } from '../installed';
import { PLUGINS } from '../library';
import { settingsIndex } from '../settings-index';
import { alternatives, verdict, type DeviceFacts } from '../requirements';

/** Made-up devices (F334.5). Each is what a scan of such a device returns, not a real person's. */
const browserOnly: DeviceFacts = { at: 1, os: 'linux', memoryGb: 16, exact: false, webgpu: true, usbSerial: true, folder: true, chromeAi: 'unavailable', freeGb: 50, ollama: false, ownServer: false };
const workstation: DeviceFacts = { ...browserOnly, exact: true, gpuMake: 'nvidia', gpuName: 'NVIDIA Test 24', gpuMemoryGb: 24, ollama: true, ownServer: true };
const mac: DeviceFacts = { ...browserOnly, os: 'mac', gpuMake: 'apple', chromeAi: 'downloadable' };
const windows: DeviceFacts = { ...browserOnly, os: 'windows', gpuMake: 'nvidia', gpuMemoryGb: 24 };
const phone: DeviceFacts = { ...browserOnly, os: 'mobile', memoryGb: 4, usbSerial: false, folder: false };

const items = galleryItems(DEFAULT_SETTINGS);
const item = (id: string) => items.find((i) => i.id === id)!;
const answer = (id: string, d: DeviceFacts) => verdict(item(id).requires, d).answer;
const why = (id: string, d: DeviceFacts) => verdict(item(id).requires, d).lines.map((l) => l.why ?? '').join(' ');

describe('whether a plugin works on a device', () => {
  it('knows that CUDA is a matter of the card and the system, never of the browser', () => {
    expect(answer('make-splats', workstation)).toBe('yes');
    expect(answer('make-splats', mac)).toBe('no');
    expect(why('make-splats', mac)).toContain('CUDA does not run on a Mac');
    expect(answer('make-splats', phone)).toBe('no');
    expect(why('make-splats', { ...workstation, gpuMake: undefined, gpuName: undefined, gpuMemoryGb: undefined })).toContain('No NVIDIA card was found');
  });

  it('does not say no when a browser simply cannot tell', () => {
    expect(answer('make-splats', browserOnly)).toBe('unknown');
    // A laptop drawing with its Intel chip may have an NVIDIA card as well.
    const laptop: DeviceFacts = { ...browserOnly, gpuMake: 'intel', gpuName: 'Intel Test' };
    expect(answer('make-splats', laptop)).toBe('unknown');
    expect(why('make-splats', laptop)).toContain('A second card would not show');
    // Once the person has said which card it is, it is a plain no.
    expect(answer('make-splats', { ...laptop, gpuMake: 'amd', gpuTold: true })).toBe('no');
    expect(why('make-pictures', browserOnly)).toContain('cannot see the memory of a graphics card');
  });

  it('says untried for what nobody has run, and no for what it was never made for', () => {
    expect(why('make-pictures', mac)).toContain('nobody has tried it');
    expect(answer('make-pictures', mac)).toBe('unknown');
    expect(answer('make-pictures', windows)).toBe('no');
  });

  it('offers music where it has been run, and nowhere it has not (F337.2)', () => {
    expect(answer('make-music', workstation)).toBe('yes');
    for (const d of [mac, windows, phone]) expect(answer('make-music', d)).toBe('no');
    expect(why('make-music', mac)).toBeTruthy();
  });

  it('compares graphics memory with what was measured, without claiming a minimum', () => {
    const card = (gpuMemoryGb: number) => answer('make-video', { ...workstation, gpuMemoryGb });
    expect(card(24)).toBe('yes');
    expect(card(20)).toBe('unknown');
    expect(card(12)).toBe('no');
  });

  it('tells a missing program from a device that cannot run it', () => {
    expect(answer('model-ollama', browserOnly)).toBe('missing');
    expect(answer('model-ollama', workstation)).toBe('yes');
    expect(answer('model-ollama', phone)).toBe('no');
    expect(answer('mesh-radio', phone)).toBe('no');
    expect(answer('phone', browserOnly)).toBe('no');
    expect(answer('phone', workstation)).toBe('yes');
  });

  it('gives a reason with every answer that is not yes', () => {
    for (const d of [browserOnly, workstation, mac, windows, phone]) for (const i of items) {
      for (const l of verdict(i.requires, d).lines) if (l.answer !== 'yes') expect(l.why, `${i.id}: ${l.text}`).toBeTruthy();
    }
  });
});

describe('what else does the same job', () => {
  const names = (id: string, d: DeviceFacts | null) => alternatives(item(id), items, d).map((i) => i.id);
  it('offers what works here first, and what stays here before what is sent away', () => {
    expect(names('model-ollama', phone)[0]).toBe('model-wasm');
    expect(names('model-ollama', phone)).not.toContain('model-chrome-ai');
    expect(names('model-ollama', phone)).toContain('model-claude');
    expect(names('make-splats', mac).sort()).toEqual(['3d-shops', 'free-objects', 'meshy', 'poly-haven', 'sketchfab']);
    expect(names('mistral', null)).toEqual(['read-photos']);
  });
  it('invents none where there is none', () => expect(names('make-video', phone)).toEqual([]));
});

describe('reading the graphics card from what a browser says', () => {
  it('finds the make and a short name', () => {
    expect(gpuNameOf('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 3060');
    expect(gpuNameOf('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe('Apple M2');
    expect(gpuNameOf('ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5.0)')).toBe('NVIDIA GeForce RTX 3060');
    expect(gpuNameOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBeUndefined();
    expect([gpuMakeOf('AMD Radeon RX 7600'), gpuMakeOf(undefined, 'intel'), gpuMakeOf('Mali-G78'), gpuMakeOf('Apple M2')]).toEqual(['amd', 'intel', undefined, 'apple']);
  });
  it('tells the website from a computer of your own', () => {
    for (const h of ['localhost', '127.0.0.1', '192.168.0.2', '172.20.0.2', 'studio.local']) expect(isOwnServer(h), h).toBe(true);
    for (const h of ['reckons.ai', 'localhost.example.com', '172.32.0.1', '11.0.0.1']) expect(isOwnServer(h), h).toBe(false);
  });
});

describe('which plugins are here', () => {
  const base: SettingsRecord = { ...DEFAULT_SETTINGS, preferredBackend: 'claude', ingestBackend: undefined, analyzeBackend: undefined, chatBackend: undefined, claudeApiKey: undefined };
  const here = (id: string, s: Partial<SettingsRecord> = {}, added: string[] = []) => isInstalled(id, added, { settings: { ...base, ...s }, voice: false });

  it('counts what is part of the app, what was added, and what this space already uses', () => {
    expect([here('read-pdf'), here('github'), here('github', {}, ['github']), here('github', { githubToken: 't' })]).toEqual([true, false, true, true]);
    expect([here('model-claude'), here('model-openai'), here('model-openai', { chatBackend: 'openai' })]).toEqual([true, false, true]);
    expect([here('job-read'), here('job-read', { aiFeaturesOff: ['read'] }), here('job-read', { aiFeaturesOff: ['read'] }, ['job-read'])]).toEqual([true, false, false]);
  });

  it('is gone after its removal, whatever it had saved, and says what is lost first', () => {
    const full: SettingsRecord = { ...base, githubToken: 't', googleClientId: 'c', mistralApiKey: 'k', tavilyApiKey: 'k', meshyApiKey: 'k', indicoServerUrl: 'https://x.test', n8nBaseUrl: 'https://x.test', n8nCurrentsEnabled: true, go2rtcBaseUrl: 'http://localhost:1984', tripleCheckEnabled: true, humeAiApiKey: 'k', openaiApiKey: 'k', byHandMode: false };
    for (const i of items.filter((x) => !x.included && x.id !== 'model-claude')) {
      const r = removal(i.id, { settings: full, voice: true });
      expect(r.blocked, i.id).toBeUndefined();
      expect(isInstalled(i.id, [], { settings: { ...full, ...r.settings }, voice: r.shelly ? false : i.id !== 'voice' }), i.id).toBe(false);
      if (Object.keys(r.settings).some((k) => /Key|Token/.test(k) && full[k as keyof SettingsRecord])) expect(r.loses, i.id).toMatch(/key/i);
    }
  });

  it('does not remove an AI that still has work', () => {
    expect(removal('model-claude', { settings: base, voice: false }).blocked).toContain('Give that to another AI first');
  });

  it('gives every setting outside the core to a plugin that exists, and hides the ones not added', () => {
    const ids = new Set(items.map((i) => i.id));
    const list = settingsIndex(base);
    for (const e of list) if (e.owner) expect(ids.has(e.owner), e.id).toBe(true);
    // A plugin which has settings on that page must own them there.
    for (const p of PLUGINS) if (!p.included && p.settingsHref?.startsWith('/settings#')) expect(list.find((e) => `/settings#${e.id}` === p.settingsHref)?.owner, p.id).toBe(p.id);
    const shown = list.filter((e) => !e.owner || here(e.owner)).map((e) => e.id);
    for (const id of ['s-display', 's-backup', 'ai-mode', 's-claude', 'job-read', 's-models']) expect(shown).toContain(id);
    for (const id of ['s-meshy', 's-openai', 'triple-check', 'mesh', 's-n8n', 'shelly-hume']) expect(shown).not.toContain(id);
  });
});

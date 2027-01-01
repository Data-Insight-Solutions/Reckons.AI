/**
 * Looks at this device for the plugin list (F334.5), only after the person presses the button. The
 * result stays in this browser: it is never sent, exported or put in a space, because the parts of
 * someone's computer are their own business. What cannot be seen is left out, never guessed.
 */
import { checkOllama, detectPlatform } from '../ai-setup/ollama-setup';
import { chromeAIAvailability } from '../integrations/llm/providers';
import type { DeviceFacts, GpuMake } from '../plugins/requirements';
import { browserSpecs } from './browser-specs';

/** Shown before the button is pressed. Keep it equal to what `scanDevice` does. */
export const SCAN_LOOKS_AT = [
  'the system and the kind of browser',
  'memory and graphics card, as far as the browser tells',
  'what this browser can do: USB radios, folders, its own AI, and how much space it may use',
  'whether Ollama answers at the address in your settings',
] as const;

export function gpuMakeOf(...names: (string | undefined)[]): GpuMake | undefined {
  const text = names.filter(Boolean).join(' ').toLowerCase();
  if (/nvidia|geforce|quadro|tesla|\brtx\b/.test(text)) return 'nvidia';
  if (/\bamd\b|radeon|\bati\b/.test(text)) return 'amd';
  if (/apple/.test(text)) return 'apple';
  if (/intel/.test(text)) return 'intel';
  return undefined;
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 ...)" says one useful thing. */
export function gpuNameOf(renderer: string | undefined): string | undefined {
  const inside = renderer?.match(/^ANGLE \([^,]+, (?:ANGLE Metal Renderer: )?(.+?)(?: \(0x| Direct3D|, |\/PCIe|\)$)/)?.[1] ?? renderer;
  return inside && !/swiftshader|llvmpipe|basic render/i.test(inside) ? inside.trim() : undefined;
}

/** This computer, or another on the same network. A public name is the website. */
export const isOwnServer = (host: string): boolean =>
  /^(localhost$|\[::1\]|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith('.local');

type Host = { memoryBytes: number; gpus: { name: string; memoryMiB: number }[] };
/** The computer's own numbers, only while the app runs from its code on this computer. */
async function askHost(): Promise<Host | null> {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return null;
  try {
    const r = await fetch('/__reckons/device/host', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as Host) : null;
  } catch { return null; }
}

type Adapter = { info?: { vendor?: string; description?: string } };
async function webgpuAdapter(): Promise<Adapter | null> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<Adapter | null> } }).gpu;
  try { return (await gpu?.requestAdapter({ powerPreference: 'high-performance' })) ?? null; } catch { return null; }
}

export async function scanDevice(ollamaBase: string): Promise<DeviceFacts> {
  const [b, adapter, host, chromeAi, ollama] = await Promise.all([
    browserSpecs(), webgpuAdapter(), askHost(), chromeAIAvailability(), checkOllama(ollamaBase).catch(() => ({ state: 'off' as const })),
  ]);
  const best = [...(host?.gpus ?? [])].sort((x, y) => y.memoryMiB - x.memoryMiB)[0];
  const seen = gpuNameOf(b.gpu);
  return {
    at: Date.now(),
    os: detectPlatform(),
    memoryGb: host ? host.memoryBytes / 2 ** 30 : b.memoryGb,
    gpuName: best?.name ?? seen ?? (adapter?.info?.description || undefined),
    gpuMake: best ? 'nvidia' : gpuMakeOf(seen, adapter?.info?.vendor),
    gpuMemoryGb: best ? best.memoryMiB / 1024 : undefined,
    exact: !!host,
    webgpu: !!adapter,
    usbSerial: 'serial' in navigator,
    folder: 'showDirectoryPicker' in window,
    chromeAi,
    freeGb: b.storage ? (b.storage.quota - b.storage.usage) / 1e9 : undefined,
    // Running but refusing this page, or with no model yet, is not yet something the app can use.
    ollama: ollama.state === 'ready',
    ownServer: isOwnServer(location.hostname),
  };
}

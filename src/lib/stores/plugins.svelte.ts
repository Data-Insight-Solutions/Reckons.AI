/**
 * The plugins added on this device, and what the device scan found (F334.5). Both live in this
 * browser and not in a space: a space travels to other people and other devices, and neither the
 * parts of this computer nor its plugins belong there.
 */
import { settings, updateSettings } from './settings.svelte';
import { turtleSettings, updateTurtleSettings } from './turtle-settings.svelte';
import { withAiFeature, type AiFeatureId } from '../plugins/ai-features';
import { isInstalled, removal, type InUse } from '../plugins/installed';
import type { DeviceFacts, GpuMake } from '../plugins/requirements';

const ADDED = 'reckons:plugins-added', SCAN = 'reckons:device-scan', TOLD = 'reckons:device-told';
type Told = { gpuMake?: GpuMake; gpuMemoryGb?: number };

function read<T>(key: string, fallback: T): T {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback; } catch { return fallback; }
}
function write(key: string, value: unknown) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* kept until the page closes */ }
}

const listed = read<unknown>(ADDED, []);
let added = $state<string[]>(Array.isArray(listed) ? listed.filter((x): x is string => typeof x === 'string') : []);
let scan = $state.raw<DeviceFacts | null>(read<DeviceFacts | null>(SCAN, null));
let told = $state.raw<Told>(read<Told>(TOLD, {}));

const use = (): InUse => ({ settings: settings(), voice: turtleSettings().voiceEnabled || !!turtleSettings().humeApiKey });

export const installed = (id: string): boolean => isInstalled(id, added, use());
export const removalOf = (id: string) => removal(id, use());

export async function addPlugin(id: string): Promise<void> {
  if (id.startsWith('job-')) return updateSettings({ aiFeaturesOff: withAiFeature(settings(), id.slice(4) as AiFeatureId, true) });
  if (!added.includes(id)) { added = [...added, id]; write(ADDED, added); }
}

export async function removePlugin(id: string): Promise<void> {
  const r = removalOf(id);
  if (r.blocked) return;
  if (id === 'google') (await import('../integrations/google/auth')).signOut();
  if (r.shelly) await updateTurtleSettings(r.shelly);
  await updateSettings(r.settings);
  added = added.filter((x) => x !== id);
  write(ADDED, added);
}

/** What the scan found, with what the person filled in where a browser cannot see. */
export function deviceFacts(): DeviceFacts | null {
  if (!scan) return null;
  return scan.exact ? scan : { ...scan, ...(told.gpuMake ? { gpuMake: told.gpuMake, gpuName: undefined, gpuTold: true } : {}), ...(told.gpuMemoryGb !== undefined ? { gpuMemoryGb: told.gpuMemoryGb } : {}) };
}
export async function scanThisDevice(): Promise<void> {
  const { scanDevice } = await import('../device/device-scan'); // the menu on every page uses this store
  scan = await scanDevice(settings().ollamaBaseUrl || 'http://localhost:11434');
  write(SCAN, scan);
}
export function forgetDevice(): void {
  scan = null; told = {};
  write(SCAN, null); write(TOLD, null);
}
export function tellDevice(more: Told): void { told = { ...told, ...more }; write(TOLD, told); }
export const deviceTold = (): Told => told;

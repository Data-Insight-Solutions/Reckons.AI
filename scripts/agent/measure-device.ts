/**
 * MEASURE THIS DEVICE (F269) — `npm run device:measure`.
 *
 * Reads, without sudo and without changing anything: memory, each GPU's memory (nvidia-smi, when
 * present), free disk where the workspace lives, the local models the model server lists (when it
 * is reachable) and the tools jobs need. Writes the private device space (mode 0600, outside Git).
 *
 * Output to the terminal is TERMS and counts only, never values or paths: a device inventory is
 * private (AGENTS.md, F172.1). A probe that cannot run leaves its terms unmeasured, which is
 * different from measured absent; the summary says which.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statfsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measurementsToValues, type RawMeasurements } from './device-capabilities.js';
import { buildMeasuredSpaceText } from './device-space-build.js';
import { deviceMeasuredPath, deviceStableId } from './device-space-paths.js';
import { writeAtomic } from './queue-to-space.js';
import { readMemInfo } from './session-ram.js';

const run = (cmd: string, args: string[]): string | undefined => {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 }); } catch { return undefined; }
};
const onPath = (name: string): boolean => run('sh', ['-c', `command -v ${name}`]) !== undefined;

/** MemAvailable in bytes from /proc/meminfo text; undefined when absent. Pure. */
export function parseMemAvailable(meminfo: string): number | undefined {
  const m = /^MemAvailable:\s+(\d+)\s*kB/m.exec(meminfo);
  return m ? Number(m[1]) * 1024 : undefined;
}
/** Per-GPU memory in MiB from `nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits`. Pure. */
export function parseGpuMemory(out: string): number[] {
  return out.split('\n').map((l) => Number(l.trim())).filter((n) => Number.isFinite(n) && n > 0);
}
/** Model names from an Ollama /api/tags body; undefined when it does not look like one. Pure. */
export function parseModelNames(body: unknown): string[] | undefined {
  const arr = (body as { models?: unknown } | null)?.models;
  if (!Array.isArray(arr)) return undefined;
  return arr.map((m) => (m as { name?: unknown }).name).filter((n): n is string => typeof n === 'string');
}

/** The GPU maker a line of display-controller text names, lower case, or undefined when it names none known. Pure. */
export function vendorOfLine(line: string): string | undefined {
  if (/nvidia|geforce/i.test(line)) return 'nvidia';
  if (/amd|radeon/i.test(line)) return 'amd';
  if (/apple/i.test(line)) return 'apple';
  if (/intel/i.test(line)) return 'intel';
  return undefined;
}
/** GPU makers from `system_profiler SPDisplaysDataType` text ("Chipset Model:" lines). Pure; de-duplicated. */
export function parseChipsetVendors(text: string): string[] {
  const v = text.split('\n').filter((l) => /chipset model:/i.test(l)).map(vendorOfLine).filter((g): g is string => g !== undefined);
  return [...new Set(v)];
}
/** GPU makers from `Get-CimInstance Win32_VideoController` name output (one controller name per line). Pure; de-duplicated. */
export function parseVideoControllerVendors(text: string): string[] {
  const v = text.split('\n').map((l) => l.trim()).filter(Boolean).map(vendorOfLine).filter((g): g is string => g !== undefined);
  return [...new Set(v)];
}
/** The major version integer from `sw_vers -productVersion` ("14.2" -> 14); undefined when it does not start with a number. Pure. */
export function parseMacosMajor(productVersion: string): number | undefined {
  const major = parseInt(productVersion.trim(), 10);
  return Number.isFinite(major) && major > 0 ? major : undefined;
}

async function probeModels(): Promise<string[] | undefined> {
  const base = (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/$/, '');
  try {
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
    return r.ok ? parseModelNames(await r.json()) : undefined;
  } catch { return undefined; }
}

function probeTools(): Record<string, boolean> {
  const home = os.homedir();
  const share = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const venv = (n: string): boolean => existsSync(path.join(share, 'reckons', 'venvs', n)) && readdirSync(path.join(share, 'reckons', 'venvs', n)).length > 0;
  return {
    blender: onPath('blender'),
    colmap: onPath('colmap'),
    ollama: onPath('ollama'),
    'nvidia-smi': onPath('nvidia-smi'),
    build123d: venv('cad'),
    tada: venv('tada'),
  };
}

async function measure(): Promise<RawMeasurements> {
  const raw: RawMeasurements = { measuredAt: new Date().toISOString(), ramTotalBytes: os.totalmem(), tools: probeTools() };
  try { raw.ramAvailableBytes = parseMemAvailable((await import('node:fs')).readFileSync('/proc/meminfo', 'utf8')); }
  catch { const m = readMemInfo(); if (m) raw.ramAvailableBytes = Math.round(m.availMiB * 1024 * 1024); } // macOS, Windows (F318.2)
  // OS and architecture (F303.7): the running platform names the os; an unknown platform leaves it unmeasured.
  if (process.platform === 'linux') raw.os = 'linux';
  else if (process.platform === 'win32') raw.os = 'windows';
  else if (process.platform === 'darwin') raw.os = 'macos';
  if (process.arch === 'x64') raw.arch = 'x86_64';
  else if (process.arch === 'arm64') raw.arch = 'arm64';
  const gpu = run('nvidia-smi', ['--query-gpu=memory.total', '--format=csv,noheader,nounits']);
  if (gpu !== undefined) raw.gpuMemoryMiB = parseGpuMemory(gpu);
  else if (raw.tools?.['nvidia-smi'] === false) raw.gpuMemoryMiB = []; // no driver tool: the device reports no GPU
  // GPU makers and compute APIs (F303.7): each probe is wrapped by run(); one that cannot answer leaves
  // its terms unmeasured rather than guessing.
  const vendors: string[] = [];
  const apis: string[] = [];
  let gpuProbed = false;
  if (gpu !== undefined) { vendors.push('nvidia'); apis.push('cuda'); gpuProbed = true; }
  if (raw.os === 'linux') {
    const rocm = run('rocm-smi', []) !== undefined || run('rocminfo', []) !== undefined;
    if (rocm) { vendors.push('amd'); apis.push('rocm'); gpuProbed = true; }
  }
  if (raw.os === 'macos') {
    const sv = run('sw_vers', ['-productVersion']);
    if (sv !== undefined) { const major = parseMacosMajor(sv); if (major !== undefined) raw.macosVersion = major; }
    const displays = run('system_profiler', ['SPDisplaysDataType']);
    if (displays !== undefined) { vendors.push(...parseChipsetVendors(displays)); gpuProbed = true; }
    apis.push('metal');
  }
  if (raw.os === 'windows') {
    const controllers = run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name']);
    if (controllers !== undefined) { vendors.push(...parseVideoControllerVendors(controllers)); gpuProbed = true; }
    apis.push('directml');
  }
  if (gpuProbed) raw.gpuVendors = [...new Set(vendors)];
  if (raw.os !== undefined) raw.computeApis = apis;
  try { const s = statfsSync(process.cwd()); raw.diskFreeBytes = s.bavail * s.bsize; } catch { /* leave unmeasured */ }
  raw.models = await probeModels();
  return raw;
}

async function main(): Promise<void> {
  const raw = await measure();
  const m = measurementsToValues(raw);
  const out = deviceMeasuredPath();
  writeAtomic(out, buildMeasuredSpaceText(m, deviceStableId(), Date.now()));
  const terms = Object.keys(m.values).sort();
  const present = terms.filter((t) => m.values[t] !== false);
  const absent = terms.filter((t) => m.values[t] === false);
  console.log(`device:measure wrote the private device space (mode 0600, outside Git): ${terms.length} term(s) measured.`);
  console.log(`  found: ${present.map((t) => (t.startsWith('model:') ? 'model:*' : t)).filter((t, i, a) => a.indexOf(t) === i).join(', ')}`);
  console.log(`  looked, absent: ${absent.join(', ') || '(none)'}`);
  if (raw.models === undefined) console.log('  models unmeasured: the model server was not reachable.');
  if (raw.gpuMemoryMiB === undefined) console.log('  gpu unmeasured: nvidia-smi gave no answer.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(String(e)); process.exit(1); });

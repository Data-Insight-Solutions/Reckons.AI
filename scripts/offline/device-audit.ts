#!/usr/bin/env npx tsx
/**
 * OPT-IN DEVICE AUDIT (F172.1, kb:host-observability part 1). Script tier: no model, no inference.
 *
 * It reports CHANGES across a person's own devices — a device never seen before, a device gone, a
 * newly open port, a closed one — and stays silent otherwise. Facts, not metrics.
 *
 * PRIVACY IS THE FIRST REQUIREMENT, and it is structural rather than polite:
 *   - stdout carries AGGREGATE COUNTS ONLY. No address, hostname, MAC or device name is printed
 *     unless --details is passed, and --details is for a private terminal only.
 *   - The full inventory, the open ports and the changes go to ONE private file under
 *     $XDG_STATE_HOME/reckons/security-audit/ (default ~/.local/state), mode 0600, refused if that
 *     path resolves inside a Git checkout or through a symlink. This repository is public; nothing
 *     here is allowed to become a tracked file.
 *   - Local policy is $XDG_CONFIG_HOME/reckons/device-audit.json (default ~/.config), read but
 *     never written by this script.
 *   - Only private addresses are probed. Anything else is skipped and recorded as skipped-public.
 *
 * OPT-IN BY DESIGN: this script is in NO sweep, NO schedule and NO CI workflow. `npm run
 * security:devices` is the only way it runs, and the person runs it.
 *
 * Sources, each optional and each failing soft (recorded as unknown, never fatal):
 *   overlay — `tailscale status --json`, when that command exists.
 *   leases  — whatever command the private config names under `leasesCommand`, as an argv ARRAY
 *             (for example ["ssh","-o","BatchMode=yes","fw","cat","/var/dhcpd/var/db/dhcpd.leases"]).
 *             Never a shell string: it is passed to execFile, so no quoting game can reach a shell.
 *             A missing file or missing key means the source is unconfigured, not broken.
 *
 * Exit: 0 no changes, 1 changes found, 2 a source was unknown. Changes outrank unknown, matching
 * host-health.ts: an unconfigured source is not an emergency, an unknown one is worth seeing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import {
  AUDIT_PORTS,
  diffAudit,
  isPrivateAddress,
  parseDhcpLeases,
  parseOverlayStatus,
  type AuditResult,
  type AuditedDevice,
  type Change,
  type Device,
} from './lib/device-audit.js';
import { privateAuditDirectory, writePrivateAudit } from './lib/private-audit.js';

const MAX_DEVICES = 128;
const MAX_CONNECTIONS = 32;
const CONNECT_TIMEOUT_MS = 1_000;
const CONFIG_MAX_BYTES = 64 * 1024;

type SourceName = 'overlay' | 'leases';
type SourceStatus = 'ok' | 'unknown' | 'unconfigured';
type SourceReport = { name: SourceName; status: SourceStatus; devices: number };

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('device-audit [--details]\nOpt-in, script tier, no model. Reports changes only across your own devices.\nPrivate config: $XDG_CONFIG_HOME/reckons/device-audit.json (default ~/.config) — { "leasesCommand": ["ssh", "...", "cat", "..."] } as an argv array.\nPrivate evidence: $XDG_STATE_HOME/reckons/security-audit/devices-*.json (0600, outside Git).\nExit: 0 no changes; 1 changes; 2 a source was unknown.');
  process.exit(0);
}
const details = args.includes('--details');
if (args.some(a => a !== '--details')) {
  console.error('Invalid device-audit arguments. Use --help.');
  process.exit(2);
}

main().catch(() => {
  console.error('Device audit could not read its private config or write private evidence. Check local state/config permissions and --help. No detailed evidence was printed.');
  process.exit(2);
});

async function main(): Promise<void> {
  const dir = privateAuditDirectory();
  const at = new Date().toISOString();

  const collected: Device[] = [];
  const seen = new Set<string>();
  const sources: SourceReport[] = [];
  const skipped: { reason: 'not-private' | 'no-address'; count: number }[] = [{ reason: 'not-private', count: 0 }, { reason: 'no-address', count: 0 }];
  // A device that answers in two sources is still one device; the lease file's MAC wins because it
  // is the more stable identity, and it arrives first.
  const addAll = (devices: Device[]): void => { for (const device of devices) if (!seen.has(device.key)) { seen.add(device.key); collected.push(device); } };

  // -- overlay ---------------------------------------------------------------
  const overlay = capture(['tailscale', 'status', '--json']);
  const overlayDevices = parseOverlayStatus(safeJson(overlay.stdout));
  sources.push({ name: 'overlay', status: overlay.ok && overlayDevices.length > 0 ? 'ok' : 'unknown', devices: overlayDevices.length });
  addAll(overlayDevices);

  // -- leases ----------------------------------------------------------------
  const leasesCommand = readLeasesCommand();
  if (leasesCommand === null) {
    sources.push({ name: 'leases', status: 'unconfigured', devices: 0 });
  } else {
    const leases = capture(leasesCommand);
    const leaseDevices = parseDhcpLeases(leases.stdout);
    sources.push({ name: 'leases', status: leases.ok && leaseDevices.length > 0 ? 'ok' : 'unknown', devices: leaseDevices.length });
    addAll(leaseDevices);
  }

  // -- refuse anything that is not provably private, then cap ----------------------
  const privateDevices: Device[] = [];
  let truncated = 0;
  for (const device of collected) {
    if (device.address.length === 0) { skipped[1].count++; continue; }
    if (!isPrivateAddress(device.address)) { skipped[0].count++; continue; }
    if (privateDevices.length >= MAX_DEVICES) { truncated++; continue; }
    privateDevices.push(device);
  }

  const audited: AuditedDevice[] = [];
  let queue = 0;
  const openPorts = new Array<number>(privateDevices.length);
  await new Promise<void>(resolve => {
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = queue++;
        if (index >= privateDevices.length) return;
        openPorts[index] = await scanDevice(privateDevices[index].address);
      }
    };
    void Promise.all(Array.from({ length: Math.min(MAX_CONNECTIONS, privateDevices.length) }, worker)).then(resolve, resolve);
  });
  privateDevices.forEach((device, index) => audited.push(withOpen(device, openPorts[index] ?? [])));

  const result: AuditResult = { at, devices: audited };
  const prevFile = newestResult(dir);
  const previous = prevFile ? readResult(path.join(dir, prevFile)) : null;
  const changes: Change[] = diffAudit(previous, result);

  const openCount = audited.reduce((sum, device) => sum + device.open.length, 0);
  const counts = { 'new-device': 0, 'device-gone': 0, 'port-opened': 0, 'port-closed': 0 } as Record<Change['kind'], number>;
  for (const change of changes) counts[change.kind]++;
  const unknownSources = sources.filter(s => s.status === 'unknown').length;

  const payload = {
    schema: 'reckons.device-audit/v1',
    at,
    previous: prevFile,
    sources,
    skipped,
    truncated,
    result,
    changes,
  };
  // writePrivateAudit only accepts a lowercase name; colons in an ISO timestamp become dashes.
  writePrivateAudit(dir, `devices-${at.replace(/:/g, '-').toLowerCase()}.json`, JSON.stringify(payload, null, 2) + '\n');

  if (details) {
    console.log(JSON.stringify({ at, previous: prevFile, sources, skipped, truncated, changes }, null, 2));
  } else {
    const sourceLine = sources.map(s => `${s.name}: ${s.status}`).join(', ');
    console.log(`Device audit: ${audited.length} devices, ${openCount} open ports. Changes: ${counts['new-device']} new, ${counts['device-gone']} gone, ${counts['port-opened']} port opened, ${counts['port-closed']} port closed. ${unknownSources} source(s) unknown (${sourceLine}). ${skipped[0].count} public address(es) refused, ${truncated} device(s) over the ${MAX_DEVICES} cap. Evidence saved privately outside the repository; use --details only in a private local session.`);
  }
  process.exitCode = changes.length > 0 ? 1 : unknownSources > 0 ? 2 : 0;
}

function withOpen(device: Device, open: number[]): AuditedDevice {
  return device.name ? { key: device.key, address: device.address, name: device.name, open } : { key: device.key, address: device.address, open };
}

/** A source that cannot be read is a source that could not be understood, never a fatal error. */
function capture(argv: string[]): { stdout: string; ok: boolean } {
  if (argv.length === 0) return { stdout: '', ok: false };
  try {
    const stdout = execFileSync(argv[0], argv.slice(1), {
      encoding: 'utf8', timeout: 10_000, maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { stdout: String(stdout), ok: true };
  } catch (e) {
    return { stdout: String((e as { stdout?: string | Buffer }).stdout ?? ''), ok: false };
  }
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/** The `leasesCommand` argv array from the PRIVATE config. Missing file, bad JSON or a shell string is null. */
function readLeasesCommand(): string[] | null {
  const configHome = process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config');
  if (!path.isAbsolute(configHome)) return null;
  try {
    const raw = readFileSync(path.join(configHome, 'reckons', 'device-audit.json'), 'utf8');
    if (raw.length > CONFIG_MAX_BYTES) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const command = (parsed as Record<string, unknown>).leasesCommand;
    if (!Array.isArray(command) || command.length === 0 || command.length > 16) return null;
    if (!command.every(part => typeof part === 'string' && part.length > 0 && !/[\s;]/.test(part))) return null;
    return command as string[];
  } catch {
    return null;
  }
}

/** TCP connect only: open or closed. No banner is read, no service is identified, no UDP is sent. */
function scanDevice(address: string): Promise<number[]> {
  return Promise.all(AUDIT_PORTS.map(port => probePort(address, port))).then(results => results.flatMap((open, index) => (open ? [AUDIT_PORTS[index]] : [])));
}

function probePort(address: string, port: number): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    let settled = false;
    const done = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    const socket = net.createConnection({ host: address, port, timeout: CONNECT_TIMEOUT_MS });
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function newestResult(dir: string): string | null {
  try {
    const files = readdirSync(dir).filter(name => /^devices-[0-9a-z.]+\.json$/.test(name));
    if (files.length === 0) return null;
    return files.sort((a, b) => {
      const diff = statSync(path.join(dir, b)).mtimeMs - statSync(path.join(dir, a)).mtimeMs;
      return diff !== 0 ? diff : b.localeCompare(a);
    })[0];
  } catch {
    return null;
  }
}

function readResult(file: string): AuditResult | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const result = (parsed as { result?: unknown }).result;
    if (typeof result !== 'object' || result === null || !Array.isArray((result as AuditResult).devices)) return null;
    return result as AuditResult;
  } catch {
    return null;
  }
}
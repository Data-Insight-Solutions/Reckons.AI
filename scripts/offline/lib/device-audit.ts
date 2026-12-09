/**
 * Device audit — PURE functions only (F172.1, kb:host-observability part 1).
 *
 * This module does no I/O, opens no socket and reads no environment. It parses the device
 * inventories a person already has (a DHCP server's lease file, an overlay network's status JSON,
 * the kernel's default-route table), decides which addresses are private, and reduces two audit
 * results to the CHANGES between them. Facts, not metrics: silence is the default and only a
 * change is worth reporting.
 *
 * Everything here is synthetic-data testable on purpose. The real inventory — addresses, MACs,
 * hostnames — belongs in the private evidence folder that the runner writes (mode 0600, outside
 * any Git checkout), never in a file this repository tracks. See scripts/offline/device-audit.ts,
 * which is opt-in: it is in no sweep and no CI workflow; the only trigger is the daily schedule
 * entry sched:device-audit in reckons-workspace/schedules.ttl, run by the person's own worker.
 */

/** Where a device was seen. `arp` is in the vocabulary for the neighbour-table source, not yet built. */
export type DeviceSource = 'leases' | 'overlay' | 'arp' | 'gateway';

/** One device, identified by whatever stable key its source can supply. */
export type Device = { key: string; address: string; name?: string; source: DeviceSource };

/** A device as audited: its identity plus the TCP ports found open on it. */
export type AuditedDevice = { key: string; address: string; name?: string; open: number[] };

/** One audit run. `at` is an ISO timestamp; devices are in source order. */
export type AuditResult = { at: string; devices: AuditedDevice[] };

export type ChangeKind = 'new-device' | 'unknown-device' | 'device-gone' | 'port-opened' | 'port-closed';

/** A change against a previous result. `port` is absent for device-level changes. */
export type Change = { kind: ChangeKind; key: string; address: string; port?: number };

/** Ports worth knowing about, checked by TCP connect only — no banners, no service probing, no UDP. */
export const AUDIT_PORTS: readonly number[] = [22, 23, 80, 443, 445, 554, 1883, 3389, 5900, 8000, 8080, 8443, 8554, 8555, 9000];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * RFC1918 plus the CGNAT range Tailscale uses. Only IPv4 is recognised; anything that is not a
 * four-octet dotted quad with plain decimal octets returns false, so an unparseable or IPv6 address
 * is refused rather than scanned. Failing closed is the safe direction: the runner treats a `false`
 * here as "skip this device", never as "scan it".
 */
export function isPrivateAddress(ip: string): boolean {
  if (typeof ip !== 'string') return false;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return false;
    // Leading zeros are not octets a scanner and this function agree on; refuse rather than guess.
    if (part.length > 1 && part.startsWith('0')) return false;
    const n = Number(part);
    if (n > 255) return false;
    octets.push(n);
  }
  const [first, second] = octets;
  if (first === 10) return true;
  if (first === 172 && second >= 16 && second <= 31) return true;
  if (first === 192 && second === 168) return true;
  // 100.64/10 — Tailscale's range, and the one a home router usually does NOT hand out.
  if (first === 100 && second >= 64 && second <= 127) return true;
  return false;
}

/**
 * Reads `tailscale status --json`. An unexpected shape returns [] rather than throwing: a source
 * that cannot be understood is recorded as unknown by the caller, not as an empty network.
 */
export function parseOverlayStatus(json: unknown): Device[] {
  if (!isPlainObject(json)) return [];
  const devices: Device[] = [];
  const self = overlayDevice(json.Self);
  if (self) devices.push(self);
  if (isPlainObject(json.Peer)) {
    for (const peer of Object.values(json.Peer)) {
      const device = overlayDevice(peer);
      if (device) devices.push(device);
    }
  }
  return devices;
}

function overlayDevice(raw: unknown): Device | null {
  if (!isPlainObject(raw)) return null;
  const ips = raw.TailscaleIPs;
  const address = Array.isArray(ips) ? text(ips[0]) : '';
  // The overlay node id is the stable key; the address is not, because Tailscale rotates them.
  const id = text(raw.ID);
  const key = id || address;
  if (!key) return null;
  const name = text(raw.HostName);
  return name ? { key, address, name, source: 'overlay' } : { key, address, source: 'overlay' };
}

/**
 * Reads ISC dhcpd.leases text, keeping ACTIVE leases only. Two quirks of that format are handled:
 * the declaration line spells an IPv4 address with spaces between octets (`lease 10 0 0 42 {`),
 * and a block that also contains `next binding state free;` must not be mistaken for a free lease.
 */
export function parseDhcpLeases(leasesText: string): Device[] {
  const devices: Device[] = [];
  if (typeof leasesText !== 'string' || leasesText.length === 0) return devices;
  for (const match of leasesText.matchAll(/lease\s+([^{}]+?)\s*\{([^{}]*)\}/g)) {
    const body = match[2] ?? '';
    // Anchor at the line start so `next binding state active;` inside a free lease cannot match.
    if (!/^[ \t]*binding[ \t]+state[ \t]+active[ \t]*;/m.test(body)) continue;
    const mac = /hardware[ \t]+ethernet[ \t]+([^ \t;]+)[ \t]*;/i.exec(body)?.[1]?.trim().toLowerCase();
    if (!mac) continue;
    const address = leaseAddress(match[1] ?? '');
    if (!address) continue;
    const quoted = /client-hostname[ \t]+"([^"]*)"/i.exec(body)?.[1]?.trim();
    const bare = quoted ? '' : /client-hostname[ \t]+([^;]+);/i.exec(body)?.[1]?.trim() ?? '';
    const name = quoted || bare;
    devices.push(name ? { key: mac, address, name, source: 'leases' } : { key: mac, address, source: 'leases' });
  }
  return devices;
}

/** `10 0 0 42` (ISC's IPv4 declaration) becomes `10.0.0.42`; a single token is kept as written. */
function leaseAddress(declaration: string): string {
  const tokens = declaration.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 4 && tokens.every(t => /^\d{1,3}$/.test(t))) return tokens.join('.');
  return tokens.join('');
}

/**
 * Reads the output of `ip -4 route show default`: text like
 * `default via 192.0.2.1 dev eth0 proto dhcp src 192.0.2.50 metric 100`.
 *
 * A host can hold several `default via` lines — an ECMP pair, or a stale route left by an interface
 * that is down. The audit wants the one the kernel would actually use, so the lines are ranked the
 * same way: a line flagged `linkdown` is not a route at all, and among the rest the LOWEST `metric`
 * wins, a line with no metric counting as 0. "First line in the file" is not the rule — the order
 * `ip route` prints is not a preference order, so a dead route listed first would otherwise hide the
 * real router. An ECMP pair of live gateways is still one router to audit.
 *
 * The address is the device's stable key here because the route table carries nothing more stable —
 * no MAC, no vendor — and if the router's address ever changes, the old key goes and the new one
 * arrives, which is the truth: from the audit's seat, a changed gateway address IS a change.
 * Anything that is not a `default via <dotted-quad>` line returns null; the caller records the
 * source as unknown, never fatal.
 */
export function parseDefaultGateway(routeText: unknown): Device | null {
  if (typeof routeText !== 'string') return null;
  let best: { address: string; metric: number } | null = null;
  // Whole lines, not just the `default via <address>` fragment: `linkdown` and `metric` trail the
  // address, so a fragment would not carry them.
  for (const line of routeText.split('\n')) {
    // A route the kernel marks linkdown cannot carry traffic; it is not a candidate.
    if (/\blinkdown\b/i.test(line)) continue;
    const address = /\bdefault\s+via\s+(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(line)?.[1];
    if (!address) continue;
    const metric = Number(/\bmetric\s+(\d+)\b/.exec(line)?.[1] ?? '0');
    // First among equals wins, so ties keep the order `ip route` printed rather than churning.
    if (best && best.metric <= metric) continue;
    best = { address, metric };
  }
  if (!best) return null;
  return { key: best.address, address: best.address, name: 'default-gateway', source: 'gateway' };
}

/**
 * Changes between the newest stored result and this one. With no previous result every device is
 * new — that is the first run, and the point at which the baseline is taken. Port changes are only
 * reported for a device seen before: a first-seen device's open ports are part of its `new-device`
 * fact, not fifteen separate `port-opened` facts on top of it.
 */
export function diffAudit(prev: AuditResult | null, cur: AuditResult): Change[] {
  const changes: Change[] = [];
  const previous = prev?.devices ?? [];
  const prevByKey = new Map<string, AuditedDevice>();
  for (const device of previous) if (!prevByKey.has(device.key)) prevByKey.set(device.key, device);
  const curKeys = new Set<string>();
  for (const device of cur.devices) {
    curKeys.add(device.key);
    const before = prevByKey.get(device.key);
    if (!before) {
      changes.push({ kind: 'new-device', key: device.key, address: device.address });
      continue;
    }
    const wasOpen = new Set(before.open);
    for (const port of uniquePorts(device.open)) if (!wasOpen.has(port)) changes.push({ kind: 'port-opened', key: device.key, address: device.address, port });
    const nowOpen = new Set(device.open);
    for (const port of uniquePorts(before.open)) if (!nowOpen.has(port)) changes.push({ kind: 'port-closed', key: device.key, address: before.address, port });
  }
  const gone = new Set<string>();
  for (const device of previous) {
    if (curKeys.has(device.key) || gone.has(device.key)) continue;
    gone.add(device.key);
    changes.push({ kind: 'device-gone', key: device.key, address: device.address });
  }
  return changes;
}

function uniquePorts(ports: readonly number[]): number[] {
  return [...new Set(ports.filter(p => typeof p === 'number' && Number.isFinite(p)))].sort((a, b) => a - b);
}

/**
 * Splits 'new-device' into the known and the unknown: a first-seen device whose key the person
 * has named in their private config stays 'new-device'; one they have not named becomes
 * 'unknown-device'. Only 'new-device' changes kind — ports and gone devices are facts about
 * devices the diff already knows, and renaming those would hide information, not add it.
 *
 * A missing or malformed `known` (anything that is not a plain object) is an empty map, which
 * means every new device is reported as unknown — failing toward "look at this", never toward
 * silence. The function never throws on junk input.
 */
export function classifyChanges(changes: Change[], known: Record<string, string>): Change[] {
  const knownKeys = new Set<string>();
  if (isPlainObject(known)) for (const [key, value] of Object.entries(known)) if (typeof value === 'string') knownKeys.add(key);
  return changes.map(change =>
    change.kind === 'new-device' && !knownKeys.has(change.key) ? { ...change, kind: 'unknown-device' as const } : change
  );
}
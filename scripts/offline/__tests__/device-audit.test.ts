// @vitest-environment node
/**
 * Synthetic data only. Nothing in this file is a real device, address, MAC or hostname — every
 * address is documentation-space (10/8, 172.16/12, 192.168/16) or Tailscale's CGNAT range
 * (100.64/10), and every MAC and name is made up. A real inventory belongs in the private evidence
 * folder, never in a tracked file.
 */
import { describe, expect, it } from 'vitest';
import { AUDIT_PORTS, classifyChanges, diffAudit, isPrivateAddress, parseDefaultGateway, parseDhcpLeases, parseOverlayStatus, type AuditResult, type Change } from '../lib/device-audit';

const OVERLAY = {
  Self: { HostName: 'synthetic-self', ID: 'nodeid-self', TailscaleIPs: ['100.64.0.2'], Online: true, OS: 'linux' },
  Peer: {
    'synthetic-laptop': { HostName: 'synthetic-laptop', ID: 'nodeid-laptop', TailscaleIPs: ['100.64.0.3', 'fd7a:115c::3'], Online: true },
    'synthetic-offline': { HostName: 'synthetic-offline', ID: 'nodeid-offline', TailscaleIPs: ['100.64.0.4'], Online: false },
    'synthetic-no-ips': { HostName: 'synthetic-no-ips', ID: 'nodeid-no-ips', TailscaleIPs: [], Online: false },
  },
};

const LEASES = `
lease 10 0 0 42 {
  starts 1 2026/12/07 10:00:00;
  ends 1 2026/12/08 10:00:00;
  binding state active;
  next binding state free;
  rewind binding state active;
  hardware ethernet 02:00:00:00:00:01;
  client-hostname "synthetic-laptop";
}
lease 10 0 0 43 {
  starts 1 2026/12/01 10:00:00;
  ends 1 2026/12/02 10:00:00;
  binding state free;
  hardware ethernet 02:00:00:00:00:02;
}
lease 10 0 0 44 {
  starts 1 2026/11/01 10:00:00;
  ends 1 2026/11/02 10:00:00;
  binding state expired;
  hardware ethernet 02:00:00:00:00:03;
  client-hostname "synthetic-expired";
}
lease 10 0 0 45 {
  starts 1 2026/12/07 10:00:00;
  ends 1 2026/12/08 10:00:00;
  binding state active;
  hardware ethernet 02:00:00:00:00:04;
}
lease 2001:db8::1 {
  starts 1 2026/12/07 10:00:00;
  ends 1 2026/12/08 10:00:00;
  binding state active;
  hardware ethernet 02:00:00:00:00:05;
}
`;

const audited = (key: string, address: string, open: number[], name?: string): AuditResult['devices'][number] =>
  name === undefined ? { key, address, open } : { key, address, name, open };

describe('parseOverlayStatus', () => {
  it('reads Self and Peer, keyed by the stable node id', () => {
    const devices = parseOverlayStatus(OVERLAY);
    expect(devices.map(d => d.key)).toEqual(['nodeid-self', 'nodeid-laptop', 'nodeid-offline', 'nodeid-no-ips']);
    expect(devices[1]).toEqual({ key: 'nodeid-laptop', address: '100.64.0.3', name: 'synthetic-laptop', source: 'overlay' });
    expect(devices.every(d => d.source === 'overlay')).toBe(true);
    // An offline peer is still a known device; liveness is not the audit's business here.
    expect(devices.some(d => d.key === 'nodeid-offline')).toBe(true);
  });
  it('returns nothing for an unknown shape rather than throwing', () => {
    for (const junk of [null, undefined, 'tailscale: connected', 42, [], {}, { Peer: 'nope' }, { Self: 7 }]) {
      expect(parseOverlayStatus(junk)).toEqual([]);
    }
  });
});

describe('parseDhcpLeases', () => {
  it('keeps active leases and drops free and expired ones', () => {
    const devices = parseDhcpLeases(LEASES);
    expect(devices.map(d => d.key)).toEqual(['02:00:00:00:00:01', '02:00:00:00:00:04', '02:00:00:00:00:05']);
    expect(devices.every(d => d.source === 'leases')).toBe(true);
  });
  it('rebuilds the IPv4 address ISC spells with spaces between octets', () => {
    const devices = parseDhcpLeases(LEASES);
    expect(devices[0].address).toBe('10.0.0.42');
    expect(devices[1].address).toBe('10.0.0.45');
    // A lease with no client-hostname still has an identity; the name is simply absent.
    expect(devices[1].name).toBeUndefined();
    expect(devices[0].name).toBe('synthetic-laptop');
  });
  it('returns nothing for empty or unparseable input', () => {
    expect(parseDhcpLeases('')).toEqual([]);
    expect(parseDhcpLeases('not a lease file')).toEqual([]);
    expect(parseDhcpLeases('lease 10 0 0 9 { binding state free; hardware ethernet 02:00:00:00:00:09; }')).toEqual([]);
  });
});

describe('isPrivateAddress', () => {
  it('accepts only RFC1918 and the overlay CGNAT range', () => {
    for (const ip of ['10.1.2.3', '172.20.0.1', '192.168.5.5', '100.100.1.1']) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1']) expect(isPrivateAddress(ip)).toBe(false);
  });
  it('refuses anything that is not a plain dotted quad, failing closed', () => {
    for (const junk of ['', '10.1.2', '10.1.2.3.4', '10.1.2.256', '010.1.1.1', 'fe80::1', 'localhost', undefined as unknown as string]) {
      expect(isPrivateAddress(junk)).toBe(false);
    }
    // Surrounding whitespace is tolerated; a leading zero is not an octet.
    expect(isPrivateAddress(' 10.1.2.3 ')).toBe(true);
  });
});

describe('diffAudit', () => {
  const prev: AuditResult = {
    at: '2026-12-07T10:00:00.000Z',
    devices: [audited('02:00:00:00:00:01', '10.0.0.42', [22, 443]), audited('nodeid-laptop', '100.64.0.3', [22])],
  };
  const run = (cur: AuditResult) => diffAudit(prev, cur).map(c => `${c.kind}:${c.key}${c.port !== undefined ? ':' + c.port : ''}`);

  it('calls every device new on a first run', () => {
    const first = diffAudit(null, { at: prev.at, devices: [audited('02:00:00:00:00:01', '10.0.0.42', [22])] });
    expect(first).toEqual([{ kind: 'new-device', key: '02:00:00:00:00:01', address: '10.0.0.42' }]);
    expect(diffAudit(null, { at: prev.at, devices: [] })).toEqual([]);
  });
  it('reports a new device, a gone device, an opened port and a closed port', () => {
    expect(run({ at: '2026-12-08T10:00:00.000Z', devices: [] })).toEqual(['device-gone:02:00:00:00:00:01', 'device-gone:nodeid-laptop']);
    expect(run({ at: '2026-12-08T10:00:00.000Z', devices: [audited('02:00:00:00:00:09', '10.0.0.49', []), audited('nodeid-laptop', '100.64.0.3', [22])] }))
      .toEqual(['new-device:02:00:00:00:00:09', 'device-gone:02:00:00:00:00:01']);
    expect(run({ at: '2026-12-08T10:00:00.000Z', devices: [audited('02:00:00:00:00:01', '10.0.0.42', [22, 443, 8443]), audited('nodeid-laptop', '100.64.0.3', [])] }))
      .toEqual(['port-opened:02:00:00:00:00:01:8443', 'port-closed:nodeid-laptop:22']);
  });
  it('is silent when nothing changed', () => {
    const same: AuditResult = { at: '2026-12-08T10:00:00.000Z', devices: [audited('02:00:00:00:00:01', '10.0.0.42', [443, 22]), audited('nodeid-laptop', '100.64.0.3', [22])] };
    expect(diffAudit(prev, same)).toEqual([]);
  });
  it('does not double-report a first-seen device as fifteen open ports', () => {
    const changes = diffAudit(null, { at: '2026-12-08T10:00:00.000Z', devices: [audited('02:00:00:00:00:01', '10.0.0.42', [...AUDIT_PORTS])] });
    expect(changes).toHaveLength(1);
    expect(changes[0].kind).toBe('new-device');
  });
});

describe('parseDefaultGateway', () => {
  // Synthetic `ip -4 route show default` output; 192.168.7.1 is a made-up router.
  const ROUTES = 'default via 192.168.7.1 dev eth0 proto dhcp src 192.168.7.50 metric 100\n192.168.7.0/24 dev eth0 proto kernel scope link src 192.168.7.50\n';
  it('reads the first default route as one gateway device, keyed by its address', () => {
    expect(parseDefaultGateway(ROUTES)).toEqual({ key: '192.168.7.1', address: '192.168.7.1', name: 'default-gateway', source: 'gateway' });
    // An ECMP pair of default routes is still one router to audit: the lower metric wins.
    const pair = ROUTES + 'default via 192.168.7.254 dev wlan0 metric 200\n';
    expect(parseDefaultGateway(pair)?.address).toBe('192.168.7.1');
    // The gateway is held to the same private-address rule as every other device.
    expect(isPrivateAddress(parseDefaultGateway(ROUTES)?.address ?? '')).toBe(true);
  });
  it('skips a linkdown route listed first and audits the live one behind it', () => {
    // A host can hold a dead default route ahead of the real one; the audit must reach the router.
    const routes = 'default via 10.20.0.1 dev br0 proto static metric 20100 linkdown\n'
      + 'default via 10.0.0.1 dev eth0 proto dhcp src 10.0.0.50 metric 100\n';
    expect(parseDefaultGateway(routes)?.address).toBe('10.0.0.1');
    // Only dead routes: there is no gateway to audit, so nothing is claimed.
    expect(parseDefaultGateway('default via 10.20.0.1 dev br0 metric 100 linkdown\n')).toBeNull();
  });
  it('among live routes takes the lowest metric, and no metric beats metric 100', () => {
    // Two live routes, printed high-metric-first: print order is not preference order.
    const two = 'default via 10.0.0.1 dev eth1 proto dhcp metric 100\n'
      + 'default via 10.0.0.2 dev eth0 proto dhcp metric 200\n';
    expect(parseDefaultGateway(two)?.address).toBe('10.0.0.1');
    // A line the kernel printed without a metric is metric 0 — the kernel's own reading.
    const bare = 'default via 10.0.0.9 dev wlan0 proto dhcp\n'
      + 'default via 10.0.0.8 dev eth0 proto dhcp metric 100\n';
    expect(parseDefaultGateway(bare)?.address).toBe('10.0.0.9');
  });
  it('returns null for missing, empty or unparseable output rather than throwing', () => {
    for (const junk of ['', '\n', 'default via dev eth0 (no address)', 'unreachable', null, undefined, 42, {}]) {
      expect(parseDefaultGateway(junk as unknown)).toBeNull();
    }
  });
});

describe('classifyChanges', () => {
  const changes: Change[] = [
    { kind: 'new-device', key: '02:00:00:00:00:0a', address: '10.0.0.50' },
    { kind: 'new-device', key: '02:00:00:00:00:0b', address: '10.0.0.51' },
    { kind: 'device-gone', key: '02:00:00:00:00:01', address: '10.0.0.42' },
    { kind: 'port-opened', key: 'nodeid-laptop', address: '100.64.0.3', port: 8443 },
    { kind: 'port-closed', key: 'nodeid-laptop', address: '100.64.0.3', port: 22 },
  ];
  it('keeps a known key as new-device and turns an unknown key into unknown-device', () => {
    const classified = classifyChanges(changes, { '02:00:00:00:00:0a': 'synthetic-known-box' });
    expect(classified.map(c => c.kind)).toEqual(['new-device', 'unknown-device', 'device-gone', 'port-opened', 'port-closed']);
    // Only the kind changes; the identity fields survive untouched.
    expect(classified[1]).toEqual({ kind: 'unknown-device', key: '02:00:00:00:00:0b', address: '10.0.0.51' });
  });
  it('leaves every other kind untouched', () => {
    const classified = classifyChanges(changes, {});
    expect(classified.filter(c => c.kind !== 'unknown-device' && c.kind !== 'new-device')).toEqual(changes.filter(c => c.kind !== 'new-device'));
    expect(classified.every(c => c.kind === 'unknown-device' ? true : c.kind === 'new-device' ? false : true)).toBe(true);
  });
  it('treats a missing or malformed known map as empty: every new device is then unknown', () => {
    for (const junk of [undefined, null, 'known', 42, [], { '02:00:00:00:00:0a': 7 }]) {
      const classified = classifyChanges(changes, junk as unknown as Record<string, string>);
      expect(classified.map(c => c.kind)).toEqual(['unknown-device', 'unknown-device', 'device-gone', 'port-opened', 'port-closed']);
    }
    // A non-string value makes its entry malformed too: only string-valued entries name a device.
    expect(classifyChanges(changes, { '02:00:00:00:00:0a': 'label', '02:00:00:00:00:0b': 'label' }).map(c => c.kind))
      .toEqual(['new-device', 'new-device', 'device-gone', 'port-opened', 'port-closed']);
  });
});
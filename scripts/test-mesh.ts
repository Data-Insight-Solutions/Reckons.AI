/**
 * The mesh radio plugin, tested whole (F335): two radios running Meshtastic's real firmware, in
 * containers with a simulated antenna, and the app in a real browser between them.
 *
 *   npm run test:mesh              start both, run tests/e2e/mesh-radio.test.ts, remove both
 *   npm run test:mesh -- --keep    leave them running (stop with: npm run test:mesh -- --stop)
 *
 * Needs Docker. The firmware is GPL-3.0 and is only run, never shipped. The two hear each other
 * over a private container network; nothing is transmitted by radio.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { frame } from '../src/lib/mesh/meshtastic';
import { writeBytes, writeFixed32, writeVarint } from '../src/lib/mesh/wire';

const IMAGE = 'meshtastic/meshtasticd:2.8.4.518d1da-alpha-alpine'; // pinned: raise it on purpose
/** The simulated antenna is set in the config file, not with -s: that flag also turns off the encryption direct messages need. */
const CONFIG = 'Lora:\\n  Module: sim\\nGeneral:\\n  MaxNodes: 50\\n';
const NET = 'reckons-mesh-test';
const RADIOS = [{ box: 'reckons-mesh-a', hw: '0000000000a1', name: 'Test Radio A' }, { box: 'reckons-mesh-b', hw: '0000000000b2', name: 'Test Radio B' }];
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function stop() {
  for (const r of RADIOS) try { docker('rm', '-f', r.box); } catch { /* not there */ }
  try { docker('network', 'rm', NET); } catch { /* not there */ }
}
const address = (box: string) => docker('inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', box);

function dial(host: string) {
  return new Promise<import('node:net').Socket>((ok, no) => { const s = connect(4403, host, () => ok(s)); s.once('error', no); });
}
async function reachable(host: string) {
  for (let i = 0; i < 60; i++) {
    try { (await dial(host)).destroy(); return; } catch { await pause(500); }
  }
  throw new Error(`the radio at ${host} did not start`);
}
/** Settings a new radio needs before it will transmit: a name, a region, and the simulated antenna. */
async function setUp(host: string, name: string) {
  const s = await dial(host);
  const num = await new Promise<number>((ok, no) => {
    let seen = Buffer.alloc(0);
    const timer = setTimeout(() => no(new Error('the radio did not say who it is')), 15_000);
    s.on('data', (d) => {
      seen = Buffer.concat([seen, d]);
      // my_info (field 3) opens every answer: 1a <length> 08 <number>
      const at = seen.indexOf(Buffer.from([0x94, 0xc3]));
      if (at < 0 || seen[at + 4] !== 0x1a || seen.length < at + 13) return;
      let v = 0; for (let i = 0; i < 5; i++) { const b = seen[at + 7 + i]; v += (b & 0x7f) * 2 ** (7 * i); if (b < 0x80) break; }
      clearTimeout(timer); ok(v);
    });
    s.write(frame(new Uint8Array(writeVarint(3, 7))));
  });
  const admin = (id: number, message: number[]) => s.write(frame(new Uint8Array(writeBytes(1, [
    ...writeFixed32(2, num), ...writeBytes(4, [...writeVarint(1, 6), ...writeBytes(2, message)]), ...writeFixed32(6, id), ...writeVarint(10, 1),
  ]))));
  const text = (v: string) => new TextEncoder().encode(v);
  admin(101, writeVarint(64, 1)); // begin: apply together, restart once
  admin(102, writeBytes(32, [...writeBytes(2, text(name)), ...writeBytes(3, text(name.slice(-1)))])); // owner
  admin(103, writeBytes(34, writeBytes(4, writeVarint(10, 1)))); // network: hear others over the container network
  admin(104, writeBytes(34, writeBytes(6, [...writeVarint(1, 1), ...writeVarint(7, 1), ...writeVarint(8, 3), ...writeVarint(9, 1)]))); // radio: US, preset, 3 hops, transmit
  admin(105, writeVarint(65, 1)); // commit
  await pause(1500);
  s.destroy();
}

async function start() {
  stop();
  docker('network', 'create', NET);
  for (const r of RADIOS) docker('run', '-d', '--restart', 'unless-stopped', '--name', r.box, '--network', NET, IMAGE, 'sh', '-c', `printf '${CONFIG}' > /tmp/radio.yaml && exec meshtasticd -c /tmp/radio.yaml -h ${r.hw} -d /tmp/fs`);
  const hosts = RADIOS.map((r) => address(r.box));
  await Promise.all(hosts.map(async (host, i) => { await reachable(host); await setUp(host, RADIOS[i].name); }));
  await pause(3000); // both restart to take the settings
  for (const r of RADIOS) docker('restart', '-t', '1', r.box);
  const after = RADIOS.map((r) => address(r.box));
  await Promise.all(after.map(reachable));
  return after;
}

const flags = process.argv.slice(2);
if (flags.includes('--stop')) { stop(); process.exit(0); }
let code = 1;
try {
  const hosts = await start();
  console.log(`radios ready: ${hosts.join(' ')}`);
  code = spawnSync('npx', ['playwright', 'test', 'tests/e2e/mesh-radio.test.ts', '--project=desktop-chrome', '--workers=1', ...flags.filter((f) => f !== '--keep')],
    { stdio: 'inherit', env: { ...process.env, MESH_RADIOS: hosts.join(',') } }).status ?? 1;
} finally { if (!flags.includes('--keep')) stop(); }
process.exit(code);

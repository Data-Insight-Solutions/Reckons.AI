/**
 * The always-on listener (F335.2, F343): holds one radio, writes down what arrives, and hands it to
 * the person's own n8n. What to hear and where it goes is read from a space; nothing is hard-coded.
 *
 *   npm run listen -- --space=<space.ttl> --check     say what the space defines, touch nothing
 *   npm run listen -- --space=<space.ttl>             listen until stopped
 *
 * n8n's address and key are NOT in the space: ~/.config/reckons/listen.json, readable only by you:
 *   { "n8nUrl": "https://n8n.example.com", "headerName": "X-Reckons-Key", "headerValue": "..." }
 * Without that file it still listens and writes down, and hands nothing on.
 *
 * What arrives is data from whoever had the channel's key. It is never run and never given to an AI here.
 * It writes <state>/listen/<listener>.jsonl (events) and .state.json (its own sign of life), for you only.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { ReadStream } from 'node:tty';
import { pathToFileURL } from 'node:url';
import { Parser } from 'n3';
import { actionsFor, answerText, Limit, readAutomations, SilenceWatch, webhookUrl, type Action, type Automations, type Fact, type Listener, type ListenerEvent } from '../src/lib/automation/listeners';
import { askForConfig, EVERYONE, frame, heardFrom, heartbeat, MAX_TEXT_BYTES, nodeId, readFromRadio, TEXT_GAP_MS, textMessage, Unframer, wake, type MeshChannel } from '../src/lib/mesh/meshtastic';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', STATUS = 'urn:kbase:meta/status';

/** The space's statements, without any a person has not confirmed: a proposal must not switch something on. */
export function confirmedFacts(ttl: string): Fact[] {
  const quads = new Parser().parse(ttl);
  const records = new Map<string, Record<string, string>>();
  for (const q of quads) {
    if (![`${RDF}subject`, `${RDF}predicate`, `${RDF}object`, STATUS].includes(q.predicate.value)) continue;
    const r = records.get(q.subject.value) ?? {};
    r[q.predicate.value] = q.object.value; records.set(q.subject.value, r);
  }
  const key = (s: string, p: string, o: string) => JSON.stringify([s, p, o]);
  const held = new Set<string>(), fine = new Set<string>();
  for (const r of records.values()) if (r[STATUS] && r[`${RDF}subject`]) {
    (['confirmed', 'refined'].includes(r[STATUS]) ? fine : held).add(key(r[`${RDF}subject`], r[`${RDF}predicate`], r[`${RDF}object`]));
  }
  return quads.map((q) => ({ s: q.subject.value, p: q.predicate.value, o: q.object.value })).filter((f) => { const k = key(f.s, f.p, f.o); return fine.has(k) || !held.has(k); });
}

export type N8n = { n8nUrl: string; headerName?: string; headerValue?: string };
export function readN8n(path: string): N8n | null {
  if (!existsSync(path)) return null;
  if (statSync(path).mode & 0o077) throw new Error(`${path} can be read by other people on this computer. Run: chmod 600 ${path}`);
  const c = JSON.parse(readFileSync(path, 'utf8')) as N8n;
  webhookUrl(c.n8nUrl, '/webhook/check');
  return c;
}

/** Hands one event over. Returns n8n's reply, if it gave one and this action may answer. */
export async function handOver(n8n: N8n, action: Action, event: ListenerEvent): Promise<string | null> {
  const res = await fetch(webhookUrl(n8n.n8nUrl, action.path), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { 'Content-Type': 'application/json', ...(n8n.headerName && n8n.headerValue ? { [n8n.headerName]: n8n.headerValue } : {}) },
    body: JSON.stringify(event),
  });
  if (!res.ok) throw new Error(`n8n answered ${res.status}`);
  if (!action.mayAnswer) return null;
  const said = await res.json().catch(() => null) as { reply?: unknown } | null;
  return answerText(said?.reply, MAX_TEXT_BYTES);
}

function open(address: string): Promise<Duplex> {
  if (address.startsWith('tcp://')) {
    const { hostname, port } = new URL(address);
    return new Promise((ok, no) => { const s = connect(Number(port || 4403), hostname, () => { s.off('error', no); ok(s); }); s.once('error', no); });
  }
  let users = '';
  try { users = execFileSync('fuser', [address], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* nobody has it */ }
  if (users) throw new Error(`another program (process ${users}) is using ${address}. A radio talks to one at a time.`);
  execFileSync('stty', ['-F', address, '115200', 'raw', '-echo', '-hupcl', 'clocal']);
  return Promise.resolve(new ReadStream(openSync(address, 'r+')));
}

type Back = { from: number; channel: number; direct: boolean; sealed: boolean };
export type Listening = { done: Promise<string>; stop: () => void };

export async function listen(l: Listener, a: Automations, opts: { dir: string; n8n: N8n | null; log?: (m: string) => void; tickMs?: number }): Promise<Listening> {
  const { dir, n8n, log = console.log, tickMs = 30_000 } = opts;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const base = join(dir, l.iri.split(/[/#]/).pop()!.replace(/[^\w-]/g, '-'));
  const radio = await open(l.address);
  const names = new Map<number, string>(), channels = new Map<number, MeshChannel>(), seen = new Set<string>();
  const watch = new SilenceWatch(a.devices, Date.now()), limit = new Limit(10, 10 * 60_000);
  let me = 0, ready: (() => void) | null = null, nextText = 0, lastError = '', queue: Promise<unknown> = Promise.resolve();
  const nonce = 1 + Math.floor(Math.random() * 60_000);
  const write = (m: Uint8Array) => { radio.write(frame(m)); };
  const nameOf = (num: number) => a.devices.find((d) => d.num === num)?.name ?? names.get(num) ?? nodeId(num);

  const record = (row: object) => { appendFileSync(`${base}.jsonl`, `${JSON.stringify(row)}\n`, { mode: 0o600 }); };
  const signOfLife = () => {
    const tmp = `${base}.state.tmp`;
    writeFileSync(tmp, JSON.stringify({ listener: l.name, aliveAt: new Date().toISOString(), lastError, devices: a.devices.map((d) => ({ name: d.name, lastHeard: new Date(watch.lastHeard(d.num)).toISOString() })) }, null, 2), { mode: 0o600 });
    renameSync(tmp, `${base}.state.json`);
  };

  /** Back the way it came, and only where strangers cannot read it. */
  async function answer(text: string, to: Back) {
    if (to.direct ? !to.sealed : channels.get(to.channel)?.open !== false) return log('not answered: anybody in range could read it');
    if (!limit.take(Date.now())) return log('not answered: 10 answers in 10 minutes is the limit');
    const wait = nextText - Date.now();
    nextText = Math.max(Date.now(), nextText) + TEXT_GAP_MS;
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    const id = 1 + Math.floor(Math.random() * 0xfffffffe);
    write(textMessage({ id, to: to.direct ? to.from : EVERYONE, channel: to.direct ? 0 : to.channel, text }));
    record({ kind: 'answer', at: new Date().toISOString(), text });
  }
  function tell(event: ListenerEvent, back?: Back) {
    record(event);
    log(`${event.kind} from ${event.from.name}`);
    for (const action of actionsFor(l, event.kind, a.actions)) {
      if (!n8n) continue;
      // One at a time and in order, without holding up the radio.
      queue = queue.then(async () => {
        try {
          const reply = await handOver(n8n, action, event);
          lastError = '';
          if (reply && back) await answer(reply, back);
        } catch (e) { lastError = `${action.name}: ${e instanceof Error ? e.message : e}`; record({ kind: 'not-handed-over', id: event.id, at: new Date().toISOString(), why: lastError }); log(lastError); }
      });
    }
  }
  const about = (num: number, kind: ListenerEvent['kind'], at: number) => ({ kind, at: new Date(at).toISOString(), listener: l.name, from: { id: nodeId(num), name: nameOf(num) } });
  const minutes = (ms: number) => Math.round(ms / 60_000);
  /** A channel counts only if the space names it. A direct message counts only from a device the space knows. */
  const wanted = (num: number, channel: number, direct: boolean) => direct ? a.devices.some((d) => d.num === num) : l.channels.includes(channels.get(channel)?.name ?? '');

  function take(bytes: Uint8Array) {
    const from = heardFrom(bytes);
    if (from && from.num !== me) {
      const at = from.signal.at ?? Date.now(), back = watch.heard(from.num, at);
      if (back) tell({ id: `back-${from.num}-${at}`, ...about(from.num, 'back', at), quietForMinutes: minutes(back.quietMs) });
    }
    const e = readFromRadio(bytes);
    if (!e) return;
    if (e.type === 'me') me = e.num;
    else if (e.type === 'node') { names.set(e.node.num, e.node.name); if (e.node.lastHeard) watch.heard(e.node.num, Math.min(e.node.lastHeard, Date.now())); }
    else if (e.type === 'named') names.set(e.num, e.name);
    else if (e.type === 'channel') { if (e.channel) channels.set(e.index, e.channel); else channels.delete(e.index); }
    else if (e.type === 'ready') { if (e.nonce === nonce) ready?.(); }
    else if (e.type === 'rebooted') write(askForConfig(nonce));
    else if (e.type === 'text' && e.from !== me) {
      const key = `${e.from}:${e.id}`, direct = e.to === me;
      if (seen.has(key) || !wanted(e.from, e.channel, direct)) return;
      seen.add(key);
      if (seen.size > 5000) seen.delete(seen.values().next().value!);
      tell({ id: key, ...about(e.from, 'message', e.signal.at ?? Date.now()), direct, ...(direct ? {} : { channel: channels.get(e.channel)?.name }), text: e.text }, { from: e.from, channel: e.channel, direct, sealed: e.sealed });
    } else if (e.type === 'place' && e.num !== me && l.hears.includes('place') && wanted(e.num, e.channel, false)) {
      const { lat, lon, at, from: how, within } = e.place, key = `${e.num}:place:${at}:${lat}:${lon}`;
      if (seen.has(key)) return; // the radio repeats its last reading; that is not a new one
      seen.add(key);
      tell({ id: key, ...about(e.num, 'place', e.signal.at ?? Date.now()), channel: channels.get(e.channel)?.name, place: { lat, lon, at: at ? new Date(at).toISOString() : null, from: how, within } });
    }
  }

  const unframer = new Unframer();
  const timers: ReturnType<typeof setInterval>[] = [];
  let finish!: (why: string) => void;
  const done = new Promise<string>((ok) => { finish = ok; });
  void done.then(() => { timers.forEach(clearInterval); radio.destroy(); });
  radio.on('data', (d: Buffer) => { for (const m of unframer.push(new Uint8Array(d))) try { take(m); } catch (e) { log(`skipped a message: ${e}`); } });
  radio.on('error', (e) => finish(`the radio stopped: ${e.message}`));
  radio.on('close', () => finish('the radio was unplugged or switched off'));

  radio.write(wake());
  const answered = new Promise<void>((ok) => { ready = ok; });
  write(askForConfig(nonce));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([answered, done.then((why) => { throw new Error(why); }), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`nothing at ${l.address} answers like a Meshtastic radio`)), 20_000); })]);
  } catch (e) { finish('not connected'); throw e; } finally { clearTimeout(timer); }

  const unknown = l.channels.filter((c) => ![...channels.values()].some((x) => x.name === c));
  if (unknown.length) log(`this radio has no channel named ${unknown.join(', ')}`);
  signOfLife();
  timers.push(setInterval(() => {
    for (const s of watch.check(Date.now())) tell({ id: `silent-${s.device.num}-${watch.lastHeard(s.device.num)}`, ...about(s.device.num, 'silent', Date.now()), quietForMinutes: minutes(s.quietMs) });
    signOfLife();
  }, tickMs), setInterval(() => write(heartbeat()), 5 * 60_000));
  log(`listening: ${l.name}, as ${nameOf(me)}`);
  return { done, stop: () => finish('stopped') };
}

function describe(a: Automations): string {
  const on = (x: { on: boolean }) => (x.on ? 'on' : 'off');
  return [
    ...a.listeners.map((l) => `Listener  ${l.name} [${on(l)}]  ${l.address}  hears ${l.hears.join(', ') || 'nothing'}  on ${l.channels.join(', ') || 'no channel'}  -> ${l.actions.map((i) => a.actions.find((x) => x.iri === i)!.name).join(', ') || 'writes down only'}`),
    ...a.actions.map((x) => `Action    ${x.name} [${on(x)}]  n8n ${x.path}  ${x.mayAnswer ? 'may answer by radio' : 'never answers'}`),
    ...a.devices.map((d) => `Device    ${d.name}  expected every ${d.everyMs / 60_000} min`),
    ...a.problems.map((p) => `Problem   ${p}`),
  ].join('\n') || 'This space defines no listeners.';
}

async function main() {
  const arg = (n: string) => process.argv.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3);
  const space = arg('space');
  if (!space) throw new Error('Say which space: --space=<file.ttl>');
  const a = readAutomations(confirmedFacts(readFileSync(space, 'utf8')));
  console.log(describe(a));
  if (process.argv.includes('--check')) return;
  const on = a.listeners.filter((l) => l.on);
  if (!on.length) throw new Error('No listener in this space is on.');
  const n8n = readN8n(arg('config') ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'reckons/listen.json'));
  if (!n8n) console.log('No n8n settings found: writing down only.');
  const dir = arg('out') ?? join(process.env.XDG_STATE_HOME ?? join(homedir(), '.local/state'), 'reckons/listen');
  mkdirSync(dir, { recursive: true, mode: 0o700 }); chmodSync(dir, 0o700);
  const running = await Promise.all(on.map((l) => listen(l, a, { dir, n8n })));
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => running.forEach((r) => r.stop()));
  const why = await Promise.race(running.map((r) => r.done));
  console.log(why);
  // Not stopped on purpose: fail, so whatever started this can start it again.
  process.exit(why === 'stopped' ? 0 : 1);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

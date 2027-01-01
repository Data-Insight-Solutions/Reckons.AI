/** The whole listener, between a made-up radio (the real cable format, over TCP) and a made-up n8n. */
import { createServer as httpServer, type IncomingMessage, type Server } from 'node:http';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmedFacts, listen, readN8n, type Listening } from '../listen';
import { readAutomations } from '../../src/lib/automation/listeners';
import { EVERYONE, frame, Unframer } from '../../src/lib/mesh/meshtastic';
import { Message, writeBytes, writeFixed32, writeVarint } from '../../src/lib/mesh/wire';

const ME = 1, COOP = 0xab, STRANGER = 0xcd;
const text = (s: string) => new TextEncoder().encode(s);
let dir: string, radio: ReturnType<typeof createServer>, n8n: Server, line: Socket, running: Listening | undefined;
let sent: Message[], got: { body: Record<string, unknown>; req: IncomingMessage }[], reply: unknown, status: number;

const say = (m: number[]) => line.write(frame(new Uint8Array(m)));
const packet = (o: { from: number; to?: number; ch?: number; id: number; text: string; sealed?: boolean }) => say(writeBytes(2, [
  ...writeFixed32(1, o.from), ...writeFixed32(2, o.to ?? EVERYONE), ...writeVarint(3, o.ch ?? 1),
  ...writeBytes(4, [...writeVarint(1, 1), ...writeBytes(2, text(o.text))]), ...writeFixed32(6, o.id), ...(o.sealed ? writeVarint(17, 1) : []),
]));
const channel = (i: number, name: string, key: number) => say(writeBytes(10, [...writeVarint(1, i), ...writeBytes(2, [...writeBytes(2, new Uint8Array(key)), ...writeBytes(3, text(name))]), ...writeVarint(3, i ? 2 : 1)]));
const textsOut = () => sent.filter((m) => m.has(1)).map((m) => m.message(1)!);

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'listen-')); sent = []; got = []; reply = {}; status = 200;
  radio = createServer((s) => {
    line = s; const un = new Unframer();
    s.on('error', () => {});
    s.on('data', (d) => { for (const b of un.push(new Uint8Array(d))) { const m = new Message(b); sent.push(m); if (m.has(3)) { say(writeBytes(3, writeVarint(1, ME))); channel(0, '', 1); channel(1, 'Family', 32); channel(2, 'Open', 1); say(writeVarint(7, m.num(3))); } } });
  });
  n8n = httpServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { got.push({ body: JSON.parse(b), req }); res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(reply)); }); });
  await Promise.all([new Promise<void>((ok) => radio.listen(0, '127.0.0.1', ok)), new Promise<void>((ok) => n8n.listen(0, '127.0.0.1', ok))]);
});
afterEach(async () => { running?.stop(); running = undefined; line?.destroy(); radio.close(); n8n.close(); rmSync(dir, { recursive: true }); });

const space = (answer = 'yes', every = '15') => `
@prefix kb: <urn:kbase:concept/> . @prefix p: <urn:kbase:predicate/> . @prefix t: <urn:kbase:type/> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
kb:ears a t:Listener ; rdfs:label "Ears" ; p:listens-to "mesh-radio" ; p:at-address "tcp://127.0.0.1:${(radio.address() as AddressInfo).port}" ; p:is-on "yes" ;
  p:hears "message", "silent", "back" ; p:on-channel "Family", "Open" ; p:hands-to kb:ask .
kb:ask a t:Action ; rdfs:label "Ask" ; p:runs-in "n8n" ; p:webhook-path "/webhook/mesh" ; p:is-on "yes" ; p:may-answer "${answer}" .
kb:mesh-radio-000000ab a t:Radio ; rdfs:label "Coop" ; p:heard-every-minutes "${every}" .`;
async function start(ttl = space(), tickMs?: number) {
  const a = readAutomations(confirmedFacts(ttl));
  running = await listen(a.listeners[0], a, { dir, tickMs, log: () => {}, n8n: { n8nUrl: `http://127.0.0.1:${(n8n.address() as AddressInfo).port}`, headerName: 'X-Key', headerValue: 'k' } });
}
const pause = (ms = 150) => new Promise((ok) => setTimeout(ok, ms));
const log = () => readFileSync(join(dir, 'ears.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

describe('the listener', () => {
  it('hands a message to n8n with the key, once, and sends the answer back on the same channel', async () => {
    reply = { reply: 'Got it' };
    await start();
    packet({ from: COOP, id: 7, text: 'SE corner' }); packet({ from: COOP, id: 7, text: 'SE corner' });
    await vi.waitFor(() => expect(textsOut()).toHaveLength(1));
    await pause();
    expect(got).toHaveLength(1);
    expect(got[0].req.url).toBe('/webhook/mesh'); expect(got[0].req.headers['x-key']).toBe('k');
    expect(got[0].body).toMatchObject({ kind: 'message', text: 'SE corner', channel: 'Family', direct: false, from: { id: '!000000ab', name: 'Coop' } });
    const out = textsOut()[0];
    expect([out.num(2), out.num(3), out.message(4)!.text(2)]).toEqual([EVERYONE, 1, 'Got it']);
    expect(statSync(join(dir, 'ears.jsonl')).mode & 0o077).toBe(0);
  });
  it('never answers where anybody can read it, or when the space does not allow it', async () => {
    reply = { reply: 'secret' };
    await start();
    packet({ from: COOP, id: 1, ch: 2, text: 'hi' }); packet({ from: COOP, id: 2, to: ME, ch: 0, text: 'not sealed' });
    await vi.waitFor(() => expect(got).toHaveLength(2)); await pause();
    expect(textsOut()).toEqual([]);
    running!.stop(); await start(space('no'));
    packet({ from: COOP, id: 3, text: 'hi' });
    await vi.waitFor(() => expect(got).toHaveLength(3)); await pause();
    expect(textsOut()).toEqual([]);
  });
  it('answers a sealed direct message only to its sender, and ignores strangers', async () => {
    reply = { reply: 'for you' };
    await start();
    packet({ from: STRANGER, id: 1, to: ME, ch: 0, text: 'hello', sealed: true }); packet({ from: STRANGER, id: 2, ch: 0, text: 'main channel' });
    packet({ from: COOP, id: 3, to: ME, ch: 0, text: 'hello', sealed: true });
    await vi.waitFor(() => expect(textsOut()).toHaveLength(1)); await pause();
    expect(got).toHaveLength(1); expect(textsOut()[0].num(2)).toBe(COOP);
  });
  it('writes down what n8n did not take, and goes on', async () => {
    status = 500;
    await start(); packet({ from: COOP, id: 1, text: 'one' });
    await vi.waitFor(() => expect(log().some((r) => r.kind === 'not-handed-over' && r.why.includes('500'))).toBe(true));
    status = 200; packet({ from: COOP, id: 2, text: 'two' });
    await vi.waitFor(() => expect(got).toHaveLength(2));
  });
  it('says when a device goes silent and when it is back', async () => {
    const a = readAutomations(confirmedFacts(space())); a.devices[0].everyMs = 60;
    running = await listen(a.listeners[0], a, { dir, tickMs: 20, log: () => {}, n8n: null });
    await vi.waitFor(() => expect(log().map((r) => r.kind)).toEqual(['silent']));
    packet({ from: COOP, id: 1, text: 'here' });
    await vi.waitFor(() => expect(log().map((r) => r.kind).slice(0, 3)).toEqual(['silent', 'back', 'message']));
  });
  it('ends with a reason when the radio is unplugged', async () => {
    await start(); line.destroy();
    expect(await running!.done).toMatch(/unplugged/);
  });
});

describe('what the space may switch on', () => {
  const record = (status: string) => `${space()} @prefix m: <urn:kbase:meta/> . @prefix r: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
    <urn:kbase:stmt/1> a r:Statement ; r:subject kb:ears ; r:predicate p:is-on ; r:object "yes" ; m:status "${status}" .`;
  it.each([['confirmed', true], ['refined', true], ['pending', false], ['rejected', false], ['superseded', false]])('a %s statement: %s', (status, on) => {
    expect(readAutomations(confirmedFacts(record(status))).listeners[0].on).toBe(on);
  });
});

describe('the key to n8n', () => {
  it('is refused when other people on the computer can read it', () => {
    const f = join(dir, 'listen.json'); writeFileSync(f, '{"n8nUrl":"https://n8n.example.com"}'); chmodSync(f, 0o644);
    expect(() => readN8n(f)).toThrow(/chmod 600/);
    chmodSync(f, 0o600); expect(readN8n(f)).toMatchObject({ n8nUrl: 'https://n8n.example.com' });
    expect(readN8n(join(dir, 'none.json'))).toBeNull();
  });
});

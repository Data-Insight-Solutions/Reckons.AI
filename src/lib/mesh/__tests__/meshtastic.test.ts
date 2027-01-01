import { describe, expect, it, vi } from 'vitest';
import { EVERYONE, frame, MAX_TEXT_BYTES, nodeId, readFromRadio, textMessage, Unframer, whyNot } from '../meshtastic';
import { Message, readFields, writeBytes, writeFixed32, writeVarint } from '../wire';
import { MeshSession, type RadioPort } from '../session.svelte';

const u8 = (parts: number[]) => new Uint8Array(parts);
const utf = (s: string) => new TextEncoder().encode(s);
const packet = (from: number, id: number, data: number[]) => u8(writeBytes(2, [...writeFixed32(1, from), ...writeFixed32(2, EVERYONE), ...writeBytes(4, data), ...writeFixed32(6, id)]));
const text = (from: number, id: number, s: string) => packet(from, id, [...writeVarint(1, 1), ...writeBytes(2, utf(s))]);
const routing = (from: number, request: number, error: number) => packet(from, request + 1, [...writeVarint(1, 5), ...writeBytes(2, writeVarint(3, error)), ...writeFixed32(6, request)]);
const node = (num: number, name: string) => u8(writeBytes(4, [...writeVarint(1, num), ...writeBytes(2, writeBytes(2, utf(name)))]));

describe('the wire format', () => {
  it('reads the format’s own published example', () => {
    // 08 96 01 is field 1 = 150, from the public encoding guide.
    expect(readFields(u8([0x08, 0x96, 0x01]))).toEqual([{ no: 1, value: 150 }]);
  });
  it('keeps node numbers above 31 bits whole', () => {
    expect(new Message(u8(writeVarint(1, 0xfffffffe))).num(1)).toBe(0xfffffffe);
    expect(new Message(u8(writeFixed32(1, 0xfffffffe))).num(1)).toBe(0xfffffffe);
  });
  it('refuses a message that is cut short instead of guessing', () => {
    expect(() => readFields(u8([0x0a, 0x05, 0x01]))).toThrow(/cut short/);
    expect(() => readFields(u8([0x08, 0x96]))).toThrow(/ends inside/);
  });
});

describe('the cable', () => {
  it('finds messages among log text, split anywhere', () => {
    const stream = u8([...utf('INFO | boot\n'), ...frame(u8([1, 2, 3])), 0x94, ...utf('noise'), ...frame(u8([4])), ...frame(u8([5, 6]))]);
    for (const size of [1, 3, 7, stream.length]) {
      const un = new Unframer();
      const got: number[][] = [];
      for (let i = 0; i < stream.length; i += size) got.push(...un.push(stream.slice(i, i + size)).map((m) => [...m]));
      expect(got, `pieces of ${size}`).toEqual([[1, 2, 3], [4], [5, 6]]);
    }
  });
  it('does not wait for a length no message can have', () => {
    expect(new Unframer().push(u8([0x94, 0xc3, 0xff, 0xff, ...frame(u8([9]))])).map((m) => [...m])).toEqual([[9]]);
  });
});

describe('messages', () => {
  it('limits text by bytes, not letters', () => {
    expect(() => textMessage({ id: 1, to: EVERYONE, channel: 0, text: 'é'.repeat(101) })).toThrow(/202 of 200/);
    expect(textMessage({ id: 1, to: EVERYONE, channel: 0, text: 'a'.repeat(MAX_TEXT_BYTES) }).length).toBeLessThan(233 + 30);
  });
  it('shows an encrypted packet it has no key for as nothing', () => {
    expect(readFromRadio(u8(writeBytes(2, [...writeFixed32(1, 5), ...writeBytes(5, [1, 2, 3])])))).toBeNull();
  });
  it('names a radio that has not said who it is by its number', () => {
    expect(nodeId(0xab)).toBe('!000000ab');
    expect(whyNot(77)).toBe('the radio gave reason 77');
  });
});

/** A radio that answers the first question, then says whatever the test tells it to. */
function fakeRadio(answer = true) {
  let push!: (bytes: Uint8Array) => void;
  let end!: () => void;
  const heard: Message[] = [];
  const un = new Unframer();
  const port: RadioPort = {
    open: vi.fn(async () => {}), close: vi.fn(async () => {}),
    readable: new ReadableStream<Uint8Array>({ start(c) { push = (b) => c.enqueue(b); end = () => c.error(new Error('gone')); } }),
    writable: new WritableStream<Uint8Array>({ write(chunk) {
      for (const raw of un.push(chunk)) {
        const m = new Message(raw);
        heard.push(m);
        if (answer && m.has(3)) for (const out of [u8(writeBytes(3, writeVarint(1, 1))), node(1, 'Mine'), node(2, 'Barn'), u8(writeBytes(10, writeVarint(3, 1))), u8(writeVarint(7, m.num(3)))]) push(frame(out));
      }
    } }),
  };
  return { port, heard, say: (m: Uint8Array) => push(frame(m)), raw: (b: Uint8Array) => push(b), unplug: () => end() };
}

describe('a connected radio', () => {
  const connected = async () => { const radio = fakeRadio(); const s = new MeshSession(); await s.connect(radio.port); expect(s.status).toBe('on'); return { radio, s }; };

  it('learns who is there, and shows each message once', async () => {
    const { radio, s } = await connected();
    expect([s.me, s.nameOf(2), s.channels[0].name]).toEqual([1, 'Barn', 'Main channel']);
    radio.say(text(2, 40, 'gate is open')); radio.say(text(2, 40, 'gate is open')); radio.say(text(9, 41, 'hi'));
    await vi.waitFor(() => expect(s.texts.map((t) => t.text)).toEqual(['gate is open', 'hi']));
    expect(s.nameOf(9)).toBe('!00000009');
    expect(s.transcript(s.texts as never)).toMatch(/Barn \(Main channel\): gate is open/);
  });
  it('dates a message by when the radio got it, not by when it was read out', async () => {
    const { radio, s } = await connected(); const got = Math.floor(Date.now() / 1000) - 7200;
    const stored = (id: number, when: number) => u8(writeBytes(2, [...writeFixed32(1, 2), ...writeFixed32(2, EVERYONE), ...writeBytes(4, [...writeVarint(1, 1), ...writeBytes(2, utf('waited'))]), ...writeFixed32(6, id), ...writeFixed32(7, when)]));
    radio.say(stored(80, got)); radio.say(stored(81, 500)); // this clock only counts seconds since it was switched on
    await vi.waitFor(() => expect(s.texts).toHaveLength(2));
    expect(s.texts[0].at).toBe(got * 1000); expect(Date.now() - s.texts[1].at).toBeLessThan(5_000);
  });
  it('knows a public channel from a private one, and keeps no key', async () => {
    const channel = (index: number, name: string, key: number[]) => readFromRadio(u8(writeBytes(10, [...writeVarint(1, index), ...writeBytes(2, [...writeBytes(2, key), ...writeBytes(3, utf(name))]), ...writeVarint(3, 2)])));
    expect(channel(0, '', [1])).toMatchObject({ channel: { open: true } }); expect(channel(2, 'None', [])).toMatchObject({ channel: { open: true } });
    expect(channel(1, 'Barnyard', Array(32).fill(7))).toEqual({ type: 'channel', index: 1, channel: { index: 1, name: 'Barnyard', open: false } });
  });
  it('says only what the radio said about delivery, and never takes "delivered" back', async () => {
    const { radio, s } = await connected();
    await s.send('come in', 2);
    const { id } = s.texts[0];
    expect(s.texts[0].state).toBe('sending');
    radio.say(routing(1, id, 0)); await vi.waitFor(() => expect(s.texts[0].state).toBe('relayed'));
    radio.say(routing(2, id, 0)); await vi.waitFor(() => expect(s.texts[0].state).toBe('delivered'));
    radio.say(routing(1, id, 5)); radio.say(text(2, 50, 'ok')); await vi.waitFor(() => expect(s.texts).toHaveLength(2));
    expect(s.texts[0].state).toBe('delivered');
  });
  it('tells "refused" from "nobody confirmed it", and does not call a text to everyone undelivered', async () => {
    const { radio, s } = await connected();
    await s.send('anyone?'); radio.say(routing(1, s.texts[0].id, 5));
    await vi.waitFor(() => expect(s.texts[0]).toMatchObject({ state: 'sent', why: 'no other radio was heard passing it on' }));
    await s.send('Barn?', 2); radio.say(routing(1, s.texts[1].id, 5));
    await vi.waitFor(() => expect(s.texts[1].state).toBe('unconfirmed'));
    await s.send('again', 2); radio.say(routing(1, s.texts[2].id, 38));
    await vi.waitFor(() => expect(s.texts[2]).toMatchObject({ state: 'failed', why: 'too many messages too fast' }));
  }, 10_000);
  it('spaces quick texts the way the radio demands', async () => {
    const { radio, s } = await connected();
    const at: number[] = [];
    const t0 = performance.now();
    await Promise.all(['one', 'two'].map((t) => s.send(t).then(() => at.push(performance.now() - t0))));
    expect(at[1] - at[0]).toBeGreaterThan(2_000);
    expect(radio.heard.filter((m) => m.has(1))).toHaveLength(2);
  });
  it('survives a damaged message', async () => {
    const { radio, s } = await connected();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    radio.say(u8([0x12, 0x50, 1])); radio.say(text(2, 60, 'still here'));
    await vi.waitFor(() => expect(s.texts[0]?.text).toBe('still here'));
    warn.mockRestore();
  });
  it('keeps what arrived when the cable is pulled, and says so', async () => {
    const { radio, s } = await connected();
    radio.say(text(2, 70, 'last words')); await vi.waitFor(() => expect(s.texts).toHaveLength(1));
    radio.unplug();
    await vi.waitFor(() => expect(s.status).toBe('lost'));
    expect(s.texts).toHaveLength(1);
    await expect(s.send('hello')).rejects.toThrow('No radio is connected');
  });
  it('gives up on a port that is not a radio, and lets go of it', async () => {
    vi.useFakeTimers();
    const radio = fakeRadio(false); const s = new MeshSession();
    const done = s.connect(radio.port);
    await vi.advanceTimersByTimeAsync(16_000); await done;
    vi.useRealTimers();
    expect(s.status).toBe('off'); expect(s.error).toMatch(/Nothing on this port answers/); expect(radio.port.close).toHaveBeenCalled();
  });
});

/**
 * The part of Meshtastic's client protocol this app uses (F335): who is on the mesh, text in, text
 * out, and whether it arrived. Pure bytes in, plain objects out, so it is tested without a radio.
 * The radio does the encryption; what comes over the cable is already readable.
 */
import { Message, writeBytes, writeFixed32, writeVarint } from './wire';

export const EVERYONE = 0xffffffff;
/** Longest text, in bytes. The radio's own limit for one packet is 233, and its headers need part of it. */
export const MAX_TEXT_BYTES = 200;
const TEXT_APP = 1;
const POSITION_APP = 3;
const NODEINFO_APP = 4;
const ROUTING_APP = 5;

/** How a radio knows where it is, in the format's own numbers: 1 typed in by hand, 2 its own satellite receiver, 3 told by another device such as a phone. */
export type PlaceFrom = 'hand' | 'satellites' | 'phone' | 'unknown';
export type MeshPlace = { lat: number; lon: number; altitude: number | null; at: number; from: PlaceFrom; satellites: number | null; /** How far off it may be, in meters. */ within: number | null };
export type MeshNode = {
  num: number; id: string; name: string; short: string; lastHeard: number; hops: number | null;
  place?: MeshPlace; /** Of the last message heard without a repeater: signal over noise (dB) and strength (dBm). */ snr?: number | null; rssi?: number | null;
};
export type MeshChannel = { index: number; name: string; /** No key, or the one every radio is sold with: anybody in range can read it. */ open: boolean };

export type RadioEvent =
  | { type: 'me'; num: number }
  | { type: 'node'; node: MeshNode }
  | { type: 'channel'; channel: MeshChannel | null; index: number }
  | { type: 'region'; region: number }
  | { type: 'ready'; nonce: number }
  | { type: 'rebooted' }
  | { type: 'text'; id: number; from: number; to: number; channel: number; text: string; /** Encrypted for one radio's own key, not with a channel's. */ sealed: boolean; signal: Signal }
  | { type: 'named'; num: number; name: string; short: string; signal: Signal }
  | { type: 'place'; num: number; channel: number; place: MeshPlace; signal: Signal }
  | { type: 'routing'; request: number; from: number; error: number };

export type Signal = { snr: number | null; rssi: number | null; hops: number | null; /** When the radio received it, or null if its clock is wrong. It keeps messages while nothing is connected. */ at: number | null };
const signalOf = (p: Message): Signal => ({ at: p.num(7) > 1.6e9 && p.num(7) * 1000 < Date.now() + 120_000 ? Math.min(p.num(7) * 1000, Date.now()) : null, snr: p.has(8) ? p.float(8) : null, rssi: p.has(12) ? p.num(12) : null, hops: p.has(15) ? p.num(15) - p.num(9) : null });

/**
 * How many bits a rounded position kept, read from the numbers themselves, or 0 if it was not rounded.
 * The radio's own list of nodes leaves precision_bits out (seen on real firmware 2.7.26), so without
 * this a point rounded to a 5.8 km square would be drawn as exact. Rounding clears the low bits and
 * then turns the middle one on, so both numbers end in the same long run of zeros; two exact numbers
 * both ending in the same eight or more is less than a 1 in 100,000 chance.
 */
function bitsKept(lat: number, lon: number): number {
  const zeros = (v: number) => (v === 0 ? 32 : 31 - Math.clz32(v & -v));
  const z = zeros(lat);
  return z >= 8 && z < 31 && z === zeros(lon) ? 31 - z : 0;
}

/**
 * A position, or null when the radio has none: it sends zeros for "no fix yet", which is a real
 * point in the Gulf of Guinea and must not be drawn as one.
 *
 * `within` matters as much as the point. A channel can round positions off for privacy
 * (precision_bits), and the firmware's own default does: 13 bits leaves a square 5.8 km across.
 */
export function readPlace(m: Message | null): MeshPlace | null {
  const lat = m?.signed(1) ?? null, lon = m?.signed(2) ?? null;
  if (!m || lat === null || lon === null || (lat === 0 && lon === 0) || Math.abs(lat) > 9e8 || Math.abs(lon) > 18e8) return null;
  const bits = m.num(23) || bitsKept(lat, lon), rounded = bits > 0 && bits < 32 ? 2 ** (31 - bits) * 1e-7 * 111_320 : 0;
  // gps_accuracy is in millimeters for a perfect sky; the dilution of precision (hundredths) scales it to the real one.
  const receiver = m.num(14) ? (m.num(14) / 1000) * Math.max(1, m.num(11) / 100) : 0;
  return {
    lat: lat * 1e-7, lon: lon * 1e-7, altitude: m.has(3) ? m.num(3) : null, at: (m.num(7) || m.num(4)) * 1000,
    from: (['unknown', 'hand', 'satellites', 'phone'] as const)[m.num(5)] ?? 'unknown', satellites: m.has(19) ? m.num(19) : null,
    within: rounded || receiver ? Math.max(rounded, receiver) : null,
  };
}

export const nodeId = (num: number) => `!${num.toString(16).padStart(8, '0')}`;

/** One message from the radio, or null for the many kinds this app has no use for. */
export function readFromRadio(bytes: Uint8Array): RadioEvent | null {
  const m = new Message(bytes);
  if (m.has(2)) return readPacket(m.message(2)!);
  if (m.has(3)) return { type: 'me', num: m.message(3)!.num(1) };
  if (m.has(4)) {
    const n = m.message(4)!;
    const user = n.message(2);
    const num = n.num(1), place = readPlace(n.message(3));
    return { type: 'node', node: {
      num, id: nodeId(num), name: user?.text(2) || nodeId(num), short: user?.text(3) || '',
      lastHeard: n.num(5) * 1000, hops: n.has(9) ? n.num(9) : null,
      snr: n.has(4) ? n.float(4) : null, ...(place ? { place } : {}),
    } };
  }
  if (m.has(5)) {
    const lora = m.message(5)!.message(6);
    return lora ? { type: 'region', region: lora.num(7) } : null;
  }
  if (m.has(7)) return { type: 'ready', nonce: m.num(7) };
  if (m.has(8)) return { type: 'rebooted' };
  if (m.has(10)) {
    const c = m.message(10)!;
    const index = c.num(1);
    // Role 0 is a slot nobody uses. The first channel has no name of its own until someone gives it one.
    return { type: 'channel', index, channel: c.num(3) === 0 ? null : { index, name: c.message(2)?.text(3) || (index === 0 ? 'Main channel' : `Channel ${index}`), open: (c.message(2)?.bytes(2)?.length ?? 0) <= 1 } };
  }
  return null;
}

/** Who a message came from, whatever it says, even one this radio cannot decrypt: proof that device is alive. */
export function heardFrom(bytes: Uint8Array): { num: number; signal: Signal } | null {
  const p = new Message(bytes).message(2);
  return p?.num(1) ? { num: p.num(1), signal: signalOf(p) } : null;
}

function readPacket(p: Message): RadioEvent | null {
  const data = p.message(4);
  if (!data) return null; // still encrypted: this radio has no key for it
  const from = p.num(1);
  switch (data.num(1)) {
    case TEXT_APP: return {
      type: 'text', id: p.num(6), from, to: p.num(2), channel: p.num(3), text: data.text(2), sealed: p.num(17) === 1, signal: signalOf(p),
    };
    case NODEINFO_APP: {
      const user = data.message(2);
      return user ? { type: 'named', num: from, name: user.text(2), short: user.text(3), signal: signalOf(p) } : null;
    }
    case POSITION_APP: { const place = readPlace(data.message(2)); return place ? { type: 'place', num: from, channel: p.num(3), place, signal: signalOf(p) } : null; }
    case ROUTING_APP: {
      const routing = data.message(2);
      // An acknowledgment is a routing message with no error, and the format leaves zeros out.
      return data.num(6) ? { type: 'routing', request: data.num(6), from, error: routing?.num(3) ?? 0 } : null;
    }
    default: return null;
  }
}

const bytes = (parts: number[]) => new Uint8Array(parts);
/** Ask the radio for everything it knows; it answers with nodes, channels and settings, then the same number. */
export const askForConfig = (nonce: number) => bytes(writeVarint(3, nonce));
export const goodbye = () => bytes(writeVarint(4, 1));
export const heartbeat = () => bytes(writeBytes(7, []));

export const textBytes = (text: string) => new TextEncoder().encode(text).length;

export function textMessage(m: { id: number; to: number; channel: number; text: string }): Uint8Array {
  const payload = new TextEncoder().encode(m.text);
  if (!payload.length) throw new Error('There is nothing to send.');
  if (payload.length > MAX_TEXT_BYTES) throw new Error(`That is too long for one radio message: ${payload.length} of ${MAX_TEXT_BYTES} bytes.`);
  const data = [...writeVarint(1, TEXT_APP), ...writeBytes(2, payload)];
  return bytes(writeBytes(1, [
    ...writeFixed32(2, m.to), ...(m.channel ? writeVarint(3, m.channel) : []), ...writeBytes(4, data),
    ...writeFixed32(6, m.id), ...writeVarint(10, 1),
  ]));
}

/** The firmware refuses a text sent within two seconds of the last one. Seen on real firmware, 2026-12-29. */
export const TEXT_GAP_MS = 2_200;
/** No confirmation is not the same as no delivery: the text may have arrived and the answer been lost. */
export const isUnconfirmed = (error: number) => error === 3 || error === 5;

/** Why the radio could not deliver, in words. Numbers it may add later are shown as numbers. */
export function whyNot(error: number): string {
  const known: Record<number, string> = {
    1: 'no route to that radio', 3: 'no answer in time', 4: 'the radio has no way to send', 5: 'no other radio was heard passing it on',
    6: 'that radio does not have this channel', 7: 'too long', 9: 'the legal limit on air time is used up for now',
    32: 'the radio did not understand it', 34: 'the message could not be encrypted', 35: 'the keys do not match', 38: 'too many messages too fast',
    39: 'the other radio’s key is not known yet',
  };
  return known[error] ?? `the radio gave reason ${error}`;
}

// ── The cable: each message is 0x94 0xC3, a two-byte length, then the message ──
const START1 = 0x94;
const START2 = 0xc3;
const MAX_FRAME = 512;

export function frame(message: Uint8Array): Uint8Array {
  return bytes([START1, START2, message.length >> 8, message.length & 0xff, ...message]);
}
/** Wakes a sleeping radio and ends any half message it was reading. */
export const wake = () => new Uint8Array(32).fill(START2);

/** Cuts messages out of the stream. The radio also prints its log on the same cable; that is skipped. */
export class Unframer {
  private rest = new Uint8Array(0);
  push(chunk: Uint8Array): Uint8Array[] {
    const all = new Uint8Array(this.rest.length + chunk.length);
    all.set(this.rest); all.set(chunk, this.rest.length);
    const out: Uint8Array[] = [];
    let at = 0;
    while (at < all.length) {
      if (all[at] !== START1) { at++; continue; }
      if (at + 1 < all.length && all[at + 1] !== START2) { at++; continue; }
      if (at + 4 > all.length) break;
      const length = (all[at + 2] << 8) | all[at + 3];
      if (length === 0 || length > MAX_FRAME) { at += 2; continue; }
      if (at + 4 + length > all.length) break;
      out.push(all.slice(at + 4, at + 4 + length));
      at += 4 + length;
    }
    this.rest = all.slice(at);
    return out;
  }
}

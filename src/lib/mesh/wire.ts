/**
 * Just enough of the protobuf wire format to talk to a radio (F335). Written from the public
 * description of the format: the official Meshtastic library is GPL-3.0 and this app is MIT, so it
 * cannot be used here, and the handful of fields this needs does not justify a package.
 */
export type Field = { no: number; value: number | bigint | Uint8Array };

/** Read a message into its fields, in order. Throws on bytes that are not a message. */
export function readFields(bytes: Uint8Array): Field[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Field[] = [];
  let at = 0;
  const varint = (): number => {
    let value = 0, low = 0;
    for (let shift = 0; shift < 70; shift += 7) {
      if (at >= bytes.length) throw new Error('message ends inside a number');
      const byte = bytes[at++];
      // Multiplication, not <<, so values above 31 bits stay right. Beyond 53 bits precision goes; no field read here is that large.
      value += (byte & 0x7f) * 2 ** shift;
      if (shift < 32) low |= (byte & 0x7f) << shift;
      // A negative number is always written in ten bytes. Its low 32 bits are all of it here: signal strength and altitude.
      if (byte < 0x80) return shift === 63 ? low | 0 : value;
    }
    throw new Error('number too long');
  };
  while (at < bytes.length) {
    const key = varint();
    const no = Math.floor(key / 8);
    const need = (n: number) => { if (at + n > bytes.length) throw new Error(`field ${no} is cut short`); };
    switch (key % 8) {
      case 0: out.push({ no, value: varint() }); break;
      case 1: need(8); out.push({ no, value: view.getBigUint64(at, true) }); at += 8; break;
      case 2: { const n = varint(); need(n); out.push({ no, value: bytes.slice(at, at + n) }); at += n; break; }
      case 5: need(4); out.push({ no, value: view.getUint32(at, true) }); at += 4; break;
      default: throw new Error(`field ${no} has an unknown type`);
    }
  }
  return out;
}

/** Fields by number. For a repeated field the last one wins, which is the format's own rule for single values. */
export class Message {
  private fields: Map<number, Field['value']>;
  constructor(bytes: Uint8Array) { this.fields = new Map(readFields(bytes).map((f) => [f.no, f.value])); }
  has(no: number) { return this.fields.has(no); }
  /** A number, or 0 when absent: the format leaves out zeros. */
  num(no: number): number { const v = this.fields.get(no); return typeof v === 'number' ? v : 0; }
  /** A fixed 32-bit field that may be negative, or null when absent. */
  signed(no: number): number | null { const v = this.fields.get(no); return typeof v === 'number' ? v | 0 : null; }
  /** A fixed 32-bit field read as a float. */
  float(no: number): number {
    const v = this.fields.get(no);
    if (typeof v !== 'number') return 0;
    const view = new DataView(new ArrayBuffer(4)); view.setUint32(0, v); return view.getFloat32(0);
  }
  bytes(no: number): Uint8Array | null { const v = this.fields.get(no); return v instanceof Uint8Array ? v : null; }
  text(no: number): string { const v = this.bytes(no); return v ? new TextDecoder().decode(v) : ''; }
  message(no: number): Message | null { const v = this.bytes(no); return v ? new Message(v) : null; }
}

/** Seven bits at a time, lowest first. Everything this protocol writes fits in 32 bits. */
function varintBytes(value: number): number[] {
  const out: number[] = [];
  let rest = value >>> 0;
  while (rest > 0x7f) { out.push((rest & 0x7f) | 0x80); rest >>>= 7; }
  return [...out, rest];
}
export const writeVarint = (no: number, value: number): number[] => [...varintBytes(no * 8), ...varintBytes(value)];
export const writeBytes = (no: number, value: ArrayLike<number>): number[] => [...varintBytes(no * 8 + 2), ...varintBytes(value.length), ...Array.from(value)];
export const writeFixed32 = (no: number, value: number): number[] => {
  const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, value, true);
  return [...varintBytes(no * 8 + 5), ...b];
};

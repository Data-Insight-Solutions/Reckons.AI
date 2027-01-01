import { describe, expect, it } from 'vitest';
import { readFromRadio, readPlace } from '../meshtastic';
import { Message, writeBytes, writeFixed32, writeVarint } from '../wire';
import { placeStatements } from '../places';

const u8 = (p: number[]) => new Uint8Array(p);
const LAT = 386247000, LON = -901848000; // the Gateway Arch
const negative = (no: number, v: number) => { let n = BigInt.asUintN(64, BigInt(v)); const out = [no * 8]; while (n > 0x7fn) { out.push(Number(n & 0x7fn) | 0x80); n >>= 7n; } return [...out, Number(n)]; };
const position = (...more: number[]) => [...writeFixed32(1, LAT >>> 0), ...writeFixed32(2, LON >>> 0), ...writeVarint(3, 142), ...writeFixed32(4, 1_798_000_000), ...writeVarint(5, 2), ...more];
const read = (p: number[]) => readPlace(new Message(u8(p)));

describe('where a radio says it is', () => {
  it('reads a position west of Greenwich, and who measured it', () => {
    expect(read([...position(), ...writeVarint(11, 150), ...writeVarint(14, 3000), ...writeVarint(19, 0) ])).toMatchObject({ altitude: 142, from: 'satellites', within: 4.5 });
    const p = read(position())!;
    expect(p.lat).toBeCloseTo(38.6247, 6); expect(p.lon).toBeCloseTo(-90.1848, 6);
  });
  it('does not take "no fix yet" for a place in the ocean', () => {
    expect(read([...writeFixed32(1, 0), ...writeFixed32(2, 0)])).toBeNull();
    expect(read(writeFixed32(4, 5))).toBeNull();
  });
  it('says how rough a rounded-off position is', () => {
    expect(read([...position(), ...writeVarint(23, 13)])!.within).toBeCloseTo(2918, -1);
    expect(read([...position(), ...writeVarint(23, 32)])!.within).toBeNull();
  });
  it('sees that a position was rounded when the message does not say so', () => {
    // What the firmware does for 13 bits: clear the rest, then turn the middle one on.
    const round = (v: number) => (v & ~(2 ** 19 - 1)) | 2 ** 18;
    const at = (lat: number, lon: number) => read([...writeFixed32(1, lat), ...writeFixed32(2, lon)])!.within;
    expect(at(round(386247000), round(-901848000))).toBeCloseTo(2918, -1);
    expect(at(386247000, -901848000)).toBeNull();
    expect(at(round(386247000), -901848001)).toBeNull();
  });
  it('reads signal strength, which is negative', () => {
    const e = readFromRadio(u8(writeBytes(2, [...writeFixed32(1, 7), ...writeBytes(4, [...writeVarint(1, 3), ...writeBytes(2, position())]), ...writeVarint(9, 3), ...negative(12, -97), ...writeVarint(15, 3)])));
    expect(e).toMatchObject({ type: 'place', num: 7, signal: { rssi: -97, hops: 0 } });
  });
});

describe('radios on the map', () => {
  const node = (lat: number) => ({ num: 7, id: '!00000007', name: 'Ridge', short: 'R', lastHeard: 0, hops: 0, place: { lat, lon: -90, altitude: null, at: 0, from: 'satellites' as const, satellites: 6, within: 8 } });
  it('moves a radio instead of leaving it in two places, and keeps the name a person gave it', () => {
    const first = placeStatements([node(38)], []);
    expect(first.replace).toEqual([]);
    const held = first.add.map((s) => (s.p.value.endsWith('#label') ? { ...s, o: { ...s.o, value: 'Barn' } } : s)) as typeof first.add;
    const again = placeStatements([node(38.5)], held);
    expect(again.add.map((s) => s.p.value)).toEqual(['urn:kbase:predicate/latitude']);
    expect(again.replace).toEqual([held.find((s) => s.p.value.endsWith('/latitude'))!.id]);
    expect(placeStatements([node(38)], held)).toEqual({ add: [], replace: [] });
  });
  it('writes nothing for a radio that has not said where it is', () => {
    expect(placeStatements([{ ...node(38), place: undefined }], [])).toEqual({ add: [], replace: [] });
  });
});

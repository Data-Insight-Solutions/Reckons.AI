import { describe, expect, it, vi } from 'vitest';
import { bluetoothPort, chooseBluetoothRadio, SERVICE, type BluetoothRadio } from '../bluetooth';
import { MeshSession } from '../session.svelte';
import { Message, writeBytes, writeFixed32, writeVarint } from '../wire';

const u8 = (p: number[]) => new Uint8Array(p), utf = (s: string) => new TextEncoder().encode(s);
const place = [...writeFixed32(1, 386247000), ...writeFixed32(2, -901848000 >>> 0), ...writeVarint(5, 3)];
const node = (num: number, name: string, at: number[] = []) => u8(writeBytes(4, [...writeVarint(1, num), ...writeBytes(2, writeBytes(2, utf(name))), ...(at.length ? writeBytes(3, at) : [])]));

/** A radio as the browser shows it: one message per read, nothing readable while a write is going on. */
function radio(refuse = false) {
  const waiting: Uint8Array[] = []; let writing = false;
  const news = Object.assign(new EventTarget(), { startNotifications: async () => {} });
  const say = (m: Uint8Array) => { waiting.push(m); news.dispatchEvent(new Event('characteristicvaluechanged')); };
  const parts: Record<string, unknown> = {
    f75c76d2: { async writeValueWithResponse(v: Uint8Array) {
      if (refuse) throw new Error('GATT operation not authorized.');
      writing = true; await new Promise((ok) => setTimeout(ok, 1)); writing = false;
      const nonce = new Message(v).num(3);
      if (nonce) for (const m of [u8(writeBytes(3, writeVarint(1, 1))), node(1, 'Mine'), node(2, 'Ridge', place), u8(writeVarint(7, nonce))]) say(m);
    } },
    '2c55e69e': { async readValue() { if (writing) throw new Error('GATT operation already in progress.'); const m = waiting.shift() ?? new Uint8Array(); return new DataView(m.buffer, m.byteOffset, m.byteLength); } },
    ed9da18c: news,
  };
  const device = Object.assign(new EventTarget(), {}) as BluetoothRadio;
  device.gatt = { connected: true, connect: async () => device.gatt!, disconnect: vi.fn(), getPrimaryService: async () => ({ getCharacteristic: async (id: string) => parts[id.slice(0, 8)] as never }) };
  return { device, say };
}

describe('a radio over Bluetooth', () => {
  it('connects like one on a cable, and hears what comes later', async () => {
    const { device, say } = radio(), s = new MeshSession();
    await s.connect(bluetoothPort(device));
    expect(s.error).toBe(''); expect(s.status).toBe('on');
    expect(s.nodes.get(2)).toMatchObject({ name: 'Ridge', place: { from: 'phone' } });
    say(node(3, 'Creek'));
    await vi.waitFor(() => expect(s.nodes.get(3)?.name).toBe('Creek'));
    device.dispatchEvent(new Event('gattserverdisconnected'));
    await vi.waitFor(() => expect(s.status).toBe('lost'));
  });
  it('says what to do when the radio wants its PIN', async () => {
    const s = new MeshSession();
    await s.connect(bluetoothPort(radio(true).device));
    expect(s.status).toBe('off'); expect(s.error).toMatch(/PIN/);
    expect(s.error).not.toMatch(/GATT/);
  });
  it('does not read before it has asked, and can be canceled', async () => {
    const { device } = radio(), s = new MeshSession(), read = vi.fn(() => new Promise<never>(() => {}));
    const service = await device.gatt!.getPrimaryService(''), was = service.getCharacteristic;
    device.gatt!.getPrimaryService = async () => ({ getCharacteristic: async (id) => (id.startsWith('2c55') ? ({ readValue: read } as never) : id.startsWith('f75c') ? ({ writeValueWithResponse: () => new Promise(() => {}) } as never) : was(id)) });
    const going = s.connect(bluetoothPort(device));
    await new Promise((ok) => setTimeout(ok, 20));
    expect(s.status).toBe('connecting'); expect(read).not.toHaveBeenCalled();
    s.cancel(); await going;
    expect(s.status).toBe('off'); expect(s.error).toBe('');
  });
  it('lists only Meshtastic radios', async () => {
    const requestDevice = vi.fn(async () => radio().device);
    await chooseBluetoothRadio({ requestDevice });
    expect(requestDevice).toHaveBeenCalledWith({ filters: [{ services: [SERVICE] }] });
  });
});

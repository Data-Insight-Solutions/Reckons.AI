/**
 * A Meshtastic radio over Bluetooth (F335.1), made to look like one on a cable, so everything else
 * stays the same. Over the air each message is its own packet; the cable's framing is added and
 * removed here. The radio asks for its PIN in the system's own window; this page never sees it.
 */
import { frame, Unframer } from './meshtastic';
import type { RadioPort } from './session.svelte';

// The names Meshtastic publishes for its Bluetooth service.
export const SERVICE = '6ba1b218-15a8-461f-9fa8-5dcae273eafd';
const TO_RADIO = 'f75c76d2-129e-4dad-a1dd-7866124401e7';
const FROM_RADIO = '2c55e69e-4993-11ed-b878-0242ac120002';
const NEWS = 'ed9da18c-a800-4f66-a670-aa7547e34453';

type Part = EventTarget & { readValue(): Promise<DataView>; writeValueWithResponse(v: Uint8Array): Promise<void>; startNotifications(): Promise<unknown> };
type Server = { connected: boolean; connect(): Promise<Server>; disconnect(): void; getPrimaryService(id: string): Promise<{ getCharacteristic(id: string): Promise<Part> }> };
export type BluetoothRadio = EventTarget & { gatt?: Server };
export type BluetoothChooser = { requestDevice(o: { filters: { services: string[] }[] }): Promise<BluetoothRadio> };

export const chooseBluetoothRadio = async (bt: BluetoothChooser): Promise<RadioPort> => bluetoothPort(await bt.requestDevice({ filters: [{ services: [SERVICE] }] }));

/** Refusals arrive as system error text. The one people meet is a PIN that was wrong or never asked for. */
const plain = (e: unknown) => new Error(/auth|encrypt|pair|GATT operation|not permitted/i.test(String(e))
  ? 'The radio did not accept this computer. Pair it first in the computer’s Bluetooth settings, with the PIN on the radio’s screen or in its app, then connect again.'
  : `Bluetooth stopped: ${e instanceof Error ? e.message : String(e)}`);

/** Bluetooth calls can wait forever on a radio that has gone quiet. None may: a page that says "Connecting" and nothing else is no help. */
const within = <T>(ms: number, what: string, job: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([job, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(what)), ms); })]).finally(() => clearTimeout(timer));
};
const QUIET = 'the radio stopped answering. Move closer, turn it off and on, and make sure no phone or other program is connected to it.';

export function bluetoothPort(device: BluetoothRadio): RadioPort {
  let server: Server | undefined, stop = () => {}, closed = false;
  const port: RadioPort = {
    readable: null, writable: null, answersIn: 45_000,
    async open() {
      try {
        closed = false;
        server = await within(20_000, QUIET, device.gatt!.connect());
        const service = await within(15_000, QUIET, server.getPrimaryService(SERVICE));
        const [to, from, news] = await within(15_000, QUIET, Promise.all([TO_RADIO, FROM_RADIO, NEWS].map((id) => service.getCharacteristic(id))));
        let out!: ReadableStreamDefaultController<Uint8Array>, busy: Promise<void> = Promise.resolve(), over = false, asked = false;
        const end = (e?: Error) => { if (over) return; over = true; try { if (e) out.error(e); else out.close(); } catch { /* already closed */ } };
        // One thing at a time: a radio refuses a read while a write is under way.
        const inTurn = (job: () => Promise<void>) => { const next = busy.then(job); busy = next.catch(() => {}); return next; };
        // It hands over one message per read, and an empty one when there is nothing left.
        // Not before we have asked for something: a read then can wait for an answer that is not coming, and hold up the question.
        const drain = () => void (asked && inTurn(async () => {
          while (!over) {
            const v = await within(12_000, QUIET, from.readValue());
            if (!v.byteLength) return;
            if (!over) out.enqueue(frame(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)));
          }
        }).catch((e) => end(plain(e))));
        port.readable = new ReadableStream<Uint8Array>({ start(c) { out = c; }, cancel() { over = true; } });
        const cut = new Unframer();
        port.writable = new WritableStream<Uint8Array>({ async write(bytes) {
          for (const m of cut.push(bytes)) {
            // Pairing happens during the first one, and a person needs time to find and type a PIN.
            try { await inTurn(() => within(asked ? 12_000 : 60_000, QUIET, to.writeValueWithResponse(m))); } catch (e) { throw plain(e); }
            asked = true;
          }
          drain();
        } });
        const gone = () => end(new Error('gone'));
        news.addEventListener('characteristicvaluechanged', drain);
        device.addEventListener('gattserverdisconnected', gone);
        stop = () => { over = true; news.removeEventListener('characteristicvaluechanged', drain); device.removeEventListener('gattserverdisconnected', gone); };
        await within(60_000, QUIET, news.startNotifications());
        if (closed) throw new Error('canceled');
      } catch (e) { stop(); server?.disconnect(); throw plain(e); }
    },
    async close() { closed = true; stop(); server?.disconnect(); },
  };
  return port;
}

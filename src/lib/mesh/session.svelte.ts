/**
 * One connected radio (F335). Runs only while the person has it connected; nothing is sent, saved
 * or shown to an AI by itself. A message from the mesh is text from whoever was in range: it is
 * shown as text and never acted on (kb:async-radio-channel).
 */
import { SvelteMap } from 'svelte/reactivity';
import {
  askForConfig, EVERYONE, frame, goodbye, heartbeat, isUnconfirmed, nodeId, readFromRadio, TEXT_GAP_MS, textMessage, Unframer, wake, whyNot,
  type MeshChannel, type MeshNode, type RadioEvent, type Signal,
} from './meshtastic';

/** What Web Serial gives, and all this needs of it. */
export type RadioPort = {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};
export type MeshText = {
  id: number; from: number; to: number; channel: number; text: string; at: number; mine: boolean;
  /** For our own: what the radio has told us about it so far. */
  state?: 'sending' | 'sent' | 'relayed' | 'delivered' | 'unconfirmed' | 'failed'; why?: string;
  hops?: number | null; snr?: number | null; kept?: boolean;
};

type Status = 'off' | 'connecting' | 'on' | 'lost';
const HEARTBEAT_MS = 5 * 60_000;
const ANSWER_MS = 15_000;

/** Strength says something about distance only when no other radio passed the message on. */
const direct = (s: Signal): Partial<MeshNode> => ({ ...(s.hops !== null ? { hops: s.hops } : {}), ...(s.hops === 0 && s.snr !== null ? { snr: s.snr, rssi: s.rssi } : {}) });

class MeshSession {
  status = $state<Status>('off');
  error = $state('');
  me = $state<number | null>(null);
  region = $state<number | null>(null);
  nodes = new SvelteMap<number, MeshNode>();
  channels = $state<MeshChannel[]>([]);
  texts = $state<MeshText[]>([]);

  #port: RadioPort | null = null;
  #writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  #reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  #nonce = 0;
  #ready: (() => void) | null = null;
  #closing = false;
  #nextText = 0;

  async connect(port: RadioPort) {
    if (this.status === 'connecting' || this.status === 'on') return;
    this.status = 'connecting'; this.error = ''; this.#closing = false;
    this.nodes.clear(); this.channels = []; this.me = null; this.region = null;
    try {
      await port.open({ baudRate: 115200 });
      this.#port = port;
      this.#writer = port.writable!.getWriter();
      const answered = new Promise<void>((ok, no) => {
        const timer = setTimeout(() => no(new Error('Nothing on this port answers like a Meshtastic radio. Check that it is the right one, and that no other app is using it.')), ANSWER_MS);
        this.#ready = () => { clearTimeout(timer); ok(); };
      });
      void this.#listen(port);
      await this.#writer.write(wake());
      await this.#ask();
      await answered;
      this.status = 'on';
      this.#timer = setInterval(() => void this.#write(heartbeat()).catch(() => {}), HEARTBEAT_MS);
    } catch (e) {
      await this.#shut();
      this.status = 'off';
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  async disconnect() {
    this.#closing = true;
    await this.#write(goodbye()).catch(() => {});
    await this.#shut();
    this.status = 'off';
  }

  async send(text: string, to = EVERYONE, channel = 0) {
    if (this.status !== 'on' || this.me === null) throw new Error('No radio is connected.');
    const id = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
    const message = textMessage({ id, to, channel, text });
    this.texts.push({ id, from: this.me, to, channel, text, at: Date.now(), mine: true, state: 'sending' });
    // Keep the radio's own spacing here, so two quick texts both go out instead of the second being refused.
    const wait = this.#nextText - Date.now();
    this.#nextText = Math.max(Date.now(), this.#nextText) + TEXT_GAP_MS;
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    try { await this.#write(message); } catch (e) { this.#mark(id, 'failed', 'the cable stopped answering'); throw e; }
  }

  nameOf(num: number) { return num === EVERYONE ? 'Everyone' : this.nodes.get(num)?.name ?? nodeId(num); }

  /** The conversation as a document a person could read: what is saved when they ask to keep it. */
  transcript(texts: MeshText[]): string {
    return texts.map((t) => {
      const where = t.to === EVERYONE ? this.channels.find((c) => c.index === t.channel)?.name ?? `Channel ${t.channel}` : `to ${this.nameOf(t.to)}`;
      return `${new Date(t.at).toLocaleString()} · ${this.nameOf(t.from)} (${where}): ${t.text}`;
    }).join('\n');
  }

  async #ask() {
    this.#nonce = 1 + crypto.getRandomValues(new Uint16Array(1))[0];
    await this.#write(askForConfig(this.#nonce));
  }
  async #write(message: Uint8Array) {
    if (!this.#writer) throw new Error('No radio is connected.');
    await this.#writer.write(frame(message));
  }

  async #listen(port: RadioPort) {
    const unframer = new Unframer();
    const reader = this.#reader = port.readable!.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const message of unframer.push(value)) {
          let event: RadioEvent | null = null;
          // One unreadable message (a log line that looked like one, or a newer kind) must not end the connection.
          try { event = readFromRadio(message); } catch (e) { console.warn('[mesh] skipped a message:', e); }
          if (event) this.#take(event);
        }
      }
    } catch { /* unplugged: said below */ }
    if (this.#closing || this.#port !== port) return;
    const wasOn = this.status === 'on';
    await this.#shut();
    if (wasOn) { this.status = 'lost'; this.error = 'The radio was unplugged or stopped answering. What you received is still here.'; }
  }

  #take(e: RadioEvent) {
    if (e.type === 'me') this.me = e.num;
    else if (e.type === 'node') this.nodes.set(e.node.num, e.node);
    else if (e.type === 'named') this.#heard(e.num, { name: e.name, short: e.short, ...direct(e.signal) });
    else if (e.type === 'place') this.#heard(e.num, { place: e.place, ...direct(e.signal) });
    else if (e.type === 'channel') this.channels = [...this.channels.filter((c) => c.index !== e.index), ...(e.channel ? [e.channel] : [])].sort((a, b) => a.index - b.index);
    else if (e.type === 'region') this.region = e.region;
    else if (e.type === 'ready') { if (e.nonce === this.#nonce) this.#ready?.(); }
    else if (e.type === 'rebooted') void this.#ask().catch(() => {});
    else if (e.type === 'text') {
      // The mesh repeats itself; the same message can arrive by two paths.
      if (this.texts.some((t) => t.id === e.id && t.from === e.from)) return;
      this.texts.push({ ...e, at: Date.now(), mine: false });
      this.#heard(e.from, {});
    } else if (e.type === 'routing') {
      // Nobody answers a text to everyone. Its radio only listens for another one repeating it, and
      // silence there says nothing about who read it.
      const toAll = this.texts.some((t) => t.mine && t.id === e.request && t.to === EVERYONE);
      if (e.error && isUnconfirmed(e.error)) this.#mark(e.request, toAll ? 'sent' : 'unconfirmed', whyNot(e.error));
      else if (e.error) this.#mark(e.request, 'failed', whyNot(e.error));
      else this.#mark(e.request, e.from === this.me ? 'relayed' : 'delivered');
    }
  }
  #heard(num: number, about: Partial<MeshNode>) {
    const known = this.nodes.get(num) ?? { num, id: nodeId(num), name: nodeId(num), short: '', lastHeard: 0, hops: null };
    this.nodes.set(num, { ...known, ...about, lastHeard: Date.now() });
  }
  #mark(id: number, state: MeshText['state'], why?: string) {
    const mine = this.texts.find((t) => t.mine && t.id === id);
    // "Delivered" is the last word: a late repeat must not take it back.
    if (mine && mine.state !== 'delivered') { mine.state = state; mine.why = why; }
  }
  async #shut() {
    clearInterval(this.#timer);
    const port = this.#port;
    this.#port = null; this.#ready = null;
    await this.#reader?.cancel().catch(() => {});
    try { this.#reader?.releaseLock(); } catch { /* already released */ }
    try { this.#writer?.releaseLock(); } catch { /* already released */ }
    this.#reader = null; this.#writer = null;
    await port?.close().catch(() => {});
  }
}

export const mesh = new MeshSession();
export { MeshSession };

/** Plays what heard.ts hears. A browser lets a page make sound only after a touch or a key, so `wake` is called on each. */
import type { Mood } from '$lib/sound/compose';
import type { Heard, TuneId } from './heard';
import type { Made } from './sound.worker';
import { RECORDED, fileOf } from './recorded';
import { RATE, type SoundId } from './voices';

const TUNES: Record<TuneId, { mood: Mood; seed: number; seconds: number; loud: number }> = {
  walk: { mood: 'calm', seed: 7, seconds: 48, loud: 0.13 }, island: { mood: 'playful', seed: 12, seconds: 48, loud: 0.1 }, cave: { mood: 'mystery', seed: 5, seconds: 48, loud: 0.13 },
  together: { mood: 'brave', seed: 21, seconds: 30, loud: 0.15 }, home: { mood: 'sleepy', seed: 3, seconds: 48, loud: 0.2 },
};
const KEEP = 'fox-sound';

export interface Speaker { wake(): void; hear(list: readonly Heard[]): void; around(a: { tune: TuneId | null; breath: number }): void; readonly on: boolean; toggle(): boolean; /** What was last played, for a test to read. */ readonly last: string; stop(): void }
export function buildSpeaker(): Speaker {
  const made = new Map<string, Float32Array>(), ready = new Map<string, AudioBuffer>();
  let ctx: AudioContext | null = null, out: GainNode | null = null, worker: Worker | null = null, last = '', on = true, breath: GainNode | null = null;
  let tune: { id: TuneId; gain: GainNode; from: AudioBufferSourceNode } | null = null;
  try { on = localStorage.getItem(KEEP) !== 'off'; } catch { /* a private window: sound on, not remembered */ }

  /** Real recordings, and which comes next. Until they are here, or if they never come, the ones made by rule are played. */
  const real = new Map<string, { all: AudioBuffer[]; next: number }>(); let asked = false;
  async function fetchReal(c: AudioContext) {
    await Promise.all(Object.entries(RECORDED).map(async ([id, names]) => {
      try { real.set(id, { next: 0, all: await Promise.all(names.map(async (n) => { const r = await fetch(fileOf(n)); if (!r.ok) throw new Error(String(r.status)); return c.decodeAudioData(await r.arrayBuffer()); })) }); } catch { /* the one made by rule stays */ }
    }));
    asked = true;
  }
  function buffer(id: string): AudioBuffer | null {
    const r = real.get(id as SoundId); if (r) return r.all[r.next++ % r.all.length];
    const have = ready.get(id); if (have) return have;
    const samples = made.get(id); if (!samples || !ctx) return null;
    const b = ctx.createBuffer(1, samples.length, RATE); b.getChannelData(0).set(samples); ready.set(id, b); made.delete(id);
    return b;
  }
  function start(id: string, loud: number, more: { pitch?: number; after?: number; round?: boolean } = {}) {
    const b = buffer(id); if (!b || !ctx || !out) return null;
    const from = ctx.createBufferSource(), gain = ctx.createGain();
    from.buffer = b; from.loop = !!more.round; from.playbackRate.value = more.pitch ?? 1; gain.gain.value = loud;
    from.connect(gain).connect(out); from.start(ctx.currentTime + (more.after ?? 0));
    from.onended = () => gain.disconnect();
    return { from, gain };
  }
  const glide = (g: GainNode, to: number, seconds: number) => { g.gain.cancelScheduledValues(ctx!.currentTime); g.gain.setTargetAtTime(to, ctx!.currentTime, seconds / 3); };
  const seen = () => { if (ctx) void (document.hidden || !on ? ctx.suspend() : ctx.resume()).catch(() => {}); };
  document.addEventListener('visibilitychange', seen);

  return {
    get on() { return on; }, get last() { return last; },
    wake() {
      if (!on || document.hidden) return;
      if (!ctx) {
        if (typeof AudioContext === 'undefined' || typeof Worker === 'undefined') return;
        ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = 0.85;
        // Many sounds at once stay under the top.
        const lid = ctx.createDynamicsCompressor(); out.connect(lid).connect(ctx.destination);
        void fetchReal(ctx);
        worker = new Worker(new URL('./sound.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<Made>) => made.set(e.data.id, e.data.samples);
        worker.postMessage({ tunes: Object.entries(TUNES).map(([id, t]) => ({ id: `tune-${id}`, mood: t.mood, seed: t.seed, seconds: t.seconds })) });
      }
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    },
    hear(list) {
      if (!on || ctx?.state !== 'running') return;
      for (const h of list) if (start(h.sound, h.loud ?? 1, h)) last = h.sound;
    },
    around({ tune: want, breath: near }) {
      if (!on || ctx?.state !== 'running') return;
      if (tune && tune.id !== want) { const old = tune; tune = null; glide(old.gain, 0, 0.9); old.from.stop(ctx.currentTime + 2.5); }
      if (want && !tune) { const t = start(`tune-${want}`, 0, { round: true }); if (t) { tune = { id: want, ...t }; glide(t.gain, TUNES[want].loud, 2); } }
      if (near > 0 && !breath && asked) breath = start('breath', 0, { round: true })?.gain ?? null;
      if (breath) breath.gain.setTargetAtTime(near, ctx.currentTime, 0.3);
    },
    toggle() {
      on = !on; try { localStorage.setItem(KEEP, on ? 'on' : 'off'); } catch { /* not remembered */ }
      if (on) this.wake(); seen(); return on;
    },
    stop() { document.removeEventListener('visibilitychange', seen); worker?.terminate(); void ctx?.close().catch(() => {}); ctx = null; },
  };
}

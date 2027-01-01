import { at } from './alone/files';

/** Plays recorded sounds of a game, and one that goes on all the time. A browser lets a page make sound only after a touch or a key, so `wake` is called on each. */
export interface Clips { wake(): void; play(name: string, loud?: number): void; readonly on: boolean; toggle(): boolean; /** What was last played, for a test to read. */ readonly last: string; stop(): void }

/** Files are /sound/<game>/<name>.mp3, made by scripts/game/cut-sounds.ts: `round` comes back to its beginning after so many seconds, and the file holds 0.4 more, so there is no gap. */
export function buildClips(game: string, names: readonly string[], round: { name: string; seconds: number }): Clips {
  const ready = new Map<string, AudioBuffer>(), keep = `${game}-sound`; let ctx: AudioContext | null = null, out: AudioNode | null = null, last = '', on = true;
  try { on = localStorage.getItem(keep) !== 'off'; } catch { /* a private window: sound on, not remembered */ }
  const seen = () => { if (ctx) void (document.hidden || !on ? ctx.suspend() : ctx.resume()).catch(() => {}); };
  document.addEventListener('visibilitychange', seen);
  function start(name: string, loud: number) {
    const b = ready.get(name); if (!b || !ctx || !out) return false;
    const from = ctx.createBufferSource(), gain = ctx.createGain(); from.buffer = b; gain.gain.value = loud; from.connect(gain).connect(out);
    if (name === round.name) { from.loop = true; from.loopStart = 0.2; from.loopEnd = 0.2 + round.seconds; gain.gain.value = 0; gain.gain.setTargetAtTime(loud, ctx.currentTime, 0.6); }
    from.onended = () => gain.disconnect(); from.start(); return true;
  }
  return {
    get on() { return on; }, get last() { return last; },
    wake() {
      if (!on || document.hidden || typeof AudioContext === 'undefined') return;
      if (!ctx) {
        const c = (ctx = new AudioContext()), lid = c.createDynamicsCompressor(); lid.connect(c.destination); out = lid;
        for (const name of [...names, round.name]) void fetch(at(`/sound/${game}/${name}.mp3`)).then(async (r) => { if (!r.ok) return; ready.set(name, await c.decodeAudioData(await r.arrayBuffer())); if (name === round.name) start(round.name, 1); }).catch(() => { /* silent without it */ });
      }
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    },
    play(name, loud = 1) { if (on && ctx?.state === 'running' && start(name, loud)) last = name; },
    toggle() { on = !on; try { localStorage.setItem(keep, on ? 'on' : 'off'); } catch { /* not remembered */ } if (on) this.wake(); seen(); return on; },
    stop() { document.removeEventListener('visibilitychange', seen); void ctx?.close().catch(() => {}); ctx = null; },
  };
}

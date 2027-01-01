/**
 * Reads a page aloud, one sentence at a time, and says which one. The voice of this device needs no download; Shelly's is
 * a small model kept in the browser. Neither sends the words away.
 */
import { DEFAULT_KOKORO_VOICE } from '$lib/integrations/llm/voice-catalog';
export type Voice = 'device' | 'shelly';
export const deviceVoice = () => (typeof speechSynthesis === 'undefined' ? undefined : speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('en')));
export async function readAloud(lines: readonly string[], who: Voice, now: (i: number) => void, stop: AbortSignal): Promise<void> {
  if (who === 'device') { for (let i = 0; i < lines.length && !stop.aborted; i++) { now(i); await say(lines[i], stop); } return; }
  const { speak } = await import('$lib/sound/speak'), ready = lines.map(() => null as null | ReturnType<typeof speak>), get = (i: number) => (ready[i] ??= speak(lines[i], DEFAULT_KOKORO_VOICE, undefined, () => stop.aborted));
  const out = new AudioContext(); try { for (let i = 0; i < lines.length && !stop.aborted; i++) { const s = await get(i); if (i + 1 < lines.length) get(i + 1).catch(() => {}); now(i); await play(out, s, stop); } } finally { void out.close(); }
}
function say(text: string, stop: AbortSignal): Promise<void> {
  const voice = deviceVoice(); if (!voice) return Promise.reject(new Error('This browser has no voice of its own. Pick Shelly’s voice instead.'));
  return new Promise((ok, no) => { const u = new SpeechSynthesisUtterance(text); u.voice = voice; u.rate = 0.9; u.onend = () => ok(); u.onerror = (e) => (stop.aborted || e.error === 'canceled' || e.error === 'interrupted' ? ok() : no(new Error('The voice of this device stopped.'))); stop.addEventListener('abort', () => { speechSynthesis.cancel(); ok(); }, { once: true }); speechSynthesis.speak(u); });
}
function play(out: AudioContext, s: { samples: Float32Array; rate: number }, stop: AbortSignal): Promise<void> {
  const b = out.createBuffer(1, s.samples.length, s.rate); b.copyToChannel(s.samples as Float32Array<ArrayBuffer>, 0); const n = out.createBufferSource(); n.buffer = b; n.connect(out.destination);
  return new Promise((ok) => { n.onended = () => ok(); stop.addEventListener('abort', () => { try { n.stop(); } catch { /* it had not begun */ } ok(); }, { once: true }); n.start(); });
}

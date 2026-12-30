/** Spoken text as one sound file, with the voice Shelly uses (Kokoro). It runs in this browser; the text goes nowhere. */
import { getReady } from '../integrations/llm/kokoro-tts';

export const MAX_SPOKEN = 1500;
const GAP = 0.18;

type Chunk = { audio: { audio: Float32Array; sampling_rate: number } };

export async function speak(text: string, voice: string, heard: (sentences: number) => void = () => {}, stop: () => boolean = () => false): Promise<{ samples: Float32Array; rate: number }> {
  const tts = await getReady(), parts: Float32Array[] = [];
  let rate = 24_000;
  for await (const { audio } of tts.stream(text.trim(), { voice, split_pattern: /(?<=[.!?;:])\s+/ }) as AsyncIterable<Chunk>) {
    if (stop()) throw new Error('Stopped.');
    rate = audio.sampling_rate;
    if (parts.length) parts.push(new Float32Array(Math.round(GAP * rate)));
    parts.push(audio.audio);
    heard(Math.ceil(parts.length / 2));
    await new Promise((r) => setTimeout(r, 0)); // let the page breathe between sentences
  }
  const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  if (!samples.length) throw new Error('The voice made no sound for this text.');
  let at = 0; for (const p of parts) { samples.set(p, at); at += p.length; }
  return { samples, rate };
}

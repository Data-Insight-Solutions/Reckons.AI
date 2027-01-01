/** Makes the sounds and tunes away from the picture, so that the game never waits for them. */
import { compose, render, type Mood } from '$lib/sound/compose';
import { SOUNDS, make } from './voices';

export type Made = { id: string; samples: Float32Array };
const send = (id: string, samples: Float32Array) => (self as unknown as { postMessage(m: Made, t: Transferable[]): void }).postMessage({ id, samples }, [samples.buffer]);
self.onmessage = (e: MessageEvent<{ tunes: { id: string; mood: Mood; seed: number; seconds: number }[] }>) => {
  for (const id of SOUNDS) send(id, make(id));
  for (const t of e.data.tunes) send(t.id, render(compose(t.mood, t.seed, t.seconds)));
};

#!/usr/bin/env npx tsx
/**
 * WHAT DO OUR SOUNDS SOUND LIKE? Two checks by models that hear, on this computer (MATT, 2026-12-30: "some basic speak
 * to text testing at minimum is possible").
 *
 *   npm run sound:check                        everything
 *   npm run sound:check -- --only=yip,splash   some effects of the fox game
 *   npm run sound:check -- --made              the effects made by rule, also where a recording has taken their place
 *   npm run sound:check -- --speech            only the voices
 *
 * Speech: sentences are read by the app's voices and written down again by Whisper; the wrong words are counted.
 * Effects: a model trained on AudioSet (527 kinds of sound, from recordings) says what it hears, without being told what
 * we meant. An effect passes when something we would accept is among its first five answers.
 *
 * It tells whether a sound is RECOGNIZED. Whether it is pleasant, too loud or too frightening is still for a person.
 */
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { env, pipeline } from '@huggingface/transformers';
import { MODEL_REVISIONS } from '../../src/lib/integrations/llm/model-revisions';
import { RATE, SOUNDS, make, type SoundId } from '../../src/lib/game/fox/voices';
import { RECORDED, fileOf } from '../../src/lib/game/fox/recorded';
import { compose, render } from '../../src/lib/sound/compose';
import { wer } from './narration-bench-lib';
import { resample, speakAll } from './spoken';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(','), speech = process.argv.includes('--speech'), made = process.argv.includes('--made');
const recording = (name: string) => new Float32Array(new Uint8Array(execFileSync('ffmpeg', ['-loglevel', 'error', '-i', `static${fileOf(name)}`, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'])).buffer);
env.cacheDir = process.env.SOUND_CHECK_MODELS ?? join(homedir(), '.cache', 'huggingface');
const EAR = 'Xenova/ast-finetuned-audioset-10-10-0.4593', EAR_AT = '249a1fbf0286b40e7f1ed687a8ae396997bf7dc6', HEARS = 16_000;
/** At most this share of the words may be written down wrongly, for any one sentence. */
const WRONG = 0.15;

/** What a listener who was told nothing may answer. `every`: seconds from one to the next, as the game plays it. */
const MEANT: Record<SoundId, { as: string[]; every?: number }> = {
  step: { as: ['Walk, footsteps', 'Run', 'Shuffle', 'Crunch', 'Rustling leaves'], every: 0.36 }, jump: { as: ['Whoosh, swoosh, swish', 'Boing', 'Plop'] }, land: { as: ['Thump, thud', 'Thunk', 'Walk, footsteps', 'Knock'] },
  splash: { as: ['Splash, splatter', 'Water', 'Liquid', 'Slosh', 'Pour'] }, sniff: { as: ['Sniff', 'Snort', 'Breathing', 'Gasp', 'Pant'] }, dig: { as: ['Scrape', 'Scratch', 'Crumpling, crinkling', 'Crunch', 'Rustle', 'Rub', 'Crushing'] },
  yip: { as: ['Bark', 'Yip', 'Dog', 'Bow-wow', 'Whimper (dog)', 'Canidae, dogs, wolves', 'Animal', 'Domestic animals, pets', 'Howl', 'Wild animals'] },
  page: { as: ['Ding', 'Chime', 'Bell', 'Ringtone', 'Music'] }, found: { as: ['Ding', 'Chime', 'Bell', 'Ringtone', 'Music'] }, stone: { as: ['Music', 'Ding', 'Thump, thud', 'Bell', 'Marimba, xylophone'] }, cold: { as: ['Synthesizer', 'Music', 'Sound effect'] },
  bloom: { as: ['Music', 'Chime', 'Ding', 'Bell', 'Glockenspiel'] }, lamp: { as: ['Music', 'Chime', 'Bell', 'Ding'] }, rumble: { as: ['Rumble', 'Thunder', 'Thunderstorm', 'Eruption', 'Explosion'] },
  breath: { as: ['Breathing', 'Snoring', 'Wheeze', 'Gasp', 'Snort', 'Sigh', 'Growling', 'Wind'], every: 4.2 }, wings: { as: ['Flap', 'Whoosh, swoosh, swish', 'Bird flight, flapping wings', 'Wind'] },
  scream: { as: ['Screaming', 'Roar', 'Roaring cats (lions, tigers)', 'Animal', 'Wild animals', 'Growling', 'Bellow', 'Squawk', 'Bird', 'Squeal'] }, fold: { as: ['Rustle', 'Whoosh, swoosh, swish', 'Wind', 'Flap', 'Rustling leaves'] },
  crack: { as: ['Crack', 'Crackle', 'Breaking', 'Tick', 'Chop', 'Crunch', 'Clicking'] }, peep: { as: ['Bird', 'Chirp, tweet', 'Bird vocalization, bird call, bird song', 'Squeak', 'Chicken, rooster', 'Squawk', 'Animal'] }, morning: { as: ['Music', 'Synthesizer', 'Chime', 'Ambient music'] },
};
const SAID = [
  { id: 'hello', voice: 'af_heart', text: 'Hello, I am Shelly the turtle.' },
  { id: 'question', voice: 'af_bella', text: 'I found two names that may be the same thing. Would you like me to join them?' },
  { id: 'story', voice: 'am_michael', text: 'The fox walked three times around the white tree, and the flowers opened.' },
  { id: 'number', voice: 'bf_emma', text: 'There are fifteen notes in this space, and four of them wait for your answer.' },
  { id: 'advice', voice: 'bm_george', text: 'You can turn the sound off at any time. The browser remembers your choice.' },
];

let bad = 0;
const row = (ok: boolean, name: string, text: string) => { if (!ok) bad++; console.log(`  ${ok ? '✓' : '✗'} ${name.padEnd(10)} ${text}`); };

if (!only) {
  console.log('\nSpeech: read by our voices, written down by Whisper');
  const spoken = speakAll(SAID), whisper = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny', { dtype: 'q8', device: 'cpu', revision: MODEL_REVISIONS['onnx-community/whisper-tiny'] });
  for (const s of spoken) {
    const heard = ((await whisper(resample(s.samples, s.rate, 16_000), { language: 'en' })) as { text: string }).text.trim(), wrong = wer(s.text, heard.replace(/Shelley/g, 'Shelly')); // one name, two spellings
    row(wrong <= WRONG, s.id, `${Math.round(wrong * 100)}% wrong (${s.voice}): ${heard}`);
  }
}
if (!speech) {
  const ear = await pipeline('audio-classification', EAR, { dtype: 'q8', device: 'cpu', revision: EAR_AT });
  const known = new Set(Object.values((ear.model.config as unknown as { id2label: Record<number, string> }).id2label));
  const strange = Object.values(MEANT).flatMap((m) => m.as).filter((l) => !known.has(l)); if (strange.length) throw new Error(`The model has no such answers: ${strange.join('; ')}`);
  /** Five seconds of it at one loudness, played again and again as a game does: the model learned from clips of ten. */
  const listen = async (sounds: Float32Array[], every: number) => {
    const each = sounds.map((s) => resample(s, RATE, HEARS)), all = new Float32Array(HEARS * 5), step = Math.round(every * HEARS); let top = 0;
    for (const once of each) for (const v of once) top = Math.max(top, Math.abs(v));
    for (let at = 0, n = 0; at < all.length; at += step, n++) for (let i = 0, once = each[n % each.length]; i < once.length && at + i < all.length; i++) all[at + i] += (once[i] * 0.6) / (top || 1);
    return (await ear(all, { top_k: 5 })) as { label: string; score: number }[];
  };
  const say = (o: { label: string; score: number }[]) => o.map((x) => `${x.label.split(',')[0]} ${Math.round(x.score * 100)}`).join(', ');
  console.log('\nEffects of the fox game: what a model hears that was told nothing');
  for (const id of SOUNDS) {
    if (only && !only.includes(id)) continue;
    const { as, every } = MEANT[id];
    const names = made ? undefined : RECORDED[id], s = names ? names.map(recording) : [make(id)], o = await listen(s, every ?? s[0].length / RATE + 0.3);
    row(o.some((x) => as.includes(x.label)), id, `${names ? 'recorded' : 'made    '}  ${say(o)}`);
  }
  if (!only) {
    console.log('\nTunes');
    for (const mood of ['calm', 'playful', 'mystery', 'brave', 'sleepy'] as const) { const o = await listen([render(compose(mood, 7, 15))], 60); row(o.some((x) => /music/i.test(x.label)), mood, say(o)); }
  }
}
console.log(bad ? `\n${bad} not recognized.` : '\nAll recognized.');
process.exitCode = bad ? 1 : 0;

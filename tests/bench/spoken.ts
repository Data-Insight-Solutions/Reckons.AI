/**
 * Text read aloud into memory, for checks that need speech. It runs in a program of its own: the voice (kokoro-js) and
 * Whisper bring two versions of the same runtime, and the second one loaded in one program fails.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Line { id: string; text: string; voice: string }
export interface Spoken extends Line { samples: Float32Array; rate: number }

/** Throws when the voice cannot be used: silence in its place would be measured as if it were speech. */
export function speakAll(lines: readonly Line[]): Spoken[] {
  const dir = mkdtempSync(join(tmpdir(), 'spoken-'));
  try {
    writeFileSync(join(dir, 'lines.json'), JSON.stringify(lines));
    execFileSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--speak', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
    const rates = JSON.parse(readFileSync(join(dir, 'rates.json'), 'utf8')) as number[];
    return lines.map((l, i) => { const b = readFileSync(join(dir, `${i}.f32`)); return { ...l, rate: rates[i], samples: new Float32Array(new Uint8Array(b).buffer) }; });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** To another number of samples a second, along straight lines. */
export function resample(from: Float32Array, rate: number, to: number): Float32Array {
  if (rate === to) return from;
  return Float32Array.from({ length: Math.floor((from.length * to) / rate) }, (_, i) => { const at = (i * rate) / to, lo = Math.floor(at), hi = Math.min(lo + 1, from.length - 1); return from[lo] + (from[hi] - from[lo]) * (at - lo); });
}

if (process.argv[2] === '--speak' && process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[3], lines = JSON.parse(readFileSync(join(dir, 'lines.json'), 'utf8')) as Line[], rates: number[] = [];
  const { KokoroTTS } = await import('kokoro-js');
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' as never });
  for (const [i, l] of lines.entries()) { const a = await tts.generate(l.text, { voice: l.voice as never }); rates.push(a.sampling_rate); writeFileSync(join(dir, `${i}.f32`), new Uint8Array(a.audio.buffer, a.audio.byteOffset, a.audio.byteLength)); }
  writeFileSync(join(dir, 'rates.json'), JSON.stringify(rates));
}

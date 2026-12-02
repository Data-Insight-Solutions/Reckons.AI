/** Reading what an earlier scan run left behind, for --resume (kept out of scan-room-lib, which does no file access). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TRAIN_STATE_FILE, type PriorState } from './scan-room-lib.js';

/** receipt.json if there is one, else train-state.json (written right after training); null when neither exists. */
export function readPriorState(dir: string): PriorState | null {
  for (const f of ['receipt.json', TRAIN_STATE_FILE]) {
    const p = join(dir, f);
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8')) as PriorState;
  }
  return null;
}

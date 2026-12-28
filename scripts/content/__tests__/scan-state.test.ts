import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRAIN_STATE_FILE } from '../scan-room-lib';
import { readPriorState } from '../scan-state';

describe('readPriorState (what --resume reads)', () => {
  it('prefers receipt.json, falls back to the post-training state, and returns null when neither exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scan-state-'));
    try {
      expect(readPriorState(dir)).toBeNull();
      writeFileSync(join(dir, TRAIN_STATE_FILE), JSON.stringify({ notes: ['from training'] }));
      expect(readPriorState(dir)?.notes).toEqual(['from training']);
      writeFileSync(join(dir, 'receipt.json'), JSON.stringify({ notes: ['from receipt'] }));
      expect(readPriorState(dir)?.notes).toEqual(['from receipt']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

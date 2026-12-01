import { describe, expect, it } from 'vitest';
import { owlObjective, startOwl, stepOwl, restoreTutorial, saveTutorial, UNLOCK_LINE } from '../owl';

describe('the Owl', () => {
  it('unlocks the sandbox only after all three lessons', () => {
    let state = startOwl();
    expect(owlObjective(state)).toBe('keepy-uppy');
    expect(stepOwl(state, { type: 'next' })).toBe(state);
    for (const level of [1, 2]) {
      state = stepOwl(state, { type: 'start' }); expect(state.level).toBe(level);
      state = stepOwl(state, { type: 'result', status: 'won' }); expect(state.phase).toBe('complete');
      state = stepOwl(state, { type: 'next' });
      if (level === 1) expect(owlObjective(state)).toBe('box-drop');
    }
    state = stepOwl(state, { type: 'start' });
    state = stepOwl(state, { type: 'cast', effect: 'light' }); expect(state.phase).toBe('playing');
    state = stepOwl(state, { type: 'cast', effect: 'transfigure:rabbit' }); expect(state.phase).toBe('complete');
    state = stepOwl(state, { type: 'next' });
    expect(state.phase).toBe('sandbox'); expect(state.message).toBe(UNLOCK_LINE);
  });
  it('accepts the alternative ending but does not advance after losing', () => {
    const playing = stepOwl(startOwl(), { type: 'start' });
    expect(stepOwl(playing, { type: 'result', status: 'lost' }).phase).toBe('playing');
    expect(stepOwl(playing, { type: 'result', status: 'alternate' }).phase).toBe('complete');
  });
  it('explains Obliviate and prevents out-of-round casts from advancing', () => {
    expect(stepOwl(startOwl(), { type: 'cast', effect: 'transfigure:rabbit' }).level).toBe(1);
    const state = stepOwl(stepOwl(startOwl(), { type: 'start' }), { type: 'cast', effect: 'reset' });
    expect(state.message).toContain('forgetting the mess'); expect(state.level).toBe(1);
  });
  it('carries a lesson across space reloads without restoring a running physics world', () => {
    const level2 = stepOwl({ ...startOwl(), phase: 'complete' }, { type: 'next' });
    expect(restoreTutorial(saveTutorial({ ...level2, phase: 'playing' }))).toEqual(level2);
    const sandbox = { level: 3 as const, phase: 'sandbox' as const, message: UNLOCK_LINE };
    expect(restoreTutorial(saveTutorial(sandbox))).toEqual(sandbox);
    for (const value of [null, '{broken', '{"version":2}', '{"version":1,"level":9,"unlocked":true}']) expect(restoreTutorial(value)).toEqual(startOwl());
  });
});

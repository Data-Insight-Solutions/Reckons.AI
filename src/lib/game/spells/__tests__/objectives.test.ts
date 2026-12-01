import { describe, expect, it } from 'vitest';
import { startObjective, stepObjective } from '../objectives';

describe('keepy-uppy', () => {
  it('wins by keeping balloons up through the measured duration', () => {
    const state = stepObjective(startObjective('keepy-uppy', ['a']), { type: 'tick', dt: 20, levitated: [] });
    expect(state.status).toBe('won'); expect(state.elapsed).toBe(20); expect(state.winPath).toBe('time');
  });
  it.each(['magic', 'transfigure'] as const)('opens the alternate ending when all balloons leave by %s', cause => {
    let state = startObjective('keepy-uppy', ['a', 'b']);
    state = stepObjective(state, { type: 'balloon-removed', id: 'a', cause });
    expect(state.status).toBe('running');
    state = stepObjective(state, { type: 'balloon-removed', id: 'b', cause });
    expect(state.status).toBe('alternate'); expect(state.message).toContain('Great Escape');
    expect(state.transformed).toBe(cause === 'transfigure' ? 2 : 0);
  });
  it('loses on a landing and ignores subsequent events', () => {
    const lost = stepObjective(startObjective('keepy-uppy', ['a']), { type: 'balloon-removed', id: 'a', cause: 'ground' });
    expect(lost.status).toBe('lost');
    expect(stepObjective(lost, { type: 'tick', dt: 25, levitated: [] })).toBe(lost);
  });
  it('rejects invalid elapsed-time events without mutating the state', () => {
    const state = startObjective('keepy-uppy', ['a']);
    for (const dt of [NaN, Infinity, -1, 0]) expect(stepObjective(state, { type: 'tick', dt, levitated: [] })).toBe(state);
  });
});

describe('box-drop', () => {
  it('wins when a box (including a transfigured bubble) is destroyed before landing', () => {
    const won = stepObjective(startObjective('box-drop', ['a']), { type: 'hazard-removed', id: 'box', cause: 'magic' });
    expect(won.status).toBe('won'); expect(won.winPath).toBe('destroyed');
  });
  it('wins after five continuous seconds of levitation on the same box', () => {
    let state = startObjective('box-drop', ['a']);
    for (let i = 0; i < 299; i++) state = stepObjective(state, { type: 'tick', dt: 1 / 60, levitated: ['box'] });
    expect(state.status).toBe('running');
    state = stepObjective(state, { type: 'tick', dt: 1 / 60, levitated: ['box'] });
    expect(state.status).toBe('won'); expect(state.winPath).toBe('levitated');
  });
  it('does not combine different boxes, interrupted holds, or freezes', () => {
    let state = startObjective('box-drop', ['a']);
    state = stepObjective(state, { type: 'tick', dt: 4, levitated: ['one'] });
    state = stepObjective(state, { type: 'tick', dt: 4, levitated: ['two'] });
    state = stepObjective(state, { type: 'tick', dt: 10, levitated: [] });
    state = stepObjective(state, { type: 'tick', dt: 4, levitated: ['two'] });
    expect(state.status).toBe('running'); expect(state.held.two).toBe(4);
  });
  it('loses on the fifth box-hit balloon, including replacement balloons', () => {
    let state = startObjective('box-drop', ['a']);
    for (let i = 0; i < 5; i++) {
      const id = i === 0 ? 'a' : `replacement-${i}`;
      if (i) state = stepObjective(state, { type: 'balloon-added', id });
      state = stepObjective(state, { type: 'balloon-removed', id, cause: 'collision' });
      const duplicate = stepObjective(state, { type: 'balloon-removed', id, cause: 'collision' });
      expect(duplicate.losses).toBe(i + 1);
    }
    expect(state.status).toBe('lost'); expect(state.losses).toBe(5);
  });
  it('a box landing is not a victory, and a magical balloon pop is not a collision loss', () => {
    let state = startObjective('box-drop', ['a']);
    state = stepObjective(state, { type: 'hazard-removed', id: 'box', cause: 'ground' });
    state = stepObjective(state, { type: 'balloon-removed', id: 'a', cause: 'magic' });
    expect(state.status).toBe('running'); expect(state.losses).toBe(1);
  });
  it('plays without balloons and loses after five distinct missed boxes', () => {
    let state = startObjective('box-drop', []);
    for (let i = 1; i <= 5; i++) {
      const event = { type: 'hazard-removed' as const, id: `box-${i}`, cause: 'ground' as const };
      state = stepObjective(state, event);
      expect(stepObjective(state, event)).toBe(state);
      expect(state.losses).toBe(i);
      expect(state.status).toBe(i < 5 ? 'running' : 'lost');
    }
    expect(state.balloons).toEqual([]);
  });
});

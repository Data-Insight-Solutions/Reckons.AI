import { describe, expect, it } from 'vitest';
import { heldKeys } from '../keys';

describe('held keys', () => {
  it('counts a tap that began and ended between two pictures, once', () => {
    const k = heldKeys();
    k.down('f'); k.up('f');
    expect(k.has('f')).toBe(true);
    k.used();
    expect(k.all()).toEqual([]);
  });
  it('keeps a held key until it is let go, then drops it at once', () => {
    const k = heldKeys();
    k.down('a'); k.used(); k.used();
    expect(k.has('a')).toBe(true);
    k.up('a');
    expect(k.has('a')).toBe(false);
  });
  it('stays held when pressed again before the next picture, and clears', () => {
    const k = heldKeys();
    k.down('a'); k.up('a'); k.down('a'); k.used();
    expect(k.has('a')).toBe(true);
    k.clear();
    expect(k.all()).toEqual([]);
  });
});

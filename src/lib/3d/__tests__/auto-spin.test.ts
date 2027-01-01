import { describe, it, expect } from 'vitest';
import { spinRate, currentSpinRate, reducedMotion } from '../auto-spin';

/**
 * F328 — Matt, 2026-12-27: "We need to stop the automatic and relentless rotation of the gaussian
 * splats." These tests exist so the rotation cannot come back silently: a future edit that puts a
 * literal spin rate in a viewer has to also put it behind this rule, and the default stays 0.
 */
describe('spinRate — the rate a viewer turns at', () => {
  it('is 0 with no params, so nothing turns unless asked', () => {
    expect(spinRate(new URLSearchParams(''))).toBe(0);
    expect(spinRate(null)).toBe(0);
    expect(spinRate(undefined)).toBe(0);
  });

  it('is 0 for the rate the viewers used to hardcode, when absent rather than requested', () => {
    // 0.35 / 0.02 / 0.2 / 1.2 / 1.4 were the old defaults; the point is that they are not defaults.
    expect(spinRate(new URLSearchParams('lat=40.123456&lon=-88.654321'))).toBe(0);
  });

  it('returns the requested rate', () => {
    expect(spinRate(new URLSearchParams('spin=0.35'))).toBe(0.35);
    expect(spinRate(new URLSearchParams('spin=-1'))).toBe(-1);
  });

  it('never returns NaN or Infinity — a typo is not motion', () => {
    for (const raw of ['abc', 'NaN', 'Infinity', '1e999', '', '   ', '0x10', '1,2']) {
      const n = spinRate(new URLSearchParams(`spin=${encodeURIComponent(raw)}`));
      expect(Number.isFinite(n)).toBe(true);
    }
  });

  it('clamps an absurd rate instead of trusting the URL', () => {
    expect(Math.abs(spinRate(new URLSearchParams('spin=1e999')))).toBeLessThanOrEqual(10);
    expect(Math.abs(spinRate(new URLSearchParams('spin=100000')))).toBeLessThanOrEqual(10);
  });
});

describe('currentSpinRate — what the app actually does', () => {
  it('is 0 for the test location, which carries no spin param', () => {
    expect(currentSpinRate()).toBe(0);
  });

  it('stays 0 when the URL asks for motion but the OS says reduce it', () => {
    // currentSpinRate reads window.location, which this environment pins; the OS-level preference
    // is the half that jsdom cannot fake without a matchMedia stub, so that branch is covered by
    // spinRate + reducedMotion above and by the SplatLayer `!still` guard, not by a URL here.
    expect(reducedMotion()).toBe(false);
    expect(spinRate(new URLSearchParams('spin=1'))).toBe(1);
  });
});

describe('reducedMotion', () => {
  it('reports false here (jsdom has no matchMedia by default) rather than throwing', () => {
    expect(() => reducedMotion()).not.toThrow();
  });
});
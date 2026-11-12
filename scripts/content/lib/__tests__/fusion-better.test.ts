import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { judgeFusion, type FusedReceipt, type SinglesReceipt } from '../fusion-better';
import { main } from '../../fusion-better';

// Synthetic capture ids and scores only: nothing here comes from a real capture
// (kb:fusion-better-test lives on the trial run; the rule itself is judged on made-up numbers).

/** An all-good fused receipt: one model, nothing lost, scores at or above, one scale, sees further. */
function goodFused(): FusedReceipt {
  return {
    models: 1,
    perCapture: {
      'cap-a': { registeredShare: 0.9, heldOutScore: 0.8 },
      'cap-b': { registeredShare: 0.88, heldOutScore: 0.82 },
    },
    scaleEstimates: [1.0, 1.01, 0.995],
    depthErrorCm: 3,
    leaveOneOut: { 'cap-a': 0.5, 'cap-b': 0.4 },
  };
}

/** The two captures' own single-scan receipts, each a touch better than the fused numbers above. */
function goodSingles(): SinglesReceipt {
  return {
    'cap-a': { registeredShare: 0.91, heldOutScore: 0.79 },
    'cap-b': { registeredShare: 0.89, heldOutScore: 0.8 },
  };
}

describe('judgeFusion — the five facts of F58.9.19.5', () => {
  it('two models fail joined', () => {
    const fused = goodFused();
    fused.models = 2;
    const v = judgeFusion(fused, goodSingles());
    expect(v.joined.pass).toBe(false);
    expect(v.joined.measured).toBe(2);
  });

  it('a capture 8 points below its single-scan share fails nothingLost', () => {
    const fused = goodFused();
    fused.perCapture['cap-b'] = { registeredShare: 0.81, heldOutScore: 0.82 }; // single share is 0.89, so 8 points below
    const v = judgeFusion(fused, goodSingles());
    expect(v.nothingLost.pass).toBe(false);
    expect(v.nothingLost.measured).toBeCloseTo(8);
  });

  it('scale estimates 3 percent apart fail oneScale', () => {
    const fused = goodFused();
    fused.scaleEstimates = [1.0, 1.031]; // spread 3.05 percent against the median, above the 2 percent bar
    const v = judgeFusion(fused, goodSingles());
    expect(v.oneScale.pass).toBe(false);
    expect(v.oneScale.measured).toBeGreaterThan(2);
  });

  it('a missing leaveOneOut gives null for seesFurther, not a pass', () => {
    const fused = goodFused();
    delete fused.leaveOneOut;
    const v = judgeFusion(fused, goodSingles());
    expect(v.seesFurther.pass).toBeNull();
    expect(v.seesFurther.pass).not.toBe(true);
  });

  it('an all-good input passes all five results', () => {
    const v = judgeFusion(goodFused(), goodSingles());
    for (const r of [v.joined, v.nothingLost, v.seesAsWell, v.seesFurther, v.oneScale]) {
      expect(r.pass).toBe(true);
    }
  });

  it('a zero left-out score fails seesFurther', () => {
    const fused = goodFused();
    fused.leaveOneOut = { 'cap-a': 0.5, 'cap-b': 0 };
    const v = judgeFusion(fused, goodSingles());
    expect(v.seesFurther.pass).toBe(false);
  });

  it('a missing depth check leaves oneScale with no verdict', () => {
    const fused = goodFused();
    delete fused.depthErrorCm;
    const v = judgeFusion(fused, goodSingles());
    expect(v.oneScale.pass).toBeNull();
  });
});

describe('the script itself (main)', () => {
  let log: ReturnType<typeof vi.spyOn>;
  let err: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
    err = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
    err.mockRestore();
  });

  const printed = () => log.mock.calls.map((c) => c.join(' ')).join('\n');

  it('prints the five results with their numbers and exits 0 when all pass', () => {
    const code = main([`--fused=${JSON.stringify(goodFused())}`, `--singles=${JSON.stringify(goodSingles())}`]);
    expect(code).toBe(0);
    for (const label of ['JOINED', 'NOTHING LOST', 'SEES AT LEAST AS WELL', 'SEES FURTHER', 'ONE SCALE']) {
      expect(printed()).toContain(label);
    }
    expect(printed()).toContain('one model holds every capture');
    expect(printed()).toContain('all five measured results pass');
  });

  it('exits 1 when any result fails', () => {
    const fused = goodFused();
    fused.models = 2;
    const code = main([`--fused=${JSON.stringify(fused)}`, `--singles=${JSON.stringify(goodSingles())}`]);
    expect(code).toBe(1);
    expect(printed()).toContain('does not call fusion better');
  });

  it('exits 2 when --fused or --singles is missing, and when the JSON does not parse', () => {
    expect(main([`--singles=${JSON.stringify(goodSingles())}`])).toBe(2);
    expect(main(['--fused=not json', `--singles=${JSON.stringify(goodSingles())}`])).toBe(2);
    expect(err.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

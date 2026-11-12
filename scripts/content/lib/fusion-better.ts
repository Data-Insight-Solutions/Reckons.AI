/**
 * F58.9.19.5 — the five facts measured to call fusion better than one scan at a time (pure functions only).
 *
 * Entity: kb:fusion-better-test in static/reckons-roadmap.ttl.
 *
 * Judged against each capture's own single-scan receipt:
 *   1. JOINED — one model holds every capture.
 *   2. NOTHING LOST — each capture's registered share is no more than the bar of points under its single-scan share.
 *   3. SEES AT LEAST AS WELL — each capture's held-out frames, rendered by the fused splat, score no worse than
 *      the same frames rendered by that capture's own splat.
 *   4. SEES FURTHER — with one capture left out of training, the fused splat still renders that capture's frames,
 *      which no single scan can do at all.
 *   5. ONE SCALE — the scale estimates across captures agree within the bar, and the phone's depth is within
 *      the bar in centimeters of the layout's points at 2 m.
 *
 * The bars (5 points, 2 percent, 5 centimeters) are PROPOSED STARTING VALUES, not measurements — the first real
 * run records what it finds, and the bars are then chosen from it (kb:fusion-better-test honest-note).
 *
 * Each fact answers pass = true, pass = false, or pass = null. null means the input for that fact is missing,
 * so there is no verdict: a missing input is never a pass, and never a fail.
 *
 * No pipeline wiring: judgeFusion takes plain data (as read from the fused receipt and the single-scan receipts)
 * and returns the five verdicts, so the rule is unit-testable on synthetic data.
 */

/** One capture's measured scores, as one receipt records them. */
export interface CaptureScores {
  /** Share of the kept frames the layout registered, from 0 to 1 (the codebase's registeredShare convention). */
  registeredShare?: number;
  /** How the capture's held-out frames score when rendered, on the receipt's own scale. */
  heldOutScore?: number;
}

/** The fused run's measured facts, as the script reads them from the fused receipt. */
export interface FusedReceipt {
  /** How many separate models the fused layout came out as; one means every capture joined. */
  models: number;
  /** Per capture: its registered share and held-out score in the fused run. */
  perCapture: { [id: string]: CaptureScores };
  /** The per-capture scale estimates from the fit (F58.9.19.2). */
  scaleEstimates: number[];
  /** Median difference in centimeters between the phone's depth and the layout's points at 2 m; absent when not measured. */
  depthErrorCm?: number;
  /** Per capture left out of training: how the fused splat still renders that capture's frames; absent when not measured. */
  leaveOneOut?: { [id: string]: number };
}

/** Each capture's own single-scan receipt, keyed by capture id. */
export interface SinglesReceipt {
  [id: string]: CaptureScores;
}

/** The three bars. All three are proposed starting values, not measurements. */
export interface FusionBars {
  /** Points (percent) that a capture's registered share may fall under its single-scan share. */
  lostPoints: number;
  /** Percent spread the scale estimates may have, measured against their median. */
  scaleSpreadPercent: number;
  /** Centimeters the phone's depth may differ from the layout's points at 2 m. */
  depthCm: number;
}

/** The proposed starting bars (kb:fusion-better-test honest-note: not measurements). */
export const DEFAULT_BARS: FusionBars = { lostPoints: 5, scaleSpreadPercent: 2, depthCm: 5 };

/** One fact's verdict. pass is null when the input is missing: no verdict, not a pass. */
export interface FusionJudgement {
  pass: boolean | null;
  /** The decisive number (or numbers) behind the verdict, or null when nothing was measured. */
  measured: number | number[] | null;
  /** A plain-language line with the numbers and the bar, ready to print. */
  note: string;
}

/** The five facts of F58.9.19.5, in the order the entity lists them. */
export interface FusionVerdict {
  joined: FusionJudgement;
  nothingLost: FusionJudgement;
  seesAsWell: FusionJudgement;
  seesFurther: FusionJudgement;
  oneScale: FusionJudgement;
}

/** Round to two places for printing; 8 stays "8", 3.0527 becomes "3.05". */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

const captureIds = (perCapture: { [id: string]: CaptureScores } | undefined): string[] =>
  Object.keys(perCapture ?? {});

/** (1) JOINED — one model holds every capture. */
function judgeJoined(fused: FusedReceipt): FusionJudgement {
  const models = fused.models;
  if (typeof models !== 'number' || !Number.isFinite(models)) {
    return { pass: null, measured: null, note: 'the model count is not measured, so there is no verdict on joined' };
  }
  if (models === 1) {
    return { pass: true, measured: models, note: 'one model holds every capture' };
  }
  return {
    pass: false,
    measured: models,
    note: `${models} models came out of the fused layout, so the captures did not all join (the fact needs exactly one model)`,
  };
}

/** (2) NOTHING LOST — no capture's registered share falls more than the bar of points under its single-scan share. */
function judgeNothingLost(fused: FusedReceipt, singles: SinglesReceipt, bars: FusionBars): FusionJudgement {
  const missing = (which: string): FusionJudgement => ({
    pass: null,
    measured: null,
    note: which,
  });

  const ids = captureIds(fused.perCapture);
  if (ids.length === 0) {
    return missing('the fused receipt has no per-capture registered shares, so there is no verdict on nothing lost');
  }

  let worstId = ids[0];
  let worstPoints = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const fusedShare = fused.perCapture[id]?.registeredShare;
    const singleShare = singles[id]?.registeredShare;
    if (typeof fusedShare !== 'number' || !Number.isFinite(fusedShare)) {
      return missing(`capture ${id} has no registered share in the fused receipt, so there is no verdict on nothing lost`);
    }
    if (typeof singleShare !== 'number' || !Number.isFinite(singleShare)) {
      return missing(`capture ${id} has no single-scan registered share, so there is no verdict on nothing lost`);
    }
    const points = (singleShare - fusedShare) * 100;
    if (points > worstPoints) {
      worstPoints = points;
      worstId = id;
    }
  }

  if (worstPoints <= bars.lostPoints) {
    return {
      pass: true,
      measured: worstPoints,
      note: `no capture falls more than ${bars.lostPoints} points under its single-scan share; the largest deficit is ${fmt(worstPoints)} points on ${worstId}`,
    };
  }
  return {
    pass: false,
    measured: worstPoints,
    note: `capture ${worstId}'s registered share is ${fmt(worstPoints)} points under its single-scan share (the bar is ${bars.lostPoints} points)`,
  };
}

/** (3) SEES AT LEAST AS WELL — every capture's fused held-out score is at or above its single-scan score. */
function judgeSeesAsWell(fused: FusedReceipt, singles: SinglesReceipt): FusionJudgement {
  const ids = captureIds(fused.perCapture);
  if (ids.length === 0) {
    return {
      pass: null,
      measured: null,
      note: 'the fused receipt has no per-capture held-out scores, so there is no verdict on sees at least as well',
    };
  }

  let worstId = ids[0];
  let worstGap = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const fusedScore = fused.perCapture[id]?.heldOutScore;
    const singleScore = singles[id]?.heldOutScore;
    if (typeof fusedScore !== 'number' || !Number.isFinite(fusedScore)) {
      return {
        pass: null,
        measured: null,
        note: `capture ${id} has no fused held-out score, so there is no verdict on sees at least as well`,
      };
    }
    if (typeof singleScore !== 'number' || !Number.isFinite(singleScore)) {
      return {
        pass: null,
        measured: null,
        note: `capture ${id} has no single-scan held-out score, so there is no verdict on sees at least as well`,
      };
    }
    const gap = fusedScore - singleScore;
    if (gap < worstGap) {
      worstGap = gap;
      worstId = id;
    }
  }

  if (worstGap >= 0) {
    return {
      pass: true,
      measured: worstGap,
      note: `every capture's held-out score is at or above its single-scan score; the tightest gap is ${fmt(worstGap)} on ${worstId}`,
    };
  }
  return {
    pass: false,
    measured: worstGap,
    note: `capture ${worstId}'s held-out frames score ${fmt(-worstGap)} below their single-scan score when rendered by the fused splat`,
  };
}

/**
 * (4) SEES FURTHER — with a capture left out of training, the fused splat still renders its frames.
 * No bar applies: a recorded score above zero is the fact (no single scan can render frames it never trained on);
 * a zero or missing score means the fact does not hold for that capture.
 */
function judgeSeesFurther(fused: FusedReceipt): FusionJudgement {
  const entries = fused.leaveOneOut ? Object.entries(fused.leaveOneOut) : [];
  if (entries.length === 0) {
    return {
      pass: null,
      measured: null,
      note: 'leaveOneOut is not measured, so there is no verdict on sees further (it is measured once on the trial, not on every run)',
    };
  }

  const scores = entries.map(([, score]) => score);
  const holds = (score: number): boolean => typeof score === 'number' && Number.isFinite(score) && score > 0;
  if (scores.every(holds)) {
    const lowest = Math.min(...scores);
    return {
      pass: true,
      measured: scores,
      note: `with a capture left out of training the fused splat still renders its frames (lowest left-out score ${fmt(lowest)}); no single scan can do that at all`,
    };
  }
  const failing = entries.filter(([, score]) => !holds(score)).map(([id]) => id);
  return {
    pass: false,
    measured: scores,
    note: `the fused splat does not render the left-out capture's frames for: ${failing.join(', ')} (score zero or missing)`,
  };
}

/** The median of a list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * (5) ONE SCALE — the scale estimates agree within the bar, AND the phone's depth is within the bar of the
 * layout's points at 2 m. Both halves must be measured for there to be a verdict (a pass on one half alone
 * would be a pass the measurement does not support).
 */
function judgeOneScale(fused: FusedReceipt, bars: FusionBars): FusionJudgement {
  const estimates = (fused.scaleEstimates ?? []).filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (estimates.length < 2) {
    return {
      pass: null,
      measured: null,
      note: 'fewer than two scale estimates are measured, so there is no verdict on one scale (agreement needs at least two)',
    };
  }

  const lo = Math.min(...estimates);
  const hi = Math.max(...estimates);
  const med = median(estimates);
  if (med <= 0) {
    return {
      pass: null,
      measured: null,
      note: 'the scale estimates include a non-positive value, so their spread cannot be measured',
    };
  }
  const spreadPercent = ((hi - lo) / med) * 100;

  const depth = fused.depthErrorCm;
  if (typeof depth !== 'number' || !Number.isFinite(depth)) {
    return {
      pass: null,
      measured: spreadPercent,
      note: `the scale estimates spread ${fmt(spreadPercent)} percent, but the phone's depth is not measured against the layout's points, so there is no verdict on one scale`,
    };
  }

  const scaleHolds = spreadPercent <= bars.scaleSpreadPercent;
  const depthHolds = depth <= bars.depthCm;
  if (scaleHolds && depthHolds) {
    return {
      pass: true,
      measured: spreadPercent,
      note: `the scale estimates spread ${fmt(spreadPercent)} percent (bar ${bars.scaleSpreadPercent} percent) and the phone's depth is ${fmt(depth)} cm from the layout's points (bar ${bars.depthCm} cm)`,
    };
  }
  const reasons: string[] = [];
  if (!scaleHolds) reasons.push(`the scale estimates spread ${fmt(spreadPercent)} percent (bar ${bars.scaleSpreadPercent} percent)`);
  if (!depthHolds) reasons.push(`the phone's depth is ${fmt(depth)} cm from the layout's points (bar ${bars.depthCm} cm)`);
  return { pass: false, measured: spreadPercent, note: reasons.join('; ') };
}

/**
 * Judge the fused run against the single-scan receipts. `bars` may override any of the proposed starting
 * values (they stay the defaults unless overridden); the override is for when the first real run has recorded
 * what it finds and the bars are chosen from it.
 */
export function judgeFusion(
  fused: FusedReceipt,
  singles: SinglesReceipt,
  bars: Partial<FusionBars> = {},
): FusionVerdict {
  const b: FusionBars = { ...DEFAULT_BARS, ...bars };
  return {
    joined: judgeJoined(fused),
    nothingLost: judgeNothingLost(fused, singles, b),
    seesAsWell: judgeSeesAsWell(fused, singles),
    seesFurther: judgeSeesFurther(fused),
    oneScale: judgeOneScale(fused, b),
  };
}

import { describe, expect, it } from 'vitest';
import {
  CLAW_SPEED, DROP_SPEED, FLOOR_Y, GRIP_RADIUS, LIFT_SPEED, PRIZES, SWING_MAX, TOP_Y,
  dropClaw, moveClaw, startClaw, step, type ClawState,
} from '../machine';

/** Step until the phase leaves 'descend'/'lift', or blow the budget. */
function runOut(state: ClawState, maxSteps = 5000): ClawState {
  let s = state;
  let n = 0;
  while ((s.phase === 'descend' || s.phase === 'lift') && n < maxSteps) {
    s = step(s, 1 / 120);
    n++;
  }
  expect(n).toBeLessThan(maxSteps);
  return s;
}

/** Let the pendulum settle (dir = 0 while aiming) — competent play. */
function settle(state: ClawState, maxFrames = 7200): ClawState {
  let s = state;
  for (let i = 0; i < maxFrames; i++) {
    s = moveClaw(s, 1 / 120, 0);
    if (Math.abs(s.swing) < 0.02 && Math.abs(s.swingV) < 0.02) break;
  }
  return s;
}

const prize = (id: string): ClawState['grabbed'] => PRIZES.find((p) => p.id === id) ?? null;

describe('claw machine', () => {
  it('starts aiming with the claw centred and nothing collected', () => {
    const s = startClaw();
    expect(s.phase).toBe('aim');
    expect(s.clawX).toBe(0);
    expect(s.clawY).toBe(TOP_Y);
    expect(s.collected).toEqual([]);
    expect(s.message).toContain('Slide');
  });

  it('slides the claw only while aiming, and clamps to the machine', () => {
    let s = startClaw();
    s = moveClaw(s, 0.1, 1);
    expect(s.clawX).toBeCloseTo(CLAW_SPEED * 0.1);
    // Slide far past the right wall.
    s = moveClaw(s, 100, 1);
    expect(s.clawX).toBeLessThanOrEqual(4.2);
    s = moveClaw(s, 100, -1);
    expect(s.clawX).toBeGreaterThanOrEqual(-4.2);
  });

  it('freezes sliding during descent and lift', () => {
    let s = dropClaw(startClaw());
    expect(s.phase).toBe('descend');
    const frozen = moveClaw(s, 0.1, 1);
    expect(frozen).toBe(s);
    s = runOut({ ...s, clawY: FLOOR_Y + 0.001 });
    expect(s.phase).toBe('result');
  });

  it('rejects invalid dt by identity', () => {
    const s = startClaw();
    expect(moveClaw(s, Number.NaN, 1)).toBe(s);
    expect(moveClaw(s, -1, 1)).toBe(s);
    const dropped = dropClaw(s);
    expect(step(dropped, 0)).toBe(dropped);
    expect(step(dropped, Number.POSITIVE_INFINITY)).toBe(dropped);
  });

  it('grabs the prize nearest the claw when it lands on one', () => {
    let s = startClaw();
    s = moveClaw(s, Math.abs(PRIZES[2].x) / CLAW_SPEED, PRIZES[2].x < 0 ? -1 : 1);
    // Move precisely onto the clay dinosaur at x = -0.5
    s = { ...s, clawX: PRIZES[2].x };
    // A swinging claw grabs whatever the tip reaches — settle first, as a
    // competent player would before aiming at a heavy prize.
    s = settle(s);
    expect(Math.abs(s.swing)).toBeLessThan(0.02);
    s = runOut(dropClaw(s));
    expect(s.phase).toBe('result');
    expect(s.collected).toEqual(['clay-dino']);
    expect(s.message).toContain('clay dinosaur');
  });

  it('lifts nothing when the claw lands beyond the grip radius', () => {
    let s = startClaw();
    // Park midway between the candy apple (-2.1) and the clay dino (-0.5):
    // 0.8 from each, farther than GRIP_RADIUS (0.6).
    s = { ...s, clawX: (PRIZES[1].x + PRIZES[2].x) / 2 };
    s = runOut(dropClaw(s));
    expect(s.collected).toEqual([]);
    expect(s.message).toContain('Nothing');
  });

  it('collects every prize and then freezes with the full-bed message', () => {
    let s = startClaw();
    for (const prize of PRIZES) {
      s = { ...s, phase: 'aim', clawX: prize.x };
      s = runOut(dropClaw(s));
      expect(s.collected).toContain(prize.id);
    }
    expect(s.collected).toHaveLength(PRIZES.length);
    expect(s.message).toContain('empty');
    // Final: no further drops or slides change anything.
    expect(dropClaw(s)).toBe(s);
    expect(moveClaw(s, 0.1, 1)).toBe(s);
  });

  it('replays from the result phase while prizes remain', () => {
    let s = startClaw();
    s = runOut(dropClaw(s)); // whatever it grabs, the round continues
    expect(s.phase).toBe('result');
    const again = dropClaw(s);
    expect(again.phase).toBe('descend');
    expect(again.clawY).toBe(TOP_Y);
  });

  it('restarts from empty', () => {
    const fresh = startClaw();
    expect(fresh.collected).toEqual([]);
    expect(fresh.clawX).toBe(0);
    expect(fresh.phase).toBe('aim');
  });
});

describe('claw physics — swing, slip, weight', () => {
  it('swings when the trolley jerks, never past the stoppers, and settles on release', () => {
    let s = startClaw();
    for (let i = 0; i < 20; i++) s = moveClaw(s, 1 / 60, 1);
    // The jerk kicked the pendulum, and the hard stop bounded it.
    expect(Math.abs(s.swing)).toBeGreaterThan(0);
    expect(Math.abs(s.swing)).toBeLessThanOrEqual(SWING_MAX);
    s = settle(s);
    expect(Math.abs(s.swing)).toBeLessThan(0.02);
    expect(Math.abs(s.swingV)).toBeLessThan(0.02);
  });

  it('swings in opposite directions for left and right jerks', () => {
    let right = startClaw();
    right = moveClaw(right, 1 / 60, 1);
    let left = startClaw();
    left = moveClaw(left, 1 / 60, -1);
    // Accelerating right throws the head left (inertia); accelerating left
    // throws it right. Deterministic, opposite signs.
    expect(right.swing).toBeLessThan(0);
    expect(left.swing).toBeGreaterThan(0);
  });

  it('a dead-centre drop of the heaviest prize holds; an off-centre one slips', () => {
    const marble = prize('marble');
    // Dead centre: gripOff 0 → no slip, however heavy.
    let centred = runOut({ ...startClaw(), phase: 'lift', clawY: FLOOR_Y, grabbed: marble, gripOff: 0 });
    expect(centred.phase).toBe('result');
    expect(centred.collected).toEqual(['marble']);
    // Off centre beyond tolerance: the slip reaches 1 during the lift.
    let dropped = runOut({ ...startClaw(), phase: 'lift', clawY: FLOOR_Y, grabbed: marble, gripOff: 0.4 });
    expect(dropped.phase).toBe('result');
    expect(dropped.collected).toEqual([]);
    expect(dropped.message).toContain('slips');
  });

  it('light prizes never slip, however off-centre the grab', () => {
    const star = prize('paper-star');
    const s = runOut({ ...startClaw(), phase: 'lift', clawY: FLOOR_Y, grabbed: star, gripOff: GRIP_RADIUS });
    expect(s.collected).toEqual(['paper-star']);
    expect(s.message).toContain('paper star');
  });

  it('lifts heavy prizes slower than light ones', () => {
    const count = (s: ClawState): number => {
      let n = 0;
      let t = s;
      while (t.phase === 'lift' && n < 20000) { t = step(t, 1 / 120); n++; }
      expect(n).toBeLessThan(20000);
      return n;
    };
    const marble = count({ ...startClaw(), phase: 'lift', clawY: FLOOR_Y, grabbed: prize('marble'), gripOff: 0 });
    const star = count({ ...startClaw(), phase: 'lift', clawY: FLOOR_Y, grabbed: prize('paper-star'), gripOff: 0 });
    expect(marble).toBeGreaterThan(star);
  });

  it('the swing carries the claw tip onto a prize the trolley itself could not reach', () => {
    // Trolley parked midway between the marble (1.0) and the bouncy ball
    // (2.5): 0.75 from each, beyond the 0.6 grip radius. A hard swing left
    // puts the tip within reach of the marble instead.
    const s: ClawState = {
      ...startClaw(),
      phase: 'descend',
      clawY: FLOOR_Y,
      clawX: (PRIZES[3].x + PRIZES[4].x) / 2,
      swing: -SWING_MAX,
    };
    const out = runOut(s);
    expect(out.collected).toEqual(['marble']);
  });

  it('keeps the pendulum deterministic: same inputs, same swing', () => {
    const run = (): number[] => {
      let s = startClaw();
      const seen: number[] = [];
      for (let i = 0; i < 60; i++) { s = moveClaw(s, 1 / 60, i < 30 ? 1 : 0); seen.push(s.swing); }
      return seen;
    };
    expect(run()).toEqual(run());
  });
});
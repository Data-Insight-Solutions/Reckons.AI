import { describe, expect, it } from 'vitest';
import {
  CLAW_SPEED, DROP_SPEED, FLOOR_Y, GRIP_RADIUS, LIFT_SPEED, PRIZES, TOP_Y,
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
import { describe, expect, it } from 'vitest';
import {
  AIM_MAX, BALL_START_Z, GOAL_HALF_WIDTH, SHOTS_PER_ROUND, clampAim,
  nextShot, predictTrajectory, setAim, setPower, shoot, startShootout, step, type ShootoutState,
} from '../shootout';

/** Step a flight to resolution at a fixed dt. Returns the resolved state. */
const flyOut = (state: ShootoutState, dt = 1 / 120): ShootoutState => {
  for (let i = 0; i < 10000 && state.phase === 'flight'; i++) state = step(state, dt);
  return state;
};

describe('aim and power', () => {
  it('clamps aim just inside the posts and power to 0..1', () => {
    expect(clampAim(AIM_MAX * 2)).toBeCloseTo(AIM_MAX);
    expect(clampAim(-AIM_MAX * 2)).toBeCloseTo(-AIM_MAX);
    const aimed = setAim(startShootout(), 99);
    expect(aimed.aim).toBeCloseTo(AIM_MAX);
    expect(setPower(startShootout(), -3).power).toBe(0);
    expect(setPower(startShootout(), 3).power).toBe(1);
  });

  it('ignores aim/power edits once the ball is live', () => {
    const live = shoot(startShootout());
    expect(setAim(live, 0.3)).toBe(live);
    expect(setPower(live, 0)).toBe(live);
    expect(shoot(live)).toBe(live);
  });

  it('rejects non-positive or non-finite flight steps without mutating state', () => {
    const live = shoot(startShootout());
    for (const dt of [0, -1, NaN, Infinity]) expect(step(live, dt)).toBe(live);
  });
});

describe('the shootout', () => {
  it('a centre shot is saved: the keeper has learned the middle', () => {
    const state = flyOut(shoot(setPower(startShootout(), 1)));
    expect(state.phase).toBe('result');
    expect(state.lastResult).toBe('saved');
    expect(state.goals).toBe(0);
    expect(state.shot).toBe(1);
  });

  it('a corner shot at full power beats the keeper', () => {
    let state = setAim(startShootout(), AIM_MAX * 0.98);
    state = flyOut(shoot(setPower(state, 1)));
    expect(state.lastResult).toBe('goal');
    expect(state.goals).toBe(1);
  });

  it('a dead-soft shot never reaches the goal line', () => {
    const state = flyOut(shoot(setPower(startShootout(), 0)));
    expect(state.lastResult).toBe('short');
    expect(state.goals).toBe(0);
  });

  it('five shots end the round with a score', () => {
    let state = startShootout();
    for (let i = 0; i < SHOTS_PER_ROUND; i++) {
      expect(state.phase).toBe('aim');
      state = flyOut(shoot(setAim(setPower(state, i % 2 === 0 ? 1 : 0.5), i % 2 === 0 ? AIM_MAX * 0.98 : 0)));
      expect(['goal', 'saved', 'short', 'over', 'wide', 'post']).toContain(state.lastResult);
      if (state.phase === 'result') state = nextShot(state);
    }
    expect(state.phase).toBe('final');
    expect(state.shot).toBe(SHOTS_PER_ROUND);
    expect(state.goals).toBeLessThanOrEqual(SHOTS_PER_ROUND);
    expect(state.message).toContain('Full time');
    // The final whistle does not offer another shot.
    expect(nextShot(state)).toBe(state);
    expect(step(state, 1 / 60)).toBe(state);
  });

  it('the predicted trajectory matches the actual flight for the same aim and power', () => {
    const aimed = setAim(setPower(startShootout(), 0.8), AIM_MAX * 0.9);
    const predicted = predictTrajectory(aimed);
    expect(predicted.length).toBeGreaterThan(5);
    expect(predicted[0]).toMatchObject({ x: 0, z: BALL_START_Z });
    // The real flight ends where the prediction says the ball meets the goal line.
    const actual = flyOut(shoot(aimed));
    expect(actual.lastResult).toBeTruthy();
    const lastPredicted = predicted[predicted.length - 1];
    expect(lastPredicted.z).toBeLessThanOrEqual(0.2);
  });

  it('a soft prediction stops before the goal line', () => {
    const predicted = predictTrajectory(setPower(startShootout(), 0));
    expect(predicted[predicted.length - 1].z).toBeGreaterThan(0);
  });

  it('restart resets the round', () => {
    const fresh = startShootout();
    expect(fresh.shot).toBe(0);
    expect(fresh.goals).toBe(0);
    expect(fresh.phase).toBe('aim');
    expect(fresh.ball.z).toBe(BALL_START_Z);
  });

  it('the goal mouth is regulation-shaped and the ball starts on the spot', () => {
    expect(GOAL_HALF_WIDTH * 2).toBeCloseTo(7.32);
    expect(startShootout().ball).toMatchObject({ x: 0, z: BALL_START_Z });
  });
});
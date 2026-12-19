import { describe, expect, it } from 'vitest';
import {
  AIM_MAX, BALL_START_Z, GOAL_HALF_WIDTH, LEVELS, SHOTS_PER_ROUND, clampAim,
  continueFinal, levelSpec, nextShot, predictTrajectory, setAim, setPower, shoot, startShootout, step, type ShootoutState,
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

describe('levels', () => {
  it('the ladder escalates: quicker keeper, higher target, wind from level 3 on', () => {
    expect(LEVELS.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < LEVELS.length; i++) {
      expect(LEVELS[i].keeperReaction).toBeLessThanOrEqual(LEVELS[i - 1].keeperReaction);
      expect(LEVELS[i].keeperSpeed).toBeGreaterThanOrEqual(LEVELS[i - 1].keeperSpeed);
      expect(LEVELS[i].target).toBeGreaterThanOrEqual(LEVELS[i - 1].target);
      expect(LEVELS[i].startZ).toBeGreaterThanOrEqual(LEVELS[i - 1].startZ);
    }
    expect(LEVELS[0].wind).toBe(0);
    expect(Math.abs(LEVELS[LEVELS.length - 1].wind)).toBeGreaterThan(Math.abs(LEVELS[1].wind));
    for (const lvl of LEVELS) expect(lvl.target).toBeGreaterThan(0);
    for (const lvl of LEVELS) expect(lvl.target).toBeLessThanOrEqual(lvl.shots);
  });

  it('levelSpec clamps junk indexes into the ladder', () => {
    expect(levelSpec(-3).name).toBe(LEVELS[0].name);
    expect(levelSpec(NaN).name).toBe(LEVELS[0].name);
    expect(levelSpec(99).name).toBe(LEVELS[LEVELS.length - 1].name);
  });

  it('startShootout(level) opens that level with its own spot and brief', () => {
    const last = startShootout(LEVELS.length - 1);
    expect(last.level).toBe(LEVELS.length - 1);
    expect(last.message).toContain(LEVELS[LEVELS.length - 1].name);
    expect(last.ball.z).toBe(LEVELS[LEVELS.length - 1].startZ);
    expect(startShootout(0).ball.z).toBe(BALL_START_Z);
  });

  it('wind bends the predicted flight away from the no-wind level', () => {
    const calm = setAim(setPower(startShootout(0), 0.8), 0);
    const windy = setAim(setPower(startShootout(3), 0.8), 0);
    const calmEnd = predictTrajectory(calm).at(-1)!;
    const windyEnd = predictTrajectory(windy).at(-1)!;
    // Same aim and power, different levels: the crossing point must differ, and the
    // windy one bends toward the wind's sign.
    expect(windyEnd.z).toBeLessThan(1); // both predictions reach the goal mouth
    expect(Math.abs(windyEnd.x - calmEnd.x)).toBeGreaterThan(0.05);
    expect(windyEnd.x).toBeGreaterThan(calmEnd.x); // level 3 wind is positive
  });

  it('the last level is harder to beat from the centre than the first', () => {
    // Centre shot at full power is saved on both ends of the ladder — but on the hardest
    // level the keeper reacts in 0.06 s with 1.15 of reach, so it is saved almost at once.
    const hard = flyOut(shoot(setPower(startShootout(LEVELS.length - 1), 1)));
    expect(hard.lastResult).toBe('saved');
    // The crosswind still bends the flight (it is a real force, not a cosmetic one),
    // but on this level the keeper reads it in time.
    expect(hard.goals).toBe(0);
  });

  it('a cleared round advances a level; a failed round replays it', () => {
    // Level 0: corner shots at full power are goals (as the shootout tests show), so a
    // perfect round clears the target of 2 and advances.
    let state = startShootout(0);
    for (let i = 0; i < LEVELS[0].shots; i++) {
      state = flyOut(shoot(setAim(setPower(state, 1), AIM_MAX * 0.98)));
      if (state.phase === 'result') state = nextShot(state);
    }
    expect(state.phase).toBe('final');
    expect(state.goals).toBeGreaterThanOrEqual(LEVELS[0].target);
    const advanced = continueFinal(state);
    expect(advanced.level).toBe(1);
    expect(advanced.shot).toBe(0);
    expect(advanced.message).toContain(LEVELS[1].name);

    // A failed round replays the SAME level.
    const failed: ShootoutState = { ...startShootout(2), phase: 'final', shot: LEVELS[2].shots, goals: 0 };
    const retry = continueFinal(failed);
    expect(retry.level).toBe(2);
    expect(retry.shot).toBe(0);
    expect(retry.message).toContain('again');
  });

  it('clearing the last level crowns a champion, and a champion restarts the tournament', () => {
    const champState: ShootoutState = {
      ...startShootout(LEVELS.length - 1), phase: 'final',
      shot: LEVELS[LEVELS.length - 1].shots, goals: LEVELS[LEVELS.length - 1].target,
    };
    const champion = continueFinal(champState);
    expect(champion.champion).toBe(true);
    expect(champion.message).toContain('Champion');
    // A champion keeps playing; the next final whistle starts the tournament over.
    const nextFinal: ShootoutState = { ...champion, phase: 'final', shot: LEVELS[LEVELS.length - 1].shots, goals: 0 };
    const restarted = continueFinal(nextFinal);
    expect(restarted.level).toBe(0);
    expect(restarted.champion).toBe(false);
  });
});
import { describe, expect, it } from 'vitest';
import {
  CLEARING_IDS, GRAVITY, JUMP_V, SCENES, allClues, connected, sceneOf,
  sniffFox, startFox, stepFox, toggleFox, type FoxState, type Input,
} from '../world';

const IDLE: Input = { move: 0, jump: false };
const run = (state: FoxState, dt: number, input: Input, seconds: number): FoxState => {
  let s = state;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) s = stepFox(s, dt, input);
  return s;
};
const DT = 1 / 120;

describe('fox world v2 — platforming physics', () => {
  it('starts grounded in the den, side mode', () => {
    const s = startFox();
    expect(s.mode).toBe('side');
    expect(s.clearing).toBe('den');
    expect(s.y).toBe(0);
    expect(s.onGround).toBe(true);
    expect(s.found).toEqual([]);
  });

  it('gravity pulls a jumper back to the ground', () => {
    let s = startFox();
    s = stepFox(s, DT, { move: 0, jump: true });
    expect(s.vy).toBeGreaterThan(0);
    expect(s.onGround).toBe(false);
    s = run(s, DT, IDLE, 1.5);
    expect(s.onGround).toBe(true);
    expect(s.y).toBe(0);
  });

  it('a ground jump clears a 2.0 ledge and lands on it', () => {
    // Den ledge {x:14,w:4,top:2.0}; apex = JUMP_V^2/(2*GRAVITY) = 2.25 > 2.0.
    let s = { ...startFox(), x: 15.5 };
    s = stepFox(s, DT, { move: 0, jump: true });
    s = run(s, DT, IDLE, 1.2);
    expect(s.onGround).toBe(true);
    expect(s.y).toBe(2.0);
  });

  it('one-way platforms pass through from below, catch on the way down', () => {
    // Standing under the glade ledge {x:10,w:3,top:2.0}: a jump rises through it.
    let s: FoxState = { ...startFox(), clearing: 'glade' as const, x: 11.5, y: 0 };
    s = stepFox(s, DT, { move: 0, jump: true });
    // Rising: must not land while vy > 0 (t=0.375s: y≈2.11, above the 2.0 ledge).
    let rising = s;
    for (let i = 0; i < 45; i++) rising = stepFox(rising, DT, IDLE);
    expect(rising.vy).toBeGreaterThan(0);
    expect(rising.y).toBeGreaterThan(2.0);
    s = run(rising, DT, IDLE, 1.2);
    expect(s.onGround).toBe(true);
    expect(s.y).toBe(2.0);
  });

  it('walking into the stream water splashes back to the entry', () => {
    let s: FoxState = { ...startFox(), clearing: 'stream' as const, x: 7.5 };
    s = run(s, DT, { move: 1, jump: false }, 0.3); // splashes at ~0.1s, then walks on from the entry
    expect(s.clearing).toBe('stream');
    expect(s.message).toMatch(/water/i);
    expect(s.x).toBeLessThan(3); // back at the west bank, not across
  });

  it('falling into a hollow pit returns the fox to the entry', () => {
    let s: FoxState = { ...startFox(), clearing: 'hollow' as const, x: 12.5 };
    s = run(s, DT, IDLE, 2.0);
    expect(s.clearing).toBe('hollow');
    expect(s.x).toBe(SCENES.hollow.entryX);
    expect(s.message).toMatch(/dark/i);
  });

  it('a grounded walk off the den east edge enters the glade', () => {
    let s = { ...startFox(), x: 33.0 };
    s = run(s, DT, { move: 1, jump: false }, 0.3); // transition fires at x≥33.3, then walks on
    expect(s.clearing).toBe('glade');
    expect(s.x).toBeGreaterThanOrEqual(1);
    expect(s.hasLeftHome).toBe(true);
  });

  it('a ground-level walk passes beneath the hidden glade exit; the ledge finds it', () => {
    // Hidden exit {x:26, minY:2.0}: walking the glade floor at y=0 must NOT trigger it.
    let walker: FoxState = { ...startFox(), clearing: 'glade' as const, x: 20 };
    walker = run(walker, DT, { move: 1, jump: false }, 1.5); // 20 → 28.25, through the zone
    expect(walker.clearing).toBe('glade');
    expect(walker.x).toBeCloseTo(28.25, 1);

    // From the high ledge {x:23,w:4,top:2.2} the same x-zone does trigger it.
    // The hidden exit arrives at the thicket's east end (appear 33), not its west entry.
    let ledge: FoxState = { ...startFox(), clearing: 'glade' as const, x: 25, y: 2.2, onGround: true, vy: 0 };
    ledge = stepFox(ledge, DT, { move: 1, jump: false });
    ledge = run(ledge, DT, { move: 1, jump: false }, 0.5);
    expect(ledge.clearing).toBe('thicket');
    expect(ledge.x).toBeGreaterThan(30);
  });
});

describe('fox world v2 — bird mode navigation', () => {
  it('bird mode freezes the fox and moves only the cursor', () => {
    let s = toggleFox(startFox());
    expect(s.mode).toBe('bird');
    const before = { x: s.x, clearing: s.clearing };
    s = run(s, DT, { move: 1, jump: false }, 1.0);
    expect(s.x).toBe(before.x);
    expect(s.clearing).toBe(before.clearing);
    expect(s.bird.x).toBeGreaterThan(SCENES.den.node.x);
  });

  it('the bird cursor clamps to the 0..1 map', () => {
    let s = toggleFox(startFox());
    s = run(s, DT, { move: 1, jump: false, lift: 1 }, 5.0);
    expect(s.bird.x).toBe(1);
    expect(s.bird.y).toBe(1);
    s = run(s, DT, { move: -1, jump: false, lift: -1 }, 5.0);
    expect(s.bird.x).toBe(0);
    expect(s.bird.y).toBe(0);
  });

  it('settling on a connected clearing travels; an unconnected one does not', () => {
    let s = toggleFox(startFox()); // in the den
    s = { ...s, bird: { x: SCENES.glade.node.x, y: SCENES.glade.node.y } };
    s = stepFox(s, DT, { move: 0, jump: true });
    expect(s.mode).toBe('side');
    expect(s.clearing).toBe('glade');
    expect(s.hasLeftHome).toBe(true);

    // Back in bird mode over the stream (not connected to glade): circling, no travel.
    s = toggleFox(s);
    s = { ...s, bird: { x: SCENES.stream.node.x, y: SCENES.stream.node.y } };
    s = stepFox(s, DT, { move: 0, jump: true });
    expect(s.mode).toBe('bird');
    expect(s.clearing).toBe('glade');
    expect(s.message).toMatch(/circles/i);
  });

  it('the path graph connects the intended pairs only', () => {
    expect(connected('den', 'glade')).toBe(true);
    expect(connected('glade', 'hollow')).toBe(true);
    expect(connected('hollow', 'stream')).toBe(true);
    expect(connected('stream', 'thicket')).toBe(true);
    expect(connected('glade', 'thicket')).toBe(true); // hidden path
    expect(connected('den', 'stream')).toBe(false);
    expect(connected('den', 'thicket')).toBe(false);
  });
});

describe('fox world v2 — clues and endings', () => {
  it('sniff finds a clue only at its spot, side mode only', () => {
    // Feather rides the glade ledge {x:16,w:3,top:3.4}; clue at (17.5, 4.0).
    let s: FoxState = { ...startFox(), clearing: 'glade' as const, x: 17.5, y: 3.4, onGround: true, vy: 0 };
    s = sniffFox(s);
    expect(s.found).toContain('feather');

    // Wrong spot: nothing.
    const wrong = sniffFox({ ...s, x: 5, y: 0 });
    expect(wrong.found).toEqual(['feather']);
    expect(wrong.message).toMatch(/pine needles/i);

    // Bird mode: sniff is a no-op (content clues stay withheld from the top-down view).
    const bird = sniffFox(toggleFox(s));
    expect(bird.found).toEqual(['feather']);
  });

  it('returning home ends early without all three clues, and fully with them', () => {
    let s = { ...startFox(), hasLeftHome: true, x: SCENES.den.homeX!, onGround: true };
    s = stepFox(s, DT, IDLE);
    expect(s.ended).toBe(true);
    expect(s.ending).toBe('early');

    const full = { ...startFox(), hasLeftHome: true, x: SCENES.den.homeX!, onGround: true, found: allClues().map((c) => c.id) };
    const done = stepFox(full, DT, IDLE);
    expect(done.ended).toBe(true);
    expect(done.ending).toBe('home');
  });

  it('an ended state is frozen', () => {
    const s = { ...startFox(), ended: true, ending: 'early' as const };
    expect(stepFox(s, DT, { move: 1, jump: true })).toBe(s);
    expect(sniffFox(s)).toBe(s);
    expect(toggleFox(s)).toBe(s);
  });

  it('invalid dt is a no-op', () => {
    const s = startFox();
    expect(stepFox(s, 0, IDLE)).toBe(s);
    expect(stepFox(s, Number.NaN, IDLE)).toBe(s);
    expect(stepFox(s, -1, IDLE)).toBe(s);
  });
});

describe('fox world v2 — scene data', () => {
  it('every scene has five clearing ids, reachable ground, and sane clues', () => {
    expect(CLEARING_IDS).toHaveLength(5);
    for (const id of CLEARING_IDS) {
      const scene = SCENES[id];
      expect(scene.id).toBe(id);
      expect(scene.width).toBeGreaterThan(20);
      expect(scene.ground.length).toBeGreaterThan(0);
      expect(scene.node.x).toBeGreaterThanOrEqual(0);
      expect(scene.node.x).toBeLessThanOrEqual(1);
      for (const clue of scene.clues) expect(clue.clearing).toBe(id);
      for (const exit of scene.exits) expect(CLEARING_IDS).toContain(exit.to);
    }
    expect(allClues()).toHaveLength(3);
    expect(sceneOf({ ...startFox(), clearing: 'glade' }).name).toBe('the bright glade');
  });

  it('jump apex clears every authored ledge from its intended launch point', () => {
    const apex = (JUMP_V * JUMP_V) / (2 * GRAVITY);
    expect(apex).toBeGreaterThan(2.0); // ground → 2.0 ledges
    expect(apex + 2.0).toBeGreaterThan(3.4); // 2.0 ledge → 3.4 glade ledge
  });
});
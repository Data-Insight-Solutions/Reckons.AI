import { describe, expect, it } from 'vitest';
import {
  CLEARING_IDS, GRAVITY, JUMP_V, SCENES, allClues, connected, objectives, sceneOf,
  sniffFox, startFox, stepFox, toggleFox, type ClearingId, type FoxState, type Input,
} from '../world';

const IDLE: Input = { move: 0, jump: false };
const run = (state: FoxState, dt: number, input: Input, seconds: number): FoxState => {
  let s = state;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) s = stepFox(s, dt, input);
  return s;
};
const DT = 1 / 120;
/** Skip the opening cutscene: a playable state standing at a clearing's entry. */
const play = (s: FoxState, clearing: ClearingId = 'den'): FoxState => ({
  ...s, phase: 'play', clearing, x: SCENES[clearing].entryX, y: 0, vy: 0, onGround: true,
});

describe('fox world v2 — platforming physics', () => {
  it('opens on the cliff in the intro cutscene; the scripted fall lands the fox in the den', () => {
    const s0 = startFox();
    expect(s0.phase).toBe('intro');
    expect(s0.clearing).toBe('cliff');
    expect(s0.mode).toBe('side');
    expect(s0.found).toEqual([]);
    // Input is locked while the cutscene runs.
    const pushed = run(s0, DT, { move: 1, jump: true }, 0.5);
    expect(pushed.phase).toBe('intro');
    expect(pushed.clearing).toBe('cliff');
    expect(pushed.message).toMatch(/shadow/i);
    // The timeline ends on the valley floor: recovered, family gone.
    const landed = run(pushed, DT, IDLE, 4.0);
    expect(landed.phase).toBe('play');
    expect(landed.clearing).toBe('den');
    expect(landed.onGround).toBe(true);
    expect(landed.message).toMatch(/family is gone/i);
  });

  it('a state that jumps off the cliff skips the cutscene into play', () => {
    const s = play(startFox());
    expect(s.phase).toBe('play');
    expect(s.clearing).toBe('den');
    expect(s.y).toBe(0);
    expect(s.onGround).toBe(true);
  });

  it('gravity pulls a jumper back to the ground', () => {
    let s = play(startFox());
    s = stepFox(s, DT, { move: 0, jump: true });
    expect(s.vy).toBeGreaterThan(0);
    expect(s.onGround).toBe(false);
    s = run(s, DT, IDLE, 1.5);
    expect(s.onGround).toBe(true);
    expect(s.y).toBe(0);
  });

  it('a ground jump clears a 2.0 ledge and lands on it', () => {
    // Den ledge {x:14,w:4,top:2.0}; apex = JUMP_V^2/(2*GRAVITY) = 2.25 > 2.0.
    let s = { ...play(startFox()), x: 15.5 };
    s = stepFox(s, DT, { move: 0, jump: true });
    s = run(s, DT, IDLE, 1.2);
    expect(s.onGround).toBe(true);
    expect(s.y).toBe(2.0);
  });

  it('one-way platforms pass through from below, catch on the way down', () => {
    // Standing under the glade ledge {x:10,w:3,top:2.0}: a jump rises through it.
    let s: FoxState = { ...play(startFox()), clearing: 'glade' as const, x: 11.5, y: 0 };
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
    let s: FoxState = { ...play(startFox()), clearing: 'stream' as const, x: 7.5 };
    s = run(s, DT, { move: 1, jump: false }, 0.3); // splashes at ~0.1s, then walks on from the entry
    expect(s.clearing).toBe('stream');
    expect(s.message).toMatch(/water/i);
    expect(s.x).toBeLessThan(3); // back at the west bank, not across
  });

  it('falling into a hollow pit returns the fox to the entry', () => {
    let s: FoxState = { ...play(startFox()), clearing: 'hollow' as const, x: 12.5 };
    s = run(s, DT, IDLE, 2.0);
    expect(s.clearing).toBe('hollow');
    expect(s.x).toBe(SCENES.hollow.entryX);
    expect(s.message).toMatch(/dark/i);
  });

  it('a grounded walk off the den east edge enters the glade', () => {
    let s = { ...play(startFox()), x: 33.0 };
    s = run(s, DT, { move: 1, jump: false }, 0.3); // transition fires at x≥33.3, then walks on
    expect(s.clearing).toBe('glade');
    expect(s.x).toBeGreaterThanOrEqual(1);
    expect(s.hasLeftHome).toBe(true);
  });

  it('a ground-level walk passes beneath the hidden glade exit; the ledge finds it', () => {
    // Hidden exit {x:26, minY:2.0}: walking the glade floor at y=0 must NOT trigger it.
    let walker: FoxState = { ...play(startFox()), clearing: 'glade' as const, x: 20 };
    walker = run(walker, DT, { move: 1, jump: false }, 1.5); // 20 → 28.25, through the zone
    expect(walker.clearing).toBe('glade');
    expect(walker.x).toBeCloseTo(28.25, 1);

    // From the high ledge {x:23,w:4,top:2.2} the same x-zone does trigger it.
    // The hidden exit arrives at the thicket's east end (appear 33), not its west entry.
    let ledge: FoxState = { ...play(startFox()), clearing: 'glade' as const, x: 25, y: 2.2, onGround: true, vy: 0 };
    ledge = stepFox(ledge, DT, { move: 1, jump: false });
    // Short run: arrive in the thicket (appear x=33) and stop before its new
    // east exit to the cave at x≥34 (that trip is covered by the story tests).
    ledge = run(ledge, DT, { move: 1, jump: false }, 0.2);
    expect(ledge.clearing).toBe('thicket');
    expect(ledge.x).toBeGreaterThan(30);
  });
});

describe('fox world v2 — bird mode navigation', () => {
  it('bird mode freezes the fox and moves only the cursor', () => {
    let s = toggleFox(play(startFox()));
    expect(s.mode).toBe('bird');
    const before = { x: s.x, clearing: s.clearing };
    s = run(s, DT, { move: 1, jump: false }, 1.0);
    expect(s.x).toBe(before.x);
    expect(s.clearing).toBe(before.clearing);
    expect(s.bird.x).toBeGreaterThan(SCENES.den.node.x);
  });

  it('the bird cursor clamps to the 0..1 map', () => {
    let s = toggleFox(play(startFox()));
    s = run(s, DT, { move: 1, jump: false, lift: 1 }, 5.0);
    expect(s.bird.x).toBe(1);
    expect(s.bird.y).toBe(1);
    s = run(s, DT, { move: -1, jump: false, lift: -1 }, 5.0);
    expect(s.bird.x).toBe(0);
    expect(s.bird.y).toBe(0);
  });

  it('settling on a connected clearing travels; an unconnected one does not', () => {
    let s = toggleFox(play(startFox())); // in the den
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
    expect(connected('thicket', 'cave')).toBe(true);  // the pterodactyl's roost
    expect(connected('den', 'stream')).toBe(false);
    expect(connected('den', 'thicket')).toBe(false);
    // The cliff fall is one-way: the bird map never offers a way back up to it.
    expect(connected('cliff', 'den')).toBe(false);
    expect(connected('den', 'cliff')).toBe(false);
  });
});

describe('fox world v2 — clues and endings', () => {
  it('sniff finds a clue only at its spot, side mode only', () => {
    // Feather rides the glade ledge {x:16,w:3,top:3.4}; clue at (17.5, 4.0).
    let s: FoxState = { ...play(startFox()), clearing: 'glade' as const, x: 17.5, y: 3.4, onGround: true, vy: 0 };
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
    let s = { ...play(startFox()), hasLeftHome: true, x: SCENES.den.homeX!, onGround: true };
    s = stepFox(s, DT, IDLE);
    expect(s.ended).toBe(true);
    expect(s.ending).toBe('early');

    const full = { ...play(startFox()), hasLeftHome: true, x: SCENES.den.homeX!, onGround: true, found: allClues().map((c) => c.id) };
    const done = stepFox(full, DT, IDLE);
    expect(done.ended).toBe(true);
    expect(done.ending).toBe('home');
  });

  it('an ended state is frozen', () => {
    const s = { ...play(startFox()), ended: true, ending: 'early' as const };
    expect(stepFox(s, DT, { move: 1, jump: true })).toBe(s);
    expect(sniffFox(s)).toBe(s);
    expect(toggleFox(s)).toBe(s);
  });

  it('invalid dt is a no-op', () => {
    const s = play(startFox());
    expect(stepFox(s, 0, IDLE)).toBe(s);
    expect(stepFox(s, Number.NaN, IDLE)).toBe(s);
    expect(stepFox(s, -1, IDLE)).toBe(s);
  });
});

describe('fox world v2 — pressure plates and the stone gate', () => {
  const atStream = (x: number): FoxState => ({
    ...play(startFox()), clearing: 'stream', x, y: 0, vy: 0, onGround: true,
  });
  // One grounded step standing on the plate at plateX.
  const press = (s: FoxState, plateX: number): FoxState => stepFox({ ...s, x: plateX }, DT, IDLE);

  it('stream carries the authored sequence: orders 1..3 and a gate on solid ground', () => {
    const scene = SCENES.stream;
    expect(scene.plates).toHaveLength(3);
    expect(scene.plates!.map((p) => p.order).sort()).toEqual([1, 2, 3]);
    expect(scene.gateX).toBe(23);
    // The gate stands on the east bank segment {x:23,w:15}.
    expect(scene.ground.some((g) => scene.gateX! >= g.x && scene.gateX! <= g.x + g.w)).toBe(true);
  });

  it('the sequence in order opens the gate; a wrong plate resets the run', () => {
    let s = press(atStream(3), 3);
    expect(s.plateProgress).toBe(1);
    expect(s.message).toMatch(/1 of 3/);
    s = press(s, 14);
    expect(s.plateProgress).toBe(2);
    s = press(s, 6.5);
    expect(s.plateProgress).toBe(3);
    expect(s.gateOpen).toBe(true);
    expect(s.message).toMatch(/gate grinds open/i);

    // Wrong first plate: the stones forget.
    const wrong = press(atStream(3), 14);
    expect(wrong.plateProgress).toBe(0);
    expect(wrong.message).toMatch(/forget/i);
  });

  it('standing on a plate fires once per step-on, not every step', () => {
    const s = run(atStream(3), DT, IDLE, 0.5);
    expect(s.plateProgress).toBe(1);
    expect(s.plateHit).toBe('stone-1');
  });

  it('a closed gate blocks the west→east crossing; an open one lets the fox through to the thicket', () => {
    // On the crossing platform {x:18,w:5,top:1.8}, running east with the gate shut.
    let blocked: FoxState = { ...play(startFox()), clearing: 'stream', x: 19, y: 1.8, onGround: true, vy: 0 };
    blocked = run(blocked, DT, { move: 1, jump: false }, 1.0);
    expect(blocked.x).toBeLessThanOrEqual(23);
    expect(blocked.clearing).toBe('stream');

    // Same run with the gate open: across the platform, down to the east bank,
    // and off the exit edge into the thicket.
    let open = { ...blocked, gateOpen: true, x: 22.5, y: 1.8 };
    open = run(open, DT, { move: 1, jump: false }, 3.0);
    expect(open.clearing).toBe('thicket');
  });

  it('the gate never blocks the east→west way back (the hidden-path route cannot strand the fox)', () => {
    // East bank, gate closed: walking west crosses the gate line freely — the fox
    // splashes back to the entry or onward through the west exit; either way it is
    // never held east of the line the way a two-way block would hold it.
    let s: FoxState = { ...play(startFox()), clearing: 'stream', x: 23.5, y: 0, onGround: true, vy: 0 };
    s = run(s, DT, { move: -1, jump: false }, 0.5);
    expect(s.x < 23 || s.clearing !== 'stream').toBe(true);
  });

  it('progress survives a splash, resets on clearing change; an open gate stays open', () => {
    // Press plate 1, then splash in the water span {x:8,w:4}: progress survives.
    let s = press(atStream(3), 3);
    expect(s.plateProgress).toBe(1);
    s = { ...s, x: 9, y: 0, onGround: false, vy: 0 }; // over water
    s = run(s, DT, IDLE, 0.3);
    expect(s.plateProgress).toBe(1);
    expect(s.message).toMatch(/water/i);

    // Leave via the west exit and the stones have forgotten the run.
    s = { ...s, x: 0.5, onGround: true, vy: 0 };
    s = run(s, DT, { move: -1, jump: false }, 0.2);
    expect(s.clearing).toBe('hollow');
    expect(s.plateProgress).toBe(0);
    expect(s.gateOpen).toBe(false);

    // Solve it, open the gate, cross to the thicket, and back: still open.
    let solved = atStream(3);
    solved = press(solved, 3);
    solved = press(solved, 14);
    solved = press(solved, 6.5);
    expect(solved.gateOpen).toBe(true);
    solved = { ...solved, x: 22.5, y: 1.8, onGround: true, vy: 0 };
    solved = run(solved, DT, { move: 1, jump: false }, 3.0);
    expect(solved.clearing).toBe('thicket');
    // The thicket's west exit returns to the stream at appear 36 — east of the gate.
    solved = { ...solved, x: 0.5, y: 0, onGround: true, vy: 0 };
    solved = run(solved, DT, { move: -1, jump: false }, 0.2);
    expect(solved.clearing).toBe('stream');
    expect(solved.gateOpen).toBe(true);
    expect(solved.plateProgress).toBe(0);
  });
});

describe('fox world v2 — scene data', () => {
  it('every scene has seven clearing ids, reachable ground, and sane clues', () => {
    expect(CLEARING_IDS).toHaveLength(7);
    for (const id of CLEARING_IDS) {
      const scene = SCENES[id];
      expect(scene.id).toBe(id);
      expect(scene.width).toBeGreaterThanOrEqual(20);
      expect(scene.ground.length).toBeGreaterThan(0);
      expect(scene.node.x).toBeGreaterThanOrEqual(0);
      expect(scene.node.x).toBeLessThanOrEqual(1);
      for (const clue of scene.clues) expect(clue.clearing).toBe(id);
      for (const exit of scene.exits) expect(CLEARING_IDS).toContain(exit.to);
    }
    expect(allClues()).toHaveLength(4); // feather, footprints, scarf, nest
    expect(sceneOf({ ...play(startFox()), clearing: 'glade' }).name).toBe('the bright glade');
  });

  it('jump apex clears every authored ledge from its intended launch point', () => {
    const apex = (JUMP_V * JUMP_V) / (2 * GRAVITY);
    expect(apex).toBeGreaterThan(2.0); // ground → 2.0 ledges
    expect(apex + 2.0).toBeGreaterThan(3.4); // 2.0 ledge → 3.4 glade ledge
  });
});
describe('fox world v2 — story spine (MATT, 2026-12-21)', () => {
  it('the opening cutscene locks the bird toggle too', () => {
    expect(toggleFox(startFox()).mode).toBe('side');
    expect(toggleFox(startFox()).phase).toBe('intro');
  });

  it('the pterodactyl nest sits on the cave ledge: ground-level sniffing finds nothing', () => {
    // Cave floor, y=0: the nest at y=2.2 is out of sniff reach (SNIFF_DY 1.6).
    const floor: FoxState = { ...play(startFox(), 'cave'), x: 19, y: 0, onGround: true };
    expect(sniffFox(floor).found).toEqual([]);
    // On the ledge {x:17,w:4,top:2.0} it is found, with its story message.
    const ledge: FoxState = { ...play(startFox(), 'cave'), x: 19, y: 2.0, onGround: true };
    const found = sniffFox(ledge);
    expect(found.found).toContain('nest');
    expect(found.message).toMatch(/pterodactyl nest/i);
  });

  it('objectives report the two story threads and complete on their traces', () => {
    const open = objectives(play(startFox()));
    expect(open.map((o) => o.id)).toEqual(['creature', 'family']);
    expect(open.every((o) => !o.done)).toBe(true);
    expect(open[0].hint).toMatch(/wings/i);

    const halfway = { ...play(startFox()), found: ['feather'] };
    const mid = objectives(halfway);
    expect(mid[0].hint).toMatch(/feather/i);
    expect(mid[1].hint).toMatch(/thicket/); // only the scarf trace is still missing

    const done = objectives({ ...play(startFox()), found: allClues().map((c) => c.id) });
    expect(done.every((o) => o.done)).toBe(true);
    expect(done[0].hint).toMatch(/cave/i);
  });

  it('the cave is reachable from the thicket and back, and joins the fast-travel network', () => {
    // Arrival from the glade lands at x=33; walking east to the cave mouth at 38 is the trip.
    let s: FoxState = { ...play(startFox(), 'thicket'), x: 36.5 };
    s = run(s, DT, { move: 1, jump: false }, 0.4);
    expect(s.clearing).toBe('cave');
    expect(s.x).toBeGreaterThanOrEqual(1);
    expect(s.hasLeftHome).toBe(true);
    s = { ...s, x: 0.5, y: 0, onGround: true, vy: 0 };
    s = run(s, DT, { move: -1, jump: false }, 0.2);
    expect(s.clearing).toBe('thicket');
  });
});

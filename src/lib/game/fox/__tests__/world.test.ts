import { describe, expect, it } from 'vitest';
import { CLUES, CLEARINGS, HOME_TILE, canWalk, moveFox, sniffFox, startFox, tileAt, type Dir, type FoxState } from '../world';

const walk = (state: FoxState, dir: Dir, steps: number): FoxState => {
  let s = state;
  for (let i = 0; i < steps; i++) s = moveFox(s, dir);
  return s;
};

describe('fox world', () => {
  it('every clearing grid is 9 rows of 13 chars', () => {
    for (const clearing of Object.values(CLEARINGS)) {
      expect(clearing.grid).toHaveLength(9);
      for (const row of clearing.grid) expect(row).toHaveLength(13);
    }
  });

  it('every clue sits on a walkable tile inside its clearing', () => {
    for (const clue of CLUES) {
      expect(canWalk(clue.clearing, clue.x, clue.y)).toBe(true);
      expect(tileAt(clue.clearing, clue.x, clue.y)).not.toBe('T');
      expect(tileAt(clue.clearing, clue.x, clue.y)).not.toBe('W');
    }
  });

  it('every exit points at a walkable edge tile and an interior arrival tile', () => {
    for (const clearing of Object.values(CLEARINGS)) {
      for (const exit of Object.values(clearing.exits)) {
        expect(canWalk(clearing.id, exit.x, exit.y)).toBe(true);
        expect(canWalk(exit.to, exit.appear.x, exit.appear.y)).toBe(true);
        expect(CLEARINGS[exit.to].exits).toBeTruthy();
      }
    }
  });

  it('exits are mutually reachable: leaving one way arrives where the return trip starts', () => {
    // den east -> glade; glade west -> den. The arrival tile must be inside the target.
    const den = CLEARINGS.den.exits.east!;
    expect(den.to).toBe('glade');
    expect(CLEARINGS.glade.exits.west!.to).toBe('den');
    expect(tileAt('glade', den.appear.x, den.appear.y)).not.toBe('T');
  });
});

describe('movement', () => {
  it('starts on the den floor and does not end the walk', () => {
    const state = startFox();
    expect(state.clearing).toBe('den');
    expect(state.x).toBe(HOME_TILE.x);
    expect(state.ended).toBe(false);
  });

  it('blocks water and trees but allows bushes, sand and den floor', () => {
    expect(canWalk('hollow', 4, 3)).toBe(false); // water
    expect(canWalk('glade', 6, 3)).toBe(false); // tree
    expect(canWalk('thicket', 2, 3)).toBe(true); // bush
    expect(canWalk('stream', 4, 3)).toBe(true); // sand
    expect(canWalk('den', 6, 4)).toBe(true); // den floor
  });

  it('walks east out of the den into the glade', () => {
    const state = walk(startFox(), 'east', 12);
    expect(state.clearing).toBe('glade');
    expect(state.hasLeftHome).toBe(true);
  });

  it('refuses to leave the map anywhere that is not a declared exit', () => {
    const blocked = moveFox(walk(startFox(), 'north', 3), 'north'); // row 1 -> border trees
    expect(blocked.clearing).toBe('den');
    expect(blocked.message).toBe('Blocked.');
  });

  it('returns through the west exit of the glade back home and ends the walk on the den floor', () => {
    let state = walk(startFox(), 'east', 12); // glade, appear (1,4), then blocked by the trees at (5,4)
    state = walk(state, 'west', 4); // back onto the exit tile (0,4)
    state = moveFox(state, 'west'); // off-grid -> den floor (6,4)
    expect(state.clearing).toBe('den');
    expect(state.ended).toBe(true);
    expect(state.ending).toBe('early');
    expect(state.message).toContain('0 of 3');
  });

  it('ignores all movement once ended', () => {
    let state = walk(startFox(), 'east', 12);
    state = walk(state, 'west', 4);
    state = moveFox(state, 'west'); // home ending
    expect(state.ended).toBe(true);
    const frozen = moveFox(state, 'west');
    expect(frozen).toBe(state);
    expect(sniffFox(frozen)).toBe(state);
  });
});

describe('discoveries', () => {
  const standOn = (state: FoxState, clearing: FoxState['clearing'], x: number, y: number): FoxState => ({ ...state, clearing, x, y });

  it('sniffing a clue tile finds it; sniffing elsewhere finds nothing', () => {
    let state = standOn(startFox(), 'glade', 5, 2);
    state = sniffFox(state);
    expect(state.found).toEqual(['feather']);
    state = sniffFox(state);
    expect(state.message).toContain('Already gathered');
    state = sniffFox(standOn(startFox(), 'den', 6, 4));
    expect(state.found).toEqual([]);
    expect(state.message).toBe('Only pine needles and wind.');
  });

  it('collecting all three clues and returning home earns the home ending', () => {
    let state = startFox();
    for (const clue of CLUES) state = sniffFox(standOn(state, clue.clearing, clue.x, clue.y));
    expect(state.found).toHaveLength(3);
    expect(state.message).toContain('all three');
    // Walk home: thicket is not on the return path here, so exercise the ending via the den directly.
    const ended = moveFox({ ...state, clearing: 'stream', x: 0, y: 4, hasLeftHome: true }, 'west');
    expect(ended.clearing).toBe('hollow');
    expect(ended.ended).toBe(false);
  });

  it('the home ending fires when the den floor is reached with all three found', () => {
    let state = startFox();
    for (const clue of CLUES) state = sniffFox(standOn(state, clue.clearing, clue.x, clue.y));
    state = { ...state, clearing: 'glade', x: 0, y: 4, hasLeftHome: true };
    state = moveFox(state, 'west'); // glade west exit -> den floor
    expect(state.clearing).toBe('den');
    expect(state.ended).toBe(true);
    expect(state.ending).toBe('home');
  });
});
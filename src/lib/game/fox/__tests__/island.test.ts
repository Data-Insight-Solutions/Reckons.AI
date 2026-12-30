import { describe, expect, it } from 'vitest';
import {
  BOUNDS, BRIDGE, BURIED, DOOR, ECHO, LONE_TREE, PAGES, PAGE_TEXT, PLACES, SMELL_REACH, callIsland, digIsland, lampsLit, SMALL, sniffIsland, sparkles, traces, wayTo, SHADOW_TIP, STONES, STONE_ORDER, canStand, canStep, doorOpen, footing, heightAt, roundsMade,
  signFor, startIsland, stepIsland, type IslandState, type Spot,
} from '../island';

const DT = 1 / 30, CELL = 0.4;
const at = (i: number, j: number): Spot => ({ x: i * CELL, z: j * CELL });
const cell = (p: Spot) => [Math.round(p.x / CELL), Math.round(p.z / CELL)] as const;
/** The way on foot from one spot to another, as a person finds it: only over ground the rules allow. */
function route(from: Spot, to: Spot, bridge: boolean, avoid: Spot[] = []): Spot[] | null {
  const [si, sj] = cell(from), queue: [number, number][] = [[si, sj]], back = new Map<string, string | null>([[`${si},${sj}`, null]]);
  while (queue.length) {
    const [i, j] = queue.shift()!, here = at(i, j);
    if (Math.hypot(here.x - to.x, here.z - to.z) < 0.5) {
      const path: Spot[] = [to];
      for (let k: string | null = `${i},${j}`; k; k = back.get(k) ?? null) { const [a, b] = k.split(',').map(Number); path.unshift(at(a, b)); }
      return path;
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${i + di},${j + dj}`, next = at(i + di, j + dj), mid = { x: (here.x + next.x) / 2, z: (here.z + next.z) / 2 };
      if (back.has(key) || Math.abs(next.x) > BOUNDS.x || Math.abs(next.z) > BOUNDS.z) continue;
      if (avoid.some((a) => Math.hypot(a.x - next.x, a.z - next.z) < 1.1)) continue;
      if (canStep(here, mid, bridge) && canStep(mid, next, bridge)) { back.set(key, `${i},${j}`); queue.push([i + di, j + dj]); }
    }
  }
  return null;
}
function walk(s: IslandState, path: Spot[]): IslandState {
  for (const p of path) for (let n = 0; n < 60 && Math.hypot(p.x - s.at.x, p.z - s.at.z) > 0.12; n++) {
    const d = { x: p.x - s.at.x, z: p.z - s.at.z }, far = Math.hypot(d.x, d.z), push = Math.min(1, far * 6);
    s = stepIsland(s, DT, { x: (d.x / far) * push, z: (d.z / far) * push, sit: false });
  }
  return s;
}
function go(s: IslandState, to: Spot, avoid: Spot[] = []): IslandState {
  // Stepping off the stone it is on is no harm.
  const path = route(s.at, to, s.bridge, avoid.filter((a) => Math.hypot(a.x - s.at.x, a.z - s.at.z) > 1.1));
  if (!path) throw new Error(`no way to ${to.x}, ${to.z}`);
  return walk(s, path);
}
function sit(s: IslandState, seconds = 2) {
  for (let t = 0; t < seconds; t += DT) s = stepIsland(s, DT, { x: 0, z: 0, sit: true });
  return s;
}
const ring = (turns: number, way = 1) => Array.from({ length: Math.round(16 * turns) + 1 }, (_, i) => {
  const a = Math.PI / 2 + (way * i * Math.PI) / 8;
  return { x: LONE_TREE.x + Math.cos(a) * 1.5, z: LONE_TREE.z + Math.sin(a) * 1.5 };
});
const others = (m: string) => Object.entries(STONES).filter(([k]) => k !== m).map(([, p]) => p);
const rest = (s: IslandState, seconds: number) => { for (let t = 0; t < seconds; t += DT) s = stepIsland(s, DT, { x: 0, z: 0, sit: false }); return s; };
const calls = (s: IslandState, n: number, wait = 1) => { for (let i = 0; i < n; i++) s = rest(callIsland(s), wait); return s; };
const crossed = () => sit(go(startIsland(), SHADOW_TIP));
const stones = (s: IslandState, order = STONE_ORDER) => order.reduce((now, m) => go(now, STONES[m], others(m)), s);

describe('the island', () => {
  it('has a channel nobody can cross until the stones come up', () => {
    expect(route(startIsland().at, DOOR, false)).toBeNull();
    for (const place of [...Object.values(PAGES), ...Object.values(STONES), ...Object.values(PLACES), ...Object.values(BURIED), ...Object.values(SMALL).map((c) => c.at), ECHO]) expect(route(startIsland().at, place, true), JSON.stringify(place)).not.toBeNull();
  });
  it('puts the shadow tip and every place on ground a fox can stand on', () => {
    for (const p of [SHADOW_TIP, ECHO, ...Object.values(PLACES), ...Object.values(BURIED), ...Object.values(PAGES), ...Object.values(STONES)]) expect(canStand(p, true)).toBe(true);
    expect(footing({ x: BRIDGE.x, z: 2.4 }, false)).toBeLessThan(0);
  });
  it('slips round a small rock when it walks straight at it', () => {
    let s: IslandState = { ...startIsland(), at: { x: LONE_TREE.x - 1.5, z: LONE_TREE.z + 0.02 } };
    for (let i = 0; i < 60; i++) s = stepIsland(s, DT, { x: 1, z: 0, sit: false });
    expect(s.at.x).toBeGreaterThan(LONE_TREE.x + 0.6);
  });
  it('hides the third page from this view, and only that one', () => {
    // Toward the viewer the line of sight climbs 0.8 for every 1 (island-scene.ts: VIEW_PITCH).
    const hidden = (p: Spot) => Array.from({ length: 60 }, (_, i) => 0.3 + i * 0.1).some((d) => heightAt(p.x, p.z + d) > heightAt(p.x, p.z) + 0.3 + d * 0.8);
    expect([hidden(PAGES.shadow), hidden(PAGES.stones), hidden(PAGES.round)]).toEqual([false, false, true]);
  });
});

describe('knowing is the key', () => {
  it('can be finished without reading a page', () => {
    let s = crossed();
    expect(s.bridge).toBe(true);
    s = stones(s);
    expect(s.stonesDone).toBe(true);
    // Coming up from the side undoes a quarter turn, so a little more than three.
    s = walk(go(s, ring(0)[0]), ring(3.5));
    expect(s.roundDone).toBe(true);
    expect(doorOpen(s)).toBe(false);
    s = calls(go(s, ECHO), 3);
    expect(lampsLit(s)).toEqual([true, true, true]);
    expect(doorOpen(s)).toBe(true);
    expect(s.pages).toEqual([]);
  });
  it('gives nothing but the page for finding a page', () => {
    const s = go(startIsland(), PAGES.shadow);
    expect(s.pages).toEqual(['shadow']);
    expect({ ...s, pages: [], message: '', at: 0, heading: 0, moving: 0, sinceCall: 99 }).toEqual({ ...startIsland(), pages: [], message: '', at: 0, heading: 0, moving: 0 });
  });
  it('keeps the channel shut for a fox that sits somewhere else, or only passes through the shadow', () => {
    expect(sit(startIsland(), 5).bridge).toBe(false);
    expect(go(go(startIsland(), SHADOW_TIP), PAGES.shadow).bridge).toBe(false);
  });
  it('starts the stones again after a wrong one', () => {
    const s = stones(crossed(), ['wave', 'leaf', 'peak']);
    expect(s.stones).toBe(0);
    expect(stones(s).stonesDone).toBe(true);
  });
  it('counts rounds either way, but not half of one and half back, and forgets them when the fox leaves', () => {
    const by = go(crossed(), ring(0)[0]);
    expect(walk(by, ring(3.1, -1)).roundDone).toBe(true);
    let s = by;
    for (let i = 0; i < 4; i++) s = walk(walk(s, ring(0.6)), ring(0.6).reverse());
    expect(roundsMade(s)).toBe(0);
    const two = walk(by, ring(2.1));
    expect(roundsMade(two)).toBe(2);
    expect(roundsMade(go(two, STONES.sun))).toBe(0);
  });
  it('stays shut at the door with one lamp', () => {
    expect(doorOpen(go(stones(crossed()), DOOR))).toBe(false);
  });
});

describe('nose, paws and voice', () => {
  const found = { pages: ['shadow', 'stones', 'round', 'call'] as IslandState['pages'], dug: ['call', 'ribbon', 'ball'] as IslandState['dug'] };
  it('smells the nearest thing not found yet, says which way, and stops once it is found', () => {
    let s = sniffIsland(startIsland());
    expect(s.message).toMatch(/^Old paper and salt\. .*north-east|^Old paper and salt\. .*east/);
    expect(s.scent?.to).toEqual(PAGES.shadow);
    s = sniffIsland(go(s, PAGES.shadow));
    expect(s.message).toMatch(/^Your mother/);
    const all = traces(s).length;
    s = digIsland(go(s, BURIED.ribbon));
    expect(s.dug).toEqual(['ribbon']);
    expect(traces(s)).toHaveLength(all - 1);
    expect(sniffIsland({ ...s, ...found }).message).toMatch(/Nothing of them/);
  });
  it('can follow its nose to every hidden thing', () => {
    let s = crossed();
    for (let i = 0; i < 20 && traces(s).length; i++) {
      s = sniffIsland(s);
      if (!s.scent) { if (!s.message.startsWith('Salt')) continue; s = go(s, PLACES.glade); continue; }
      const to = s.scent.to, under = traces(s).find((t) => t.at === to)!.under;
      s = go(s, to);
      if (under) s = rest(digIsland(s), 1.5);
    }
    expect(traces(s)).toEqual([]);
    expect([...s.pages].sort()).toEqual(['call', 'round', 'shadow', 'stones']);
  });
  it('gives a small clue for a small sparkle, once, before anything larger', () => {
    const at = { ...startIsland(), at: SMALL.tuft.at }, s = sniffIsland(at);
    expect(s.message).toBe(SMALL.tuft.told);
    expect(sparkles(at).filter((x) => x.size === 1)).toHaveLength(8);
    expect(sparkles(s).filter((x) => x.size === 1)).toHaveLength(7);
    expect(sniffIsland(s).message).not.toBe(SMALL.tuft.told);
  });
  it('shows a buried thing only after the nose has found it', () => {
    const at = { ...startIsland(), at: { x: BURIED.ribbon.x - 1.5, z: BURIED.ribbon.z }, pages: ['shadow' as const] };
    expect(sparkles(at).some((x) => x.at === BURIED.ribbon)).toBe(false);
    expect(sparkles(sniffIsland(at)).find((x) => x.at === BURIED.ribbon)?.size).toBe(2);
  });
  it('smells what the side view still hides', () => {
    expect(sniffIsland({ ...startIsland(), ...found }, [{ at: PLACES.den, smell: 'Wet wool' }]).message).toMatch(/^Wet wool/);
    expect(Math.hypot(startIsland().at.x - PLACES.cave.x, startIsland().at.z - PLACES.cave.z)).toBeGreaterThan(SMELL_REACH);
  });
  it('finds nothing by digging elsewhere, and holds still while it digs', () => {
    const s = digIsland(startIsland());
    expect([s.dug, s.pages, s.holes.length]).toEqual([[], [], 1]);
    expect(stepIsland(s, DT, { x: 1, z: 0, sit: false }).at).toEqual(s.at);
    expect(digIsland(s)).toBe(s);
  });
  it('is answered on the far shore only, three times running', () => {
    expect(calls(startIsland(), 4).callDone).toBe(false);
    const there = go(crossed(), ECHO);
    expect(calls(there, 2).callDone).toBe(false);
    expect(calls(there, 5, 6).callDone).toBe(false); // too slow: each is a first call again
    expect(calls(there, 3).callDone).toBe(true);
    expect(callIsland(startIsland()).message).toContain(`from the ${wayTo(startIsland().at, ECHO)}`);
  });
  it('names the eight ways as the screen shows them', () => {
    expect([[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, z]) => wayTo({ x: 0, z: 0 }, { x, z })))
      .toEqual(['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']);
  });
});

it('writes each letter with its own sign, so the pages can be worked out', () => {
  const signs = [...'abcdefghijklmnopqrstuvwxyz'].map((c) => JSON.stringify(signFor(c)));
  expect(new Set(signs).size).toBe(26);
  for (const text of Object.values(PAGE_TEXT)) expect(text).toMatch(/^[a-z ]+$/);
});

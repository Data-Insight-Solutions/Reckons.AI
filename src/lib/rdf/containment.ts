/**
 * F287.2 — tree containment, as pure functions.
 *
 * The tree layout reads its edges from a list of containment predicates, each recorded with the
 * DIRECTION it reads in:
 *
 *   'up'   — the subject sits inside the object, so the object is the parent
 *            (skos:broader, part-of, depends-on: the last the same way `hierarchy.ts` treats it —
 *            `A depends-on B` names B as the prerequisite, and the prerequisite is the parent)
 *   'down' — the object sits inside the subject, so the subject is the parent
 *            (has-part, has-phase)
 *
 * No fact is written to make a tree: these functions only read facts already stated.
 * Cycles are broken at one reported edge, never drawn as a tangle.
 */

import type { Statement } from './types';

export type ContainmentDirection = 'up' | 'down';

export interface ContainmentPredicate {
  predicate: string;
  direction: ContainmentDirection;
}

const KPRED = 'urn:kbase:predicate/';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

export const CONTAINMENT_DEFAULTS: ContainmentPredicate[] = [
  { predicate: `${SKOS}broader`, direction: 'up' },
  { predicate: `${KPRED}part-of`, direction: 'up' },
  { predicate: `${KPRED}depends-on`, direction: 'up' },
  { predicate: `${KPRED}has-part`, direction: 'down' },
  { predicate: `${KPRED}has-phase`, direction: 'down' },
];

export interface ContainmentEdge {
  /** The thing placed lower in the tree. */
  child: string;
  /** The thing it is stated to sit inside. */
  parent: string;
  /** The predicate that stated it. */
  predicate: string;
}

function isLive(f: Statement) {
  return f.status !== 'rejected' && f.status !== 'superseded';
}

/**
 * Read every live fact whose predicate is on the list into a directed edge with direction applied.
 * Facts whose subject or object is not an IRI cannot place anything and are skipped.
 */
export function containmentEdges(
  facts: Statement[],
  predicates: ContainmentPredicate[] = CONTAINMENT_DEFAULTS,
): ContainmentEdge[] {
  const edges: ContainmentEdge[] = [];
  for (const f of facts) {
    if (!isLive(f) || f.s.kind !== 'iri' || f.o.kind !== 'iri') continue;
    const spec = predicates.find(d => d.predicate === f.p.value);
    if (!spec) continue;
    edges.push(
      spec.direction === 'up'
        ? { child: f.s.value, parent: f.o.value, predicate: f.p.value }
        : { child: f.o.value, parent: f.s.value, predicate: f.p.value },
    );
  }
  return edges;
}

/** Deterministic edge order: child, then parent, then predicate. */
function compareEdges(a: ContainmentEdge, b: ContainmentEdge): number {
  return a.child.localeCompare(b.child)
    || a.parent.localeCompare(b.parent)
    || a.predicate.localeCompare(b.predicate);
}

/**
 * Find one directed cycle among the edges (child → parent), or null when there is none.
 *
 * Iterative depth-first search with white/grey/black colouring, so a long chain of parents cannot
 * overflow the call stack the way a recursive walk would on an imported taxonomy.
 */
function findCycle(edges: ContainmentEdge[]): ContainmentEdge[] | null {
  const adj = new Map<string, ContainmentEdge[]>();
  for (const e of edges) {
    const list = adj.get(e.child) ?? [];
    list.push(e);
    adj.set(e.child, list);
  }

  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const colour = new Map<string, number>();

  interface Frame { node: string; nextIdx: number; incoming: ContainmentEdge | null }

  for (const start of [...adj.keys()].sort()) {
    if ((colour.get(start) ?? WHITE) !== WHITE) continue;
    const stack: Frame[] = [{ node: start, nextIdx: 0, incoming: null }];
    colour.set(start, GREY);

    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const out = adj.get(frame.node) ?? [];
      if (frame.nextIdx >= out.length) {
        stack.pop();
        colour.set(frame.node, BLACK);
        continue;
      }
      const edge = out[frame.nextIdx];
      frame.nextIdx += 1;
      const c = colour.get(edge.parent) ?? WHITE;
      if (c === GREY) {
        // Back edge: the cycle runs from `edge.parent`'s frame to the top of the stack, and closes
        // with `edge` itself. Each frame's incoming edge is the one by which it was reached.
        const idx = stack.findIndex(f => f.node === edge.parent);
        const cycle = stack
          .slice(idx)
          .map(f => f.incoming)
          .filter((e): e is ContainmentEdge => e !== null);
        cycle.push(edge);
        return cycle;
      }
      if (c === WHITE) {
        colour.set(edge.parent, GREY);
        stack.push({ node: edge.parent, nextIdx: 0, incoming: edge });
      }
    }
  }
  return null;
}

/**
 * Break every cycle by removing one edge per cycle — the LAST one in the deterministic edge order
 * (child, then parent, then predicate) — and report each removed edge. The order of `edges` is
 * otherwise untouched, and the result is guaranteed to contain no cycle.
 */
export function breakCycles(
  edges: ContainmentEdge[],
): { edges: ContainmentEdge[]; removed: ContainmentEdge[] } {
  let remaining = edges.slice();
  const removed: ContainmentEdge[] = [];

  for (;;) {
    const cycle = findCycle(remaining);
    if (!cycle) return { edges: remaining, removed };
    const victim = cycle.slice().sort(compareEdges)[cycle.length - 1];
    const at = remaining.indexOf(victim);
    remaining = remaining.filter((_, i) => i !== at);
    removed.push(victim);
  }
}

/**
 * F287.3 — date ladder, as pure functions (kb:time-date-ladder).
 *
 * Where a thing stands on the time axis is a ladder, by rule:
 *
 *   'stated' — a live fact about the thing on one of the timeline's date-carrying
 *              predicates, with a value that parses to a date. Earliest wins — the same
 *              reading timeline-layout.ts gives to the same facts.
 *   'found'  — otherwise, the first date parsed by rule from one of the thing's own
 *              literal values: an ISO date (2026-03-14), or a four-digit year between
 *              1900 and 2100 inside a label such as 'Q3 2026 launch'. It is reported as
 *              FOUND, not stated: the thing carries the date in its own words, not as a
 *              dated fact.
 *   'none'   — otherwise. The undated lane (F59.2) is the caller's next move.
 *
 * A fact's createdAt never enters the ladder. 'By when added' is a SEPARATE, labeled
 * choice in F287.3; reading it as a date would repeat the exact mistake timeline-layout.ts
 * exists to stop — placing a thing where it was learned, as though that were when it
 * happened.
 *
 * The date-carrying predicates and the parsing rule are not re-listed here. Both come
 * from parse-date.ts, so this ladder cannot drift from the timeline's reading.
 */

import { EVENT_DATE_PREDICATES, parseGraphDate } from './parse-date';
import type { Statement } from './types';

export type DateLadderKind = 'stated' | 'found' | 'none';

export interface DateOfThing {
  /** Local-midnight timestamp of the date, or null when the ladder reaches 'none'. */
  date: number | null;
  /** Which rung of the ladder supplied the date. */
  kind: DateLadderKind;
}

function isLive(f: Statement): boolean {
  return f.status !== 'rejected' && f.status !== 'superseded';
}

function isAboutThing(f: Statement, iri: string): boolean {
  return f.s.kind === 'iri' && f.s.value === iri;
}

/** An ISO calendar date (2026-03-14) — not inside a longer run of digits. Group 2 is the date. */
const ISO_IN_TEXT = /(^|\D)(\d{4}-\d{2}-\d{2})(?!\d)/;

/** A four-digit year between 1900 and 2100, not inside a longer run of digits. Group 2 is it. */
const YEAR_IN_TEXT = /(^|\D)((?:19|20)\d{2}|2100)(?!\d)/;

/**
 * The first date one literal value carries by rule — an ISO date, else a year — or null.
 * parseGraphDate anchors calendar dates to local midnight, so a found date lands on the
 * day it names, the same way a stated one does.
 */
function dateFoundIn(value: string): number | null {
  const iso = ISO_IN_TEXT.exec(value);
  if (iso) {
    const ts = parseGraphDate(iso[2]);
    if (ts !== undefined) return ts;
  }
  const year = YEAR_IN_TEXT.exec(value);
  if (year) {
    const ts = parseGraphDate(year[2]);
    if (ts !== undefined) return ts;
  }
  return null;
}

/**
 * Place one thing on the time ladder. Pure: it reads live facts about `iri` and nothing
 * else, writes nothing, and never falls back to when a fact was added.
 */
export function dateOfThing(facts: readonly Statement[], iri: string): DateOfThing {
  // STATED — a live fact about the thing on a date-carrying predicate. Earliest wins.
  let stated: number | null = null;
  for (const f of facts) {
    if (!isLive(f) || !isAboutThing(f, iri)) continue;
    if (!EVENT_DATE_PREDICATES.has(f.p.value)) continue;
    const ts = parseGraphDate(f.o.value);
    if (ts === undefined) continue;
    if (stated === null || ts < stated) stated = ts;
  }
  if (stated !== null) return { date: stated, kind: 'stated' };

  // FOUND — the first date parsed by rule from one of the thing's own literal values.
  for (const f of facts) {
    if (!isLive(f) || !isAboutThing(f, iri)) continue;
    if (f.o.kind !== 'literal') continue;
    const ts = dateFoundIn(f.o.value);
    if (ts !== null) return { date: ts, kind: 'found' };
  }

  return { date: null, kind: 'none' };
}

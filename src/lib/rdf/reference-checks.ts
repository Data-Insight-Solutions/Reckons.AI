/**
 * CHECKS on what a target is like (F336.2). One check looks at one aspect of one reference, with one
 * named instrument, and says yes or no about one picture at a time.
 *
 * CHECK THE CHECK FIRST: before it says anything about our own work it has to say yes to the reference
 * it came from and no to things plainly different. One that cannot tell them apart is refused, with that
 * reason. A check that says yes writes "met" as PENDING, because only a person's review makes it count.
 */
import { aspectEntity, ASPECT_MET, REFERENCE_PREDICATES, type AddRow } from './reckoning-references';

const P = 'urn:kbase:predicate/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
export const CHECK_TYPE = 'urn:kbase:type/AspectCheck';
export const CHECK_PREDICATES = {
  check: `${P}aspect-check`, instrument: `${P}check-instrument`, asks: `${P}check-asks`, standing: `${P}check-standing`,
  onReference: `${P}reads-on-reference`, onDifferent: `${P}reads-on-different`, onOurs: `${P}reads-on-ours`, date: `${P}checked-on`,
} as const;

/** How many pictures it said yes to, out of how many. */
export interface Reading { yes: number; of: number }
export interface AspectCheck {
  /** The reference's key and the aspect in its exact words. */
  reference: string;
  aspect: string;
  instrument: string;
  /** What it asks or measures, with its bar. */
  asks: string;
  /** null: it cannot be tried there, which is never a yes. */
  onReference: Reading | null;
  onDifferent: Reading | null;
  onOurs: Reading | null;
}
export type Standing = 'met' | 'not met' | 'not checked' | 'refused' | 'for a person';

export const MOST = 0.75, FEW = 0.25;
const share = (r: Reading) => r.yes / r.of;
const usable = (r: Reading | null): r is Reading => !!r && r.of > 0;

/** What the check is worth, and why. Three in four pictures is a yes; one in four or fewer is a no. */
export function standingOf(c: AspectCheck): { standing: Standing; why: string } {
  if (!usable(c.onReference) || !usable(c.onDifferent)) return { standing: 'for a person', why: 'It was never tried on the reference, so it proves nothing by itself.' };
  if (share(c.onReference) < MOST) return { standing: 'refused', why: 'It does not see this in the reference itself.' };
  if (share(c.onDifferent) > FEW) return { standing: 'refused', why: 'It also says yes to things that are plainly different.' };
  if (!usable(c.onOurs)) return { standing: 'not checked', why: 'It has not looked at ours.' };
  return share(c.onOurs) >= MOST ? { standing: 'met', why: 'It says yes to ours as it does to the reference.' } : { standing: 'not met', why: 'It does not see this in ours yet.' };
}

const said = (r: Reading | null) => (usable(r) ? `yes to ${r.yes} of ${r.of} pictures` : 'not tried');
/** The rows of the checks, beside the aspects they are about. */
export function writeChecks(reckoning: string, checks: readonly AspectCheck[], date: string, add: AddRow, propose: AddRow): void {
  checks.forEach((c, i) => {
    const aspect = aspectEntity(reckoning, c.reference, c.aspect), check = `${aspect}-check`, k = `check-${i + 1}`, { standing, why } = standingOf(c);
    add(k, aspect, CHECK_PREDICATES.check, check, true);
    add(`${k}-type`, check, RDF_TYPE, CHECK_TYPE, true);
    add(`${k}-label`, check, LABEL, `Check: ${c.aspect}`);
    add(`${k}-instrument`, check, CHECK_PREDICATES.instrument, c.instrument);
    add(`${k}-asks`, check, CHECK_PREDICATES.asks, c.asks);
    add(`${k}-reference`, check, CHECK_PREDICATES.onReference, said(c.onReference));
    add(`${k}-different`, check, CHECK_PREDICATES.onDifferent, said(c.onDifferent));
    add(`${k}-ours`, check, CHECK_PREDICATES.onOurs, said(c.onOurs));
    add(`${k}-standing`, check, CHECK_PREDICATES.standing, `${standing}: ${why}`);
    add(`${k}-date`, check, CHECK_PREDICATES.date, date);
    if (standing === 'met') propose(`${k}-met`, aspect, REFERENCE_PREDICATES.result, ASPECT_MET);
  });
}

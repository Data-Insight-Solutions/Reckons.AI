/**
 * One way to ask a person a few questions (F294.9): one at a time, asked by Shelly, answered with big buttons, always
 * with a way back. A question is data, so any part of the app can ask with the same screen (ShellyAsks.svelte).
 */
export interface Choice { value: string; label: string; hint?: string; /** An address of a picture. */ picture?: string }
export interface Question<A> {
  id: string; ask: string | ((a: A) => string); /** Why it is asked, or what the answer changes. */ why?: string | ((a: A) => string);
  /** pick: choosing an answer goes on. own: the caller draws the fields, and Next goes on. */
  kind: 'pick' | 'own'; choices?: readonly Choice[]; read?: (a: A) => string; write?: (a: A, value: string) => A;
  /** Left out for people it does not concern. */ when?: (a: A) => boolean;
  /** Fine to leave as it is: Next then says so. */ optional?: boolean;
}
export const asked = <A,>(all: readonly Question<A>[], a: A) => all.filter((q) => !q.when || q.when(a));
export const said = <A,>(v: string | ((a: A) => string) | undefined, a: A) => (typeof v === 'function' ? v(a) : (v ?? ''));
/** The question after or before this one, or null at the ends. */
export function beside<A>(all: readonly Question<A>[], a: A, id: string, by: 1 | -1): string | null { const now = asked(all, a), i = now.findIndex((q) => q.id === id); return i < 0 ? (now[0]?.id ?? null) : (now[i + by]?.id ?? null); }

import type { Statement } from '$lib/rdf/types';
import { DEFAULT_SETTINGS, settingsFacts } from './settings';

const pair = (s: Statement) => `${s.s.value}\n${s.p.value}`;
const settings = new Set(settingsFacts({ ...DEFAULT_SETTINGS }).map(f => `${f.subject}\n${f.predicate}`));
const same = (a: Statement, b: Statement) => a.o.kind === b.o.kind && a.o.value === b.o.value;

/** Upgrade bundled defaults, preserving edited, refined, rejected and externally sourced facts.
 * Only the never-edited opt-in casting default migrates; authored preferences stay authoritative. */
export function presetChanges(current: readonly Statement[], bundled: readonly Statement[], sourceId: string) {
  const supersede: string[] = [], add: Statement[] = [];
  const pristine = (s: Statement) => s.sourceId === sourceId && s.status === 'confirmed' && s.createdAt === s.updatedAt;
  const groups = new Map<string, Statement[]>();
  for (const row of bundled) groups.set(pair(row), [...(groups.get(pair(row)) ?? []), row]);
  for (const [key, desired] of groups) {
    const history = current.filter(s => pair(s) === key);
    const castingDefault = key === 'urn:kbase:concept/spell-room-settings\nurn:kbase:predicate/click-to-cast'
      && history.length === 1 && pristine(history[0]) && history[0].o.value === 'false'
      && desired.length === 1 && desired[0].o.value === 'true';
    // Missing settings introduced by a newer starter must still be imported. Existing
    // choices, including a removal, remain authoritative.
    if (settings.has(key) && history.length && !castingDefault) continue;
    const active = history.filter(s => !['superseded', 'rejected'].includes(s.status));
    if (history.some(s => s.status === 'rejected') || active.some(s => !pristine(s)) || history.length && !active.length) continue;
    if (active.length === desired.length && desired.every(s => active.some(a => same(a, s)))) continue;
    supersede.push(...active.map(s => s.id)); add.push(...desired);
  }
  // Retire each obsolete default independently; an authored bird must not keep the old rabbit too.
  for (const subject of ['urn:kbase:concept/spell-avifauna', 'urn:kbase:concept/spell-leporida', 'urn:kbase:concept/spell-study-treasure', 'urn:kbase:concept/spell-workshop-treasure']) {
    const old = current.filter(s => s.s.value === subject && s.status !== 'superseded');
    if (old.length && old.every(pristine)) supersede.push(...old.map(s => s.id));
  }
  for (const row of current) {
    if (pristine(row) && row.p.value === 'urn:kbase:predicate/contains'
      && ['urn:kbase:concept/spell-room-chest', 'urn:kbase:concept/spell-workshop-chest'].includes(row.s.value)
      && ['urn:kbase:concept/spell-study-treasure', 'urn:kbase:concept/spell-workshop-treasure'].includes(row.o.value)) supersede.push(row.id);
  }
  return { supersede, add };
}

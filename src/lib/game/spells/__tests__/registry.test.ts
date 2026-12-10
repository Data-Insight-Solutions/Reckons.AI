import { describe, expect, it } from 'vitest';
import { EFFECTS, ENVIRONMENT_OBJECTS, OBJECTS, SPELLBOOK_FACTS, SPELLS, isFixture, isUnlockTarget, matchSpoken, readEnvironment, readSpells, supportedSpells, unlockLevelOf } from '../registry';
import { PREDICATE } from '../settings';

describe('the spellbook registry', () => {
  it('ships twenty-four crafted effects, each with a supported representation', () => {
    expect(SPELLS).toHaveLength(24);
    expect(new Set(SPELLS.map(s => s.id)).size).toBe(24);
    expect(SPELLS.map(s => s.effect).sort()).toEqual([...EFFECTS].sort());
    expect(supportedSpells()).toHaveLength(24);
    expect(SPELLS.every(s => s.representation === `procedural:${s.effect}` && s.description.length > 10)).toBe(true);
  });
  it.each(['Wingardium Leviosa', '  WINGARDIUM LEVIOSA! ', 'wingardium leviosaa', 'wingardium levosa', 'leviosa', 'wingard'])('matches %s without a model', text => {
    expect(matchSpoken(text)?.id).toBe('wingardium-leviosa');
  });
  it('keeps exact short spells and rejects silence, short fragments and unrelated speech', () => {
    expect(matchSpoken('Nox')?.id).toBe('nox');
    for (const text of ['', '   ', 'no', 'open a castle for me', 'x'.repeat(100)]) {
      expect(matchSpoken(text)).toBeNull();
    }
  });
  it('does not choose arbitrarily between ambiguous aliases or edit-distance ties', () => {
    const twins = [ { ...SPELLS[0], incantation: 'tide', aliases: [] }, { ...SPELLS[1], incantation: 'tile', aliases: [] } ];
    expect(matchSpoken('time', twins)).toBeNull();
    expect(matchSpoken('tide', twins.map(s => ({ ...s, aliases: ['tide'] })))).toBeNull();
  });
  it('keeps inspired spells out of matching and rejects uncrafted supported effects', () => {
    const inspired = { ...SPELLS[0], status: 'inspired' as const };
    expect(matchSpoken(inspired.incantation, [inspired])).toBeNull();
    expect(() => readSpells(SPELLBOOK_FACTS.filter(f => f.predicate !== PREDICATE + 'representation'))).toThrow('no crafted effect');
  });
  it('marks room variants and contains no dark killing curse', () => {
    expect(SPELLS.filter(s => !s.canonical).map(s => s.id)).toEqual(['lapifors', 'stella', 'bubulus', 'alarte-ascendare']);
    const words = SPELLS.flatMap(s => [s.id, s.incantation, ...s.aliases]).join(' ').toLowerCase();
    for (const curse of ['avada', 'kedavra', 'crucio', 'imperio']) expect(words).not.toContain(curse);
  });
  it('Accio summons addressable solid props from the scene space', () => {
    expect(SPELLS.find(s => s.id === 'accio')?.effect).toBe('summon');
    expect(ENVIRONMENT_OBJECTS.map(o => o.kind)).toEqual(['potion', 'book', 'lantern', 'door', 'chest', 'plant', 'door']);
    expect(new Set(ENVIRONMENT_OBJECTS.map(o => o.id)).size).toBe(7);
    for (const prop of ENVIRONMENT_OBJECTS) {
      expect(prop.iri).toMatch(/^urn:kbase:concept\/spell-room-/);
      expect(OBJECTS[prop.kind].mass).toBeGreaterThan(0);
      expect(OBJECTS[prop.kind].radius).toBeGreaterThan(0);
    }
    expect(() => readEnvironment([{ subject: 'x', predicate: PREDICATE + 'object-id', object: 'bad' }])).toThrow('Invalid space object');
  });
  it('keeps spell order stable when stored statements arrive in a different order', () => {
    expect(readSpells([...SPELLBOOK_FACTS].reverse()).map(s => s.id)).toEqual(SPELLS.map(s => s.id));
  });
  it.each([
    ['Lapifors', 'transfigure:rabbit'], ['Avifors', 'transfigure:bird'], ['Alohomora', 'unlock'], ['Liberacorpus', 'release'],
    ['Ascendio', 'ascend'], ['Alarte Ascendare', 'nudge'], ['Bombarda', 'bombard'], ['Descendo', 'lower'], ['Inflatus', 'inflate'],
  ])('maps the corrected incantation %s to %s', (name, effect) => {
    expect(matchSpoken(name)?.effect).toBe(effect);
  });
});

describe('fixtures and unlock levels (Matt, 2026-12-03 iPad test)', () => {
  it('treats every door, and nothing else, as a fixture that stays put', () => {
    expect(isFixture('door')).toBe(true);
    expect((Object.keys(OBJECTS) as Array<keyof typeof OBJECTS>).filter(k => isFixture(k))).toEqual(['door']);
    // A fixture is still a target: Alohomora opens a door in place.
    expect(isUnlockTarget('door')).toBe(true);
    expect(ENVIRONMENT_OBJECTS.some(o => o.kind === 'door')).toBe(true);
  });
  it('reads the level on screen from the spellbook, and every spell is open by level four', () => {
    expect(unlockLevelOf('alohomora')).toBe(3);
    expect(unlockLevelOf('not-a-spell')).toBe(1);
    expect(Math.max(...SPELLS.map(s => s.unlockLevel))).toBe(4);
  });
});

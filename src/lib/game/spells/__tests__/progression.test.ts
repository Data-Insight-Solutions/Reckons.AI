import { expect, it } from 'vitest';
import { CURRICULUM, award, canPlay, loadProgress, playerLevel, qualifies, readCurriculum, readProgress, spellUnlocked, type Progress } from '../progression';
import { SPELLS, SPELLBOOK_FACTS } from '../registry';
import { PREDICATE } from '../settings';
import { startObjective } from '../objectives';
import { drawTreasure, TREASURES } from '../treasures';
import { SCENES, readScene, sceneEditFacts } from '../scenes';
import { turtleFacts } from '../registry';
import room from '../../../../../static/starter-spell-room.ttl?raw';

it('starts with optional Petrificus and easy Wingardium; one easy lesson opens Alohomora and two open every spell', () => {
  // Matt, 2026-12-03, after the iPad test: "it s a bit difficult to get to level 5. Maybe more spells unlock faster / lower levels."
  let progress: Progress = {};
  const unlocked = (id: string) => spellUnlocked(SPELLS.find(s => s.id === id)!, progress);
  expect(unlocked('petrificus-totalus')).toBe(true); expect(unlocked('wingardium-leviosa')).toBe(true);
  expect(unlocked('accio')).toBe(true);
  expect(unlocked('ascendio')).toBe(false); expect(unlocked('alohomora')).toBe(false);
  const lesson = (id: string) => CURRICULUM.lessons.find(l => l.id === id)!;
  expect(canPlay(lesson('rising-practice'), progress)).toBe(false);
  progress = award(progress, 'first-lift', 'tap');
  expect(playerLevel(progress)).toMatchObject({ level: 3, xp: 200 });
  expect(canPlay(lesson('rising-practice'), progress)).toBe(true); expect(unlocked('ascendio')).toBe(true);
  expect(unlocked('alohomora')).toBe(true); expect(unlocked('lapifors')).toBe(true);
  expect(SPELLS.every(spell => spellUnlocked(spell, progress))).toBe(false);
  expect(canPlay(lesson('workshop-trial'), progress)).toBe(false);
  progress = award(progress, 'rising-practice', 'tap');
  expect(playerLevel(progress)).toMatchObject({ level: 4, xp: 300 });
  expect(SPELLS.every(spell => spellUnlocked(spell, progress))).toBe(true);
  expect(canPlay(lesson('workshop-trial'), progress)).toBe(true);
  progress = award(progress, 'workshop-trial', 'tap');
  expect(canPlay(lesson('grove-trial'), progress)).toBe(true);
});
it('does not farm XP through replay or count assisted wins as manual mastery', () => {
  let progress: Progress = {};
  for (let i = 0; i < 100; i++) progress = award(progress, 'first-lift', 'tap');
  expect(playerLevel(progress).xp).toBe(200);
  progress = award(progress, 'first-lift', 'manual'); expect(playerLevel(progress).xp).toBe(225);
  expect(progress['first-lift']).toEqual(['tap', 'manual']);
  const lesson = CURRICULUM.lessons.find(l => l.id === 'first-lift')!;
  const evidence = { effects: ['levitate'] as const, dragged: false, modified: false, mode: 'manual' as const, objective: { ...startObjective('keepy-uppy', []), status: 'won' as const } };
  expect(qualifies(lesson, evidence)).toBe(true);
  expect(qualifies(lesson, { ...evidence, effects: ['levitate', 'freeze-all'] })).toBe(false);
  expect(qualifies(lesson, { ...evidence, dragged: true })).toBe(false);
  expect(qualifies(lesson, { ...evidence, modified: true })).toBe(false);
  expect(qualifies(lesson, { ...evidence, effects: [] })).toBe(false);
});
it('requires all transformations for hard, and actual spell use for very easy', () => {
  const hard = CURRICULUM.lessons.find(l => l.id === 'grove-trial')!, easy = CURRICULUM.lessons.find(l => l.id === 'first-freeze')!;
  const evidence = { effects: ['transfigure:rabbit'] as const, dragged: false, modified: false, mode: 'tap' as const, objective: { ...startObjective('keepy-uppy', []), status: 'alternate' as const, transformed: 3 } };
  expect(qualifies(hard, evidence)).toBe(true); expect(qualifies(hard, { ...evidence, objective: { ...evidence.objective, transformed: 1 } })).toBe(false);
  expect(qualifies(easy, { ...evidence, effects: ['freeze-all'] })).toBe(true);
  expect(qualifies(easy, { ...evidence, effects: [] })).toBe(false);
});
it('reads persistent achievement facts and ignores invalid modes and old tutorial bookmarks', () => {
  const achievement = CURRICULUM.achievements[1];
  const facts = ['tap', 'manual', 'manual', 'sandbox'].map(object => ({ subject: achievement.iri, predicate: PREDICATE + 'earned-mode', object }));
  expect(readProgress(facts)[achievement.id]).toEqual(['tap', 'manual']);
  expect(playerLevel(loadProgress({ getItem: () => '{"version":1,"level":3,"unlocked":true}' })).level).toBe(1);
  expect(() => readCurriculum(SPELLBOOK_FACTS.map(f => f.predicate.endsWith('/cast-budget') ? { ...f, object: 'NaN' } : f))).toThrow();
});
it('draws only from a room pool, with no star and no invented powers', () => {
  expect(new Set(TREASURES.map(t => t.id)).size).toBe(5);
  expect(TREASURES.every(t => t.kind !== 'star')).toBe(true);
  expect(drawTreasure(SCENES.room.treasures, TREASURES, () => 0)?.id).toBe('ward');
  expect(drawTreasure(SCENES.room.treasures, TREASURES, () => 1)?.id).toBe('keep-aloft');
  expect(drawTreasure([])).toBeUndefined();
});
it('round-trips custom types/counts and treasure choices; rejects huge or fractional populations', () => {
  const facts = turtleFacts(room), custom = readScene('room', facts); custom.custom = true;
  custom.customObjects.find(o => o.kind === 'balloon')!.count = 3;
  custom.customObjects.find(o => o.kind === 'rabbit')!.count = 2; custom.treasures = ['bonus-cast'];
  const edited = sceneEditFacts(custom), keys = new Set(edited.map(f => f.predicate + f.subject));
  const merged = [...facts.filter(f => !keys.has(f.predicate + f.subject)), ...edited];
  expect(readScene('room', merged)).toEqual(custom);
  expect(() => readScene('room', merged.map(f => f.predicate.endsWith('-count') ? { ...f, object: '12' } : f))).toThrow('at most 24');
  expect(() => readScene('room', merged.map(f => f.predicate.endsWith('-count') ? { ...f, object: '1.5' } : f))).toThrow();
});

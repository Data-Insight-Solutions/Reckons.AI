import { EFFECTS, SPELLBOOK_FACTS, type Effect, type Spell } from './registry';
import { CONCEPT, PREDICATE, type Fact } from './settings';
import type { SceneName } from './scenes';
import type { ObjectiveKind, ObjectiveState } from './objectives';

export type CastingMode = 'tap' | 'manual';
export interface Lesson {
  id: string; iri: string; title: string; difficulty: 'very-easy' | 'easy' | 'medium' | 'hard';
  scene: SceneName; objective: ObjectiveKind; spell: string; required: Effect; allowed: Effect[];
  prerequisite: string; achievement: string; seconds: number; count: number; casts: number; story: string;
}
export interface Achievement { id: string; iri: string; title: string; xp: number; manualBonus: number; hidden: boolean }
export interface Curriculum { lessons: Lesson[]; achievements: Achievement[]; xpPerLevel: number }
export type Progress = Readonly<Record<string, readonly CastingMode[]>>;

export function readCurriculum(facts: readonly Fact[]): Curriculum {
  const latest = [...facts].reverse();
  const value = (subject: string, key: string) => latest.find(f => f.subject === subject && f.predicate === PREDICATE + key)?.object ?? '';
  const number = (subject: string, key: string, min: number, max: number) => {
    const n = Number(value(subject, key)); if (!value(subject, key) || !Number.isFinite(n) || n < min || n > max) throw new Error(`Invalid progression: ${key}`); return n;
  };
  const achievements = facts.filter(f => f.predicate === PREDICATE + 'achievement-id').map(f => ({ id: f.object, iri: f.subject,
    title: value(f.subject, 'title'), xp: number(f.subject, 'xp', 0, 1000), manualBonus: number(f.subject, 'manual-bonus', 0, 100), hidden: value(f.subject, 'hidden') === 'true' }));
  const lessons = facts.filter(f => f.predicate === PREDICATE + 'lesson-id').map(f => {
    const v = (key: string) => value(f.subject, key);
    const difficulty = v('difficulty'), scene = v('lesson-scene'), objective = v('lesson-objective'), required = v('required-effect'), allowed = v('allowed-effects').split(' ');
    if (!['very-easy', 'easy', 'medium', 'hard'].includes(difficulty) || !['room', 'workshop', 'grove'].includes(scene)
      || !['keepy-uppy', 'box-drop'].includes(objective) || !EFFECTS.includes(required as Effect) || allowed.some(e => !EFFECTS.includes(e as Effect))
      || !achievements.some(a => a.id === v('awards'))) throw new Error(`Invalid lesson: ${f.object}`);
    return { id: f.object, iri: f.subject, title: v('title'), difficulty, scene, objective, required, allowed, spell: v('ready-spell'),
      prerequisite: v('requires-achievement'), achievement: v('awards'), seconds: number(f.subject, 'seconds', 1, 120),
      count: number(f.subject, 'object-count', 1, 12), casts: number(f.subject, 'cast-budget', 1, 50), story: v('description') } as Lesson;
  });
  if (!lessons.some(l => l.id === 'first-lift')) throw new Error('The starting lesson is missing.');
  return { lessons, achievements, xpPerLevel: number(CONCEPT + 'spell-progression', 'xp-per-level', 1, 1000) };
}
export const CURRICULUM = readCurriculum(SPELLBOOK_FACTS);
export function readProgress(facts: readonly Fact[], curriculum = CURRICULUM): Progress {
  return Object.fromEntries(curriculum.achievements.map(a => [a.id, [...new Set(facts.filter(f => f.subject === a.iri && f.predicate === PREDICATE + 'earned-mode' && ['tap', 'manual'].includes(f.object)).map(f => f.object as CastingMode))]]));
}
export const hasAchievement = (progress: Progress, id: string) => (progress[id]?.length ?? 0) > 0;
export const canPlay = (lesson: Lesson, progress: Progress) => !lesson.prerequisite || hasAchievement(progress, lesson.prerequisite);
export function playerLevel(progress: Progress, curriculum = CURRICULUM) {
  const xp = curriculum.achievements.reduce((sum, a) => sum + (hasAchievement(progress, a.id) ? a.xp : 0) + (progress[a.id]?.includes('manual') ? a.manualBonus : 0), 0);
  return { xp, level: 1 + Math.floor(xp / curriculum.xpPerLevel), next: curriculum.xpPerLevel - xp % curriculum.xpPerLevel };
}
export function spellUnlocked(spell: Spell, progress: Progress, curriculum = CURRICULUM) {
  return playerLevel(progress, curriculum).level >= spell.unlockLevel && (!spell.unlockAchievement || hasAchievement(progress, spell.unlockAchievement));
}
export const award = (progress: Progress, achievement: string, mode: CastingMode): Progress => ({ ...progress, [achievement]: [...new Set([...(progress[achievement] ?? []), mode])] });

export interface LessonEvidence { effects: readonly Effect[]; dragged: boolean; modified: boolean; mode: CastingMode; objective: ObjectiveState }
export function qualifies(lesson: Lesson, evidence: LessonEvidence): boolean {
  if (evidence.modified || evidence.dragged || !evidence.effects.includes(lesson.required) || evidence.effects.some(e => !lesson.allowed.includes(e))) return false;
  if (lesson.difficulty === 'very-easy') return evidence.effects.includes('freeze-all');
  if (lesson.difficulty === 'hard') return evidence.objective.status === 'alternate' && evidence.objective.transformed >= lesson.count;
  return evidence.objective.status === 'won';
}

// A fallback when IndexedDB is unavailable. It never turns old tutorial visits into earned badges.
export const PROGRESS_KEY = 'reckons.spells.achievements.v1';
export function loadProgress(storage?: Pick<Storage, 'getItem'>): Progress {
  try {
    const value = JSON.parse(storage?.getItem(PROGRESS_KEY) ?? '{}');
    return Object.fromEntries(CURRICULUM.achievements.map(a => [a.id, Array.isArray(value[a.id]) ? [...new Set(value[a.id].filter((v: unknown) => v === 'tap' || v === 'manual'))] : []])) as Progress;
  } catch { return {}; }
}

import type { ObjectiveKind } from './objectives';

export const UNLOCK_LINE = 'Now you can use any spell in any scenario — and weird affects might occur.';
export const TUTORIAL_KEY = 'reckons.interact.tutorial.v1';
export type OwlState = { level: 1 | 2 | 3; phase: 'setup' | 'playing' | 'complete' | 'sandbox'; message: string };
export type OwlEvent = { type: 'start' | 'next' } | { type: 'cast'; effect: string }
  | { type: 'result'; status: 'won' | 'lost' | 'alternate' };

export function startOwl(): OwlState {
  return { level: 1, phase: 'setup', message: 'Welcome to this space. Keep the balloons aloft for 20 seconds with Wingardium Leviosa. Tap-to-cast starts on; drag to move an object. No microphone needed.' };
}

export function owlObjective(state: OwlState): ObjectiveKind {
  return state.level === 2 ? 'box-drop' : 'keepy-uppy';
}

export function stepOwl(state: OwlState, event: OwlEvent): OwlState {
  if (state.phase === 'sandbox') return state;
  if (event.type === 'start') return { ...state, phase: 'playing' };
  if (event.type === 'next' && state.phase === 'complete') {
    if (state.level === 3) return { ...state, phase: 'sandbox', message: UNLOCK_LINE };
    return { level: state.level === 1 ? 2 : 3, phase: 'setup', message: state.level === 1
      ? 'Welcome to the workshop. Only boxes fall here. Break one, or hold one up for five seconds. Five missed boxes ends the round.'
      : 'Welcome to the glass grove. Select anything and try Lapifors, Avifors, Stella or Bubulus. A new shape changes what happens next.' };
  }
  if (state.phase !== 'playing') return state;
  if (event.type === 'cast') {
    if (event.effect.startsWith('transfigure:') && state.level === 3) {
      return { ...state, phase: 'complete', message: 'A different shape, a different possibility. Your third lesson is complete.' };
    }
    if (event.effect === 'reset') return { ...state, message: 'Obliviate: forgetting the mess. Same lesson, a fresh start.' };
  }
  if (event.type === 'result') {
    if (event.status === 'lost') return { ...state, message: 'Again is part of learning. Try lifting sooner, or try another spell.' };
    if (state.level < 3) return { ...state, phase: 'complete', message: event.status === 'alternate'
      ? 'You found another ending! There is more than one way through this space.' : 'Nicely done. Ready for the next lesson?' };
  }
  return state;
}

/** A scene leap reloads the app; only tutorial progress crosses it, never physics bodies or private chat. */
export function saveTutorial(state: OwlState): string {
  return JSON.stringify({ version: 1, level: state.level, unlocked: state.phase === 'sandbox' });
}
export function restoreTutorial(raw: string | null): OwlState {
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!value || value.version !== 1 || ![1, 2, 3].includes(value.level) || typeof value.unlocked !== 'boolean') return startOwl();
    if (value.unlocked && value.level === 3) return { level: 3, phase: 'sandbox', message: UNLOCK_LINE };
    let state = startOwl();
    while (state.level < value.level) state = stepOwl({ ...state, phase: 'complete' }, { type: 'next' });
    return state;
  } catch { return startOwl(); }
}

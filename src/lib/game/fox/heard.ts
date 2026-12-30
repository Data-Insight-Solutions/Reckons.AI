/** What can be heard when the fox game goes from one moment to the next (F316). It only compares, so the rules know nothing of sound. */
import { FOLDS, HATCHES, NEEDED, WAKES } from './finale';
import { lampsLit, roundsMade } from './island';
import type { FoxGame } from './game';
import { SCENES, INTRO_FALL_T, INTRO_SHADOW_T } from './world';
import type { SoundId } from './voices';

/** `pitch` 1 is as made; `after` is in seconds. */
export interface Heard { sound: SoundId; pitch?: number; loud?: number; after?: number }
/** Whose voice is whose. */
export const VOICE = { fox: 1, brother: 1.42, sister: 1.2, father: 0.72, mother: 0.86 };
const passed = (was: number, now: number, at: number) => was < at && now >= at;

export function heard(was: FoxGame, now: FoxGame): Heard[] {
  const out: Heard[] = [], add = (sound: SoundId, more: Omit<Heard, 'sound'> = {}) => out.push({ sound, ...more });
  if (was === now) return out;
  const a = was.side, b = now.side, i = was.island, j = now.island;

  if (b.phase === 'intro' && a.phase === 'intro') {
    if (passed(a.introT, b.introT, 0.25)) add('wings');
    if (passed(a.introT, b.introT, INTRO_SHADOW_T)) add('scream');
    if (passed(a.introT, b.introT, INTRO_FALL_T)) add('jump');
  }
  if (a.phase === 'intro' && b.phase === 'play' && a.clearing === 'cliff') add('splash');

  const [f, g] = [a.finale, b.finale];
  if (g) {
    if (!f) add('wings', { loud: 1.2 });
    else {
      if (passed(f.t, g.t, 2.2)) add('scream', { loud: 1.25 });
      if (g.calls > f.calls) {
        add('yip', { pitch: VOICE.fox });
        const kin = [['brother'], ['sister', 'father'], ['mother', 'brother', 'sister', 'father']][g.calls - 1] as (keyof typeof VOICE)[];
        kin.forEach((who, n) => add('yip', { pitch: VOICE[who], after: 0.75 + n * 0.32, loud: 0.8 }));
      }
      if (g.calls >= NEEDED && f.calls >= NEEDED) {
        if (passed(f.since, g.since, FOLDS)) { add('fold'); add('morning', { after: 0.8 }); }
        if (passed(f.since, g.since, HATCHES - 1.6)) add('crack');
        if (passed(f.since, g.since, HATCHES + 0.4)) add('peep');
        if (passed(f.since, g.since, HATCHES + 2.6)) add('peep', { pitch: 1.08 });
      }
    }
  } else if (now.view === 'side' && was.view === 'side' && b.phase === 'play' && a.phase === 'play' && a.clearing === b.clearing) {
    const far = Math.abs(b.x - a.x);
    // Water and holes put it back at the beginning of the place.
    if (far > 2.5 && b.x === SCENES[b.clearing].entryX) add('splash');
    else if (a.onGround && !b.onGround && b.vy > 2) add('jump');
    else if (!a.onGround && b.onGround) add('land');
    else if (b.onGround && far > 0 && Math.floor(a.x / 1.35) !== Math.floor(b.x / 1.35)) add('step', { pitch: 0.9 + (Math.abs(Math.floor(b.x / 1.35)) % 3) * 0.1 });
  }
  if (b.gateOpen && !a.gateOpen) add('rumble');
  else if (b.plateProgress > a.plateProgress) add('stone', { pitch: 0.9 + b.plateProgress * 0.14 });
  else if (b.plateProgress < a.plateProgress && a.clearing === b.clearing) add('cold');
  if (b.found.length > a.found.length && !g) add('found');

  if (now.view === 'bird' && was.view === 'bird') {
    const step = (v: number) => Math.floor(v / 0.62);
    if (j.moving && Math.hypot(j.at.x - i.at.x, j.at.z - i.at.z) < 1 && (step(i.at.x) !== step(j.at.x) || step(i.at.z) !== step(j.at.z))) add('step', { loud: 0.7 });
  }
  if (j.act && j.act !== i.act && (!i.act || j.act.left > i.act.left)) {
    if (j.act.kind === 'call') {
      add('yip');
      // From the far shore they answer, nearer each time; elsewhere it is thin, or an echo.
      if (j.callDone) (['brother', 'sister', 'father', 'mother'] as const).forEach((who, n) => add('yip', { pitch: VOICE[who], after: 0.8 + n * 0.25, loud: 0.6 }));
      else add('yip', { pitch: j.calls ? VOICE.mother : 0.97, after: 1.1, loud: j.calls ? 0.2 + j.calls * 0.14 : 0.14 });
    } else add(j.act.kind);
  }
  if (j.pages.length > i.pages.length) add('page');
  if (j.dug.length > i.dug.length || j.noticed.length > i.noticed.length) add('found', { after: 0.6, loud: j.dug.length > i.dug.length ? 1 : 0.6 });
  if (j.bridge && !i.bridge) add('rumble');
  if (j.stones > i.stones) add('stone', { pitch: [1, 1.125, 1.26, 1.5][j.stones - 1] });
  else if (j.stones < i.stones) add('cold');
  if (roundsMade(j) > roundsMade(i)) add('bloom', { pitch: 0.84 + roundsMade(j) * 0.08 });
  if (lampsLit(j).filter(Boolean).length > lampsLit(i).filter(Boolean).length) { add('lamp', { after: 0.7 }); if (lampsLit(j).every(Boolean)) add('rumble', { after: 1.6 }); }
  return out;
}

export type TuneId = 'island' | 'walk' | 'cave' | 'together' | 'home';
/** What goes on all the time: the tune, and how near the breathing in the cave is, 0..1. */
export function around(g: FoxGame): { tune: TuneId | null; breath: number } {
  if (g.side.phase === 'intro') return { tune: null, breath: 0 };
  if (g.view === 'bird') return { tune: 'island', breath: 0 };
  const f = g.side.finale;
  // It wakes in silence. With the first answer there is music.
  if (f) return { tune: f.calls === 0 ? null : f.calls >= NEEDED && f.since > FOLDS ? 'home' : 'together', breath: f.calls === 0 && f.t > WAKES ? 0.5 : 0 };
  return g.side.clearing === 'cave' ? { tune: 'cave', breath: Math.min(1, Math.max(0, (20 - g.side.x) / 10)) } : { tune: 'walk', breath: 0 };
}

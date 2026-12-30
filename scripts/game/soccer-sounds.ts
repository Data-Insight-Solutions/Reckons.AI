#!/usr/bin/env npx tsx
/**
 * The sounds of the soccer shootout, all cut from real recordings (F315).
 *
 *   npx tsx scripts/game/soccer-sounds.ts          fetch, check, cut, and write the credits
 */
import { cutSounds } from './cut-sounds';

await cutSounds('soccer', 'scripts/game/soccer-sounds.ts', '', {
  kick: { cuts: [{ clip: 405705, at: 0, long: 0.3, pitch: 1.35, floor: 60, fade: 0.12 }, { clip: 13957, at: 0, long: 0.2, pitch: 0.8, floor: 120, fade: 0.08, loud: 0.7 }], mean: -17, does: 'the foot on the ball' },
  thud: { cuts: [{ clip: 330523, part: 'eval', at: 0, long: 0.32, pitch: 0.85, floor: 80, fade: 0.1 }], mean: -19, does: 'the ball on the post, or on the gloves' },
  goal: { cuts: [{ clip: 113698, at: 0, long: 5, pitch: 1, floor: 60, fade: 3 }, { clip: 397434, at: 0, long: 7, pitch: 1, floor: 60, fade: 3.5, loud: 0.8 }], mean: -16, does: 'the crowd after a goal' },
  ooh: { cuts: [{ clip: 324890, at: 0.7, long: 3.4, pitch: 1, floor: 80, fade: 1.2 }], mean: -19, does: 'the crowd when it nearly went in' },
  aww: { cuts: [{ clip: 324890, at: 11.7, long: 3.2, pitch: 0.86, floor: 80, fade: 1.2 }], mean: -21, does: 'the crowd when it was too short' },
  crowd: { cuts: [{ clip: 410866, part: 'eval', at: 4, long: 11, pitch: 1, floor: 60, fade: 0 }], mean: -27, round: 1.5, does: 'the crowd all the time' },
});

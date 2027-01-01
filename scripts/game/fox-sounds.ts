#!/usr/bin/env npx tsx
/**
 * Seven sounds of the fox game cut from real recordings (F316). MATT, 2026-12-30: "use real recordings similar to the
 * object libraries. As long as reference and licensing allows".
 *
 *   npx tsx scripts/game/fox-sounds.ts          fetch, check, cut, and write the credits
 */
import { cutSounds } from './cut-sounds';

await cutSounds('fox', 'scripts/game/fox-sounds.ts', 'Every other sound of the game is made by rule, in src/lib/game/fox/voices.ts.\n', {
  'step-1': { cuts: [{ clip: 362249, at: 2.99, long: 0.28, pitch: 1, floor: 90, fade: 0.06 }], mean: -31, does: 'a paw in the grass' },
  'step-2': { cuts: [{ clip: 362249, at: 6.6, long: 0.28, pitch: 1, floor: 90, fade: 0.06 }], mean: -31, does: 'the next paw' },
  land: { cuts: [{ clip: 422751, at: 0.03, long: 0.45, pitch: 1, floor: 50, fade: 0.1 }], mean: -24, does: 'landing after a jump' },
  splash: { cuts: [{ clip: 417752, at: 0.2, long: 1.6, pitch: 1.3, floor: 150, fade: 0.5 }], mean: -21, does: 'falling into water' },
  sniff: { cuts: [{ clip: 260248, at: 0.6, long: 1.3, pitch: 1, floor: 200, fade: 0.1 }], mean: -25, does: 'the nose' },
  yip: { cuts: [{ clip: 155309, at: 0.08, long: 0.66, pitch: 1.45, floor: 300, fade: 0.04 }], mean: -18, does: "the fox's call, a small dog's bark made higher" },
  breath: { cuts: [{ clip: 432996, at: 10.7, long: 1.5, pitch: 0.7, floor: 60, fade: 0.4 }], mean: -21, pad: [0.3, 1.8], does: "the nest, a man's snore made slower" },
  scream: { cuts: [{ clip: 424141, at: 1.15, long: 0.95, pitch: 0.7, floor: 150, fade: 0.2 }, { clip: 387543, at: 0.84, long: 0.6, pitch: 0.5, floor: 100, fade: 0.2, loud: 0.6 }], mean: -16, does: 'the pterodactyl, a crane and a crow made slower, together' },
});

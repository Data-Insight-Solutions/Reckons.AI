/** Which sounds are real recordings, cut by scripts/game/fox-sounds.ts. More than one: played in turn. Who made them, and under which license: CREDITS. */
import type { SoundId } from './voices';
export const RECORDED: Partial<Record<SoundId, readonly string[]>> = {
  step: ['step-1', 'step-2'], land: ['land'], splash: ['splash'], sniff: ['sniff'], yip: ['yip'], breath: ['breath'], scream: ['scream'],
};
export const fileOf = (name: string) => `/sound/fox/${name}.mp3`;
export const CREDITS = '/assets/licenses/fox-sounds.txt';

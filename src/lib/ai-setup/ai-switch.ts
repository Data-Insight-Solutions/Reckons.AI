/**
 * "I'll do it by hand" as a mode of the whole space (F333.1).
 *
 * MATT, 2026-12-29: "I'll do it by hand would remove most automatic ingest statement extraction,
 * analyze, and other features." So it is one setting per space, `byHandMode`, and one switch here
 * that everything which runs a language or matching model passes through. Screens hide their AI
 * controls while it is off; this is what makes the promise true if one of them is missed.
 *
 * It has no imports on purpose: the lowest layers (providers, embed, the in-browser worker) can ask
 * it without pulling in the settings store, which keeps it in step.
 *
 * NOT covered, because the person starts them and they turn one form of their own words into another:
 * dictation, reading aloud, and reading the text off a photo. The setup guide's sample also runs.
 */
let off = false;

export class AiOffError extends Error {
  constructor() {
    super('AI is off in this space, because you chose to do it by hand. You can turn it on under Settings, set up AI.');
    this.name = 'AiOffError';
  }
}

export function setAiOff(value: boolean): void { off = value; }
export function aiOff(): boolean { return off; }
/** Call first in anything that runs a model. */
export function assertAiOn(): void { if (off) throw new AiOffError(); }

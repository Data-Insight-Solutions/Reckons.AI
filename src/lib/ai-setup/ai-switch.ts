/**
 * The one switch for AI in a space (F333.1, F334.1).
 *
 * MATT, 2026-12-29: "I'll do it by hand would remove most automatic ingest statement extraction,
 * analyze, and other features." Two settings per space feed it: `byHandMode` turns everything off,
 * and `aiFeaturesOff` names single jobs that are off while the rest may run.
 *
 * Everything which runs a language or matching model asks `assertAiOn` first, so "no AI" holds even
 * where a screen forgot to hide a button. A model call does not know which job it is for, so a single
 * job is stopped where that job starts (`aiFeatureOn`), not at the call.
 *
 * It imports only the feature list on purpose: the lowest layers (providers, embed, the in-browser
 * worker) can ask it without pulling in the settings store, which keeps it in step.
 *
 * NOT covered, because the person starts them and they turn one form of their own words into another:
 * dictation, reading aloud, and reading the text off a photo. The setup guide's sample also runs.
 */
import { aiFeature, type AiFeatureId } from '../plugins/ai-features';

let off = false;
let featuresOff: ReadonlySet<AiFeatureId> = new Set();

export class AiOffError extends Error {
  constructor(feature?: AiFeatureId) {
    super(feature && !off
      ? `“${aiFeature(feature).name}” is turned off in this space. You can turn it on under Settings, Plugins.`
      : 'This space uses no AI, because you chose to work by hand. You can change that under Settings, Plugins.');
    this.name = 'AiOffError';
  }
}

export function setAiOff(value: boolean, features: readonly AiFeatureId[] = []): void {
  off = value;
  featuresOff = new Set(features);
}
export function aiOff(): boolean { return off; }
export function aiFeatureOn(feature: AiFeatureId): boolean { return !off && !featuresOff.has(feature); }
/** Call first in anything that runs a model; name the job where it is known. */
export function assertAiOn(feature?: AiFeatureId): void {
  if (off || (feature && featuresOff.has(feature))) throw new AiOffError(feature);
}

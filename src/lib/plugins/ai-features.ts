/**
 * WHAT AI MAY DO IN A SPACE, one optional plugin per job (F334.1).
 *
 * MATT, 2026-12-29: "core AI features like ingest are a plugin that is optional, No AI mode is clear
 * ... clear reasons for the AI use". The core keeps sources, statements, sets and review and needs
 * none of these. Each entry says why a person would want it, what it is shown, when it runs, and how
 * to do the same thing without it. An entry with no honest `byHand` does not belong in this list: it
 * would mean the core depends on it.
 *
 * Data and pure functions only. The switch itself is ai-setup/ai-switch.ts.
 */
import type { SettingsRecord } from '../storage/db';

export type AiFeatureId = 'read' | 'improve' | 'summarize' | 'merge' | 'match' | 'chat' | 'reckon';

type BackendField = 'ingestBackend' | 'analyzeBackend' | 'chatBackend' | 'diffSummaryBackend' | 'mergeAnalysisBackend';

export type AiFeature = {
  id: AiFeatureId;
  name: string;
  /** Why someone would turn it on. */
  why: string;
  /** What the model is given. */
  shown: string;
  /** What starts it. */
  runs: string;
  /** How the same job is done with no model. */
  byHand: string;
  /** The setting naming who does it. Absent = the one fixed model named in `fixedModel`. */
  field?: BackendField;
  /** The feature whose model it uses until it is given its own. */
  inherits?: AiFeatureId;
  fixedModel?: string;
};

export const AI_FEATURES: readonly AiFeature[] = [
  {
    id: 'read', name: 'Simplify sources', field: 'ingestBackend',
    why: 'Turns a long document into short statements you can check, connect and search.',
    shown: 'The text of the source, and the names already in this space that match it.',
    runs: 'When you press “Simplify with AI”, or when a web page you let it refresh has changed.',
    byHand: 'Open the source, select some words, and write the statement yourself.',
  },
  {
    id: 'improve', name: 'Suggest improvements', field: 'analyzeBackend',
    why: 'Looks over the whole space for missing links, likely types, duplicates and weak statements.',
    shown: 'The statements in this space.',
    runs: 'When you press Analyze, or on the schedule you set here.',
    byHand: 'Link, merge and set types yourself, on the canvas and in Review.',
  },
  {
    id: 'summarize', name: 'Summarize what changed', field: 'diffSummaryBackend', inherits: 'improve',
    why: 'Says in a few sentences what a new source adds or contradicts.',
    shown: 'The new statements and the ones they touch.',
    runs: 'By itself, when you open Review with statements waiting.',
    byHand: 'Review always counts what is new, matching and in conflict.',
  },
  {
    id: 'merge', name: 'Advise on duplicates', field: 'mergeAnalysisBackend', inherits: 'improve',
    why: 'Gives an opinion on whether two entries are the same thing before you merge them.',
    shown: 'The statements about those two entries.',
    runs: 'When you ask for it while merging.',
    byHand: 'Compare the two side by side and decide.',
  },
  {
    id: 'match', name: 'Match similar names', fixedModel: 'Xenova/bge-small-en-v1.5',
    why: 'Notices that “J. Doe” and “Jane Doe” may be the same person.',
    shown: 'Names and short statements. It runs in this browser, so nothing is sent.',
    runs: 'By itself, once its 33 MB model has been downloaded. You are asked before the download.',
    byHand: 'Names spelled the same always match.',
  },
  {
    id: 'chat', name: 'Ask Shelly', field: 'chatBackend',
    why: 'Answers questions about this space in plain words.',
    shown: 'Your question and the statements that match it.',
    runs: 'When you send a message.',
    byHand: 'Search, and Shelly’s guides and stories.',
  },
  {
    id: 'reckon', name: 'Draft options for a decision', field: 'chatBackend', inherits: 'chat',
    why: 'Drafts ways to reach a goal from the statements you have confirmed.',
    shown: 'Your situation, your goal and the statements that bear on them.',
    runs: 'When you press “Generate proposal”.',
    byHand: 'Decisions already in the space can be settled without it.',
  },
];

export const aiFeature = (id: AiFeatureId): AiFeature => AI_FEATURES.find((f) => f.id === id)!;

type Switches = Pick<SettingsRecord, 'byHandMode' | 'aiFeaturesOff'>;

/** Off when the space uses no AI, or when this one job was turned off. */
export const aiFeatureEnabled = (s: Switches, id: AiFeatureId): boolean =>
  !s.byHandMode && !s.aiFeaturesOff?.includes(id);

/** The setting after turning one job on or off. Unset when nothing is off, so a default space stays default. */
export function withAiFeature(s: Switches, id: AiFeatureId, on: boolean): AiFeatureId[] | undefined {
  const off = (s.aiFeaturesOff ?? []).filter((f) => f !== id);
  if (!on) off.push(id);
  return off.length ? off : undefined;
}

export type Backend = NonNullable<SettingsRecord['ingestBackend']>;

/** Who does a job: its own choice, then the job it inherits from, then the general one. */
export function backendFor(s: SettingsRecord, id: AiFeatureId): Backend | null {
  const feature = aiFeature(id);
  if (!feature.field) return null;
  const own = s[feature.field] as Backend | undefined;
  if (own) return own;
  return feature.inherits ? backendFor(s, feature.inherits) : s.preferredBackend;
}

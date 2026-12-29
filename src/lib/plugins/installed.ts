/**
 * WHICH PLUGINS ARE HERE (F334.5). Matt, 2026-12-29: "the registry would be like a Discover new
 * plugins, so we would want Settings to just list currently installed plugins."
 *
 * A plugin is here when it is part of the app, when it was added on this device, or when this space
 * already uses it: a key pasted from a link, or an older space, needs nobody to add it first. So
 * removing one has to stop the use as well, and says what it deletes before it does.
 */
import type { SettingsRecord } from '../storage/db';
import type { TurtleSettings } from '../rdf/types';
import { AI_FEATURES, backendFor, withAiFeature, type AiFeatureId } from './ai-features';
import { MODEL_PROVIDERS, modelProvider, providerHasKey } from './model-providers';
import { PLUGINS, type PluginId } from './library';

export type InUse = { settings: SettingsRecord; voice: boolean };

/** The fields a plugin keeps in a space. Removing it clears them. */
const FIELDS: Partial<Record<PluginId, (keyof SettingsRecord)[]>> = {
  mistral: ['mistralApiKey'], github: ['githubToken'], google: ['googleClientId'], tavily: ['tavilyApiKey'], meshy: ['meshyApiKey'],
  indico: ['indicoServerUrl', 'indicoApiToken', 'indicoCategoryId'], n8n: ['n8nBaseUrl', 'n8nCurrentsEnabled'], cameras: ['go2rtcBaseUrl'],
  'triple-check': ['tripleCheckEnabled'], voice: ['humeAiApiKey'],
};

const jobOf = (id: string) => (id.startsWith('job-') ? (id.slice(4) as AiFeatureId) : undefined);
const modelOf = (id: string) => (id.startsWith('model-') ? id.slice(6) : undefined);
const jobsDoneBy = (s: SettingsRecord, provider: string) => AI_FEATURES.filter((f) => f.field && !s.aiFeaturesOff?.includes(f.id) && backendFor(s, f.id) === provider);

export const isIncluded = (id: string): boolean => id === 'model-wasm' || !!PLUGINS.find((p) => p.id === id)?.included;

export function isInUse(id: string, { settings: s, voice }: InUse): boolean {
  const job = jobOf(id), model = modelOf(id);
  if (job) return !s.aiFeaturesOff?.includes(job);
  if (model) {
    const p = modelProvider(model);
    return !!p && (jobsDoneBy(s, model).length > 0 || (!!p.keyField && providerHasKey(p, s)) || (model === 'ollama' && !!s.preferLocal));
  }
  return (id === 'voice' && voice) || !!FIELDS[id as PluginId]?.some((f) => !!s[f]);
}

/** `added` is the list kept on this device. A job is on or off in the space, so it is never in it. */
export const isInstalled = (id: string, added: readonly string[], use: InUse): boolean =>
  isIncluded(id) || (!jobOf(id) && added.includes(id)) || isInUse(id, use);

export type Removal = {
  /** Why it cannot go yet. */
  blocked?: string;
  /** What is lost, said before it happens. */
  loses?: string;
  settings: Partial<SettingsRecord>;
  shelly?: Partial<TurtleSettings>;
};

export function removal(id: string, { settings: s, voice }: InUse): Removal {
  const job = jobOf(id), model = modelOf(id);
  if (job) return { settings: { aiFeaturesOff: withAiFeature(s, job, false) } };
  if (model) {
    const p = MODEL_PROVIDERS.find((x) => x.id === model)!;
    const jobs = jobsDoneBy(s, model);
    if (jobs.length && !s.byHandMode) return { blocked: `It does ${jobs.length === 1 ? `“${jobs[0].name}”` : `${jobs.length} jobs`} now. Give that to another AI first.`, settings: {} };
    return {
      loses: p.keyField && providerHasKey(p, s) ? 'The key saved in this space is deleted.' : undefined,
      settings: { ...(p.keyField ? { [p.keyField]: undefined } : {}), ...(model === 'ollama' ? { preferLocal: undefined } : {}) },
    };
  }
  const used = (FIELDS[id as PluginId] ?? []).filter((f) => !!s[f]);
  const secret = used.some((f) => /Key|Token/.test(f));
  return {
    loses: id === 'voice' ? (voice || secret ? 'Voice is turned off in this space, and a Hume key saved in it is deleted.' : undefined) : secret ? 'The key saved in this space is deleted.' : used.some((f) => /(Url|Id)$/.test(f)) ? 'The address or ID saved in this space is deleted.' : used.length ? 'It is turned off in this space.' : undefined,
    settings: Object.fromEntries((FIELDS[id as PluginId] ?? []).map((f) => [f, undefined])),
    ...(id === 'voice' ? { shelly: { voiceEnabled: false, humeApiKey: '', humeSecretKey: '', humeConfigId: '' } } : {}),
  };
}

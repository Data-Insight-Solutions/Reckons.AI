/**
 * THE GALLERY: every optional part in one list, whoever makes it (F296, F334.4). A plugin, a job AI
 * may do and an AI provider are all things the core works without, so one search and the same two
 * filters as the settings page find them all.
 */
import type { SettingsRecord } from '../storage/db';
import { integrations } from '../device/integrations';
import { AI_FEATURES, aiFeatureEnabled, type AiFeature } from './ai-features';
import { companyOf, type Faceted, type ProviderKey } from './facets';
import { KIND_LABELS, PLUGINS, type PluginDef, type PluginKind, type PluginLocality } from './library';
import { MODEL_PROVIDERS, type ModelProvider } from './model-providers';
import type { Requirement } from './requirements';
import { JOB_FEATURES, settingsIndex } from './settings-index';

export type GalleryKind = PluginKind | 'job' | 'model';
export const GALLERY_KINDS: Record<GalleryKind, string> = { job: 'Jobs for AI', model: 'AI providers', ...KIND_LABELS };

export type GalleryItem = Faceted & {
  kind: GalleryKind; locality?: PluginLocality;
  requires?: Requirement[]; gives?: string[]; included?: boolean; guide?: { label: string; href: string };
} & (
  | { plugin: PluginDef; job?: undefined; model?: undefined }
  | { job: AiFeature; plugin?: undefined; model?: undefined }
  | { model: ModelProvider; plugin?: undefined; job?: undefined }
);

const COMPUTER: Requirement = { check: 'computer', text: 'A computer, not a phone or tablet' };
const MODEL_NEEDS: Partial<Record<ModelProvider['id'], Requirement[]>> = {
  ollama: [COMPUTER, { check: 'ollama', text: 'The Ollama program, running, with a model' }],
  'chrome-ai': [{ check: 'chrome-ai', text: 'Chrome on a computer that is large enough' }],
  wasm: [{ check: 'space', gb: 0.6, text: 'About 0.6 GB of space for the usual model' }],
};

/** Any provider can do a job which lets you choose, so the gallery lists the job under each of them. */
const ALL_COMPANIES = [...new Set(MODEL_PROVIDERS.flatMap((p) => companyOf(p.id)))] as ProviderKey[];

export function galleryItems(s: SettingsRecord): GalleryItem[] {
  const configured = new Map(integrations(s).map((i) => [i.id, i.configured]));
  const setUp = new Map(settingsIndex(s).map((e) => [e.id, e.setUp]));
  return [
    ...AI_FEATURES.map((f): GalleryItem => ({
      id: `job-${f.id}`, name: f.name, summary: f.why, kind: 'job', job: f, features: JOB_FEATURES[f.id],
      providers: f.field ? ALL_COMPANIES : ['browser'], setUp: aiFeatureEnabled(s, f.id), words: [f.shown, f.runs],
    })),
    ...MODEL_PROVIDERS.map((p): GalleryItem => ({
      id: `model-${p.id}`, name: p.name, summary: p.summary, kind: 'model', model: p, locality: p.locality, features: ['ai'],
      requires: MODEL_NEEDS[p.id], gives: ['AI that reads and writes'], included: p.id === 'wasm',
      guide: p.id === 'ollama' ? { label: 'Set up Ollama, step by step', href: '/settings/local-ai' } : undefined,
      providers: companyOf(p.id), setUp: setUp.get(`s-${p.id}`), words: [p.maker, p.goes, p.cost, p.license, 'model', 'llm'],
    })),
    ...PLUGINS.map((p): GalleryItem => ({
      id: p.id, name: p.name, summary: p.summary, kind: p.kind, plugin: p, locality: p.locality, features: p.features,
      providers: p.providers, makes: p.makes, requires: p.requires, gives: p.gives, included: p.included, guide: p.guide, setUp: !!p.integration && !!configured.get(p.integration), words: [...p.purposes, p.cost ?? ''],
    })),
  ];
}

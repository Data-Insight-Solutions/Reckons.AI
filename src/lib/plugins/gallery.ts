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
import { JOB_FEATURES, settingsIndex } from './settings-index';

export type GalleryKind = PluginKind | 'job' | 'model';
export const GALLERY_KINDS: Record<GalleryKind, string> = { job: 'Jobs for AI', model: 'AI providers', ...KIND_LABELS };

export type GalleryItem = Faceted & { kind: GalleryKind; locality?: PluginLocality } & (
  | { plugin: PluginDef; job?: undefined; model?: undefined }
  | { job: AiFeature; plugin?: undefined; model?: undefined }
  | { model: ModelProvider; plugin?: undefined; job?: undefined }
);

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
      id: `model-${p.id}`, name: p.name, summary: p.goes, kind: 'model', model: p, locality: p.locality, features: ['ai'],
      providers: companyOf(p.id), setUp: setUp.get(`s-${p.id}`), words: [p.maker, p.cost, p.license, 'model', 'llm'],
    })),
    ...PLUGINS.map((p): GalleryItem => ({
      id: p.id, name: p.name, summary: p.summary, kind: p.kind, plugin: p, locality: p.locality, features: p.features,
      providers: p.providers, setUp: !!p.integration && !!configured.get(p.integration), words: p.purposes,
    })),
  ];
}

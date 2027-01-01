/** Which of the plugins that make things are connected right now, and why another one is not (F58.14). */
import type { GenerationStage } from '$lib/generation/protocol';
import { LOCALITY_LABELS, PLUGINS, type PluginId } from '$lib/plugins/library';
import { installed } from '$lib/stores/plugins.svelte';
import { known as runnerKnown } from '$lib/runner/client';
import { generationJobs as gen } from '$lib/stores/generation-jobs.svelte';
import { settings } from '$lib/stores/settings.svelte';
const STAGE: Partial<Record<PluginId, GenerationStage>> = { 'make-pictures': 'image', 'make-video': 'video', 'make-splats': 'splat', 'make-music': 'music' };
export function connected(id: PluginId): boolean { const stage = STAGE[id]; return stage ? gen.available(stage) : id === 'meshy' ? !!settings().meshyApiKey : id === 'draw-books' ? runnerKnown() : PLUGINS.find((p) => p.id === id)?.use ? installed(id) : !!PLUGINS.find((p) => p.id === id)?.included; }
export interface Service { id: PluginId; name: string; where: string; ready: boolean; /** In a few words, why not. */ why: string }
export function serviceOf(id: PluginId): Service {
  const p = PLUGINS.find((x) => x.id === id)!, stage = STAGE[id], ready = connected(id);
  return { id, name: p.name, where: LOCALITY_LABELS[p.locality], ready, why: ready ? '' : stage && gen.capabilities ? 'not installed' : id === 'meshy' ? 'no key yet' : 'not connected' };
}

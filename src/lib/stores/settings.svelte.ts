import { setAiOff } from '../ai-setup/ai-switch';
import { aiFeatureEnabled, type AiFeatureId } from '../plugins/ai-features';
import { DEFAULT_SETTINGS, getSettings, saveSettings, type SettingsRecord } from '../storage/db';

let _settings = $state<SettingsRecord>(DEFAULT_SETTINGS);
let loaded = $state(false);

export function settings(): SettingsRecord {
  return _settings;
}
/** The person chose to work by hand in this space: hide AI controls and run no model (F333.1). */
export function byHand(): boolean {
  return !!_settings.byHandMode;
}
/** Whether this one AI job may run in this space (F334.1). Screens hide its controls when not. */
export function aiOn(feature: AiFeatureId): boolean {
  return aiFeatureEnabled(_settings, feature);
}
export function settingsLoaded(): boolean {
  return loaded;
}

export async function loadSettings() {
  _settings = await getSettings();
  setAiOff(!!_settings.byHandMode, _settings.aiFeaturesOff);
  loaded = true;
}

export async function updateSettings(patch: Partial<SettingsRecord>) {
  // A patch built from reactive state (a $state array, or an item read back from settings()) carries Svelte
  // proxies, which IndexedDB cannot clone: the put threw DataCloneError while memory already showed the change.
  const plain = $state.snapshot(patch) as Partial<SettingsRecord>;
  _settings = { ..._settings, ...plain };
  setAiOff(!!_settings.byHandMode, _settings.aiFeaturesOff);
  await saveSettings(plain);
}

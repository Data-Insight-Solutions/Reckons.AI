export const SETTINGS_KEY = 'reckons.spells.v2';
const LEGACY_SETTINGS_KEY = 'reckons.spells.v1';
export interface SpellSettings {
  balloonCount: number;
  buoyancyDecay: number;
  boxInterval: number;
  fallHeight: number;
  micGain: number;
  shoutThreshold: number;
  spellHints: boolean;
  owl: boolean;
  spellLock: boolean;
  clickToCast: boolean;
}
export const DEFAULT_SETTINGS: Readonly<SpellSettings> = Object.freeze({ balloonCount: 5, buoyancyDecay: 0.045,
  boxInterval: 7, fallHeight: 6, micGain: 1.5, shoutThreshold: 0.18, spellHints: true, owl: true, spellLock: false, clickToCast: true });
export const SETTING_RULES = {
  balloonCount: { entity: 'balloons', attribute: 'count', min: 1, max: 12, step: 1 },
  buoyancyDecay: { entity: 'balloons', attribute: 'buoyancy-decay', min: 0.005, max: 0.15, step: 0.005 },
  boxInterval: { entity: 'box', attribute: 'fall-interval', min: 2, max: 20, step: 1 },
  fallHeight: { entity: 'box', attribute: 'fall-height', min: 4, max: 8, step: 0.5 },
  micGain: { entity: 'mic', attribute: 'gain', min: 0.1, max: 5, step: 0.1 },
  shoutThreshold: { entity: 'mic', attribute: 'shout-threshold', min: 0.03, max: 0.8, step: 0.01 },
  spellHints: { entity: 'room-settings', attribute: 'spell-hints' },
  owl: { entity: 'room-settings', attribute: 'owl' },
  spellLock: { entity: 'room-settings', attribute: 'spell-lock' },
  clickToCast: { entity: 'room-settings', attribute: 'click-to-cast' },
} as const;
export type SettingsKey = keyof SpellSettings;
export interface Fact { subject: string; predicate: string; object: string; objectType?: 'iri' | 'literal' | 'bnode' }
export const CONCEPT = 'urn:kbase:concept/';
export const PREDICATE = 'urn:kbase:predicate/';
export const settingSubject = (key: SettingsKey) => `${CONCEPT}spell-${SETTING_RULES[key].entity}`;
export const settingPredicate = (key: SettingsKey) => PREDICATE + SETTING_RULES[key].attribute;

function validValue(key: SettingsKey, value: unknown): boolean {
  const rule = SETTING_RULES[key];
  return 'min' in rule ? typeof value === 'number' && Number.isFinite(value) && value >= rule.min && value <= rule.max
    && (key !== 'balloonCount' || Number.isInteger(value)) : typeof value === 'boolean';
}

export function validateSettings(input: unknown): SpellSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Settings must be a JSON object.');
  const values = input as Record<string, unknown>;
  for (const key of Object.keys(values)) if (!(key in SETTING_RULES) || !Object.hasOwn(SETTING_RULES, key)) throw new Error(`Unknown setting: ${key}`);
  for (const key of Object.keys(SETTING_RULES) as SettingsKey[]) {
    if (!Object.hasOwn(values, key) || !validValue(key, values[key])) throw new Error(`Invalid setting: ${key}`);
  }
  return Object.fromEntries(Object.keys(SETTING_RULES).map(key => [key, values[key]])) as unknown as SpellSettings;
}

export function importSettings(json: string): SpellSettings {
  let envelope: unknown;
  try { envelope = JSON.parse(json); } catch { throw new Error('That file is not valid JSON.'); }
  if (!envelope || typeof envelope !== 'object' || !('version' in envelope) || envelope.version !== 1 || !('settings' in envelope)) {
    throw new Error('Expected a version 1 Spell Canvas settings file.');
  }
  // Saved v1 files predate these two controls. Only the new optional fields gain defaults.
  return validateSettings({ spellLock: false, clickToCast: true, ...(envelope.settings as object) });
}
export const exportSettings = (settings: SpellSettings) => JSON.stringify({ version: 1, settings: validateSettings(settings) }, null, 2);
export interface SettingsStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export function loadSettings(storage?: SettingsStorage): SpellSettings {
  try {
    const raw = storage?.getItem(SETTINGS_KEY); if (raw) return importSettings(raw);
    const legacy = storage?.getItem(LEGACY_SETTINGS_KEY);
    // The old fallback wrote the opt-in default even without a user choice. Upgrade that rail
    // once; authored spellbook facts and explicit JSON imports still take precedence.
    if (legacy) return { ...importSettings(legacy), clickToCast: true };
  } catch { /* Invalid local fallback cannot block play. */ }
  return { ...DEFAULT_SETTINGS };
}
export function saveSettings(storage: SettingsStorage, settings: SpellSettings): void {
  storage.setItem(SETTINGS_KEY, exportSettings(settings)); // callers surface quota/privacy-mode errors
}

/** Space values take precedence per attribute. Invalid edited values fall back with a visible diagnostic. */
export function settingsFromFacts(facts: readonly Fact[], fallback: SpellSettings): { settings: SpellSettings; warnings: string[] } {
  const settings = { ...fallback }, warnings: string[] = [];
  for (const key of Object.keys(SETTING_RULES) as SettingsKey[]) {
    const fact = [...facts].reverse().find(f => f.subject === settingSubject(key) && f.predicate === settingPredicate(key));
    if (!fact) continue;
    const value = typeof DEFAULT_SETTINGS[key] === 'boolean'
      ? (fact.object === 'true' ? true : fact.object === 'false' ? false : null) : fact.object.trim() ? Number(fact.object) : NaN;
    if (validValue(key, value)) Object.assign(settings, { [key]: value });
    else warnings.push(`Invalid ${SETTING_RULES[key].attribute} in the spellbook; using the saved value.`);
  }
  return { settings, warnings };
}
export function settingsFacts(settings: SpellSettings): Fact[] {
  const checked = validateSettings(settings);
  return (Object.keys(SETTING_RULES) as SettingsKey[]).map(key => ({ subject: settingSubject(key), predicate: settingPredicate(key), object: String(checked[key]) }));
}

/** Deliberately small grammar: no model, remote service or arbitrary attribute execution. */
export function owlSettingsCommand(text: string, current: SpellSettings): SpellSettings | null {
  const match = text.trim().toLowerCase().match(/^set (balloons|box interval|mic gain|buoyancy decay|fall height|shout threshold|hints|owl|spell lock|click to cast) to (\d+(?:\.\d+)?|on|off)$/);
  if (!match) return null;
  const keys: Record<string, SettingsKey> = { balloons: 'balloonCount', 'box interval': 'boxInterval', 'mic gain': 'micGain',
    'buoyancy decay': 'buoyancyDecay', 'fall height': 'fallHeight', 'shout threshold': 'shoutThreshold', hints: 'spellHints', owl: 'owl', 'spell lock': 'spellLock', 'click to cast': 'clickToCast' };
  const value = match[2] === 'on' ? true : match[2] === 'off' ? false : Number(match[2]);
  return validateSettings({ ...current, [keys[match[1]]]: value });
}

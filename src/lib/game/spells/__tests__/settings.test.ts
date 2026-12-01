import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_KEY, exportSettings, importSettings, loadSettings, owlSettingsCommand, saveSettings, settingsFacts, settingsFromFacts, validateSettings } from '../settings';

describe('settings', () => {
  it('round-trips a complete validated settings file', () => {
    const changed = { ...DEFAULT_SETTINGS, balloonCount: 8, owl: false };
    expect(importSettings(exportSettings(changed))).toEqual(changed);
  });
  it('enables tapping by default and migrates only the old local fallback', () => {
    expect(DEFAULT_SETTINGS.clickToCast).toBe(true);
    const values = new Map([['reckons.spells.v1', exportSettings({ ...DEFAULT_SETTINGS, clickToCast: false, balloonCount: 7 })]]);
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(loadSettings(storage)).toEqual({ ...DEFAULT_SETTINGS, balloonCount: 7 });
    saveSettings(storage, { ...DEFAULT_SETTINGS, clickToCast: false });
    expect(values.has(SETTINGS_KEY)).toBe(true);
    expect(loadSettings(storage).clickToCast).toBe(false);
    expect(importSettings(values.get('reckons.spells.v1')!).clickToCast).toBe(false);
  });
  it.each(['{bad', 'null', '[]', '{"version":2,"settings":{}}', '{"version":1,"settings":{"balloonCount":8}}'])('rejects invalid import %s', json => {
    expect(() => importSettings(json)).toThrow();
  });
  it.each([{ balloonCount: 2.5 }, { balloonCount: 100 }, { micGain: NaN }, { boxInterval: 0 }, { owl: 'false' }, { secret: 'unknown' }])('rejects unsafe values %j', patch => {
    expect(() => validateSettings({ ...DEFAULT_SETTINGS, ...patch })).toThrow();
  });
  it('survives missing or corrupt local storage and surfaces write failures', () => {
    expect(loadSettings({ getItem: () => '{broken', setItem: () => {} })).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings({ getItem: () => { throw new Error('disabled'); }, setItem: () => {} })).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, { ...DEFAULT_SETTINGS })).toThrow('quota');
  });
  it('reads the space first, and only falls back for missing or invalid attributes', () => {
    const fallback = { ...DEFAULT_SETTINGS, balloonCount: 4, micGain: 2 };
    const facts = settingsFacts({ ...DEFAULT_SETTINGS, balloonCount: 9 });
    const count = facts.find(f => f.predicate.endsWith('/count'))!;
    expect(settingsFromFacts([count], fallback).settings).toEqual({ ...fallback, balloonCount: 9 });
    const invalid = settingsFromFacts([{ ...count, object: 'nine' }], fallback);
    expect(invalid.settings.balloonCount).toBe(4); expect(invalid.warnings).toHaveLength(1);
  });
  it('gives Owl commands and manual attributes identical settings', () => {
    const chat = owlSettingsCommand('set balloons to 8', { ...DEFAULT_SETTINGS })!;
    expect(settingsFromFacts(settingsFacts(chat), { ...DEFAULT_SETTINGS }).settings).toEqual(chat);
    expect(owlSettingsCommand('set hints to off', chat)?.spellHints).toBe(false);
    expect(owlSettingsCommand('draw a dragon', chat)).toBeNull();
    expect(() => owlSettingsCommand('set balloons to 100', chat)).toThrow();
  });
  it('persists both casting modes and imports older v1 settings with safe defaults', () => {
    const locked = owlSettingsCommand('set spell lock to on', { ...DEFAULT_SETTINGS })!;
    const tapping = owlSettingsCommand('set click to cast to on', locked)!;
    expect(importSettings(exportSettings(tapping))).toEqual({ ...DEFAULT_SETTINGS, spellLock: true, clickToCast: true });
    expect(settingsFromFacts(settingsFacts(tapping), { ...DEFAULT_SETTINGS }).settings).toEqual(tapping);
    const { spellLock, clickToCast, ...old } = DEFAULT_SETTINGS;
    expect(importSettings(JSON.stringify({ version: 1, settings: old }))).toEqual(DEFAULT_SETTINGS);
  });
});

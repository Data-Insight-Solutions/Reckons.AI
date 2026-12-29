import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../storage/db';
import { AiOffError, aiFeatureOn, assertAiOn, setAiOff } from '../../ai-setup/ai-switch';
import { licenseName } from '../../ai-setup/ollama-facts';
import { AI_FEATURES, aiFeatureEnabled, backendFor, withAiFeature } from '../ai-features';
import { MODEL_PROVIDERS, modelUse, providerHasKey } from '../model-providers';
import { extractors } from '../../integrations/llm/extractors';

const base = { ...DEFAULT_SETTINGS, preferredBackend: 'ollama' as const, ingestBackend: undefined, analyzeBackend: undefined, chatBackend: undefined, diffSummaryBackend: undefined, mergeAnalysisBackend: undefined };

describe('AI jobs as optional plugins', () => {
  afterEach(() => setAiOff(false));

  it('says of every job why, what it sees, when it runs and how to do without', () => {
    for (const f of AI_FEATURES) {
      for (const line of [f.why, f.shown, f.runs, f.byHand]) expect(line.length, f.id).toBeGreaterThan(15);
      expect(!!f.field || !!f.fixedModel, f.id).toBe(true);
    }
  });

  it('turns one job off and on again without touching the others', () => {
    const off = withAiFeature({}, 'chat', false);
    expect(off).toEqual(['chat']);
    expect(aiFeatureEnabled({ aiFeaturesOff: off }, 'chat')).toBe(false);
    expect(aiFeatureEnabled({ aiFeaturesOff: off }, 'read')).toBe(true);
    expect(withAiFeature({ aiFeaturesOff: off }, 'chat', true)).toBeUndefined();
    expect(withAiFeature({ aiFeaturesOff: off }, 'chat', false)).toEqual(['chat']); // not listed twice
  });

  it('No AI wins over every single switch', () => {
    for (const f of AI_FEATURES) expect(aiFeatureEnabled({ byHandMode: true }, f.id)).toBe(false);
  });

  it('stops a job where it starts, and says which one is off', () => {
    setAiOff(false, ['read']);
    expect(aiFeatureOn('chat')).toBe(true);
    expect(() => assertAiOn('chat')).not.toThrow();
    expect(() => assertAiOn('read')).toThrow(AiOffError);
    expect(() => assertAiOn('read')).toThrow('Simplify sources');
    setAiOff(true, ['read']);
    expect(() => assertAiOn('read')).toThrow('work by hand'); // the wider reason
  });

  it('finds who does a job: its own choice, then the job it follows, then the general one', () => {
    expect(backendFor(base, 'merge')).toBe('ollama');
    expect(backendFor({ ...base, analyzeBackend: 'claude' }, 'merge')).toBe('claude');
    expect(backendFor({ ...base, analyzeBackend: 'claude', mergeAnalysisBackend: 'gemini' }, 'merge')).toBe('gemini');
    expect(backendFor(base, 'match')).toBeNull();
  });
});

describe('where the models come from', () => {
  it('describes every provider that can read a source, and no other', () => {
    expect(MODEL_PROVIDERS.map((p) => p.id).sort()).toEqual(extractors().map((e) => e.id).filter((id) => id !== 'mock').sort());
  });

  it('gives every company its own page on what it does with your text', () => {
    for (const p of MODEL_PROVIDERS.filter((p) => p.locality === 'cloud')) {
      expect(p.links.some((l) => /does with your text/.test(l.label)), p.id).toBe(true);
      expect(providerHasKey(p, { ...base, [p.keyField!]: undefined }), p.id).toBe(false);
      expect(providerHasKey(p, { ...base, [p.keyField!]: 'k' }), p.id).toBe(true);
    }
    for (const p of MODEL_PROVIDERS) for (const l of p.links) expect(l.href).toMatch(/^https:\/\//);
  });

  it('counts which model read what, leaving out what a person wrote', () => {
    expect(modelUse([
      { extractionBackend: 'ollama', extractionModel: 'gemma3:4b' }, { extractionBackend: 'ollama', extractionModel: 'gemma3:4b' },
      { extractionBackend: 'claude' }, { extractionBackend: 'manual' }, {},
      { analysisProvider: 'claude', analysisModel: 'claude-opus-5-6' },
    ])).toEqual([
      { provider: 'ollama', model: 'gemma3:4b', sources: 2 },
      { provider: 'claude', model: 'claude-opus-5-6', sources: 1 },
      { provider: 'claude', model: 'model not recorded', sources: 1 },
    ]);
  });

  it('names a license from the start of its text', () => {
    expect(licenseName('\n   Apache License\n  Version 2.0')).toBe('Apache License');
    expect(licenseName('Gemma Terms of Use \n\nLast modified')).toBe('Gemma Terms of Use');
    expect(licenseName('MIT')).toBe('MIT license');
    expect(licenseName(undefined)).toBe('license not stated');
  });
});

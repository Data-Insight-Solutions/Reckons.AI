import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GEMINI_MODEL, currentGeminiModel } from '../cloud-models';

describe('currentGeminiModel', () => {
  it('replaces a retired or empty name with the default', () => {
    for (const m of ['gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite', '', '  ', undefined, null]) {
      expect(currentGeminiModel(m)).toBe(DEFAULT_GEMINI_MODEL);
    }
  });
  it('keeps any other choice, including one this app has never heard of', () => {
    expect(currentGeminiModel('gemini-4-neon')).toBe('gemini-4-neon');
    expect(currentGeminiModel('gemini-2.0-flash-custom-tune')).toBe('gemini-2.0-flash-custom-tune');
  });
  it('no source file falls back to a retired model by name', () => {
    const hits = execFileSync('git', ['grep', '-lE', "gemini-2\\.0-flash['\"]", '--', 'src'], { encoding: 'utf8' }).trim().split('\n');
    expect(hits.filter((f) => !f.includes('__tests__'))).toEqual([]);
  });
});

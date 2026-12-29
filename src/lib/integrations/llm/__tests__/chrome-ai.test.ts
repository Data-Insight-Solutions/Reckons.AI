import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatChromeAI, chromeAIAvailability } from '../providers';

const turn = [{ role: 'user' as const, content: 'The ferry leaves at dawn.' }];
function chrome(state: string, prompt = vi.fn(async () => '[]')) {
  const destroy = vi.fn();
  const create = vi.fn(async () => ({ prompt, destroy }));
  vi.stubGlobal('LanguageModel', { availability: async () => state, create });
  return { create, prompt, destroy };
}
afterEach(() => vi.unstubAllGlobals());

describe("Chrome's built-in model", () => {
  it('is unavailable in a browser without it, and says what it needs', async () => {
    expect(await chromeAIAvailability()).toBe('unavailable');
    await expect(chatChromeAI(turn, '')).rejects.toThrow(/desktop Chrome 148/);
  });
  it('is not asked for a session on a computer that cannot run it', async () => {
    const c = chrome('unavailable');
    await expect(chatChromeAI(turn, '')).rejects.toThrow(/not available here/);
    expect(c.create).not.toHaveBeenCalled();
  });
  it('sends the instructions as the system prompt and holds the reply to the schema', async () => {
    const c = chrome('available');
    const schema = { type: 'array' };
    expect(await chatChromeAI(turn, 'read this', undefined, schema)).toBe('[]');
    expect(c.create).toHaveBeenCalledWith({ initialPrompts: [{ role: 'system', content: 'read this' }] });
    expect(c.prompt).toHaveBeenCalledWith('The ferry leaves at dawn.', { responseConstraint: schema, omitResponseConstraintInput: true });
    expect(c.destroy).toHaveBeenCalled();
  });
  it('frees the session when the reading fails', async () => {
    const c = chrome('available', vi.fn(async () => { throw new Error('too long'); }));
    await expect(chatChromeAI(turn, '')).rejects.toThrow('too long');
    expect(c.destroy).toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiOff, AiOffError, setAiOff } from '../ai-switch';
import * as providers from '../../integrations/llm/providers';
import { extractWithClaude } from '../../integrations/llm/claude';
import { chatWithWasm, setDownloadConsentHandler } from '../../integrations/llm/wasm';
import { embedMany, isEmbedderReady } from '../../embed';
import { extractWithOllama } from '../../integrations/llm/ollama-extract';

/** By hand (F333.1): no model is contacted, whichever door is tried. */
describe('AI off for a space', () => {
  const fetching = vi.spyOn(globalThis, 'fetch');
  afterEach(() => { setAiOff(false); fetching.mockReset(); });

  it('refuses every provider before anything is sent', async () => {
    setAiOff(true);
    expect(aiOff()).toBe(true);
    const turn = [{ role: 'user' as const, content: 'hello' }];
    const calls = [
      () => providers.chatClaude(turn, '', 'k', 'claude-opus-5-5'),
      () => providers.chatOpenAI(turn, '', 'k'),
      () => providers.chatGemini(turn, '', 'k'),
      () => providers.chatOpenRouter(turn, '', 'k'),
      () => providers.chatReckons(turn, '', 'k'),
      () => providers.chatChromeAI(turn, ''),
      () => providers.chatOllama(turn, '', 'gemma3:4b'),
      () => providers.chatOllamaStructured(turn, '', {}, 'gemma3:4b'),
      () => extractWithClaude('text', 'title', { apiKey: 'k' }),
      () => embedMany(['a']),
    ];
    fetching.mockImplementation(async (input) => {
      // Looking up which models are installed sends nothing of the person's.
      if (String(input).endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'gemma3:4b' }] }));
      throw new Error(`contacted ${String(input)}`);
    });
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(AiOffError);
    await expect(extractWithOllama('text', 'title', { model: 'gemma3:4b' })).rejects.toBeInstanceOf(AiOffError);
  });

  it('does not ask to download a model it will not run', async () => {
    setAiOff(true);
    const ask = vi.fn(async () => true);
    setDownloadConsentHandler(ask);
    await expect(chatWithWasm([], '')).rejects.toBeInstanceOf(AiOffError);
    expect(ask).not.toHaveBeenCalled();
    expect(await isEmbedderReady()).toBe(false);
    setDownloadConsentHandler(null);
  });
});

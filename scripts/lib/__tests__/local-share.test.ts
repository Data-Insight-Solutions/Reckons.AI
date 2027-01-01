import { describe, expect, it } from 'vitest';
import { addOllamaLine, cloudTurn, localShare, none } from '../local-share';

const day = (ts: string) => ts.slice(0, 10);

describe('local share', () => {
  it('reads what a request took in and wrote out of the Ollama log, and ignores the rest', () => {
    const t = none();
    addOllamaLine(t, 'slot print_timing: id 0 | task 1 | prompt eval time =      50.00 ms /   407 tokens (  0.13 ms per token, 7657.86 tokens per second)');
    addOllamaLine(t, 'slot print_timing: id 0 | task 1 |        eval time =    4000.00 ms /   657 tokens (  6.47 ms per token, 154.60 tokens per second)');
    addOllamaLine(t, 'slot print_timing: id 0 | task 1 |       total time =    4050.00 ms /  1064 tokens');
    expect(t).toEqual({ read: 407, written: 657, seconds: 4.05, requests: 1 });
  });
  it('counts what Claude read for the first time apart from what it read again', () => {
    const turn = cloudTurn({ timestamp: '2026-12-29T10:00:00Z', requestId: 'r', message: { id: 'm', model: 'claude-opus-5-6', usage: { input_tokens: 5, cache_creation_input_tokens: 95, cache_read_input_tokens: 9000, output_tokens: 40 } } }, day);
    expect(turn).toEqual({ day: '2026-12-29', key: 'r|m', read: 100, written: 40, cached: 9000 });
  });
  it('does not count the local deputy as cloud work', () => {
    expect(cloudTurn({ timestamp: '2026-12-29T10:00:00Z', message: { model: 'qwen4-160k', usage: { output_tokens: 40 } } }, day)).toBeNull();
  });
  it('gives the local part, and no number for a day with no work', () => {
    expect(localShare({ read: 25, written: 10 }, { read: 75, written: 30 })).toEqual({ read: 0.25, written: 0.25 });
    expect(localShare({ read: 0, written: 0 }, { read: 0, written: 0 })).toEqual({ read: null, written: null });
  });
});

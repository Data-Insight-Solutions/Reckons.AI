/**
 * Which AI would read a source right now, in words a person can act on (F333).
 *
 * "Simplify with AI" must say where the text goes before it goes there, and must lead to setup, not
 * to an error or a surprise download, when nothing is ready.
 */
import type { SettingsRecord } from '../storage/db';
import { extractorFor, type ExtractorId } from '../integrations/llm/extractors';

export type Reader = { id: ExtractorId; name: string; onDevice: boolean; where: string };

const NAMES: Partial<Record<ExtractorId, string>> = {
  claude: 'Claude', openai: 'OpenAI', gemini: 'Gemini', openrouter: 'OpenRouter', reckons: 'Reckons.AI cloud',
  ollama: 'Ollama', 'chrome-ai': 'Chrome’s built-in AI', wasm: 'a small AI in this browser', mock: 'the test reader',
};

/** The reader the person has set up, or null. The in-browser model counts only when chosen by name. */
export function chosenReader(s: SettingsRecord): Reader | null {
  const extractor = extractorFor(s.ingestBackend ?? s.preferredBackend);
  if (!extractor || !extractor.ready(s)) return null;
  const name = NAMES[extractor.id] ?? extractor.id;
  if (extractor.id === 'ollama') {
    const base = s.ollamaBaseUrl || 'http://localhost:11434';
    let local = true;
    try { local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(base).hostname); } catch { /* reported by the check */ }
    return { id: 'ollama', name, onDevice: local, where: local ? 'Ollama reads it on this computer.' : `Ollama reads it on another computer, at ${base}.` };
  }
  const onDevice = extractor.locality === 'browser';
  return { id: extractor.id, name, onDevice, where: onDevice ? `Read on this device by ${name}.` : `The text is sent to ${name} over the internet.` };
}

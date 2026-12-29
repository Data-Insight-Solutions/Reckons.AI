/**
 * EXTRACTORS AS PLUGINS (F61 / F332) — the first capability the app drives by lookup, not by name.
 *
 * Reading a source with a model is optional. The core keeps sources, statements and review; an
 * extractor is something a person adds to it. Each one declares where it runs, whether it is ready,
 * which model it would use, and one function that turns text into candidate statements. Its code is
 * loaded only when it is used, so ingest carries none of them.
 *
 * Adding a provider: add one entry here. `ingest()` does not change.
 */
import type { SettingsRecord } from '../../storage/db';
import type { ExtractionLocality } from '../../rdf/types';
import { extractionLocalityForBackend } from '../../ingest/extraction-run';
import { buildExtractionUserPrompt, parseTriplesJSONWithReport, type ExtractedTriple } from './extractor';
import { DEFAULT_GEMINI_MODEL } from './cloud-models';
import { ollamaModelFor } from './model-for-task';

export type ExtractorId = NonNullable<SettingsRecord['ingestBackend']>;

export type ExtractRequest = {
  text: string;
  title: string;
  systemPrompt: string;
  graphContext: string;
  settings: SettingsRecord;
  /** The model named by `model()`, already resolved against what is installed. */
  model: string;
  /** True for code repositories, whose system prompt must not be swapped for a shorter one. */
  isRepository: boolean;
  signal?: AbortSignal;
};

export type ExtractOutput = {
  triples: ExtractedTriple[];
  /** Known only where the raw reply is visible to us. */
  candidateCount?: number;
  parserRejectedCount?: number;
};

export type Extractor = {
  id: ExtractorId;
  locality: ExtractionLocality;
  /** False when it cannot run as configured (a missing key). */
  ready: (s: SettingsRecord) => boolean;
  /** The model that will run. Async because a local server decides what it has. */
  model: (s: SettingsRecord) => string | Promise<string>;
  schemaId?: (s: SettingsRecord) => string | undefined;
  extract: (r: ExtractRequest) => Promise<ExtractOutput>;
};

const always = () => true;
const fromRaw = (raw: string): ExtractOutput => parseTriplesJSONWithReport(raw);
const userTurn = (r: ExtractRequest) =>
  [{ role: 'user' as const, content: buildExtractionUserPrompt(r.text, r.title, r.graphContext) }];
const define = (e: Omit<Extractor, 'locality'>): Extractor => ({ ...e, locality: extractionLocalityForBackend(e.id) });

const LIST: Extractor[] = [
  define({
    id: 'claude',
    ready: (s) => !!s.claudeApiKey,
    model: (s) => s.claudeModel ?? 'claude-opus-5-5',
    extract: async (r) => {
      const { extractWithClaude } = await import('./claude');
      return { triples: await extractWithClaude(r.text, r.title, {
        apiKey: r.settings.claudeApiKey!, model: r.settings.claudeModel,
        systemPrompt: r.systemPrompt, graphContext: r.graphContext, signal: r.signal,
      }) };
    },
  }),
  define({
    id: 'openai',
    ready: (s) => !!s.openaiApiKey,
    model: (s) => s.openaiModel ?? 'gpt-4o-mini',
    extract: async (r) => {
      const { chatOpenAI } = await import('./providers');
      return fromRaw(await chatOpenAI(userTurn(r), r.systemPrompt, r.settings.openaiApiKey!, r.settings.openaiModel, undefined, r.signal));
    },
  }),
  define({
    id: 'gemini',
    ready: (s) => !!s.geminiApiKey,
    model: (s) => s.geminiModel ?? DEFAULT_GEMINI_MODEL,
    extract: async (r) => {
      const { chatGemini } = await import('./providers');
      return fromRaw(await chatGemini(userTurn(r), r.systemPrompt, r.settings.geminiApiKey!, r.settings.geminiModel, undefined, r.signal));
    },
  }),
  define({
    id: 'openrouter',
    ready: (s) => !!s.openrouterApiKey,
    model: (s) => s.openrouterModel ?? 'meta-llama/llama-3.2-3b-instruct:free',
    extract: async (r) => {
      const { chatOpenRouter } = await import('./providers');
      return fromRaw(await chatOpenRouter(userTurn(r), r.systemPrompt, r.settings.openrouterApiKey!, r.settings.openrouterModel, undefined, r.signal));
    },
  }),
  define({
    id: 'reckons',
    ready: (s) => !!s.reckonsApiKey,
    model: (s) => s.reckonsModel ?? '@cf/meta/llama-3.1-8b-instruct',
    extract: async (r) => {
      const { chatReckons } = await import('./providers');
      return fromRaw(await chatReckons(userTurn(r), r.systemPrompt, r.settings.reckonsApiKey!, r.settings.reckonsBaseUrl, r.settings.reckonsModel, undefined, r.signal));
    },
  }),
  define({
    id: 'ollama',
    ready: always,
    // The recorded model IS the model that will run: a bare name resolves to the installed tag, and
    // nothing configured (or a name not installed) picks the best installed model instead of one the
    // server cannot serve.
    model: async (s) => {
      const { installedOllamaModels, ollamaReachable } = await import('./prefer-local');
      const base = s.ollamaBaseUrl || 'http://localhost:11434';
      await ollamaReachable(base); // refreshes the probe, which caches the installed names
      return ollamaModelFor('ingest', s, installedOllamaModels(base)) ?? ollamaModelFor('ingest', s) ?? OLLAMA_AUTOMATIC;
    },
    schemaId: (s) => (s.ollamaStructuredExtraction !== false ? 'extracted-triple-json-schema-v1' : undefined),
    extract: async (r) => {
      const { extractWithOllama } = await import('./ollama-extract');
      const s = r.settings;
      return { triples: await extractWithOllama(r.text, r.title, {
        model: r.model === OLLAMA_AUTOMATIC ? undefined : r.model, // undefined = resolved against the server
        baseUrl: s.ollamaBaseUrl,
        // Repository sources carry a code-aware system prompt; an override stops small-model
        // prompt selection from replacing it.
        systemPromptOverride: r.isRepository ? r.systemPrompt : undefined,
        promptMode: s.ollamaPromptMode,
        structured: s.ollamaStructuredExtraction !== false,
        graphContext: r.graphContext,
        signal: r.signal,
        // Opt-in second pass (F146 extract-then-critic). Off unless the user asks: measured at 63%
        // vs 74% single-pass on 2026-09-04, so it costs a second generation for a benefit that has
        // not been demonstrated.
        thinking: s.ollamaThinkingMode === true,
      }) };
    },
  }),
  define({
    id: 'chrome-ai',
    ready: always,
    model: () => 'chrome-ai',
    extract: async (r) => {
      const [{ chatChromeAI }, { buildExtractedTripleSchema }] = await Promise.all([import('./providers'), import('./extractor')]);
      return fromRaw(await chatChromeAI(userTurn(r), r.systemPrompt, undefined, buildExtractedTripleSchema()));
    },
  }),
  define({
    id: 'wasm',
    ready: always,
    model: (s) => s.wasmIngestModel || s.wasmModel || 'onnx-community/Qwen2.5-0.5B-Instruct',
    extract: async (r) => {
      const { extractWithWasm } = await import('./wasm');
      return { triples: await extractWithWasm(r.text, r.title, r.settings.wasmIngestModel || r.settings.wasmModel, r.graphContext) };
    },
  }),
  define({
    // Tests only. Never a fallback: placeholder statements in a real space are invented facts.
    id: 'mock',
    ready: always,
    model: () => 'mock',
    extract: async (r) => {
      const [{ corpusFixtureTriples }, { extractMock }] = await Promise.all([import('./corpus-fixture'), import('./extractor')]);
      return { triples: (await corpusFixtureTriples(r.text)) ?? extractMock(r.text, r.title) };
    },
  }),
];

const OLLAMA_AUTOMATIC = 'ollama (automatic)';

/** The extractor registered under this id, or undefined: 'manual' and unknown names have none. */
export function extractorFor(id: string | undefined): Extractor | undefined {
  return LIST.find((e) => e.id === id);
}

export function extractors(): readonly Extractor[] {
  return LIST;
}

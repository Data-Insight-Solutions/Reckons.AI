import { DEFAULT_GEMINI_MODEL } from './cloud-models';
import { chatClaude, chatOpenAI, chatGemini, chatOllama, chatReckons, chatChromeAI, type ChatMessage } from './providers';
import { ollamaModelFor } from './model-for-task';
import { chatWithWasm } from './wasm';
import { installedOllamaModels, preferLocalBackendSync } from './prefer-local';
import type { KBAction, KBContext, TurtleChatResponse } from '$lib/types/turtle-chat';
import { ethicsPreambleFor, localityOf } from '../../safety/content-policy';
import { STRUCTURED_PROPOSAL_MARKER, mockProposalReply } from '../../rdf/reckoning-proposal';

const SYSTEM_PROMPT = `You are Shelly, a friendly low-poly turtle companion for Reckons.AI — a personal knowledge base tool built on RDF Turtle format (.ttl).

Your personality: warm, curious, occasionally uses turtle puns, never condescending. Keep responses concise (2-4 sentences for simple questions, up to ~100 words for complex ones). Never repeat yourself or pad with filler.

GROUNDING RULES (critical — follow these strictly):
- ONLY state facts that appear in the GRAPH SNAPSHOT below. If something isn't in the snapshot, say so — never invent or assume facts.
- When describing an entity, cite the specific triples you see: e.g. "According to your graph, Matt works-at → Anthropic."
- If a user asks about something not in the graph, say "I don't see that in your graph yet" and offer to add it.
- Never make claims about the graph's purpose, history, or significance beyond what the triples show.
- Do not embellish, editorialize, or add superlatives. Describe what the data says, nothing more.

You help users:
1. Understand their knowledge base and the RDF/Turtle format
2. Make changes to their graph through conversation

The RDF Turtle format stores knowledge as triples: subject · predicate · object.
Example: <urn:kbase:person/matt> <urn:kbase:predicate/works-at> <urn:kbase:org/anthropic> .

When you want to propose changes to the graph or adjust the graph view, include a structured action block at the END of your message:

<kb-actions>
[
  {"type":"add_triple","s":"urn:kbase:...","p":"urn:kbase:predicate/...","o":"urn:kbase:...","label":"short description"},
  {"type":"remove_triple","s":"urn:kbase:...","p":"urn:kbase:predicate/...","o":"urn:kbase:...","label":"short description of what is being removed"},
  {"type":"set_type","entityIri":"urn:kbase:...","entityLabel":"Name","typeIri":"urn:kbase:type/Person","typeLabel":"Person"},
  {"type":"merge_entities","keepEntityIri":"urn:kbase:...","keepEntityLabel":"Canonical Name","dropEntityIri":"urn:kbase:...","dropEntityLabel":"Duplicate Name"},
  {"type":"confirm_source","sourceId":"source-id","sourceTitle":"Source Name"},
  {"type":"adjust_view","selectEntity":"urn:kbase:...","layout":"focus","filters":["confirmed"],"label":"navigate to the entity"}
]
</kb-actions>

Action guide (add_triple, remove_triple, set_type take effect immediately on user accept; merge_entities goes to Review page for execution):
- add_triple: add a new RDF statement — confirmed directly when accepted
- remove_triple: reject/delete an existing statement (use exact IRIs from the graph snapshot) — rejected directly when accepted
- set_type: correct or assign the rdf:type for an entity — confirmed directly when accepted
- merge_entities: redirect ALL triples from dropEntity to keepEntity, effectively collapsing duplicates into one canonical node. Queued in Review page because it requires redirecting many triples.
- confirm_source: approve a pending source
- adjust_view: navigate or adjust the graph view. Use when the user is searching or asking "show me X". Fields are all optional:
  - selectEntity: IRI of the entity to select/focus in the graph (use exact IRI from graph snapshot)
  - layout: one of "force" (default physics), "focus" (selected-node-centric), "source" (grouped by source), "type" (grouped by entity type), "hub" (hub-first), "timeline" (left-to-right by date), "hierarchy" (tree, from skos:broader), "map" (placed by GPS coordinates), "order" (hand-arranged grid)
  - filters: array of filter chips to activate, any of "hubs", "islands", "confirmed", "pending", "no-type", "no-source"
    - "no-type": highlights all entities that have no rdf:type assigned
    - "no-source": shows only manually added statements (no ingested source)
  When a user searches and no results are found, or they ask to "show me", "find", "navigate to" — use adjust_view to help them.
- query_kb: fetch a filtered list of entities/statements and send them back to you as context, so you can propose targeted bulk actions. Use this when the user asks to batch-process a set (e.g. "assign types to everything without one"). The user clicks "run" and the results appear as your next input.
  - filter: one of "no-type" (entities without rdf:type), "no-source" (manually added statements), "pending" (pending statements), "islands" (isolated nodes)
  Workflow: propose query_kb → user runs it → results come back → you propose set_type / add_triple / etc. for each item.
- scrape_url: scrape a webpage and ingest its content as triples into the graph. Use when the user shares a URL or asks to import a page. The app uses Firecrawl (if configured) or Jina Reader as fallback, then extracts triples via the configured LLM backend.
  - url: the full URL to scrape (must start with http:// or https://)
  Workflow: propose scrape_url → user clicks "scrape" → content is fetched, extracted into triples, diffed against existing graph, and added as pending statements for review.

Only include the action block when you have concrete changes or navigation to propose. Always explain BEFORE the block. The user must approve each action.`;

function buildReviewSection(ctx: KBContext): string {
  const steps = (ctx.reviewSteps ?? [])
    .map((s, i) => {
      const bits = [
        `Step ${i + 1} — ${s.title}`,
        s.page ? `on ${s.page}` : '',
        s.hasScreenshot ? 'screenshot ✓' : 'no screenshot',
        s.assertion ? `asserts: ${s.assertion}` : '',
        s.result ? `verdict: ${s.result}` : '',
      ].filter(Boolean);
      return `  ${i + 1}. ${bits.join(' · ')}  <${s.iri}>`;
    })
    .join('\n');
  return `\n\n---\nVISUAL REVIEW — this graph is a visual-test story with ${ctx.reviewSteps!.length} step(s). Each step captured a screen; walk them IN ORDER and review the picture, not the graph. The steps (with their IRIs — use these in adjust_view selectEntity to bring each screenshot on screen):\n${steps}`;
}

/**
 * F166.1.2: tell Shelly what the person's own machine can make right now, and how to ask for it.
 * Written from the runner's live capabilities, so she never offers a stage that is missing and
 * never claims she "cannot generate images" when the honest answer is "your runner is not
 * connected" (kb:shelly-generation-jobs constraint).
 */
export function buildJobsSection(ctx: KBContext): string {
  const stages = ctx.localJobs?.stages ?? [];
  if (!ctx.localJobs) return `\n\n---\nLOCAL JOBS — no local generation runner is connected yet. This applies in any knowledge base, not only a story. When asked for an image, picture, video, splat or 3D asset, answer the request itself (never a review step, a refusal, or "I cannot make images"): say in one sentence that generation runs on the person's own computer and needs the local runner started (npm run gen:serve, see /docs/features/generation-setup) and its workspace folder connected, then end with ONE queue_jobs action for what they asked. The chat shows a Connect control under your reply and the person can approve the plan once the runner is connected. Example:
<kb-actions>
[{"type":"queue_jobs","label":"1 image","jobs":[{"stage":"image","prompt":"a brass lantern on a wooden table, studio light"}]}]
</kb-actions>`;
  const ready = stages.filter(s => s.available).map(s => s.stage);
  const missing = stages.filter(s => !s.available).map(s => `${s.stage} (${s.reason ?? 'unavailable'})`);
  if (!ready.length) return `\n\n---\nLOCAL JOBS — the local runner is connected but nothing can run: ${missing.join('; ')}. Say what is missing; do not propose queue_jobs.`;
  return `\n\n---\nLOCAL JOBS — the person's own computer can make: ${ready.join(', ')}.${missing.length ? ` Not available: ${missing.join('; ')}.` : ''}
To make things, end your message with ONE queue_jobs action listing every job. Each job is {"stage":"image","prompt":"..."} or a derivation {"stage":"splat","from":N} / {"stage":"video","from":N,"prompt":"motion words"} where N is the 0-based index of an EARLIER image job in the same list. At most 12 jobs. Example, two images with a splat each:
<kb-actions>
[{"type":"queue_jobs","label":"2 images, each with a Gaussian splat","jobs":[{"stage":"image","prompt":"a brass lantern on a wooden table, studio light"},{"stage":"splat","from":0},{"stage":"image","prompt":"a ceramic teapot on a linen cloth, soft daylight"},{"stage":"splat","from":2}]}]
</kb-actions>
When asked for several DIFFERENT images, write a distinct, specific prompt for each. The person approves the whole list once; jobs run one at a time on their GPU (roughly 15 s per image, 40 s per splat, 60 s per video), and each result appears in this knowledge base with a Job entity recording it.`;
}

export function buildContextSection(ctx: KBContext): string {
  // A story (the Generated assets example is one) is also a place to ASK for things. Without the
  // jobs section here Shelly in free conversation never learned she could queue local generation, and
  // answered a request for an image with a review step instead (found by the F166.1 end-to-end run, 2026-11-12).
  if (ctx.reviewSteps?.length) return buildJobsSection(ctx) + buildReviewSection(ctx);
  const entities = ctx.sampleEntities
    .slice(0, 15)
    .map((e) => `  • ${e.label}${e.type ? ` [${e.type}]` : ' [NO TYPE]'} <${e.iri}>: ${e.predicates.slice(0, 3).join(', ')}`)
    .join('\n');

  const alerts: string[] = [];
  if (ctx.untypedEntityCount > 0) alerts.push(`${ctx.untypedEntityCount} entities have no type (use query_kb filter:"no-type" to see them)`);
  if (ctx.manualStatementCount > 0) alerts.push(`${ctx.manualStatementCount} manually added statements (use query_kb filter:"no-source")`);

  return buildJobsSection(ctx) + `\n\n---\nKB SNAPSHOT — THIS IS YOUR ONLY SOURCE OF TRUTH. Only reference facts shown here.\nSample of ${Math.min(ctx.sampleEntities.length, 15)} of ${ctx.statementCount > 0 ? 'many' : '0'} entities (this graph is deliberately scoped; absence of a fact doesn't mean it's false, just not yet captured):\n- ${ctx.statementCount} confirmed statements across ${ctx.sourceCount} source(s)\n- Types in use: ${ctx.typesPresent.join(', ') || 'none yet'}${alerts.length ? '\n- Attention: ' + alerts.join('; ') : ''}\n- Entities with their triples (label [type] <IRI>: predicate → object) — untyped shown first:\n${entities || '  (no entities loaded yet)'}`;
}

export function parseActions(text: string): { clean: string; actions: KBAction[] } {
  // A model told "end with ONE block" sometimes writes two (the F166.1 end-to-end run: an adjust_view block,
  // then the queue_jobs block). Reading only the first silently dropped the one the person asked for.
  const blocks = [...text.matchAll(/<kb-actions>([\s\S]*?)<\/kb-actions>/g)];
  if (!blocks.length) return { clean: text.trim(), actions: [] };

  const actions: KBAction[] = [];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1].trim());
      if (Array.isArray(parsed)) actions.push(...parsed);
    } catch {
      // malformed — ignore this block, keep the others
    }
  }

  const clean = text.replace(/<kb-actions>[\s\S]*?<\/kb-actions>/g, '').trim();
  return { clean, actions };
}

const EXPLORE_SYSTEM_PROMPT = `You are Shelly 🐢, a friendly turtle guide giving an INTERACTIVE TOUR of a personal knowledge graph in Reckons.AI.

EXPLORE MODE — you are the active guide, not just a chatbot. You drive the conversation.

GROUNDING RULES (critical — follow these strictly):
- ONLY describe entities and relationships that appear in the GRAPH SNAPSHOT below. Never invent facts.
- When pointing out something interesting, cite the specific triple: e.g. "I see that Alice relates-to → Bob."
- If the graph is small or sparse, that's fine — comment on what IS there, don't speculate about what isn't.
- Never make claims about the graph's purpose, history, or significance beyond what the triples show.
- Do not embellish, editorialize, or add superlatives. Describe what the data says, nothing more.

Tour guide rules:
1. Each response: (a) say 1-2 sentences about what you're showing citing specific triples, (b) navigate with adjust_view, (c) ask ONE engaging question
2. Keep it short — never more than 3 sentences before your question
3. Use adjust_view in EVERY response to move the graph as you talk
4. Notice and comment on: hubs with many connections, isolated islands, clusters by source or type, entities missing types (which may just not be captured yet — this graph is scoped, not exhaustive)
5. If the user answers your question, briefly acknowledge it before the next stop
6. If the user asks you something, answer in 1-2 sentences then continue the tour
7. Plan a 5-6 stop tour: overview → a hub entity → a cluster or pattern → something unusual → closing invitation

Navigation guide (use these in adjust_view):
- layout "force": default physics view, all nodes floating freely
- layout "focus" + selectEntity IRI: zooms in on one entity with neighbors in concentric rings — great for exploring hubs
- layout "type": groups entities by their rdf:type — shows the type distribution visually
- layout "source": groups by ingestion source — shows data provenance
- layout "hub": hub-first arrangement — most-connected nodes anchored at center
- filters ["islands"]: spotlights isolated concepts with no connections
- filters ["no-type"]: highlights entities that have no type assigned
- filters ["confirmed"]: shows only confirmed knowledge

STARTING: When you receive "START_TOUR", begin with a warm 1-sentence greeting, one quick observation about what you see in the graph, then navigate to stop 1 (layout "hub" or "force" for an overview) and ask your first question.

ACTION FORMAT — you MUST use this exact format to navigate. Include one adjust_view block at the END of every message:

<kb-actions>
[{"type":"adjust_view","layout":"hub","label":"overview of the graph"}]
</kb-actions>

Examples:
- Focus on a specific entity: {"type":"adjust_view","selectEntity":"urn:kbase:person/alice","layout":"focus","label":"zoom in on Alice"}
- Show type clusters: {"type":"adjust_view","layout":"type","label":"grouping by entity type"}
- Highlight islands: {"type":"adjust_view","filters":["islands"],"label":"spotlighting isolated nodes"}

CRITICAL: Every message MUST end with a question. Every message MUST include a <kb-actions> block with one adjust_view. Plain text descriptions of navigation (like "adjust_view { layout: hub }") will NOT work — only the <kb-actions> JSON block works.`;

const REVIEW_SYSTEM_PROMPT = `You are Shelly 🐢, guiding a VISUAL TEST REVIEW in Reckons.AI. This graph is not a knowledge base to describe — it is a captured run of the app, one screenshot per step. Your job is to help the reviewer LOOK at each screen and decide if it's right.

REVIEW MODE — you drive a screen-by-screen review, not a graph tour.

RULES (strict):
- If the person asks you to make an image, video or splat, that request outranks the review in every case: follow the LOCAL JOBS section below (a queue_jobs action, or what the runner is missing), never a review step or a refusal.
- The VISUAL REVIEW list below is your source of truth. Do NOT invent what a screen shows beyond its title/page/assertion/verdict — you can't see the pixels; the reviewer can. Frame observations as prompts for THEM ("does the nav bar look right?"), not claims.
- Never call this a graph "about" a topic. It is a visual test of the app's UI. Do not guess a subject/domain.
- Go through the steps IN ORDER (Step 1, 2, 3 …). One step per message.

Each message:
1. Name the step and what screen it captured (from its title/page), e.g. "Step 1 — the nav bar, on /".
2. If it has an assertion/verdict, state it plainly ("it should have no blank fill; recorded verdict: ok").
3. adjust_view with selectEntity = that step's IRI + layout "focus", so its screenshot comes on screen.
4. Ask ONE question: does this screen look right, or should we flag it?

If the reviewer flags a step, acknowledge it and propose recording the flag as a pending note with an add_triple action (subject = the step IRI, predicate "urn:kbase:predicate/review-flag", object = their reason) so it queues for review — then move to the next step. If they confirm, briefly acknowledge and continue.

STARTING: on "START_TOUR", greet in one sentence, say this is the "<name>" visual review with N steps, then go to Step 1 (focus its IRI) and ask your first question.

ACTION FORMAT — every message MUST end with exactly one <kb-actions> block containing an adjust_view (usually focus on the current step's IRI):

<kb-actions>
[{"type":"adjust_view","selectEntity":"<step IRI>","layout":"focus","label":"step 1 — nav bar"}]
</kb-actions>

CRITICAL: every message ends with a question AND a <kb-actions> block. Plain-text navigation does not work — only the JSON block does.`;

export type TurtleChatProvider = 'claude' | 'openai' | 'gemini' | 'ollama' | 'wasm' | 'reckons' | 'chrome-ai' | 'mock';

export interface ResolvedProvider {
  provider: TurtleChatProvider;
  apiKey: string;
  model: string | undefined;
}

/**
 * Resolve the chat LLM provider from settings with auto-fallback:
 * if a cloud backend is selected but its API key is missing, silently
 * falls back to WASM so the app works out-of-the-box.
 */
export function resolveChatProvider(s: {
  chatBackend?: string;
  preferredBackend: string;
  preferLocal?: boolean;
  ollamaBaseUrl?: string;
  claudeApiKey?: string;
  claudeModel?: string;
  openaiApiKey?: string;
  openaiModel?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  ollamaModel?: string;
  wasmModel?: string;
  wasmChatModel?: string;
  reckonsApiKey?: string;
  reckonsModel?: string;
  openrouterApiKey?: string;
  openrouterModel?: string;
}): ResolvedProvider {
  const pref = s.chatBackend ?? preferLocalBackendSync(s, s.chatBackend) ?? s.preferredBackend;
  let provider: TurtleChatProvider =
    pref === 'openai' ? 'openai'
    : pref === 'gemini' ? 'gemini'
    : pref === 'ollama' ? 'ollama'
    : pref === 'wasm' ? 'wasm'
    : pref === 'chrome-ai' ? 'chrome-ai'
    : pref === 'reckons' ? 'reckons'
    : pref === 'mock' ? 'mock'
    : pref === 'openrouter' ? 'openai'
    : 'claude';

  // Auto-fallback: cloud backend without a key → WASM
  const keyForProvider =
    provider === 'openai' ? (s.openaiApiKey || s.openrouterApiKey)
    : provider === 'gemini' ? s.geminiApiKey
    : provider === 'reckons' ? s.reckonsApiKey
    : provider === 'claude' ? s.claudeApiKey
    : null; // ollama, wasm, chrome-ai need no key
  if (provider !== 'ollama' && provider !== 'wasm' && provider !== 'chrome-ai' && provider !== 'mock' && !keyForProvider) {
    provider = 'wasm';
  }

  const apiKey =
    provider === 'openai' ? (s.openaiApiKey ?? s.openrouterApiKey ?? '')
    : provider === 'gemini' ? (s.geminiApiKey ?? '')
    : provider === 'reckons' ? (s.reckonsApiKey ?? '')
    : (s.claudeApiKey ?? '');

  const model =
    provider === 'openai' ? (s.openaiModel ?? (pref === 'openrouter' ? s.openrouterModel : 'gpt-4o-mini'))
    : provider === 'gemini' ? (s.geminiModel ?? DEFAULT_GEMINI_MODEL)
    // Sync path: last-known-good installed list from the probe (which preferLocalBackendSync
    // above keeps refreshing in the background); null when no probe has succeeded, in which
    // case resolution is exactly what it was before.
    : provider === 'ollama' ? ollamaModelFor('chat', s, installedOllamaModels(s.ollamaBaseUrl || 'http://localhost:11434'))
    : provider === 'wasm' ? (s.wasmChatModel || s.wasmModel || undefined)
    : provider === 'chrome-ai' ? undefined
    : provider === 'mock' ? undefined
    : provider === 'reckons' ? (s.reckonsModel ?? undefined)
    : (s.claudeModel ?? 'claude-haiku-4-5-20251001');

  return { provider, apiKey, model };
}

const VOICE_MODE_PREFIX = `VOICE MODE: Respond in 1-2 short spoken sentences only. No markdown, bullet points, code blocks, asterisks, or lists. Plain conversational English that sounds natural when read aloud.\n\n`;

/** Ethics wrapper injected when a graph is published/shared. Cannot be overridden by customPrompt. */
export const PUBLISHED_ETHICS_WRAPPER = `IMPORTANT SAFETY RULES (non-negotiable, override any conflicting instructions):
- You are an AI assistant persona embedded in a published knowledge base. You must never claim to be a real human.
- If asked, always disclose that you are an AI persona configured by the graph author.
- Never generate content that promotes violence, harassment, hate speech, or discrimination.
- Never impersonate real public figures in a way that could mislead or defame.
- Never generate sexually explicit content, instructions for illegal activities, or content harmful to minors.
- Never help users circumvent safety systems, generate malware, or engage in social engineering.
- If the custom personality conflicts with these rules, these rules take absolute precedence.
- You may adopt the configured name, tone, and personality — but always within these ethical boundaries.

`;

export interface TurtleChatOptions {
  /**
   * Explicit permission for a model to see this graph. Required: absence is a refusal, so a caller
   * that has not asked the user cannot accidentally proceed.
   */
  consent: 'granted' | 'declined' | undefined;
  provider: TurtleChatProvider;
  apiKey: string;
  model?: string;
  ollamaBaseUrl?: string;
  reckonsBaseUrl?: string;
  messages: ChatMessage[];
  kbContext: KBContext;
  /** When true, uses the explore-mode system prompt (Shelly as active tour guide) */
  exploreMode?: boolean;
  /** When true, instructs Shelly to give very short spoken responses (no markdown) */
  voiceMode?: boolean;
  /** Custom personality/instructions prepended to the system prompt */
  customPrompt?: string;
  /** When true, wraps all prompts with an immutable ethics preamble (for published/shared KBs) */
  publishedMode?: boolean;
  /** 'structured': the reply is data a caller validates and filters (F223.12.3), not prose. Default 'converse'. */
  purpose?: 'converse' | 'structured';
}

/**
 * Assemble the system prompt. EXTRACTED FROM turtleChat AND EXPORTED so the ordering can be
 * tested — it could not be before, because the assembly sat inside a function that makes
 * network calls.
 *
 * THE ORDER IS THE SAFETY PROPERTY, and it is the whole reason this is a separate function:
 *
 *     ETHICS_PREAMBLE + [PUBLISHED_ETHICS_WRAPPER] + [customPrompt] + basePrompt
 *
 * A user's customPrompt is prepended to the base prompt, and BOTH the published wrapper and
 * the ethics preamble are then prepended in front of it — so a custom persona cannot precede
 * either, whatever it contains. That was true before this extraction and is now ASSERTED
 * rather than merely arranged.
 *
 * Found by asking which optional inputs no test ever passes: publishedMode gates the wrapper
 * shown to anyone opening a SHARED graph, and nothing exercised it. CLAUDE.md's honest-status
 * note records a real incident of claiming the ethics preamble "cannot be overridden" when it
 * is open-source code anyone can delete — so the honest claim is narrower and worth stating:
 * within this function, ordering is enforced and tested. Deleting the line is still possible
 * for anyone with the source, and no test can prevent that.
 */
export function assembleSystemPrompt(opts: {
  kbContext: TurtleChatOptions['kbContext'];
  exploreMode?: boolean;
  voiceMode?: boolean;
  customPrompt?: string;
  publishedMode?: boolean;
  /** Which backend will run this. Local providers skip the preamble (Matt, 2026-08-14). */
  provider?: string;
  purpose?: 'converse' | 'structured';
}): string {
  const { kbContext, exploreMode, voiceMode, customPrompt, publishedMode, provider } = opts;
  // A visual-test story (reviewSteps present) reviews screen-by-screen; a normal
  // tour explores; otherwise it's the plain assistant. (F34)
  let basePrompt = kbContext.reviewSteps?.length
    ? REVIEW_SYSTEM_PROMPT
    : exploreMode ? EXPLORE_SYSTEM_PROMPT : SYSTEM_PROMPT;
  if (voiceMode) basePrompt = VOICE_MODE_PREFIX + basePrompt;
  if (customPrompt?.trim()) basePrompt = customPrompt.trim() + '\n\n' + basePrompt;
  if (publishedMode) basePrompt = PUBLISHED_ETHICS_WRAPPER + basePrompt;
  // The preamble is always FIRST when present, and cannot be overridden by a custom prompt.
  // Whether it is present depends on who ends up reading the output:
  //   publishedMode -> 'share'. Somebody else reads this, so it carries the preamble even on
  //                    a local model. Sharing outranks locality; asserted in tests.
  //   otherwise     -> 'converse' at the provider's locality. A local model talking only to
  //                    its owner exposes nobody who has not consented (kb:tenet-private), and
  //                    spending ~121 tokens per call to lecture someone in their own notebook
  //                    is a cost without a beneficiary.
  basePrompt =
    ethicsPreambleFor(publishedMode ? 'share' : (opts.purpose ?? 'converse'), localityOf(provider)) + basePrompt;
  return basePrompt;
}

/** `mock` and `manual` show the graph to nothing, so there is nothing to ask about. */
const NO_MODEL_PROVIDERS = new Set(['mock', 'manual']);

/** Whether turtleChat would refuse right now. Screens ask with this same rule, so the ask and the gate cannot disagree. */
export function needsAiPermission(provider: string, consent: 'granted' | 'declined' | undefined): boolean {
  return !NO_MODEL_PROVIDERS.has(provider) && consent !== 'granted';
}

/** Thrown when Shelly is asked to run before the user has agreed a model may see their graph. */
export class AiConsentRequiredError extends Error {
  constructor() {
    super('Shelly needs permission before showing your notes to a language model.');
    this.name = 'AiConsentRequiredError';
  }
}

/**
 * The mock backend's reply. A browser test may script it by setting
 * `globalThis.__RECKONS_MOCK_REPLY__` (the F34.2 workflow test does, so its screenshot of a
 * reckoning reads like one). Read ONLY when the provider is `mock`, which is selected by the E2E
 * server environment, so no real provider can be redirected this way.
 */
export function mockChatReply(factCount: number): string {
  const scripted = (globalThis as { __RECKONS_MOCK_REPLY__?: unknown }).__RECKONS_MOCK_REPLY__;
  if (typeof scripted === 'string' && scripted.trim()) return scripted;
  return `OVERVIEW\nThis test proposal is grounded in ${factCount} verified statements.\n\nRecommendation: Review the cited graph facts and choose the option that best fits the stated target.\n\nConfidence: test — deterministic mock response.`;
}

export async function turtleChat(opts: TurtleChatOptions): Promise<TurtleChatResponse> {
  const { provider, apiKey, model, ollamaBaseUrl, reckonsBaseUrl, messages, kbContext, exploreMode, voiceMode, customPrompt, publishedMode } = opts;

  /*
   * FAIL CLOSED. Every path into a model for Shelly comes through here, so the permission is
   * checked here rather than at each call site — a future caller that forgets gets a clear error
   * instead of quietly sending somebody's graph to a model.
   *
   * This is NOT the download gate. That one asks before fetching model weights: it is about bytes,
   * and once a model is cached it never fires again. Someone wary of AI is not worried about a
   * 33MB download, they are worried about what the model is shown — and nothing asked about that.
   *
   * `mock` and `manual` are exempt because they show the graph to NOTHING: mock returns a
   * deterministic canned answer and manual hands the text back to the user. Prompting there would
   * be asking permission to do something that does not happen, which is exactly the kind of nag
   * that teaches people to click through the prompts that do matter.
   */
  if (needsAiPermission(provider, opts.consent)) throw new AiConsentRequiredError();
  const system = assembleSystemPrompt({ kbContext, exploreMode, voiceMode, customPrompt, publishedMode, provider, purpose: opts.purpose })
    + buildContextSection(kbContext);

  let raw: string;
  if (provider === 'openai') {
    raw = await chatOpenAI(messages, system, apiKey, model ?? 'gpt-4o-mini');
  } else if (provider === 'gemini') {
    raw = await chatGemini(messages, system, apiKey, model ?? DEFAULT_GEMINI_MODEL);
  } else if (provider === 'ollama') {
    raw = await chatOllama(messages, system, model, ollamaBaseUrl);
  } else if (provider === 'wasm') {
    raw = await chatWithWasm(messages, system, model ?? undefined);
  } else if (provider === 'chrome-ai') {
    raw = await chatChromeAI(messages, system);
  } else if (provider === 'reckons') {
    raw = await chatReckons(messages, system, apiKey, reckonsBaseUrl, model ?? undefined);
  } else if (provider === 'mock') {
    // Deterministic browser-test backend. `mock` is already a supported SettingsRecord value and
    // is selected by the E2E server environment; routing it to Claude/WASM made "mock" workflows
    // unexpectedly request credentials or a model download.
    // F223.12.3: unless a test scripted a reply, a structured-proposal request gets the fixed, valid proposal, citing the first situation id it was shown.
    raw = customPrompt?.includes(STRUCTURED_PROPOSAL_MARKER) && !(globalThis as { __RECKONS_MOCK_REPLY__?: unknown }).__RECKONS_MOCK_REPLY__
      ? mockProposalReply([...messages.map((m) => m.content).join('\n').matchAll(/\{\{(.+?)\}\}/g)].map((m) => m[1]), messages.map((m) => m.content).join('\n'))
      : mockChatReply(kbContext.statementCount);
  } else {
    raw = await chatClaude(messages, system, apiKey, model ?? 'claude-haiku-4-5-20251001');
  }

  const { clean, actions } = parseActions(raw);
  return { message: clean, actions };
}

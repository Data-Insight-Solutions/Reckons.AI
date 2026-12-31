/**
 * Core data model: a personal knowledge base is a set of n-quads.
 *
 * An n-quad is a 4-tuple (subject, predicate, object, graph) where `graph`
 * carries the provenance: which document, which URL, when it was learned.
 * Each statement is reviewable, versioned, and confidence-scored so users
 * can refine the KB over time.
 */

export type IRI = string; // e.g. "kb:concept/coffee"
export type Literal = {
  kind: 'literal';
  value: string;
  datatype?: IRI; // xsd:string, xsd:dateTime, xsd:decimal, etc.
  lang?: string;
};
export type NamedNode = { kind: 'iri'; value: IRI };
export type BlankNode = { kind: 'bnode'; value: string };
export type Term = NamedNode | Literal | BlankNode;

/** F217.1: the result of checking a package's signed manifest (src/lib/publish/package-manifest.ts). */
export type ShareSignature = {
  state: 'intact' | 'altered' | 'unverifiable' | 'unsigned';
  /** Full fingerprint of the key that signed it. */
  fingerprint?: string;
  signedAt?: string;
  /** One sentence per thing that differs from what was signed. */
  problems?: string[];
  /** Earlier keys that handed over to this one, newest first; each checked. */
  earlierKeys?: { fingerprint: string; verified: boolean }[];
  /** Whether the key is this device's own, or one it used before. */
  relation?: 'mine' | 'my-earlier' | null;
  files: number;
};

export type Source = {
  /** Stable id of the source document/URL/note in IndexedDB */
  id: string;
  /** Human label */
  title: string;
  /** url:// file:// note:// */
  uri: string;
  /** Where the person filed it in Sources, as a path like "Harbor/2026" (F334.3). A label, not a place on disk. */
  folder?: string;
  /** When the source was ingested */
  ingestedAt: number;
  /** Optional checksum of source content for change detection */
  hash?: string;
  /** Type of source */
  kind: 'url' | 'document' | 'note' | 'reminder' | 'semfile' | 'analysis' | 'calendar' | 'repository' | 'turtle';
  /** Trust level: 'trusted' auto-confirms statements, 'review' requires human review */
  trustLevel?: 'trusted' | 'review';
  /** Computed trust score (0.0-1.0) based on user actions and historical patterns */
  trustScore?: number;
  /** Which backend performed triple extraction (claude, openai, gemini, ollama, wasm, etc.) */
  extractionBackend?: string;
  /** Exact model ID used for triple extraction (e.g. 'claude-opus-4-7', 'Xenova/Qwen2.5-0.5B-Instruct') */
  extractionModel?: string;
  /** Latest local-only execution record for this source's ingest. Never exported as source text. */
  latestExtractionRunId?: string;
  /** Analysis-run metadata (present when kind === 'analysis') */
  analysisModel?: string;
  analysisProvider?: string;
  analysisTrigger?: 'manual' | 'import' | 'schedule';
  analysisFocus?: 'enrich' | 'merge' | 'entity-types' | 'delete' | 'new-triples' | 'align';
  analysisTotalSuggestions?: number;
  /** Repository metadata (present when kind === 'repository') */
  repoOwner?: string;
  repoName?: string;
  repoBranch?: string;
  /** Last ingested commit SHA — used for delta updates */
  repoHeadSha?: string;
  /** Number of files ingested from the repo */
  repoFileCount?: number;
  /**
   * F217.1: what the imported package said about itself when it was imported:
   * signed and intact, signed but altered, signed but not checkable here, or unsigned. Evidence
   * only; it never stopped the import. A signature proves a key, not a person.
   */
  shareSignature?: ShareSignature;
  /** Merge and prune recommendations stored as actions, NOT as graph statements */
  analysisActions?: {
    merges: Array<{
      entityAIri: string; entityALabel: string;
      entityBIri: string; entityBLabel: string;
      reason: string; confidence: number;
    }>;
    prunes: Array<{
      entityIri: string; entityLabel: string;
      reason: string; confidence: number;
    }>;
  };
};

export type ReviewStatus =
  | 'pending'          // freshly extracted, awaiting human review
  | 'pending-removal'  // an LLM or user suggested deleting this; awaiting confirmation
  | 'confirmed'        // human-approved
  | 'refined'          // edited by human, replaces a pending variant
  | 'rejected'         // dismissed by human
  | 'superseded';      // replaced by a newer statement

export type TurtlePersonality = 'helpful' | 'witty' | 'laid-back' | 'sarcastic';

export type TurtleSettings = {
  // ── Identity ─────────────────────────────────────────────────────────────
  /** Display name of this turtle persona (default: "Shelly") */
  name: string;
  /** Greeting shown when chat opens or on first visit */
  greeting: string;

  // ── Personality & Prompting ──────────────────────────────────────────────
  /** Turtle personality style */
  personality: TurtlePersonality;
  /** Custom system prompt prepended to Shelly's default instructions */
  systemPrompt: string;
  /** Response style: concise bullets vs flowing prose */
  responseStyle: 'concise' | 'detailed' | 'conversational';
  /** Soft word cap for responses (0 = no limit) */
  maxResponseWords: number;
  /** Patience level (0-100): how long before turtle gets impatient */
  patienceLevel: number;
  /** Engagement level: how often to offer suggestions */
  engagement: 'low' | 'medium' | 'high';

  // ── Voice ────────────────────────────────────────────────────────────────
  voiceEnabled: boolean;
  voiceType: 'tts' | 'hume';
  kokoroVoice: string; // e.g. 'af_heart', 'bf_emma'
  speechRate: number;  // 0.5 to 2.0
  volume: number;      // 0 to 100
  /** Hume.AI API Key (for voice persona) */
  humeApiKey: string;
  /** Hume.AI Secret Key (for token-based auth) */
  humeSecretKey: string;
  /** Hume.AI EVI Config ID (voice persona config) */
  humeConfigId: string;
  /**
   * Opt-in endpoint that mints a SHORT-LIVED Hume EVI access token (F107.6). Lets a shared
   * voice persona be heard by someone who has not configured their own Hume: the sharer runs
   * this endpoint, the viewer's client fetches a scoped, expiring token from it at play-time,
   * and the sharer's secret key never leaves their control. Unlike an API/secret key this is a
   * revocable, rate-limitable delegation — so it is safe to travel with a shared persona.
   */
  humeTokenUrl?: string;
  /** Whisper model for local speech-to-text (e.g. 'onnx-community/whisper-tiny') */
  whisperModel: string;

  // ── Visual ───────────────────────────────────────────────────────────────
  animationSpeed: 'slow' | 'normal' | 'fast';
  opacity: number;    // 0 to 100
  size: 'small' | 'medium' | 'large';
  glowEffect: boolean;
  positionSticky: boolean;
  /** Position persistence (draggable) */
  position: { x: number; y: number };
  /** Wandering behavior when idle */
  wanderRange: number; // 0 (none) to 100 (full screen)

  // ── Interaction ──────────────────────────────────────────────────────────
  /** Configurable click actions */
  clickBindings: {
    single: string;
    double: string;
    right: string;
  };
  /** Help system */
  proactiveHelp: 'never' | 'errors-only' | 'always';
  showTutorialHints: boolean;
  responseFrequency: number; // 0-100
};

/**
 * What would SETTLE a fact — and therefore who is competent to approve it (F88).
 * Defined here beside Statement; the routing logic lives in rdf/verifiability.ts.
 *
 * `external-graph` (F91): the fact is an ANSWER another graph gave to a routed question. It is
 * that party's claim, not our verified knowledge — an unverifiable claim made by the party it
 * benefits is not evidence (the thesis), so it enters pending and is always reviewed, never
 * machine-settled. It carries who answered and the hop chain it came back along.
 */
export type Verifiability = 'code' | 'test' | 'source' | 'user' | 'unknown' | 'external-graph';

/**
 * Where in the retained text a fact's quote sits (F122.1.1). TEXT SPANS ONLY: a text-only document
 * gets a character range and never a page or a box (never synthesize precision).
 *
 * Optional fields on the Statement, not a shared record (Matt, 2026-10-13): a shared EvidenceAnchor can
 * be derived from these later and nothing is lost. `start`/`end` are UTF-16 offsets into the text
 * whose SHA-256 is `sourceHash`; the anchor is only as good as that match, so a reader must check
 * the hash and that the span still holds the excerpt before trusting it (F122.1.3).
 */
export type EvidenceSpan = {
  /** IRI of the chunk the span starts in (urn:kbase:source/<id>/chunk/<n>). */
  chunk: string;
  start: number;
  end: number;
  /** Hash of the document text the offsets were computed against (Source.hash). */
  sourceHash: string;
};

export type Statement = {
  /** Unique id (uuid) */
  id: string;
  /** Subject node */
  s: Term;
  /** Predicate IRI */
  p: NamedNode;
  /** Object node */
  o: Term;
  /** Provenance graph: identifies which Source this came from */
  g: NamedNode;

  /** Reference to Source for fast joins */
  sourceId: string;
  /** Execution record that proposed this statement, when it came through the F136 pipeline. */
  extractionRunId?: string;
  /** Model confidence in [0,1] from the extractor */
  confidence: number;
  /** Statement this one supersedes (if a refinement of an earlier one) */
  supersedes?: string;
  /**
   * Ids of held statements this one was SEEN to disagree with and the person chose to keep both
   * (F264.3). The disagreement is recorded, not resolved: neither side is replaced.
   */
  knownDisagreement?: string[];
  /** Human-readable rendering produced at extraction time */
  gloss?: string;
  /**
   * An altitude set BY HAND on this one fact, overriding what the classifier reads from its
   * predicate (Matt, 2026-08-28: "an easy way to adjust the depth/altitude of the new fact").
   *
   * Two levels of correction exist and they answer different questions. `kpred:altitude` on a
   * PREDICATE fixes the class — every fact using that word, forever, which is the high-leverage
   * repair. This field fixes THIS FACT, for when the predicate is usually right and this one use
   * of it is not. Prefer the predicate-level fix where it applies; a graph full of per-fact
   * overrides is a predicate nobody classified.
   *
   * The union is duplicated here rather than imported because `fact-altitude.ts` imports Statement
   * from this module; `Altitude` there is derived FROM this field, so the two cannot drift.
   */
  altitude?: 'decision' | 'judgment' | 'evidence' | 'record' | 'log';
  /** Verbatim source sentence/phrase the triple was derived from */
  excerpt?: string;
  /**
   * Did `excerpt` actually occur in the source text? (kb:passage-grounding)
   * true  = verified quote.  false = the model fabricated or paraphrased it, and the
   * excerpt has been DROPPED rather than shown.  undefined = not checked (no source text).
   */
  grounded?: boolean;
  /**
   * The span of the retained text that `excerpt` was found at, computed once when grounding verified
   * it (F122.1.1). Absent when the quote is ungrounded, was never checked, or could not be placed.
   */
  anchor?: EvidenceSpan;
  /** Review state */
  status: ReviewStatus;
  /**
   * Partial fact (F32): subject + predicate are known but the object is a
   * "loose end" the reviewer must fill before accepting. When true, `o` is a
   * placeholder and the review card shows an entity picker instead of accept.
   */
  needsObject?: boolean;
  /** The sub-agent's question that produced this partial fact (F32). */
  question?: string;
  /**
   * What this unanswered question BLOCKS — entity IRIs (F80 / kb:mission).
   *
   * This is the field that makes a partial fact more than a gap. "Subject known, predicate
   * known, object open, and FOUR THINGS STALLED BEHIND IT" is the whole value: it turns
   * "go find out what we're missing" into "answer this one question, and four blocked
   * things unblock". Without it the graph knows it has a hole but not what the hole costs,
   * which is the difference between a to-do and a priority.
   */
  blocks?: string[];
  /**
   * Which agent asked. Needed to route the answer BACK to it — with more than one agent
   * running, an unattributed answer cannot be claimed by the one that is waiting.
   */
  askedBy?: string;
  /**
   * Which agent PROPOSED this fact — set on every drained proposal, not only on questions.
   *
   * Distinct from `askedBy`, which exists to route an ANSWER back to whoever is waiting for
   * it. This one exists to answer a different question: WAS RUNNING THAT AGENT WORTH IT.
   *
   * The work-tiering doctrine turns on proposal YIELD — "a local job that emits 30 findings
   * of which 25 are noise moves cost from generation to TRIAGE rather than removing it" — and
   * yield is accepted-over-proposed, per agent. Until 2026-08-13 that was not computable:
   * `drainAndImportPending` attached the agent only to PARTIAL facts, and measured against the
   * real queue that lost attribution for 55% of 736 entries (402 proposals carrying an object).
   * Everything else was folded into one batch source titled "MCP (agent-a, agent-b) — N notes",
   * so an accepted fact could not be traced to the agent that produced it.
   */
  proposedBy?: string;
  /**
   * The deterministic check that settled this fact without a human, if one did.
   *
   * Auto-acceptance is only legitimate when it is auditable and reversible, so the verifier names
   * itself on the statement. A confirmed fact carrying this can be found, questioned, and undone;
   * one that silently appeared could not be.
   */
  verifiedBy?: string;
  /**
   * What KIND of wrong this finding reports — see rdf/finding-class.ts.
   *
   *   form    malformed artifact; a parser or shape settles it, safe to block a build on
   *   drift   the graph's claim disagrees with reality; only a human can decide which side
   *           is wrong, so it must never auto-resolve
   *   defect  the world is broken while the graph is right; the fix never touches the graph
   */
  findingClass?: 'form' | 'drift' | 'defect';
  /**
   * Which option of a reckoning's proposal this fact belongs to (F223.9 / kb:fact-standing).
   *
   * Stamped when the fact is `pending` AND part of a proposed option — that is what separates
   * PROPOSED from PENDING, with no new review status. Recorded the same way F89.4.4 records its
   * run: a stamp on the portable record, so an option is a group whose members are DERIVED
   * (`standingOf` in rdf/fact-standing.ts), not listed — no membership edges to keep in sync.
   * Survives a round trip through the portable record, via portable metadata (rdf/portable-metadata.ts).
   */
  proposalOption?: string;
  /**
   * HOW could this fact be checked — and therefore WHO is competent to approve it (F88).
   *
   * `code` | `test` a script or a suite settles it; the user need not be asked at all.
   * `source`        a cited passage backs it.
   * `user`          only the person knows: their business, their intent. Self-attested.
   * `unknown`       nobody has established this. Unsettled, not false.
   *
   * Undefined means UNCLASSIFIED, which routes to the user — never auto-approve a fact whose
   * verifiability nobody has established. See `gateFor()` in rdf/verifiability.ts, and note
   * that AUTHORITY OVERRIDES THIS: a roadmap change or a core principle is the user's to
   * decide however checkable it happens to be.
   */
  verifiableBy?: Verifiability;
  /**
   * F91 question router: when this fact is an ANSWER another graph returned to a routed
   * question, the graph that answered it. Its presence makes the fact `external-graph`
   * verifiable (another party's claim — always reviewed, never machine-settled).
   */
  answeredByGraph?: string;
  /**
   * The chain of graphs the question travelled and the answer returned along — [origin, …,
   * answerer]. One hop today ([origin, target]); the list is the forward-compatible seed of the
   * F84 RBAC daisy-chain, where each hop is authorized and provenance-stamped.
   */
  hopChain?: string[];
  /**
   * The cascade decision that settled this fact (F139.1), when ONE answer settled a whole batch.
   *
   * Points at the user's own recorded statement, so fifty facts settled by one answer can all be
   * traced to it — and reversed from it. A batch settle without this would be indistinguishable from
   * fifty individually reviewed facts, which is the failure the handoff names exactly: a settled
   * fact whose settler is unknown is worse than an unsettled one, because it looks reviewed.
   */
  settledByDecision?: string;
  /**
   * Who settled it, through which channel, and when. Set on the recorded decision itself.
   *
   * Distinct from `verifiedBy`, which names a deterministic check that settled a fact WITHOUT a
   * human. This names the human and the channel they used, which is what keeps "Matt settling
   * through the CLI" distinguishable from "an agent settling its own proposal" (F52).
   */
  settledBy?: { actor: string; channel: string; at: number };

  /** Created / updated timestamps */
  createdAt: number;
  updatedAt: number;
};

/**
 * F136.1's first execution boundary. These are the stages the existing ingest path can
 * truthfully distinguish today. `extract` remains the provider invocation plus parser boundary;
 * `validate` makes candidate-shape losses and an empty usable result explicit before grounding.
 * A later version may still split `extract` into separate invoke and parse stages without
 * rewriting historic runs.
 */
export type ExtractionStageName =
  | 'route'
  | 'extract'
  | 'validate'
  | 'ground'
  | 'normalize'
  | 'type'
  /**
   * GROUPING (F187.3). Which extracted entities form a set — the fifth of the nine stages
   * kb:staged-extraction names, and the first of the three that had nothing behind them.
   * Deterministic: it recognizes groupings the graph already states, and proposes nothing else.
   */
  | 'group'
  | 'archive'
  | 'diff'
  | 'persist';

export type ExtractionStageStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped';
export type ExtractionRunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';
export type ExtractionLocality = 'browser' | 'local-network' | 'third-party' | 'manual' | 'unknown';

export type ExtractionStageRecord = {
  name: ExtractionStageName;
  status: ExtractionStageStatus;
  startedAt?: number;
  endedAt?: number;
  detail?: string;
};

/** One real provider/manual attempt; a successful fallback never erases an earlier failure. */
export type ExtractionRouteAttempt = {
  id: string;
  backend: string;
  model: string;
  locality: ExtractionLocality;
  startedAt: number;
  endedAt?: number;
  status: 'running' | 'succeeded' | 'failed' | 'skipped';
  error?: string;
};

export type ExtractionRouteDecision = {
  /** Deliberately a versioned name even while routing remains today's configured backend rule. */
  policyVersion: string;
  selectedBackend: string;
  selectedModel: string;
  locality: ExtractionLocality;
  reason: string;
  candidates: Array<{ backend: string; model: string; locality: ExtractionLocality }>;
  attempts: ExtractionRouteAttempt[];
};

/**
 * Local execution/provenance record for a single ingestion attempt. It stores hashes, ids,
 * counters and timings — never raw source text, prompts, responses, or secrets.
 */
export type ExtractionRun = {
  id: string;
  sourceId: string;
  sourceHash: string;
  pipelineVersion: string;
  promptId: string;
  schemaId?: string;
  startedAt: number;
  endedAt?: number;
  status: ExtractionRunStatus;
  route: ExtractionRouteDecision;
  stages: ExtractionStageRecord[];
  candidateStatementCount?: number;
  outputStatementIds: string[];
  validationCounts?: {
    /** Every array entry seen at a parser boundary, where that boundary can expose it. */
    candidates?: number;
    /** Candidates accepted by the typed in-memory guard before Statement conversion. */
    accepted?: number;
    /** Entries rejected by the parser before typed validation. */
    parserRejected?: number;
    /** Entries rejected by the typed in-memory guard. */
    rejected?: number;
    grounded: number;
    ungrounded: number;
  };
  failure?: { stage: ExtractionStageName; message: string; at: number };
};

/* ---------- predicate namespaces ---------- */

/** Predicates under this prefix are graph connections (rendered as edges) */
export const PREDICATE_PREFIX = 'urn:kbase:predicate/';
/** Predicates under this prefix are node metadata (shown in detail panel, NOT as edges) */
export const META_PREFIX = 'urn:kbase:meta/';

/** Predicates under this prefix are hierarchical navigation metadata */
export const NAV_PREFIX = 'urn:reckons:nav/';

/** Predicates under this prefix are web-page publishing metadata (slug, section, template, status, nav, excerpt, body) */
export const PAGE_PREFIX = 'urn:reckons:page/';

/** Predicates under this prefix are graph-level currents settings (F29) */
export const CURRENTS_PREFIX = 'urn:reckons:meta/currents/';

/** PROV-O provenance (wasDerivedFrom, startedAtTime, endedAtTime, …). This is accountability
 * METADATA about a statement — where it came from, when — not knowledge the graph is about. It is
 * materialized as reification triples (<urn:kbase:stmt/{id}> prov:wasDerivedFrom <source>) for
 * round-tripping; rendered as edges it fills the canvas with UUID nodes joined by "wasDerivedFrom",
 * which is exactly the unreadable noise the graph must not show (kb:graph-legibility, F83). */
export const PROV_PREFIX = 'http://www.w3.org/ns/prov#';
/** Statement-reification subjects (urn:kbase:stmt/{id}) — the id-nodes provenance hangs off. */
export const STMT_PREFIX = 'urn:kbase:stmt/';

/** Characters a Turtle IRI cannot hold; a fact id such as `currents|s|p|v` carries them. */
const IRI_UNSAFE = /[|"<>{}\\^`\s]/;
const STMT_ID_MARK = '~';
/**
 * A fact id as it is written inside <urn:kbase:stmt/{id}>. An id with nothing an IRI cannot hold (a uuid, an
 * archive id, anything written before) is written exactly as it is. Any other id is written with a leading `~`
 * (no generated id starts with one; an id that does is marked too) and `%` plus every unsafe character
 * percent-encoded, so reading it back is lossless.
 */
export const stmtIdToIriPart = (id: string): string =>
  IRI_UNSAFE.test(id) || id.startsWith(STMT_ID_MARK)
    ? STMT_ID_MARK + id.replace(/[%|"<>{}\\^`\s]/g, (c) => encodeURIComponent(c))
    : id;
/** The inverse of stmtIdToIriPart. Only a marked id is decoded; an unmarked one, even with a literal %7C, is taken as written. */
export const stmtIdFromIriPart = (part: string): string => {
  if (!part.startsWith(STMT_ID_MARK)) return part;
  try { return decodeURIComponent(part.slice(1)); } catch { return part; }
};

/** Automated test/crawl telemetry (button-crawl findings, route probes).
 *
 * These are OBSERVATIONS ABOUT A TEST RUN, not knowledge the graph is about. Their objects are UI
 * strings scraped off a page — a button captioned "bookmarked (0)", or a select chevron whose whole
 * accessible name is "▾". Rendered as edges, each such caption becomes a literal node, and each
 * crawled route becomes a concept node, so a single crawl silently populates the canvas with
 * entities nothing can ever be said about. Same failure mode as PROV reification (kb:graph-legibility,
 * F83), arriving through a different door.
 *
 * They remain fully reviewable — the review LIST is not filtered by this, only the graph view — so
 * a finding is still a decision you rule on, just not a thing the graph pretends to know about. */
export const TEST_TELEMETRY_PREFIX = 'urn:reckons:test/';

/** Generation provenance of an Image, Video, 3D model, Gaussian splat or Prompt: which model made it,
 * the seed, how long the run took, when, and the size of what it made. Literal-valued attributes. */
export const GENERATION_PROVENANCE_PREDICATES = [
  'urn:kbase:predicate/generated-with',
  'urn:kbase:predicate/generated-seed',
  'urn:kbase:predicate/generated-duration',
  'urn:kbase:predicate/generated-at',
  'urn:kbase:predicate/generated-frames',
  'urn:kbase:predicate/generated-gaussians',
] as const;

/** F299.3: the predicates of a CAD part spec (kb:cad-creation). `param-*` mirrors the parameter names in
 *  scripts/content/cad/spec.ts (a test keeps the two lists in step). */
export const CAD_PARAM_PREDICATES = [
  'part-kind', 'origin-label', 'volume-mm3', 'spec-sha256',
  'param-width-mm', 'param-height-mm', 'param-depth-mm', 'param-thickness-mm', 'param-hole-diameter-mm',
  'param-hole-count', 'param-fillet-mm', 'param-wall-mm', 'param-corner-radius-mm', 'param-lip-height-mm',
  // F299.5 ring (kb:cad-ring): the shank, face plate, stones and side-panel inscription dimensions.
  'param-inner-diameter-mm', 'param-band-thickness-mm', 'param-band-width-mm',
  'param-face-width-mm', 'param-face-height-mm', 'param-face-depth-mm', 'param-face-embed-mm',
  'param-center-stone-width-mm', 'param-center-stone-height-mm', 'param-center-stone-length-mm',
  'param-stone-embed-mm', 'param-border-stone-size-mm', 'param-border-stone-length-mm', 'param-border-stone-gap-mm',
  'param-engrave-depth-mm', 'param-engrave-font-size-mm',
].map((n) => `urn:kbase:predicate/${n}`);

/** F166.1.2: what a Job entity records about itself. Attributes in the detail panel, never value
 *  vertices (a bare "queued" or "image" floating on the canvas would say nothing). The edges waits-for
 *  and produced stay visible: they are the chain. */
export const JOB_ATTRIBUTE_PREDICATES = [
  'urn:kbase:predicate/job-stage',
  'urn:kbase:predicate/job-state',
  'urn:kbase:predicate/job-error',
  'urn:kbase:predicate/requested-by',
  'urn:kbase:predicate/queued-at',
] as const;

/** Predicates whose object is a presentation asset (2D icon / photo / video).
 * They're consumed directly by the icon/preview maps; as edges they'd render
 * the raw data-URI or URL as a junk literal node, so they're metadata here.
 * GIF and GLB references already live under urn:kbase:meta/* and are covered by
 * the namespace check in isMetaPredicate(). */
export const PRESENTATION_IMAGE_PREDICATES = new Set([
  'urn:kbase:predicate/icon2d',
  'urn:kbase:predicate/photo',
  'urn:kbase:predicate/video',
  'urn:kbase:predicate/audio',
  // A node's Gaussian splat file (F58.9.2): a picture of the thing, never an edge to a literal node.
  'urn:kbase:predicate/splat',
  // F115 (kb:camera-wall): the go2rtc stream name of a camera entity, shown as its live picture.
  'urn:kbase:predicate/live-stream',
  // F115.4 (kb:listener-trigger-action): a trigger rule's conditions and action are attributes of the
  // rule entity, read in its details panel; as edges they would draw "chicken" or "22:00-06:00" as markers.
  ...['object', 'camera', 'zone', 'hours', 'home', 'label', 'action', 'channel', 'priority'].map((n) => `urn:kbase:predicate/rule-${n}`),
  // F161: what a meme needs to be edited again, and where its picture came from. What it is about stays visible in the graph.
  'urn:kbase:predicate/meme-picture', 'urn:kbase:predicate/meme-layout', 'urn:kbase:predicate/meme-picture-from',
  // Provenance ABOUT a photo — who made it, where to check the licence. Belongs in the detail
  // panel beside the image, never as an edge to a literal node holding a credit line or a URL.
  'urn:kbase:predicate/photo-credit',
  'urn:kbase:predicate/photo-source',
  // F307.1: the same about a 3D object from a library.
  ...['model-name', 'model-credit', 'model-license', 'model-license-url', 'model-page'].map((n) => `urn:kbase:predicate/${n}`),
  // F58.9.5: how a generated asset was made, and what a License is. These are ATTRIBUTES of the
  // node (read by the detail panel through its type's schemaPredicates), never edges to value
  // nodes: a bare "42" or "49" in the graph meant nothing (Matt, 2026-10-14: "whats the 49, 42,
  // and 7?"). Entity-to-entity links (made-from, license) stay visible edges and are NOT listed.
  ...GENERATION_PROVENANCE_PREDICATES,
  // F183.5 bench review: what a bench branch differs by and what was measured, literal attributes of the branch entity.
  ...['differs-by', 'seconds', 'peak-vram-mib', 'peak-ram-mib', 'output-bytes', 'checks-passed', 'checks-failed', 'fps', 'vision-hint', 'scene-file']
    .map((n) => `urn:kbase:predicate/${n}`),
  ...JOB_ATTRIBUTE_PREDICATES,
  // F299.3: a CAD part spec's parameters are facts about the spec entity, shown in the detail panel,
  // never value vertices ("60" or "bracket" floating on the canvas would say nothing).
  ...CAD_PARAM_PREDICATES,
  'urn:kbase:predicate/spdx-id',
  'urn:kbase:predicate/license-url',
]);

/**
 * How an ENTITY TYPE renders — geometry name, hex colour, 3D model, generation bookkeeping.
 * These are the predicates `stores/entity-types.svelte.ts` reads to draw a type, so they cannot
 * be renamed; but they are configuration, not knowledge. Left visible they put literal nodes
 * labelled "tetrahedron" and "#e0a13c" into the graph — which is exactly what a first-time user
 * meets in the starter graph, next to the real facts, meaning nothing (Matt, 2026-07-23).
 * Same reasoning as the image predicates above: presentation is metadata.
 */
export const TYPE_PRESENTATION_PREDICATES = new Set([
  'urn:kbase:predicate/icon',
  'urn:kbase:predicate/icon3d',
  'urn:kbase:predicate/color',
  'urn:kbase:predicate/type-description',
  'urn:kbase:predicate/meshy-task-id',
  'urn:kbase:predicate/meshy-status',
]);

/**
 * What a story step OFFERS the reader (F261): a setting to apply or a page to open. Player config,
 * like the presentation predicates above; drawn, they would put "tripleCheckEnabled=true" on the canvas.
 * Whether story STRUCTURE (steps, order, text) should be drawn is a separate, open question.
 */
export const STORY_OFFER_PREDICATES = new Set(['urn:reckons:story/offerSetting', 'urn:reckons:story/openPage']);

/** Returns true if the predicate is metadata (should not render as a graph edge/node) */
export function isMetaPredicate(predicateIri: string): boolean {
  if (predicateIri.startsWith(META_PREFIX)) return true;
  // Icon/preview image predicates are presentation metadata, not semantic edges —
  // otherwise their data-URI/URL object becomes a junk literal node in the graph.
  if (PRESENTATION_IMAGE_PREDICATES.has(predicateIri)) return true;
  // Entity-type presentation config (geometry name, hex colour, …) is not a fact about anything.
  if (TYPE_PRESENTATION_PREDICATES.has(predicateIri)) return true;
  if (STORY_OFFER_PREDICATES.has(predicateIri)) return true;
  // How a preview moves when physics is on (F285.4, rdf/physics-behavior.ts): how it looks, not what it is.
  if (predicateIri === 'urn:kbase:predicate/physics') return true;
  // nav:order and nav:layer are node metadata, not graph edges
  if (predicateIri === `${NAV_PREFIX}order` || predicateIri === `${NAV_PREFIX}layer`) return true;
  // nav:x and nav:y are where a person placed an entity in the free layout (rdf/node-positions.ts)
  if (predicateIri === `${NAV_PREFIX}x` || predicateIri === `${NAV_PREFIX}y`) return true;
  // page:* are per-page publishing metadata (literals) — the site tree still renders
  // via skos:broader/related/next/prev, which stay visible edges.
  if (predicateIri.startsWith(PAGE_PREFIX)) return true;
  // currents settings are graph-level config, never edges
  if (predicateIri.startsWith(CURRENTS_PREFIX)) return true;
  // PROV-O provenance is accountability metadata, not a semantic edge — otherwise the graph fills
  // with UUID statement-nodes joined by "wasDerivedFrom" (kb:graph-legibility, F83).
  if (predicateIri.startsWith(PROV_PREFIX)) return true;
  // Test/crawl telemetry: findings about a button or route, not facts about the world.
  if (predicateIri.startsWith(TEST_TELEMETRY_PREFIX)) return true;
  return false;
}

/** Friendly one-line label for a literal object node: URLs collapse to their
 * host, data: URIs to a type glyph, everything else truncates. Keeps long links
 * and stray data-URIs from rendering as unreadable node labels. */
export function displayLiteralLabel(value: string): string {
  if (!value) return value;
  if (value.startsWith('data:')) {
    const semi = value.indexOf(';');
    const mime = value.slice(5, semi > 0 ? semi : 5);
    return mime.startsWith('image/') ? '🖼 image' : mime.startsWith('audio/') ? '♪ sound' : '📎 data';
  }
  if (/^https?:\/\//i.test(value)) {
    try { return '🔗 ' + new URL(value).hostname.replace(/^www\./, ''); } catch { /* fall through */ }
  }
  return value.length > 48 ? value.slice(0, 45) + '...' : value;
}

/* ---------- term helpers ---------- */

export const iri = (value: IRI): NamedNode => ({ kind: 'iri', value });
export const lit = (value: string, datatype?: IRI, lang?: string): Literal => ({
  kind: 'literal',
  value,
  ...(datatype ? { datatype } : {}),
  ...(lang ? { lang } : {})
});
export const bnode = (value: string): BlankNode => ({ kind: 'bnode', value });

export const isIRI = (t: Term): t is NamedNode => t.kind === 'iri';
export const isLit = (t: Term): t is Literal => t.kind === 'literal';
export const isBNode = (t: Term): t is BlankNode => t.kind === 'bnode';

/** Render a term in N3/Turtle short form for display */
export function termToString(t: Term): string {
  if (t.kind === 'iri') return `<${t.value}>`;
  if (t.kind === 'bnode') return `_:${t.value}`;
  let s = JSON.stringify(t.value);
  if (t.lang) s += `@${t.lang}`;
  else if (t.datatype && t.datatype !== 'http://www.w3.org/2001/XMLSchema#string')
    s += `^^<${t.datatype}>`;
  return s;
}

/** Canonical key for equality of two terms (used for diff/merge) */
export function termKey(t: Term): string {
  if (t.kind === 'iri') return `i:${t.value}`;
  if (t.kind === 'bnode') return `b:${t.value}`;
  return `l:${t.value}|${t.datatype ?? ''}|${t.lang ?? ''}`;
}

/**
 * True when `value` has the exact SHAPE of a {@link termKey} — i.e. a graph node id that has
 * been wrapped as an IRI by mistake ("<l:high||>").
 *
 * Why this exists (2026-09-10 incident): the node panel derived an entity IRI with
 * `selected.startsWith('i:') ? selected.slice(2) : selected`, so selecting a LITERAL node
 * ("l:high||") used the whole key as a subject IRI. The serializer then wrote
 * `<l:high||> skos:altLabel ...`, which no Turtle parser accepts, and the whole graph could not
 * be re-imported.
 *
 * Only exact shapes are rejected, so ordinary IRIs are unaffected:
 *  - `l:<value>|<datatype>|<lang>` (literal keys always carry two pipes at the end);
 *  - `i:` or `b:` followed by something — an `i:`/`b:` scheme does not exist, and a real use
 *    would be a double-wrapped key such as `i:urn:kbase:concept/x`.
 */
export function looksLikeTermKey(value: string): boolean {
  if (/^l:[\s\S]*\|[^|]*\|[^|]*$/.test(value)) return true;
  if (/^[ib]:[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return true;
  if (/^b:\S+$/.test(value)) return true;
  return false;
}

/**
 * The IRI behind a graph node key, or null when the node is not an IRI node (a literal or blank
 * node). A literal CANNOT be the subject of a triple, so callers that add or change statements
 * "about this node" must treat null as "this action is not available here" — never fall back to
 * the raw key.
 */
export function iriFromNodeKey(key: string | null | undefined): string | null {
  if (!key || !key.startsWith('i:')) return null;
  const v = key.slice(2);
  return v && !looksLikeTermKey(v) ? v : null;
}

/** True when a statement carries a term that is a leaked node key (cannot be serialized). */
export function hasLeakedTermKey(st: Pick<Statement, 's' | 'p' | 'o' | 'g'>): boolean {
  return [st.s, st.p, st.o, st.g].some((t) => t && t.kind === 'iri' && looksLikeTermKey(t.value));
}

/** Canonical key for the (s,p,o) triple part — ignores graph and metadata */
export function tripleKey(st: Pick<Statement, 's' | 'p' | 'o'>): string {
  return `${termKey(st.s)}>${termKey(st.p)}>${termKey(st.o)}`;
}

/** Canonical key for the full n-quad including graph */
export function quadKey(st: Pick<Statement, 's' | 'p' | 'o' | 'g'>): string {
  return `${tripleKey(st)}>${termKey(st.g)}`;
}

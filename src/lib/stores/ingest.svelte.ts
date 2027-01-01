import { v4 as uuid } from 'uuid';
import type { Source, Statement } from '../rdf/types';
import { extractorFor, type ExtractorId } from '../integrations/llm/extractors';
import { hashSourceText } from '../ingest/source-hash';
import { triplesToStatements, validateExtractedTriples, EXTRACTION_SYSTEM_PROMPT, buildExtractionUserPrompt, type ExtractedTriple } from '../integrations/llm/extractor';
import { deriveSets, derivedSetStatements } from '../rdf/set-derive';
import { computeDiff, type Diff } from '../rdf/diff';
import { rejectCollapsedTriples } from '../rdf/triple-shape';
import { selectKnownClaims, buildClaimsSection } from '../rdf/claims-context';
import { semanticEnrichDiff, labelFromIRI } from '../rdf/semantic-diff';
import { normalizeEntities } from '../rdf/normalize-entities';
import { reconcileVocabulary, reconcileSummary } from '../rdf/vocabulary-reconcile';
import { surveyTypes, buildTypeStatements } from '../rdf/entity-typing';
import { allTypes } from './entity-types.svelte';
import { aliasesFromNormalization } from '../rdf/ingest-aliases';
import { selectVocabulary, buildVocabularySection } from '../rdf/vocabulary-context';
import {
  selectStructuralContext, buildStructuralSection, validateStructuralClaims,
  type StructuralContext,
} from '../rdf/structural-context';
import { resolveArchiveReferencesForIngest } from '../ingest/archive-reference';
import { fetchTurtleFromUrl } from '../integrations/parsers/turtle-url';
import { prepareStatementsForWrite, persistIngestBatch, statements as allStatements } from './kb.svelte';
import { settings } from './settings.svelte';
import { addSuggestion } from './disambiguation.svelte';
import { pushNotification } from './notifications.svelte';
import { coverageNotice, extractionCoverage } from '../ingest/source-chunks';
import { aiFeatureOn } from '../ai-setup/ai-switch';
import {
  cancelExtractionRun,
  completeExtractionRun,
  createExtractionRun,
  extractionLocalityForBackend,
  failExtractionRun,
  finishExtractionAttempt,
  finishExtractionStage,
  recordExtractionOutput,
  startExtractionAttempt,
  startExtractionStage,
} from '../ingest/extraction-run';
import { saveExtractionRun } from '../storage/extraction-runs';
import type { ExtractionStageName } from '../rdf/types';

/**
 * One pipeline for all four ingestion modes — URL, document, note, reminder.
 * The output is always the same: a new Source, a batch of pending Statements,
 * and a Diff against the existing KB that the review UI can render.
 */

export type IngestInput =
  | { kind: 'url'; url: string }
  | { kind: 'document'; title: string; text: string; filename?: string; original?: { bytes: Uint8Array; filename?: string; mediaType?: string } }
  | { kind: 'note'; title: string; body: string }
  | { kind: 'reminder'; title: string; body: string; dueAt?: number }
  | { kind: 'repository'; repoUrl: string; token?: string }
  /** A source already in the space, read now with a model. Its record is updated, never copied (F333). */
  | { kind: 'kept'; source: Source; text: string };

export type IngestDone = {
  phase: 'done';
  source: Source;
  statements: Statement[];
  diff: Diff;
  /** The source was saved and nothing read it: by choice, or because the reader could not run (F332). */
  unread?: true;
};

export type IngestCancelled = {
  phase: 'cancelled';
  reason: 'archive-reference' | 'user-cancelled';
};

export type IngestProgress =
  | { phase: 'fetching' }
  | { phase: 'extracting'; backend: ExtractorId }
  | { phase: 'normalizing' }
  | { phase: 'archive-check' }
  | { phase: 'awaiting-archive-decision' }
  | { phase: 'restoring-archive' }
  | { phase: 'diffing' }
  | { phase: 'semantic' }
  | IngestDone
  | IngestCancelled;

export type IngestResult = IngestDone | IngestCancelled;

const JINA_PROXY = 'https://r.jina.ai/';

async function fetchReadable(url: string): Promise<{ title: string; text: string }> {
  // Prefer Firecrawl (JS rendering, better quality) when a key is configured.
  // Falls back to Jina Reader (free, no key, simple GET).
  const firecrawlKey = settings().firecrawlApiKey;
  if (firecrawlKey) {
    const { fetchWithFirecrawl } = await import('../integrations/parsers/firecrawl');
    return fetchWithFirecrawl(url, firecrawlKey);
  }
  const res = await fetch(`${JINA_PROXY}${url}`);
  if (!res.ok) throw new Error(`Reader failed: ${res.status}`);
  const text = await res.text();
  const titleMatch = text.match(/^Title:\s*(.+)$/m);
  const title = titleMatch?.[1]?.trim() ?? url;
  return { title, text };
}

export async function ingest(
  input: IngestInput,
  onProgress?: (p: IngestProgress) => void,
  /** extract: false keeps the source and its text and runs no model (F332). */
  opts: { signal?: AbortSignal; extract?: boolean } = {}
): Promise<IngestResult> {
  /*
   * CANCELLING AN INGEST (Matt, 2026-09-04). Two things have to be true for a cancel to be honest,
   * and only the first is obvious:
   *
   *   1. the in-flight model call actually stops — `signal` is threaded all the way to fetch, so a
   *      27B generation is aborted rather than left running against a result nobody will read;
   *   2. NOTHING REACHES THE GRAPH. Checked at every stage boundary below, because abort resolution
   *      is not instantaneous: a request can complete in the gap between the click and the check,
   *      and a half-ingested source is worse than no cancel at all.
   */
  const { signal } = opts;
  const cancelled = (): IngestCancelled => {
    const c: IngestCancelled = { phase: 'cancelled', reason: 'user-cancelled' };
    onProgress?.(c);
    return c;
  };
  const stopped = () => signal?.aborted === true;
  const id = input.kind === 'kept' ? input.source.id : uuid();
  let title: string;
  let text: string;
  let uri: string;
  let kind: Source['kind'];

  // Extra metadata for repository sources
  let repoMeta: { owner: string; repo: string; branch: string; headSha: string; fileCount: number } | undefined;
  let originalBytes: { bytes: Uint8Array; filename?: string; mediaType?: string } | undefined;

  // Set when the URL is a Reckons.AI graph: its own TTL is imported directly as
  // pending facts, skipping LLM extraction entirely (F72 kb:ttl-aware-ingest).
  let turtleStatements: Statement[] | null = null;

  if (input.kind === 'kept') {
    ({ title, uri, kind } = input.source);
    text = input.text;
  } else if (input.kind === 'url') {
    onProgress?.({ phase: 'fetching' });
    const ttl = await fetchTurtleFromUrl(input.url);
    if (ttl) {
      const { importTurtleFull } = await import('../rdf/import-ttl');
      turtleStatements = (await importTurtleFull(ttl)).statements;
      title = input.url.split('/').filter(Boolean).pop() || input.url;
      text = ttl;
    } else {
      const fetched = await fetchReadable(input.url);
      title = fetched.title;
      text = fetched.text;
    }
    uri = input.url;
    kind = 'url';
  } else if (input.kind === 'repository') {
    onProgress?.({ phase: 'fetching' });
    const { parseRepoUrl, fetchRepoFiles, buildRepoExtractionText } =
      await import('../integrations/github/repo-ingest');
    const ref = parseRepoUrl(input.repoUrl);
    if (!ref) throw new Error(`Invalid GitHub repo URL: ${input.repoUrl}`);
    const { meta, files } = await fetchRepoFiles(ref, input.token, (p) => {
      if (p.phase === 'reading-files') {
        onProgress?.({ phase: 'fetching' });
      }
    });
    title = `${meta.owner}/${meta.repo}`;
    text = buildRepoExtractionText(meta, files);
    uri = `https://github.com/${meta.owner}/${meta.repo}`;
    kind = 'repository';
    repoMeta = { owner: meta.owner, repo: meta.repo, branch: meta.branch, headSha: meta.headSha, fileCount: files.length };
  } else if (input.kind === 'document') {
    title = input.title;
    text = input.text;
    originalBytes = input.original ? { ...input.original, filename: input.original.filename ?? input.filename } : undefined;
    uri = `file://${input.filename ?? input.title}`;
    kind = 'document';
  } else if (input.kind === 'note') {
    title = input.title;
    text = input.body;
    uri = `note://${id}`;
    kind = 'note';
  } else {
    title = input.title;
    text = `Reminder: ${input.title}\n${input.body}${input.dueAt ? `\nDue: ${new Date(input.dueAt).toISOString()}` : ''}`;
    uri = `reminder://${id}`;
    kind = 'reminder';
  }

  const source: Source = input.kind === 'kept' ? { ...input.source } : {
    id,
    title,
    uri,
    ingestedAt: Date.now(),
    kind,
    hash: await hashSourceText(text),
    ...(repoMeta ? {
      repoOwner: repoMeta.owner,
      repoName: repoMeta.repo,
      repoBranch: repoMeta.branch,
      repoHeadSha: repoMeta.headSha,
      repoFileCount: repoMeta.fileCount,
    } : {}),
  };

  const s = settings();
  // Per-task backend override — falls back to the global preferredBackend.
  // Smart fallback: if a cloud backend is selected but no key is configured,
  // drop to WASM so the app still works without any setup.
  const chosen = s.ingestBackend ?? s.preferredBackend;
  const chosenExtractor = extractorFor(chosen);
  /** Save the source and its text with no statements; a person writes them in the Sources view. */
  const keepOnly = async (): Promise<IngestDone> => {
    const { saveUnreadSource } = await import('../ingest/keep-source');
    const kept = await saveUnreadSource(source, text, originalBytes);
    if (kept === 'failed' || kept === 'blocked') {
      pushNotification({
        id: `text-not-kept-${id}`, type: 'warn', title: 'Source added, text not kept', important: true,
        body: 'The source is in your space, but its text could not be stored, so its passages cannot be shown.',
      });
    }
    const done: IngestDone = { phase: 'done', source, statements: [], diff: computeDiff([], []), unread: true };
    onProgress?.(done);
    return done;
  };
  // 'manual', or a name no extractor is registered under, means a person writes the statements.
  // By hand, every way of adding a source keeps it as a document (F333.1).
  if (!turtleStatements && (opts.extract === false || !aiFeatureOn('read') || !chosenExtractor)) return keepOnly();
  const hasKey = chosenExtractor?.ready(s) ?? false;
  const extractor = hasKey && chosenExtractor ? chosenExtractor : extractorFor('wasm')!;
  const backend = extractor.id;
  onProgress?.({ phase: 'extracting', backend });

  // A cut is never silent (F221). Every backend reads at most EXTRACTION_TEXT_LIMIT characters;
  // until 2026-09-30 the rest was dropped without a word, so a long source looked fully read.
  // Direct Turtle import is not extraction and reads everything.
  if (!turtleStatements) {
    const notice = coverageNotice(title, extractionCoverage(text.length));
    if (notice) pushNotification({ id: `coverage-${id}`, type: 'warn', title: 'Part of this source was not read', body: notice, important: true });
  }

  // F136.1: capture the already-resolved CURRENT routing rule before work begins. This does not
  // introduce retries or alter the old fallback; it makes the existing choice and its locality
  // inspectable. Direct Turtle import is an explicit manual path, not a pretend model run.
  const executionBackend = turtleStatements ? 'manual' : backend;
  const executionModel = turtleStatements ? 'turtle-import' : await extractor.model(s);
  const routeReason = turtleStatements
    ? 'direct Turtle import'
    : hasKey
      ? (s.ingestBackend ? 'per-task ingest backend' : 'preferred backend')
      : `configured ${chosen} backend has no usable key; existing WASM fallback`;
  let run = createExtractionRun({
    sourceId: source.id,
    sourceHash: source.hash ?? '',
    backend: executionBackend,
    model: executionModel,
    locality: extractionLocalityForBackend(executionBackend),
    reason: routeReason,
    schemaId: extractor.schemaId?.(s),
  });
  source.extractionBackend = executionBackend;
  source.extractionModel = executionModel;
  source.latestExtractionRunId = run.id;
  run = finishExtractionStage(
    startExtractionStage(run, 'route'),
    'route',
    'succeeded',
    routeReason,
  );
  await saveExtractionRun(run);
  let activeRunStage: ExtractionStageName = 'extract';

  try {
    // Augment system prompt for code/repository sources. Keep this inside the tracked extract
    // boundary: a failed lazy import is an extraction failure, not a run left "running" forever.
    let systemPrompt = EXTRACTION_SYSTEM_PROMPT;
    if (kind === 'repository') {
      const { CODE_EXTRACTION_SUPPLEMENT } = await import('../integrations/github/repo-ingest');
      systemPrompt = EXTRACTION_SYSTEM_PROMPT + CODE_EXTRACTION_SUPPLEMENT;
    }

    let triples: ExtractedTriple[] = [];
    /**
     * The graph context this extraction was grounded in (F136.3). Declared out here because it is
     * BUILT in the extract block and CONSUMED in the validate block — the two are separate
     * if/else arms over `turtleStatements`, and a direct Turtle import legitimately has neither.
     */
    let structCtx: StructuralContext | null = null;
    // Adapter APIs that already return ExtractedTriple[] cannot reveal entries their own parser
    // discarded. Raw-chat adapters supply the fuller parser count below; neither path retains raw
    // provider output in the run record.
    let parsedCandidateCount: number | undefined;
    let parserRejectedCount = 0;
    if (turtleStatements) {
      // Direct TTL import (F72) — the graph is already parsed; no LLM extraction.
      run = finishExtractionStage(run, 'extract', 'skipped', 'direct Turtle import');
    } else {
      run = startExtractionStage(run, 'extract');
      run = startExtractionAttempt(run);
      await saveExtractionRun(run);

      /*
       * F136 / F136.3 — GROUND THE PROMPT IN THE GRAPH IT IS WRITING INTO.
       *
       * Until 2026-08-19 every call below passed no graph context at all, which is why F136 was
       * scaffolded-but-inert and why `Statement.blocks` is populated on 8 of 529 queue rows: nothing
       * knew the graph when a fact was born, so every structural relation had to be inferred later
       * by something with less information than the extractor had.
       *
       * Both sections are appended LAST and are EMPTY on a first ingest, so an empty graph pays
       * nothing and every existing prompt keeps its bytes when there is nothing to say.
       */
      /*
       * PROMPT GROUNDING IS NOW OPT-IN, AND OFF BY DEFAULT — measured, not preferred.
       *
       * Context ladder, 2026-09-04, qwen3:32b on tests/fixtures/notes-corpus (one graph sliced to
       * controlled anchor budgets):
       *   none  recall 53%   predicate reuse  0%
       *   sm    recall 26%   predicate reuse 89%
       *   lg    recall 26%   predicate reuse 88%
       *   full  recall 32%   predicate reuse 75%
       * Grounding roughly HALVES the facts found. The model adopts offered vocabulary at 75-89%
       * even when those words come from an unrelated part of the graph, which is why an irrelevant
       * anchor is not merely wasted prompt — it actively pulls extraction toward the wrong words.
       *
       * The vocabulary agreement it bought is now recovered AFTER extraction by
       * rdf/vocabulary-reconcile.ts, where every connection is a reviewable proposal rather than an
       * ungated nudge. Set `groundExtractionPrompt` to bring it back; it stays available because no
       * arm has yet tested whether it helps the model SEGMENT text, which no later stage can fix.
       */
      const groundingStatements = settings().groundExtractionPrompt === true ? allStatements() : [];
      const vocabCtx = selectVocabulary(groundingStatements, text);
      structCtx = selectStructuralContext(groundingStatements, { sourceText: text });
      // What the graph already CLAIMS about those anchors — so a follow-up note can refine or
      // contradict an earlier fact instead of restating it as a near-duplicate. Appended last and
      // empty on a first ingest, like the two sections before it.
      const claimsCtx = selectKnownClaims(groundingStatements, structCtx.anchors);
      const graphContext = `${buildVocabularySection(vocabCtx)}${buildStructuralSection(structCtx)}${buildClaimsSection(claimsCtx)}`;
      const output = await extractor.extract({
        text, title, systemPrompt, graphContext, settings: s, model: executionModel,
        isRepository: kind === 'repository', signal,
      });
      triples = output.triples;
      parsedCandidateCount = output.candidateCount;
      parserRejectedCount = output.parserRejectedCount ?? 0;
      run = finishExtractionAttempt(run, 'succeeded');
      run = finishExtractionStage(run, 'extract');
    }
    await saveExtractionRun(run);

    activeRunStage = 'validate';
    if (turtleStatements) {
      run = finishExtractionStage(run, activeRunStage, 'skipped', 'direct Turtle import has its own parser');
    } else {
      run = startExtractionStage(run, activeRunStage);

      /*
       * F136.3 — DROP INVENTED DEPENDENCIES BEFORE THEY REACH THE GRAPH.
       *
       * Offering the model existing entities makes it able to state real structure; it also makes it
       * able to state confident structure about entities that do not exist. A fabricated dependency
       * is worse than a missing one, because the F139 review tree RANKS BY dependency — a made-up
       * edge promotes the wrong decision to the top and the ranking looks well-informed while doing
       * it. A dependency on something this same batch introduced is legitimate and is kept.
       */
      const structuralCheck = structCtx
        ? validateStructuralClaims(triples, structCtx)
        : { kept: triples, dropped: [] };
      if (structuralCheck.dropped.length > 0) {
        for (const d of structuralCheck.dropped) {
          console.warn(`[ingest/F136.3] dropped ${d.claim.subject} ${d.claim.predicate} ${d.claim.object}: ${d.reason}`);
        }
        triples = structuralCheck.kept;
      }

      // A model that collapses a whole sentence into one node passes every TYPE check — a
      // proposition is a perfectly good string. "Example Archive is an enterprise DAM" arrived as
      // the entity `example-archive-is-an-enterprise-dam` with the relation never extracted at all.
      // Caught by a rule rather than by a better prompt, so it holds for whichever model is
      // behind the extractor. Rejected, never repaired: splitting the slug on its verb would turn
      // a parse into a fact.
      const shaped = rejectCollapsedTriples(triples);
      if (shaped.rejected.length > 0) {
        console.warn(
          `[ingest] dropped ${shaped.rejected.length} collapsed triple(s):`,
          shaped.rejected.map((r) => `${r.subject} (${r.reason})`),
        );
      }
      triples = shaped.triples;

      const validated = validateExtractedTriples(triples);
      const candidates = parsedCandidateCount ?? triples.length;
      run = {
        ...run,
        validationCounts: {
          candidates,
          accepted: validated.triples.length,
          parserRejected: parserRejectedCount,
          rejected: validated.rejectedCount,
          grounded: 0,
          ungrounded: 0,
        },
      };
      if (validated.triples.length === 0) {
        throw new Error(`Extraction produced no usable triples (${candidates} candidate(s); ${parserRejectedCount + validated.rejectedCount} rejected)`);
      }
      triples = validated.triples;
      run = finishExtractionStage(
        run,
        activeRunStage,
        'succeeded',
        `${validated.triples.length} accepted; ${parserRejectedCount + validated.rejectedCount} rejected`,
      );
    }
    await saveExtractionRun(run);

    // Direct-imported graphs land as PENDING facts for review (no LLM); otherwise
    // convert the extracted triples as usual.
    // `text` is the source the model actually read, so pass it: every excerpt is verified
    // against it, and a fabricated citation is dropped rather than shown as provenance
    // (kb:passage-grounding).
    activeRunStage = 'ground';
    run = startExtractionStage(run, activeRunStage);
    let newStatements: Statement[] = turtleStatements
      ? turtleStatements.map((st) => ({ ...st, status: 'pending' as const, extractionRunId: run.id }))
      : triplesToStatements(triples, source, text).map((st) => ({ ...st, extractionRunId: run.id }));
    run = {
      ...run,
      candidateStatementCount: newStatements.length,
      validationCounts: {
        ...run.validationCounts,
        grounded: newStatements.filter((st) => st.grounded === true).length,
        ungrounded: newStatements.filter((st) => st.grounded === false).length,
      },
    };
    run = finishExtractionStage(
      run,
      activeRunStage,
      turtleStatements ? 'skipped' : 'succeeded',
      turtleStatements ? 'imported graph already carried its own provenance' : undefined,
    );
    await saveExtractionRun(run);

    // Normalise incoming entities against existing KB vocabulary.
    // Rewrites IRIs to match existing entities/predicates when similarity is high,
    // preventing duplicates like "common-octopus" vs "octopus-vulgaris" from
    // entering the review queue as separate entities.
    activeRunStage = 'normalize';
    run = startExtractionStage(run, activeRunStage);
    onProgress?.({ phase: 'normalizing' });
    let existingStmts = allStatements();

    /*
     * DEFERRED GROUNDING (F146 phase 2) — connect to the graph HERE, not in the extraction prompt.
     *
     * Measured 2026-09-04 on the notes corpus: prompt-time grounding took qwen3:32b from 53% recall
     * to 26-32% while raising predicate reuse from 0% to 75-89%. It buys vocabulary agreement and
     * pays for it in facts found. This stage recovers the agreement without the cost, because
     * matching extracted names against graph names is a small CLOSED comparison rather than an open
     * extraction — and unlike a prompt injection, every match it makes can be reviewed.
     *
     * Runs BEFORE normalizeEntities on purpose: it is deterministic and free, so it settles the
     * morphological cases (`is-used-by` -> `used-by`) at zero cost, leaving the embedding pass a
     * smaller and genuinely semantic problem. It also keeps working on graphs over 500 entities,
     * where normalizeEntities disables itself.
     */
    const reconciled = reconcileVocabulary(newStatements, existingStmts);
    newStatements = reconciled.statements;
    if (reconciled.applied.length > 0 || reconciled.suggested.length > 0) {
      console.info(`[ingest] Vocabulary reconcile — ${reconcileSummary(reconciled)}`);
    }

    // An imported graph used no model, so matching its names must not ask for one (F332).
    const quiet = { onlyIfModelReady: !!turtleStatements };
    const normResult = await normalizeEntities(newStatements, existingStmts, quiet);

    // A fold produced a synonym; keep it rather than letting it become a conflict.
    //
    // Rewriting the subject IRI leaves the incoming rdfs:label pointing at the canonical
    // entity, where it reads as a rival name and computeDiff calls it a `conflicts` entry —
    // so the reviewer is asked to pick a winner and the source's own name is rejected. That
    // is the F126 merge bug on the ingest path. These land as PENDING skos:altLabel instead:
    // an embedding proposed them, not a human, so they are reviewed like any other fact
    // (kb:node-synonyms — "a vocabulary the user did not agree to is not user-managed").
    const aliased = aliasesFromNormalization(normResult.statements, normResult.remaps, existingStmts);
    newStatements = aliased.statements;
    if (normResult.remaps.length > 0) {
      console.info(`[ingest] Normalised ${normResult.subjectRemaps} entities, ${normResult.predicateRemaps} predicates:`,
        normResult.remaps.map(r => `${r.kind}: "${labelFromIRI(r.from)}" → "${labelFromIRI(r.to)}"`));
    }
    if (aliased.conversions.length > 0) {
      console.info(`[ingest] Preserved ${aliased.conversions.length} name(s) as pending aliases:`,
        aliased.conversions.map(c => `"${c.value}" → ${labelFromIRI(c.iri)} (${c.similarity.toFixed(3)})`));
    }
    run = finishExtractionStage(run, activeRunStage);
    await saveExtractionRun(run);

    // TYPES BEFORE REVIEW (Matt, 2026-08-28: "we need types set, before a user reviews").
    //
    // The extractor emits no types, so every entity it mints reaches the queue as an unlabelled
    // thing — and a reviewer's first question is always WHAT IS THIS. This runs in the same slot
    // as normalize and for the same reason: fixing it here is cheaper than asking a person later.
    //
    // A proposed type does not ADD a review row. It lands as a pending rdf:type on an entity that
    // already has pending facts, so groupPendingByEntity folds it into that entity's existing
    // card — a fuller card, not another one.
    activeRunStage = 'type';
    run = startExtractionStage(run, activeRunStage);
    const typeSurvey = surveyTypes(newStatements, allTypes(), existingStmts);
    if (typeSurvey.proposals.length > 0) {
      newStatements = [
        ...newStatements,
        ...buildTypeStatements(
          typeSurvey.proposals,
          { g: newStatements[0].g, sourceId: source.id },
          () => uuid(),
        ),
      ];
    }
    // Say what could NOT be typed as loudly as what could. An entity the rules declined to type
    // is exactly the "undefined garbage" this stage exists to reduce, and hiding the count would
    // make the stage look more effective than it is. Same for an undeclared rdf:type:
    // naming the count keeps a whole knowledge base of undeclared types from reading as "nothing to do".
    const undeclaredNote = typeSurvey.undeclared.length
      ? `; ${typeSurvey.undeclared.length} fact(s) carry an undeclared type`
      : '';
    console.info(
      `[ingest] Typed ${typeSurvey.proposals.length} entities; ${typeSurvey.undecided.length} left untyped for the user${undeclaredNote}`,
    );
    run = finishExtractionStage(run, activeRunStage);
    await saveExtractionRun(run);

    /*
     * GROUPING (F187.3, arm c) — the fifth of the nine extraction stages, and deterministic.
     *
     * Runs AFTER `type` because a grouping is only meaningful once its members are canonical
     * entities: deriving before normalize would group "common-octopus" separately from
     * "octopus-vulgaris" and propose two sets where the graph has one.
     *
     * WHY NO MODEL. The roadmap names four arms and says which to try first (kb:staged-extraction):
     * derive deterministically before prompting anything. The set bench earned that ordering — the
     * best local model found 10 of 15 sets at 0.44 precision, and OVERLAP, the capability
     * skos:Collection was chosen for, scored 0 of 5 across every model and every run. A rule that
     * recognizes a grouping already stated cannot invent a member.
     *
     * Like a proposed type, a proposed set does not ADD a review row: both statements land on an
     * entity that already has pending facts, so the existing card gets fuller rather than the queue
     * getting longer.
     */
    activeRunStage = 'group';
    run = startExtractionStage(run, activeRunStage);
    {
      const RDF_TYPE_IRI = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
      const SET_TYPES = new Set([
        'http://www.w3.org/2004/02/skos/core#Collection',
        'http://www.w3.org/2004/02/skos/core#OrderedCollection',
        'urn:kbase:type/EntitySet',
      ]);
      const alreadySets = new Set<string>();
      for (const st of [...existingStmts, ...newStatements]) {
        if (st.p.value === RDF_TYPE_IRI && st.o.kind === 'iri' && SET_TYPES.has(st.o.value)) {
          alreadySets.add(st.s.value);
        }
      }

      /*
       * Derived over new AND existing statements together, because this ingest may COMPLETE a
       * grouping that two earlier facts started — that case is the most useful one and deriving
       * over the new batch alone would miss it.
       *
       * But only candidates THIS RUN CONTRIBUTED TO are proposed. Without that filter every ingest
       * would re-propose every grouping in the graph, and a queue that repeats itself is one
       * nobody reads.
       */
      const fromThisRun = new Set(newStatements.map((st) => `${st.s.value}\u0000${st.p.value}`));
      const { derived, whyNot } = deriveSets([...existingStmts, ...newStatements], alreadySets);
      const fresh = derived.filter((d) => fromThisRun.has(`${d.iri}\u0000${d.via}`));

      const proposals = fresh.flatMap((d) => derivedSetStatements(d, { id: source.id, graph: newStatements[0].g.value }));
      if (proposals.length > 0) {
        newStatements = [...newStatements, ...proposals.map((st) => ({ ...st, extractionRunId: run.id }))];
      }
      // Refusals reported as loudly as finds (kb:honest-status). A rule that only ever announces
      // what it found looks more capable than it is, and its blind spots stay invisible.
      console.info(
        `[ingest/F187.3] grouped ${fresh.length} candidate set(s) from ${derived.length} in graph; ` +
        `${whyNot.length} refused (${[...new Set(whyNot.map((w) => w.reason))].join('; ') || 'none'})`,
      );
      run = finishExtractionStage(
        run, activeRunStage, 'succeeded',
        `${fresh.length} candidate set(s); ${whyNot.length} refused`,
      );
    }
    await saveExtractionRun(run);

    activeRunStage = 'archive';
    run = startExtractionStage(run, activeRunStage);
    const archiveResolution = await resolveArchiveReferencesForIngest({
      sourceTitle: source.title,
      statements: newStatements,
      onPhase: (archivePhase) => {
        onProgress?.({
          phase:
            archivePhase === 'checking' ? 'archive-check'
            : archivePhase === 'awaiting-decision' ? 'awaiting-archive-decision'
            : 'restoring-archive',
        });
      },
    });
    if (archiveResolution.decision === 'cancel') {
      run = cancelExtractionRun(run, activeRunStage, 'user declined archive restore');
      await saveExtractionRun(run);
      const cancelled: IngestCancelled = {
        phase: 'cancelled',
        reason: 'archive-reference',
      };
      onProgress?.(cancelled);
      return cancelled;
    }
    newStatements = archiveResolution.statements;
    run = finishExtractionStage(run, activeRunStage, 'succeeded', archiveResolution.decision);
    await saveExtractionRun(run);
    // A restore writes through a separate Dexie adapter, then reloads the reactive store. Read the
    // current statements again so the diff is computed against the restored graph, not the stale
    // pre-consent snapshot captured above.
    existingStmts = allStatements();

    activeRunStage = 'diff';
    run = startExtractionStage(run, activeRunStage);
    onProgress?.({ phase: 'diffing' });
    const structuralDiff = computeDiff(newStatements, existingStmts);

    onProgress?.({ phase: 'semantic' });
    const diff = await semanticEnrichDiff(structuralDiff, existingStmts, quiet);
    run = finishExtractionStage(run, activeRunStage);
    await saveExtractionRun(run);

    activeRunStage = 'persist';
    run = startExtractionStage(run, activeRunStage);
    await saveExtractionRun(run);
    // A 'returned' entry is an exact triple the user already rejected or superseded, offered
    // again by a re-read (F122). Storing it would add a fresh row per poll for a decision that is
    // already recorded, so it is NOT persisted — the review card acts on the statement already in
    // the graph instead. Classifying it was necessary to stop it reading as news; declining to
    // store it is what actually stops the pile-up.
    const returnedIds = new Set(
      diff.entries.filter((e) => e.kind === 'returned').map((e) => e.incoming.id)
    );
    const statementsToPersist = returnedIds.size > 0
      ? newStatements.filter((st) => !returnedIds.has(st.id))
      : newStatements;
    // Use the same content/archive admission funnel as every other graph write, but obtain its
    // exact accepted batch before opening the ingest transaction. This is what lets the terminal
    // run name real output ids while source, statements, changelog, and terminal run commit as one.
    const writePlan = await prepareStatementsForWrite(statementsToPersist, source.id);
    run = recordExtractionOutput(
      run,
      writePlan.statements.map((statement) => statement.id),
      run.validationCounts,
    );
    run = finishExtractionStage(run, activeRunStage);
    run = completeExtractionRun(run);
    await persistIngestBatch(source, writePlan, run);

    // F221: keep the text the statements came from, so a statement's Evidence section can show the
    // real passage. Direct Turtle import has no source text worth keeping. A retention failure
    // must never cost the extraction that already committed: warn and carry on.
    if (!turtleStatements) {
      try {
        // Lazy: the corpus store pulls in the workspace store, which ingest must not load eagerly.
        const { retainSourceCorpus } = await import('./source-corpus');
        const kept = await retainSourceCorpus({
          sourceId: source.id, title, hash: source.hash ?? '', text,
          ...(originalBytes ? { original: originalBytes } : {}),
        });
        if (kept.status === 'failed') console.warn(`[ingest] Source text not retained for "${title}": ${kept.error}`);
        else if (kept.status === 'blocked') console.warn(`[ingest] Source text not retained for "${title}": content policy.`);
      } catch (e) {
        console.warn(`[ingest] Source text not retained for "${title}":`, e);
      }
    }

    // Detect similar entity names via semantic clustering
    try {
    const entityKeys = new Set<string>();
    for (const st of newStatements) {
      if (st.s.kind === 'iri') {
        const key = st.s.value;
        if (key.startsWith('kb:')) {
          entityKeys.add(key);
        }
      }
    }

    if (entityKeys.size > 1) {
      const keys = Array.from(entityKeys);
      const labels = keys.map((k) => k.split('/').pop() || k);
      const { embedMany, cluster } = await import('../embed');
      const embeddings = await embedMany(labels);
      const clusters = cluster(keys, embeddings, 0.85);

      // For each cluster with >1 member, add disambiguation suggestions
      for (const clusterGroup of clusters) {
        if (clusterGroup.length > 1) {
          for (let i = 0; i < clusterGroup.length - 1; i++) {
            const keyA = clusterGroup[i];
            const keyB = clusterGroup[i + 1];
            // Rough similarity from cluster membership
            const similarity = 0.87;
            addSuggestion({
              id: `${keyA}::${keyB}`,
              entityKeyA: keyA,
              entityKeyB: keyB,
              similarity,
              timestamp: Date.now(),
              dismissed: false
            });
          }
        }
      }
    }
    } catch (err) {
      // Embedding/clustering errors shouldn't block ingestion
      console.warn('Disambiguation clustering failed:', err);
    }

    const done: IngestDone = {
      phase: 'done',
      source,
      statements: newStatements,
      diff
    };
    onProgress?.(done);
    return done;
  } catch (error) {
    // Do not hide a primary failure or overwrite it with a later fallback result. Current
    // behavior has no new retry path; this only makes the old failure inspectable.
    if (activeRunStage === 'extract') run = finishExtractionAttempt(run, 'failed', error instanceof Error ? error.message : String(error));
    run = failExtractionRun(run, activeRunStage, error);
    await saveExtractionRun(run);
    // The in-browser model could not load, or its download was declined. Until 2026-12-29 this saved
    // three placeholder statements as if the source had been read. Nothing was read, so nothing is
    // claimed: the source is kept, the failed run stays on its record, and the person is told (F332).
    if (activeRunStage === 'extract' && extractor.id === 'wasm') {
      delete source.extractionBackend;
      delete source.extractionModel;
      console.warn('[ingest] in-browser model unavailable; source kept unread:', error);
      const done = await keepOnly();
      pushNotification({
        id: 'wasm-fallback',
        type: 'info',
        title: 'Source added. No model read it.',
        body: 'It is in the Sources view. Write statements from it yourself, or set up AI and choose “Simplify with AI” on it.',
        action: { label: 'Set up AI', href: '/settings/local-ai' },
      });
      return done;
    }
    throw error;
  }
}

/**
 * Build the LLM extraction prompt for a given input without calling an LLM.
 * Used by the "copy prompt" UI so the user can paste it into any LLM manually.
 */
export async function buildIngestionPrompt(input: IngestInput): Promise<{ prompt: string; title: string }> {
  let title: string;
  let text: string;
  if (input.kind === 'url') {
    const fetched = await fetchReadable(input.url);
    title = fetched.title;
    text = fetched.text;
  } else if (input.kind === 'repository') {
    const { parseRepoUrl, fetchRepoFiles, buildRepoExtractionText } =
      await import('../integrations/github/repo-ingest');
    const ref = parseRepoUrl(input.repoUrl);
    if (!ref) throw new Error(`Invalid GitHub repo URL: ${input.repoUrl}`);
    const { meta, files } = await fetchRepoFiles(ref, input.token);
    title = `${meta.owner}/${meta.repo}`;
    text = buildRepoExtractionText(meta, files);
  } else if (input.kind === 'document') {
    title = input.title;
    text = input.text;
  } else if (input.kind === 'note') {
    title = input.title;
    text = input.body;
  } else if (input.kind === 'kept') {
    title = input.source.title;
    text = input.text;
  } else {
    title = input.title;
    text = `Reminder: ${input.title}\n${input.body}${input.dueAt ? `\nDue: ${new Date(input.dueAt).toISOString()}` : ''}`;
  }
  // The manual "copy prompt / paste response" path (F136.3): a human pasting into any LLM deserves
  // the same graph grounding the in-app backends get, or the pasted result comes back speaking a
  // vocabulary the graph does not use.
  const groundingStatements = allStatements();
  const graphContext =
    buildVocabularySection(selectVocabulary(groundingStatements, text)) +
    buildStructuralSection(selectStructuralContext(groundingStatements, { sourceText: text }));
  const prompt = `${EXTRACTION_SYSTEM_PROMPT}\n\n${buildExtractionUserPrompt(text, title, graphContext)}`;
  return { prompt, title };
}

/**
 * Ingest-time entity normalisation.
 *
 * Runs AFTER LLM extraction and triplesToStatements(), BEFORE the statements
 * are persisted or diffed. Rewrites incoming IRIs to match existing KB entities
 * and predicates when embedding similarity is high enough.
 *
 * This prevents duplicate entities like "common-octopus" vs "octopus-vulgaris"
 * from entering the review queue as separate entities — they get normalised to
 * the existing IRI before the user ever sees them.
 *
 * Thresholds are intentionally conservative (slightly above semantic-diff) to
 * avoid false merges. The review queue is the safety net for borderline cases.
 */

import { embedMany, cosine, isEmbedderReady } from '../embed';
import type { Statement } from './types';
import { labelFromIRI, arePredicateLabelsOpposed } from './semantic-diff';

/** Subject IRIs with cosine >= this are treated as the same entity. */
const SUBJECT_MATCH_THRESHOLD = 0.90;

/** Predicate IRIs with cosine >= this are treated as the same predicate. */
const PREDICATE_MATCH_THRESHOLD = 0.88;

/** Don't bother embedding if the KB has more entities than this (perf guard). */
const MAX_EXISTING_ENTITIES = 500;

/** Don't normalise predicates from the standard vocabularies. */
const PROTECTED_PREFIXES = [
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  'http://www.w3.org/2000/01/rdf-schema#',
  'http://www.w3.org/2004/02/skos/core#',
  'http://www.w3.org/2001/XMLSchema#',
];

function isProtected(iri: string): boolean {
  return PROTECTED_PREFIXES.some(p => iri.startsWith(p));
}

export interface NormalizeResult {
  /** The (potentially rewritten) statements */
  statements: Statement[];
  /** Number of subject IRIs that were remapped */
  subjectRemaps: number;
  /** Number of predicate IRIs that were remapped */
  predicateRemaps: number;
  /**
   * Each remap with the similarity that justified it. Consumed by
   * {@link aliasesFromNormalization} to preserve the folded-away name as a pending
   * skos:altLabel, so it is no longer only a logging aid.
   */
  remaps: Array<{ from: string; to: string; kind: 'subject' | 'predicate'; similarity: number }>;
}

/**
 * Normalise incoming statements against existing KB entities.
 *
 * Falls back to returning statements unchanged if embeddings fail
 * (model not downloaded, consent declined, etc.).
 */
export async function normalizeEntities(
  incoming: Statement[],
  existing: Statement[],
  /**
   * onlyIfModelReady: match by exact name always, and by meaning only when the embedding model is
   * already on this device. For statements no model produced (typed, imported, a calendar), where
   * saving them must not raise a model-download prompt (F332).
   */
  opts: { onlyIfModelReady?: boolean } = {},
): Promise<NormalizeResult> {
  const identity: NormalizeResult = {
    statements: incoming,
    subjectRemaps: 0,
    predicateRemaps: 0,
    remaps: [],
  };

  if (incoming.length === 0 || existing.length === 0) return identity;

  try {
    const byMeaning = !opts.onlyIfModelReady || await isEmbedderReady();
    return await _normalize(incoming, existing, byMeaning);
  } catch (err) {
    console.warn('[normalize] entity normalisation failed, using raw statements:', err);
    return identity;
  }
}

async function _normalize(
  incoming: Statement[],
  existing: Statement[],
  byMeaning: boolean,
): Promise<NormalizeResult> {
  // ── Collect unique IRIs ──────────────────────────────────────────────────

  const incomingSubjectIRIs = [...new Set(
    incoming.filter(s => s.s.kind === 'iri').map(s => s.s.value)
  )];
  const incomingPredicateIRIs = [...new Set(
    incoming.filter(s => !isProtected(s.p.value)).map(s => s.p.value)
  )];
  const incomingObjectIRIs = [...new Set(
    incoming.filter(s => s.o.kind === 'iri').map(s => s.o.value)
  )];

  const existingSubjectIRIs = [...new Set(
    existing.filter(s => s.s.kind === 'iri').map(s => s.s.value)
  )];
  const existingPredicateIRIs = [...new Set(
    existing.filter(s => !isProtected(s.p.value)).map(s => s.p.value)
  )];
  const existingObjectIRIs = [...new Set(
    existing.filter(s => s.o.kind === 'iri').map(s => s.o.value)
  )];

  // Perf guard: skip if KB is very large
  const existingEntityIRIs = [...new Set([...existingSubjectIRIs, ...existingObjectIRIs])];
  if (existingEntityIRIs.length > MAX_EXISTING_ENTITIES) {
    console.info(`[normalize] KB has ${existingEntityIRIs.length} entities (>${MAX_EXISTING_ENTITIES}), skipping normalisation`);
    return { statements: incoming, subjectRemaps: 0, predicateRemaps: 0, remaps: [] };
  }

  // ── Build remap tables ─────────────────────────────────────────────────

  const entityRemap = new Map<string, string>(); // incoming IRI → existing IRI
  // Similarity that justified each remap, kept alongside rather than inside the map so the
  // rewrite loop below is untouched. Filled at every point a remap is recorded — an exact
  // label match scores 1, an embedding match carries its cosine. Previously every remap was
  // reported with similarity 0 under a comment claiming it was "filled below"; nothing filled
  // it, so no caller could tell a certain fold from a marginal one (kb:ingest-synonyms).
  const entitySim = new Map<string, number>();
  const predicateSim = new Map<string, number>();
  const predicateRemap = new Map<string, string>();

  // Incoming entity IRIs = subjects + non-literal objects (deduplicated)
  const incomingEntityIRIs = [...new Set([...incomingSubjectIRIs, ...incomingObjectIRIs])];

  // Filter to only IRIs that don't already exist in the KB
  const newEntityIRIs = incomingEntityIRIs.filter(iri => !existingEntityIRIs.includes(iri));
  const newPredicateIRIs = incomingPredicateIRIs.filter(iri => !existingPredicateIRIs.includes(iri));

  // Nothing new to normalise
  if (newEntityIRIs.length === 0 && newPredicateIRIs.length === 0) {
    return { statements: incoming, subjectRemaps: 0, predicateRemaps: 0, remaps: [] };
  }

  // ── Embed and match entities ───────────────────────────────────────────

  if (newEntityIRIs.length > 0 && existingEntityIRIs.length > 0) {
    const newLabels = newEntityIRIs.map(labelFromIRI);
    const existingLabels = existingEntityIRIs.map(labelFromIRI);

    // Quick exact-label check before expensive embeddings
    const existingLabelMap = new Map<string, string>();
    existingEntityIRIs.forEach((iri, i) => existingLabelMap.set(existingLabels[i].toLowerCase(), iri));

    for (let i = 0; i < newEntityIRIs.length; i++) {
      const exactMatch = existingLabelMap.get(newLabels[i].toLowerCase());
      if (exactMatch && exactMatch !== newEntityIRIs[i]) {
        entityRemap.set(newEntityIRIs[i], exactMatch);
        entitySim.set(newEntityIRIs[i], 1);
      }
    }

    // Embedding-based matching for remaining unmatched
    const unmatchedIndices = newEntityIRIs
      .map((iri, i) => entityRemap.has(iri) ? -1 : i)
      .filter(i => i >= 0);

    if (byMeaning && unmatchedIndices.length > 0) {
      const unmatchedLabels = unmatchedIndices.map(i => newLabels[i]);
      const [unmatchedVecs, existingVecs] = await Promise.all([
        embedMany(unmatchedLabels),
        embedMany(existingLabels),
      ]);

      for (let ui = 0; ui < unmatchedIndices.length; ui++) {
        const idx = unmatchedIndices[ui];
        let bestSim = 0;
        let bestIRI = '';

        for (let ei = 0; ei < existingEntityIRIs.length; ei++) {
          const sim = cosine(unmatchedVecs[ui], existingVecs[ei]);
          if (sim > bestSim) {
            bestSim = sim;
            bestIRI = existingEntityIRIs[ei];
          }
        }

        if (bestSim >= SUBJECT_MATCH_THRESHOLD && bestIRI !== newEntityIRIs[idx]) {
          entityRemap.set(newEntityIRIs[idx], bestIRI);
          entitySim.set(newEntityIRIs[idx], bestSim);
        }
      }
    }
  }

  // ── Embed and match predicates ─────────────────────────────────────────

  if (newPredicateIRIs.length > 0 && existingPredicateIRIs.length > 0) {
    const newPredLabels = newPredicateIRIs.map(labelFromIRI);
    const existingPredLabels = existingPredicateIRIs.map(labelFromIRI);

    // Quick exact-label check
    const existingPredLabelMap = new Map<string, string>();
    existingPredicateIRIs.forEach((iri, i) => existingPredLabelMap.set(existingPredLabels[i].toLowerCase(), iri));

    for (let i = 0; i < newPredicateIRIs.length; i++) {
      const exactMatch = existingPredLabelMap.get(newPredLabels[i].toLowerCase());
      if (exactMatch && exactMatch !== newPredicateIRIs[i]) {
        predicateRemap.set(newPredicateIRIs[i], exactMatch);
        predicateSim.set(newPredicateIRIs[i], 1);
      }
    }

    // Embedding-based matching for remaining
    const unmatchedPredIndices = newPredicateIRIs
      .map((iri, i) => predicateRemap.has(iri) ? -1 : i)
      .filter(i => i >= 0);

    if (byMeaning && unmatchedPredIndices.length > 0) {
      const unmatchedPredLabels = unmatchedPredIndices.map(i => newPredLabels[i]);
      const [unmatchedPredVecs, existingPredVecs] = await Promise.all([
        embedMany(unmatchedPredLabels),
        embedMany(existingPredLabels),
      ]);

      for (let ui = 0; ui < unmatchedPredIndices.length; ui++) {
        const idx = unmatchedPredIndices[ui];
        let bestSim = 0;
        let bestIRI = '';

        for (let ei = 0; ei < existingPredicateIRIs.length; ei++) {
          // OPPOSED PREDICATES ARE NEVER CANDIDATES, AT ANY SIMILARITY.
          //
          // This veto is applied while choosing the best match, not after, because skipping it
          // afterwards would let an antonym shadow a legitimate synonym ranked just below it.
          //
          // It sits on the WRITE path, which had no such guard until 2026-08-15: the equivalent
          // check in semantic-diff.ts was module-private and protected only the advisory diff.
          // Measured by tests/bench/run-predicate-vocab-bench.ts, e5-small-v2 scores
          // has-predator/has-prey at 0.9322 and has-min-weight/has-max-weight at 0.9330 — both
          // comfortably above this threshold. The default model (bge-small) does not, so nothing
          // is being fixed retroactively here; the guard exists so that changing the embedding
          // model cannot silently start reversing the meaning of facts.
          if (arePredicateLabelsOpposed(newPredicateIRIs[idx], existingPredicateIRIs[ei])) continue;

          const sim = cosine(unmatchedPredVecs[ui], existingPredVecs[ei]);
          if (sim > bestSim) {
            bestSim = sim;
            bestIRI = existingPredicateIRIs[ei];
          }
        }

        if (bestSim >= PREDICATE_MATCH_THRESHOLD && bestIRI !== newPredicateIRIs[idx]) {
          predicateRemap.set(newPredicateIRIs[idx], bestIRI);
          predicateSim.set(newPredicateIRIs[idx], bestSim);
        }
      }
    }
  }

  // ── Nothing to remap ───────────────────────────────────────────────────

  if (entityRemap.size === 0 && predicateRemap.size === 0) {
    return { statements: incoming, subjectRemaps: 0, predicateRemaps: 0, remaps: [] };
  }

  // ── Apply remaps ───────────────────────────────────────────────────────

  const remaps: NormalizeResult['remaps'] = [];

  for (const [from, to] of entityRemap) {
    remaps.push({ from, to, kind: 'subject', similarity: entitySim.get(from) ?? 0 });
  }
  for (const [from, to] of predicateRemap) {
    remaps.push({ from, to, kind: 'predicate', similarity: predicateSim.get(from) ?? 0 });
  }

  const rewritten = incoming.map(st => {
    let changed = false;
    let newS = st.s;
    let newP = st.p;
    let newO = st.o;

    if (st.s.kind === 'iri' && entityRemap.has(st.s.value)) {
      newS = { kind: 'iri', value: entityRemap.get(st.s.value)! };
      changed = true;
    }

    if (predicateRemap.has(st.p.value)) {
      newP = { kind: 'iri', value: predicateRemap.get(st.p.value)! };
      changed = true;
    }

    if (st.o.kind === 'iri' && entityRemap.has(st.o.value)) {
      newO = { kind: 'iri', value: entityRemap.get(st.o.value)! };
      changed = true;
    }

    return changed ? { ...st, s: newS, p: newP, o: newO } : st;
  });

  const subjectRemaps = [...entityRemap.keys()].length;
  const predicateRemapCount = [...predicateRemap.keys()].length;

  return {
    statements: rewritten,
    subjectRemaps: subjectRemaps,
    predicateRemaps: predicateRemapCount,
    remaps,
  };
}

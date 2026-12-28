#!/usr/bin/env npx tsx
/**
 * Graph lint (F74.3, SCRIPT tier) — deterministic graph invariants, no LLM.
 *
 * Every check here has a checkable answer, so it belongs in code rather than in a
 * local model's judgment: a script is right by construction, costs zero tokens, and
 * costs zero TRIAGE — the hidden tax that makes a noisy local-agent job a net loss.
 *
 * Checks (all encode bugs this project actually hit):
 *   dead-link      kpred:has-file / kpred:tested-by pointing at a path that is gone
 *   bad-status     a ktype:Feature whose kpred:has-status is outside the lifecycle
 *   duplicate-id   two features claiming the same kpred:feature-id (the F42/F43 collision)
 *   dangling-ref   depends-on / part-of / relates-to pointing at an entity that has no
 *                  rdf:type anywhere in the corpus — the graph pointing at nothing
 *   egress-gate    a feature that DISTRIBUTES user data (Reckons.AI as intermediary)
 *                  without a gate, or shipping ahead of its gate — and, in the other
 *                  direction, a user-export path that wrongly declares a blocking gate
 *   incomplete     a ktype:Feature missing a label, description, or status
 *
 * Usage:
 *   npm run offline:lint                 report + exit 1 on errors
 *   npm run offline:lint -- --pending    also queue findings for review in Reckons.AI
 *   npm run offline:lint -- --json       machine-readable (CI)
 */
import { readFileSync, existsSync, readdirSync, realpathSync } from 'fs';
import { appendQueueText } from './pending-queue.js';
import { execSync } from 'child_process';
import path from 'path';
import { Parser, type Quad } from 'n3';
import { readTextOr } from '../lib/read-file.js';
import { spaceForFileMap } from './lib/workspace-space.js';

const argv = process.argv.slice(2);
const PENDING_OUT = argv.includes('--pending');
const JSON_OUT = argv.includes('--json');
const PENDING = 'reckons-workspace/knowledge.pending.jsonl';

const KB = 'urn:kbase:concept/';
const KPRED = 'urn:kbase:predicate/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const FEATURE = 'urn:kbase:type/Feature';

/**
 * THE CLOSED VOCABULARIES COME FROM THE GRAPH, NOT FROM THIS FILE.
 *
 * `static/reckons-vocabulary.ttl` defines them as SKOS concept schemes, each concept carrying a
 * `skos:notation` equal to the literal the code writes, ordered by `hnav:order`. Reading them
 * here is what makes that file load-bearing rather than decorative — and it is what
 * kb:feature-lifecycle-vocab (F75.2) asked for in 2026-07-12: the lifecycle QUERYABLE instead of
 * tacit, so adding a status is a graph edit rather than a code change.
 *
 * Falls back to the previously hardcoded lifecycle if the file is missing, and SAYS SO. A linter
 * that silently stops enforcing because its rules went missing is worse than one that fails.
 */
const VOCAB_FILE = 'static/reckons-vocabulary.ttl';

function loadScheme(quads: Quad[], schemeIri: string): { notations: Set<string>; rank: Record<string, number> } {
  const SKOS = 'http://www.w3.org/2004/02/skos/core#';
  const inScheme = new Set(
    quads.filter((q) => q.predicate.value === `${SKOS}inScheme` && q.object.value === schemeIri)
      .map((q) => q.subject.value),
  );
  const notations: Set<string> = new Set();
  const rank: Record<string, number> = {};
  for (const concept of inScheme) {
    const notation = quads.find((q) => q.subject.value === concept && q.predicate.value === `${SKOS}notation`)?.object.value;
    if (!notation) continue;
    notations.add(notation);
    const order = quads.find((q) => q.subject.value === concept && q.predicate.value === 'urn:reckons:nav/order')?.object.value;
    if (order !== undefined) rank[notation] = Number(order);
  }
  return { notations, rank };
}

const vocabQuads: Quad[] = existsSync(VOCAB_FILE)
  ? new Parser().parse(readFileSync(VOCAB_FILE, 'utf8'))
  : [];
if (vocabQuads.length === 0) {
  console.error(`[graph-lint] ${VOCAB_FILE} is missing or empty — falling back to the built-in lifecycle. Vocabulary checks are DEGRADED.`);
}

const lifecycle = loadScheme(vocabQuads, 'urn:kbase:type/FeatureLifecycle');
const RANK: Record<string, number> = Object.keys(lifecycle.rank).length > 0
  ? lifecycle.rank
  : { speculative: 0, planned: 1, 'in-progress': 2, scaffolded: 3, functional: 4, production: 5 };
const STATUSES = lifecycle.notations.size > 0 ? lifecycle.notations : new Set(Object.keys(RANK));

/** The other closed sets, checked the same way: predicate -> the scheme its literal must come from. */
const VOCAB_CHECKS: { predicate: string; scheme: string; label: string }[] = [
  { predicate: `${KPRED}altitude`, scheme: 'urn:kbase:type/AltitudeScheme', label: 'altitude' },
  { predicate: `${KPRED}task-state`, scheme: 'urn:kbase:type/TaskStateScheme', label: 'task state' },
  { predicate: 'urn:kbase:meta/status', scheme: 'urn:kbase:type/ReviewStatusScheme', label: 'review status' },
  // 100 uses across static/*.ttl and nothing checked any of them until 2026-09-10.
  { predicate: `${KPRED}priority`, scheme: 'urn:kbase:type/PriorityScheme', label: 'priority' },
];
/** Predicates whose object must be an entity that exists somewhere in the corpus. */
const REF_PREDS = ['depends-on', 'part-of', 'relates-to', 'blocks', 'blocked-by'].map((p) => KPRED + p);
/** Predicates whose object is a repo-relative path that must exist on disk. */
const PATH_PREDS = [KPRED + 'has-file', KPRED + 'tested-by'];

type Level = 'error' | 'warn';
interface Finding { level: Level; check: string; file: string; subject: string; msg: string; }
const findings: Finding[] = [];
const add = (level: Level, check: string, file: string, subject: string, msg: string) =>
  findings.push({ level, check, file, subject, msg });

const short = (iri: string) =>
  iri.startsWith(KB) ? `kb:${iri.slice(KB.length)}` : iri.startsWith(KPRED) ? `kpred:${iri.slice(KPRED.length)}` : iri;

// ── Load the corpus. static/ is the source of truth; reckons-workspace/kbs/* are
// copies made by setup-reckons-workspace.sh, so linting them would double-report.
//
// GENERATED graphs are skipped. static/knowledge.ttl is an exported snapshot (its
// header says so), and linting a derived artifact reports every defect twice — once
// where it must be fixed and once where it will be overwritten anyway. Fix the source;
// regenerate the snapshot.
const isGenerated = (text: string) => /^#\s*generated\b/im.test(text.slice(0, 200));

const files = readdirSync('static')
  .filter((f) => f.endsWith('.ttl') || f.endsWith('.trig'))
  .sort()
  .map((f) => path.join('static', f));
const quads: { q: Quad; file: string }[] = [];
const skipped: string[] = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  if (isGenerated(text)) { skipped.push(file); continue; }
  try {
    // TriG, not Turtle: every .ttl is already legal TriG (F75), so this reads today's
    // files unchanged while tolerating a named graph the day one appears.
    for (const q of new Parser({ format: 'TriG' }).parse(text)) quads.push({ q, file });
  } catch (e) {
    add('error', 'parse', file, file, `does not parse: ${e instanceof Error ? e.message : e}`);
  }
}

// Any subject with an rdf:type is a "real" entity — the existence set for dangling refs.
const typed = new Set(quads.filter(({ q }) => q.predicate.value === RDF_TYPE).map(({ q }) => q.subject.value));
const features = new Set(
  quads.filter(({ q }) => q.predicate.value === RDF_TYPE && q.object.value === FEATURE).map(({ q }) => q.subject.value),
);
const has = (subject: string, pred: string) =>
  quads.some(({ q }) => q.subject.value === subject && q.predicate.value === pred);
const objects = (subject: string, pred: string) =>
  quads.filter(({ q }) => q.subject.value === subject && q.predicate.value === pred).map(({ q }) => q.object.value);
const fileOf = (subject: string) => quads.find(({ q }) => q.subject.value === subject)?.file ?? '?';

// ── dead-link: a path predicate pointing at a file the REPOSITORY does not have.
//
// This used to ask `existsSync(p)` — "is this file on my disk?" — which is the wrong question,
// and it cost a red CI run to notice. The graph describes the REPOSITORY, not one laptop. A
// file that exists only in a working tree (gitignored, or never committed) is a file that
// EVERY OTHER CHECKOUT WILL NOT HAVE, and a graph that claims it is lying to everyone except
// the person who wrote it.
//
// That is the worst possible failure shape for a linter: green for the author, red for
// everyone else. It passed here and failed in CI — .claude/commands/*.md exist locally and are
// gitignored, so reckons-codebase.ttl claimed four files a fresh checkout does not have.
//
// Ask git, not the filesystem. Then local and CI agree by construction.
let tracked: Set<string> | null = null;
try {
  tracked = new Set(
    execSync('git ls-files', { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim().split('\n').filter(Boolean),
  );
} catch {
  tracked = null; // not a git checkout — fall back to the filesystem rather than failing.
}

for (const { q, file } of quads) {
  if (!PATH_PREDS.includes(q.predicate.value)) continue;
  const p = q.object.value;
  if (!p || p.startsWith('http')) continue;

  const inRepo = tracked ? tracked.has(p) : existsSync(p);
  if (inRepo) continue;

  // Distinguish the two failures, because they have different fixes: a file that is GONE is a
  // stale graph; a file that is merely UNTRACKED is a graph claiming something the repo will
  // not ship. Both are errors; conflating them wastes the reader's time.
  const onDisk = existsSync(p);
  add('error', 'dead-link', file, q.subject.value,
    onDisk
      ? `${short(q.predicate.value)} → "${p}" exists on THIS machine but is NOT IN THE REPOSITORY (gitignored or never committed). Every other checkout — and CI — sees a dead link.`
      : `${short(q.predicate.value)} → "${p}" does not exist (moved, renamed, or deleted).`);
}

// ── private-tracked: a personal graph must never be committed.
//
// MATT, 2026-10-01: personal knowledge projects live in the gitignored reckons-workspace/kbs/ inside
// this checkout (kb:personal-workspace). The ignore rule keeps them out of `git add`, but not out of
// `git add -f`, and every pushed branch of this repository is public. Ask git what is TRACKED there:
// anything at all is an error, because nothing under kbs/ is meant to ship.
const PRIVATE_PREFIX = 'reckons-workspace/kbs/';
for (const p of tracked ?? []) {
  if (!p.startsWith(PRIVATE_PREFIX)) continue;
  add('error', 'private-tracked', p, 'urn:kbase:concept/personal-workspace',
    `"${p}" is committed, but ${PRIVATE_PREFIX} is the gitignored home of personal graphs and every pushed branch is public. ` +
    `Remove it from the index (git rm --cached "${p}") and keep the file.`);
}

// ── bad-status: scoped to ktype:Feature — a Concept may legitimately use has-status
// to describe some other lifecycle (e.g. kb:review-workflow's pending → confirmed).
for (const { q, file } of quads) {
  if (q.predicate.value !== KPRED + 'has-status' || !features.has(q.subject.value)) continue;
  if (!STATUSES.has(q.object.value)) {
    add('error', 'bad-status', file, q.subject.value,
      `has-status "${q.object.value}" is not a lifecycle value (${[...STATUSES].join(' → ')}).`);
  }
}

// ── bad-vocab: the OTHER closed sets, checked against the same SKOS schemes.
//
// These were free-text literals with nothing checking them at all until 2026-08-28 — an altitude
// of "boss" or a task-state of "dnoe" would have been accepted silently and then quietly changed
// what the graph shows and what a runner may take. Reading the permitted values from the
// vocabulary file rather than hardcoding them is the point: adding a value is a graph edit.
for (const { q, file } of quads) {
  const check = VOCAB_CHECKS.find((c) => c.predicate === q.predicate.value);
  if (!check) continue;
  const scheme = loadScheme(vocabQuads, check.scheme);
  if (scheme.notations.size === 0) continue;   // no scheme defined: nothing to enforce, say nothing
  if (!scheme.notations.has(q.object.value)) {
    add('error', 'bad-vocab', file, q.subject.value,
      `${check.label} "${q.object.value}" is not in ${check.scheme.split('/').pop()} ` +
      `(${[...scheme.notations].join(', ')}).`);
  }
}

// ── value-hub: a standardized attribute VALUE must never become an entity.
//
// MATT, 2026-09-10, on finding a node called "high" in his own graph: "I didn't like the 'high',
// it made little sense, until I realized it was a priority. We may need rules against a hub of an
// object like that, it misinterprets a key concept of the graph, with instead a standardized
// attribute value."
//
// WHY THIS IS NOT COSMETIC. Promoting an enum value to an entity hands it the degree of every
// statement that uses it, so the layout and any centrality reading present it as one of the most
// important concepts in the graph — when it is a value from a closed list. "high" is not something
// the graph knows about; it is how the graph says how much something matters. A reader meets a
// large well-connected node and reasonably concludes it is a key concept. It is a unit.
//
// THE RULE NEEDS NO NEW LIST, which is what makes it script tier. reckons-vocabulary.ttl already
// declares the closed vocabularies as SKOS concept schemes with skos:notation equal to the literal
// the code writes, and loadScheme() above already reads them for bad-vocab. So "is this subject a
// standardized attribute value wearing an entity's clothes?" is a set-membership test against
// notations the graph itself publishes.
//
// WHERE GROUPING BY A VALUE IS GENUINELY WANTED, THE ANSWER IS A SET. "Everything currently high
// priority" is a reasonable thing to look at, and skos:Collection is the honest type for it —
// grouping, nestable, overlapping, with its own attributes and explicit members. The set carries
// the grouping; the literal stays a literal on each member. A collection declares what it is; a
// value-hub pretends to be a concept.
const schemeNotations = new Set<string>();
for (const check of VOCAB_CHECKS) {
  for (const n of loadScheme(vocabQuads, check.scheme).notations) schemeNotations.add(n.toLowerCase());
}
for (const n of lifecycle.notations) schemeNotations.add(n.toLowerCase());
if (schemeNotations.size > 0) {
  /*
   * SCOPED TO THE CONCEPT NAMESPACE, and the first draft of this check was not — it reported 26
   * findings and every one was wrong. Two kinds of legitimate IRI share local names with notations:
   *
   *   ktype:Decision and friends are CLASSES. A class named after a value is not a value-hub.
   *   ktype:altitude, ktype:lifecycle, ktype:task-state ARE the SKOS concepts that DEFINE these
   *   vocabularies — they must exist as IRIs, or there is no scheme to check against. Flagging the
   *   definition of the rule as a violation of the rule is a special kind of wrong.
   *
   * The actual defect is a value promoted into the CONCEPT namespace, where domain knowledge lives.
   * rdf:type objects are excluded for the same reason: naming a class is not asserting a value.
   */
  const inbound = new Map<string, number>();
  for (const { q } of quads) {
    if (q.object.termType !== 'NamedNode') continue;
    if (q.predicate.value === RDF_TYPE) continue;
    inbound.set(q.object.value, (inbound.get(q.object.value) ?? 0) + 1);
  }
  const seen = new Set<string>();
  for (const { q, file } of quads) {
    if (q.predicate.value === RDF_TYPE) continue;
    for (const term of [q.subject, q.object]) {
      if (term.termType !== 'NamedNode' || !term.value.startsWith(KB)) continue;
      const local = term.value.slice(KB.length);
      if (!schemeNotations.has(local.toLowerCase())) continue;
      const key = `${file}::${term.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const degree = inbound.get(term.value) ?? 0;
      add('error', 'value-hub', file, term.value,
        `"${local}" is a value from a declared vocabulary and must not be a CONCEPT — ` +
        `it appears as kb:${local}${degree > 1 ? ` with ${degree} inbound edge(s)` : ''}. ` +
        `An attribute value promoted to a node takes the degree of every statement using it, so it ` +
        `reads as a key concept when it is a unit. Keep it a literal on each subject; if the ` +
        `grouping is wanted, model it as a skos:Collection, which declares what it is.`);
    }
  }
}

// ── conflicting-status: an entity in two lifecycle states at once is UNDEFINED.
//
// This check exists because the linter did not have it, and the gap shipped: an entity was
// left asserting has-status "scaffolded" AND has-status "functional" simultaneously, and
// graph-lint passed it without a word. Everything downstream reads the status — the landing
// page, the generated docs, the claim audit, the review router — and every one of them takes
// the FIRST value it finds. So the graph did not merely contradict itself, it quietly picked
// a winner, and which one depended on parse order.
//
// A feature is not two things. Say one.
//
// SCOPED PER FILE, and the first version of this check was not — which made it wrong, and it
// was wrong in the most instructive way. Merging every .ttl into one graph, it reported that
// kb:currents was both "functional" and "planned" and called it a violation. It is not:
// reckons-production.ttl describes what is DEPLOYED and reckons-roadmap.ttl describes what is
// INTENDED, and a feature is quite legitimately functional in production while still being
// in-progress on the roadmap. Those are two graphs answering two questions.
//
// Cross-file disagreement is DRIFT, not a lint error, and drift is kb_merge's job — it found
// exactly these three on its first run. A linter that cannot tell a contradiction from a
// difference of scope will cry wolf, and a gate that cries wolf gets switched off.
//
// Scoped to Features AND PHASES. `bad-status` above only looks at Features, and that gap is
// precisely how the duplicate which prompted this check went unseen: it was on a ktype:Phase.
// A phase asserting two lifecycle states is exactly as undefined as a feature doing it.
const PHASE = 'urn:kbase:type/Phase';
const phases = new Set(
  quads.filter(({ q }) => q.predicate.value === RDF_TYPE && q.object.value === PHASE).map(({ q }) => q.subject.value),
);
const lifecycled = new Set([...features, ...phases]);

const statusesOf = new Map<string, Set<string>>();
for (const { q, file } of quads) {
  if (q.predicate.value !== KPRED + 'has-status' || !lifecycled.has(q.subject.value)) continue;
  const key = JSON.stringify([file, q.subject.value]);
  const set = statusesOf.get(key) ?? new Set<string>();
  set.add(q.object.value);
  statusesOf.set(key, set);
}
for (const [key, values] of statusesOf) {
  if (values.size <= 1) continue;
  const [file, subject] = JSON.parse(key) as [string, string];
  add('error', 'conflicting-status', file, subject,
    `has-status is asserted ${values.size} times IN THE SAME FILE with different values: ${[...values].map((v) => `"${v}"`).join(' and ')}. ` +
    `An entity in two lifecycle states is undefined — and every consumer silently takes the FIRST one it parses.`);
}

// ── duplicate-id: two features claiming the same feature-id silently collide.
const byId = new Map<string, string[]>();
for (const { q } of quads) {
  if (q.predicate.value !== KPRED + 'feature-id') continue;
  byId.set(q.object.value, [...(byId.get(q.object.value) ?? []), q.subject.value]);
}
for (const [id, subjects] of byId) {
  const uniq = [...new Set(subjects)];
  if (uniq.length > 1) {
    add('error', 'duplicate-id', fileOf(uniq[0]), uniq[0],
      `feature-id "${id}" is claimed by ${uniq.length} entities: ${uniq.map(short).join(', ')} — renumber all but one.`);
  }
}

// ── dangling-ref: the graph pointing at an entity that was never defined.
for (const { q, file } of quads) {
  if (!REF_PREDS.includes(q.predicate.value)) continue;
  if (q.object.termType !== 'NamedNode' || !q.object.value.startsWith(KB)) continue;
  if (!typed.has(q.object.value)) {
    add('error', 'dangling-ref', file, q.subject.value,
      `${short(q.predicate.value)} → ${short(q.object.value)}, which has no rdf:type anywhere — define it or fix the reference.`);
  }
}

// ── prefix-drift: one namespace written under several prefixes.
//
// urn:kbase:predicate/ is declared as kpred:, pred: AND p: across this corpus — three names for
// one namespace. It parses fine, which is why it survived: RDF resolves prefixes and does not
// care. Everything ELSE cares. A grep for kpred:X silently misses two thirds of the vocabulary,
// which is exactly how a migration on 2026-09-23 left `pred:worksAt` behind after reporting
// success, and it is how any reader learns three words for one idea.
//
// Reported per namespace rather than per file, because the fix is to pick one and the finding is
// the disagreement, not any single declaration.
{
  const nsToPrefixes = new Map<string, Map<string, string>>(); // ns -> prefix -> first file seen
  // docs-all.ttl is a CONCATENATION built by setup-reckons-workspace.sh, so every prefix in it
  // belongs to some other file. Including it would name the wrong file in every finding — and it
  // carries no `# generated` header, so isGenerated does not catch it.
  for (const f of readdirSync('static').filter((n) => n.endsWith('.ttl') && n !== 'docs-all.ttl')) {
    let text: string;
    try { text = readFileSync(path.join('static', f), 'utf8'); } catch { continue; }
    if (isGenerated(text)) continue;
    for (const m of text.matchAll(/@prefix\s+([A-Za-z][\w-]*):\s*<([^>]+)>/g)) {
      const [, prefix, ns] = m;
      if (!nsToPrefixes.has(ns)) nsToPrefixes.set(ns, new Map());
      if (!nsToPrefixes.get(ns)!.has(prefix)) nsToPrefixes.get(ns)!.set(prefix, f);
    }
  }
  for (const [ns, prefixes] of nsToPrefixes) {
    if (prefixes.size < 2) continue;
    const listed = [...prefixes].map(([p, f]) => `${p}: (${f})`).join(', ');
    add('warn', 'prefix-drift', 'static/', ns,
      `<${ns}> is written under ${prefixes.size} different prefixes — ${listed}. It parses, ` +
      `because RDF resolves prefixes; every tool that does not parse gets it wrong. A grep for ` +
      `one prefix silently misses the rest, and a reader learns several words for one namespace.`);
  }
}

// ── SKOS INTEGRITY. skos:broader is used ~420 times and was validated by NOTHING until
// 2026-09-22 — which matters more than the count, because buildHierarchy (src/lib/rdf/hierarchy.ts)
// WALKS it to build the tree layout and the hierarchical navigation. An unchecked cycle there is
// not a tidiness problem; it is a traversal that does not terminate. These are also the rules a
// taxonomy needs before it can be authored, and the ones kb_subgraph leans on when an agent asks
// the graph about itself.
const SKOS_NS = 'http://www.w3.org/2004/02/skos/core#';
const BROADER = SKOS_NS + 'broader';
const NARROWER = SKOS_NS + 'narrower';

// broader-dangling: a parent that was never defined. REF_PREDS deliberately covers the kpred:
// relations and has never covered SKOS, so a broken hierarchy edge was invisible to the check
// that exists precisely to catch broken edges.
for (const { q, file } of quads) {
  if (q.predicate.value !== BROADER && q.predicate.value !== NARROWER) continue;
  if (q.object.termType !== 'NamedNode') continue;
  if (!typed.has(q.object.value)) {
    add('error', 'broader-dangling', file, q.subject.value,
      `skos:${q.predicate.value === BROADER ? 'broader' : 'narrower'} → ${short(q.object.value)}, ` +
      `which has no rdf:type anywhere. The hierarchy walks this edge, so the child becomes an ` +
      `orphan that no tree renders and no kb_subgraph returns.`);
  }
}

// broader-cycle: a concept that is its own ancestor. buildHierarchy would loop.
{
  const parents = new Map<string, string[]>();
  for (const { q } of quads) {
    if (q.predicate.value === BROADER && q.object.termType === 'NamedNode') {
      parents.set(q.subject.value, [...(parents.get(q.subject.value) ?? []), q.object.value]);
    }
    // narrower is the inverse, and a cycle can be spelled with either or both.
    if (q.predicate.value === NARROWER && q.object.termType === 'NamedNode') {
      parents.set(q.object.value, [...(parents.get(q.object.value) ?? []), q.subject.value]);
    }
  }
  const state = new Map<string, 'visiting' | 'done'>();
  const reported = new Set<string>();
  const walk = (node: string, path: string[]): void => {
    const seen = state.get(node);
    if (seen === 'done') return;
    if (seen === 'visiting') {
      const cycle = [...path.slice(path.indexOf(node)), node].map(short).join(' → ');
      const key = [...path].sort().join('|');
      if (!reported.has(key)) {
        reported.add(key);
        add('error', 'broader-cycle', fileOf(node), node,
          `skos:broader cycle — ${cycle}. buildHierarchy walks these edges to build the tree ` +
          `layout, so this does not terminate.`);
      }
      return;
    }
    state.set(node, 'visiting');
    for (const parent of parents.get(node) ?? []) walk(parent, [...path, node]);
    state.set(node, 'done');
  };
  for (const node of parents.keys()) walk(node, []);
}

// ── reinvented-term: a private word where a standard already has one.
//
// kb:minimal-ontology states the constraint — "BORROW VOCABULARY, DO NOT BUILD IT" — and records
// 355 predicates with 97 used once. The count is now 459 and 109, so roughly a hundred private
// words were minted while that sentence sat in the graph unenforced. A principle nobody can run
// is a preference; this is the smallest version that is a rule.
//
// DELIBERATELY A SHORT, EXACT TABLE. A fuzzy matcher guessing that some kpred: "resembles" a
// schema.org term would produce exactly the noisy queue AGENTS.md warns about, where triage costs
// more than the finding saves. Every entry below is a term whose standard equivalent means the
// SAME thing, not merely a similar thing — add one only when that is true.
const STANDARD_EQUIVALENTS: Record<string, string> = {
  [KPRED + 'part-of']: 'schema:isPartOf (or dcterms:isPartOf)',
  [KPRED + 'has-part']: 'schema:hasPart (or dcterms:hasPart)',
  [KPRED + 'description']: 'schema:description (or dcterms:description / skos:definition)',
  [KPRED + 'sender']: 'schema:sender',
  [KPRED + 'recipient']: 'schema:recipient',
  [KPRED + 'author']: 'schema:author (or dcterms:creator)',
  [KPRED + 'created']: 'dcterms:created (or schema:dateCreated)',
  [KPRED + 'modified']: 'dcterms:modified',
  [KPRED + 'format']: 'dcterms:format, with an IANA media type',
  [KPRED + 'license']: 'dcterms:license (or schema:license)',
  [KPRED + 'language']: 'dcterms:language',
  [KPRED + 'keywords']: 'schema:keywords',
  [KPRED + 'url']: 'schema:url',
  [KPRED + 'email']: 'schema:email (or foaf:mbox)',
  [KPRED + 'broader']: 'skos:broader',
  [KPRED + 'narrower']: 'skos:narrower',
  [KPRED + 'derived-from']: 'prov:wasDerivedFrom',
};
{
  const used = new Set(quads.map(({ q }) => q.predicate.value));
  for (const [ours, theirs] of Object.entries(STANDARD_EQUIVALENTS)) {
    if (!used.has(ours)) continue;
    add('warn', 'reinvented-term', fileOf(ours) === '?' ? 'static/' : fileOf(ours), ours,
      `${short(ours)} duplicates ${theirs}. kb:minimal-ontology: "BORROW VOCABULARY, DO NOT ` +
      `BUILD IT" — a borrowed term makes this graph comparable to somebody else's without a ` +
      `mapping exercise, and an agent reading it over MCP already knows what it means.`);
  }
}

// ── egress-gate: DISTRIBUTION needs a gate; EXPORT must NOT have one (kb:data-egress-model).
// Two invariants, both enforceable:
//   1. mediated-distribution / third-party-service => kpred:gated-by required, and the
//      gate must be at least as mature as the feature it gates. This is what caught
//      publishing (functional) racing ahead of F66 publish-safety-gate (planned).
//   2. user-export => NO blocking gate. Export is a right; a gate here is a BUG, and a
//      lint that only checked direction (1) would happily let someone add one.
const GATED_EGRESS = new Set(['mediated-distribution', 'third-party-service']);
const EGRESS_VALUES = new Set(['none', 'user-export', ...GATED_EGRESS]);
const statusOf = (s: string) => objects(s, KPRED + 'has-status')[0];

for (const { q, file } of quads) {
  if (q.predicate.value !== KPRED + 'data-egress') continue;
  const subject = q.subject.value;
  const egress = q.object.value;
  const gates = objects(subject, KPRED + 'gated-by');

  if (!EGRESS_VALUES.has(egress)) {
    add('error', 'egress-gate', file, subject,
      `data-egress "${egress}" is not a known value (${[...EGRESS_VALUES].join(', ')}).`);
    continue;
  }

  if (egress === 'user-export' && gates.length > 0) {
    add('error', 'egress-gate', file, subject,
      `is user-export but declares kpred:gated-by ${gates.map(short).join(', ')} — EXPORT IS A RIGHT. Plain-text export of the user's own graph must never be blocked (advisory only).`);
    continue;
  }

  if (!GATED_EGRESS.has(egress)) continue;

  if (gates.length === 0) {
    add('error', 'egress-gate', file, subject,
      `data-egress "${egress}" but no kpred:gated-by — when Reckons.AI is the intermediary delivering content, it gates.`);
    continue;
  }
  const mine = RANK[statusOf(subject) ?? ''] ?? 0;
  for (const g of gates) {
    const gateRank = RANK[statusOf(g) ?? ''] ?? 0;
    if (mine > gateRank) {
      add('error', 'egress-gate', file, subject,
        `is "${statusOf(subject)}" with ${egress} egress, but its gate ${short(g)} is only "${statusOf(g) ?? 'undefined'}" — shipping ahead of its own safety gate.`);
    }
  }
}

// ── predicate-economy: the edge TYPE is the signal (kb:predicate-economy).
//
// Two failure modes, pulling opposite ways:
//
//   MUSH   — "is related to" is a non-link wearing the costume of a link. It adds an edge
//            and no knowledge, and makes the graph LOOK connected while saying nothing
//            about HOW. Prefer no edge to a generic one.
//   SPRAWL — a predicate used exactly once is a private word: unqueryable, ungeneralizable.
//            A graph's power comes from REUSING a small vocabulary, so every new predicate
//            type must earn its place.
//
// This warns rather than errors: the right fix is usually "name the real relation", which
// is a human judgement, not a mechanical one. But it must be VISIBLE, or it compounds.
const LOW_INFORMATION = /^(relates?-to|related|is-related-to|associated-with|see-also|link|connected-to)$/i;
const localName = (iri: string) => iri.split(/[/#]/).pop() ?? iri;

const predCounts = new Map<string, number>();
for (const { q } of quads) predCounts.set(q.predicate.value, (predCounts.get(q.predicate.value) ?? 0) + 1);

const totalEdges = quads.length;
for (const [pred, n] of predCounts) {
  if (!LOW_INFORMATION.test(localName(pred))) continue;
  const pct = ((100 * n) / totalEdges).toFixed(1);
  add('warn', 'predicate-economy', fileOf(pred) === '?' ? 'static/' : fileOf(pred), pred,
    `${n} edges (${pct}% of the graph) use "${localName(pred)}" — a generic relation that adds an edge and no knowledge. ` +
    `Name the real relation, or drop the edge: a forced link is worse than an orphan.`);
}

const singleUse = [...predCounts].filter(([, n]) => n === 1);
if (singleUse.length > 0 && predCounts.size > 0) {
  const pct = Math.round((100 * singleUse.length) / predCounts.size);
  if (pct >= 15) {
    add('warn', 'predicate-economy', 'static/', 'urn:kbase:predicate/',
      `${singleUse.length} of ${predCounts.size} predicate types (${pct}%) are used exactly ONCE — private words that generalize nothing. ` +
      `Graph value leans on the number of connection TYPES more than the number of connections; prefer an existing predicate before minting a new one.`);
  }
}

// ── incomplete: a feature nobody can act on.
//
// A description may be stated as kpred:description OR skos:definition — the docs KBs
// use skos:definition, which is the STANDARD vocabulary and better practice than our
// custom predicate. Demanding kpred:description specifically produced three phantom
// findings, and the local describe-entities agent dutifully drafted descriptions for
// entities that already had perfectly good ones. A lint that invents work is worse
// than no lint: it spends the agent tier, and then it spends the reviewer.
const SKOS_DEFINITION = 'http://www.w3.org/2004/02/skos/core#definition';
const describes = (s: string) => has(s, KPRED + 'description') || has(s, SKOS_DEFINITION);

for (const subject of features) {
  const missing = [
    !has(subject, RDFS_LABEL) && 'rdfs:label',
    !describes(subject) && 'a description (kpred:description or skos:definition)',
    !has(subject, KPRED + 'has-status') && 'kpred:has-status',
  ].filter(Boolean);
  if (missing.length) {
    add('warn', 'incomplete', fileOf(subject), subject, `Feature is missing ${missing.join(', ')}.`);
  }
}

// ── mcp-invisible: a graph in static/ that the MCP server cannot see.
// kb:search-consistency (F104) names the dangerous failure: a silent empty result looks
// identical whether a fact is ABSENT or merely UNINDEXED, so an agent reads "not found"
// as "does not exist" and rebuilds what already exists. That is the exact duplication the
// graph is supposed to prevent, which makes a coverage gap a hole in the product's core
// claim rather than a search bug. F104's decision (1) is to fix coverage FIRST and guard
// it; this is that guard. Deliberately a WARNING: a graph can be intentionally unlinked
// (a fixture asserting a lifecycle conflict must not be shipped where lint scans it).
{
  const linked = new Set<string>();
  for (const root of ['mcp-workspace/kbs', 'reckons-workspace/kbs']) {
    if (!existsSync(root)) continue;
    for (const kbDir of readdirSync(root)) {
      const d = path.join(root, kbDir);
      let entries: string[];
      try { entries = readdirSync(d); } catch { continue; }
      for (const f of entries) {
        if (!f.endsWith('.ttl')) continue;
        try { linked.add(realpathSync(path.join(d, f))); } catch { /* dangling link */ }
      }
    }
  }
  /*
   * NO WORKSPACE AT ALL is not 30 invisible graphs — it is a workspace nobody has built yet.
   * On a fresh clone (CI included) the symlinks do not exist until setup-reckons-workspace.sh
   * runs, and reporting every graph as invisible there is precisely the gate crying wolf that
   * this file warns about elsewhere. The check is about a graph MISSING from a workspace that
   * exists, so it stays silent when there is nothing to be missing from.
   */
  for (const f of linked.size === 0 ? [] : readdirSync('static').filter((x) => x.endsWith('.ttl'))) {
    const abs = path.resolve('static', f);
    if (linked.has(abs)) continue;
    add('warn', 'mcp-invisible', `static/${f}`, `static/${f}`,
      `not linked into any MCP workspace, so kb_search and kb_compress cannot see it. ` +
      `An agent searching for what is in here gets silence, not an answer — and silence reads ` +
      `as "does not exist". Link it via scripts/setup-reckons-workspace.sh, or if it is ` +
      `deliberately excluded, say so where the exclusion is decided.`);
  }
}

// ── Report.
const errors = findings.filter((f) => f.level === 'error');
const warns = findings.filter((f) => f.level === 'warn');

if (JSON_OUT) {
  console.log(JSON.stringify({ files: files.length, quads: quads.length, errors, warns }, null, 2));
} else {
  const B = '\x1b[1m', D = '\x1b[2m', R = '\x1b[31m', Y = '\x1b[33m', G = '\x1b[32m', X = '\x1b[0m';
  console.log(`${B}Graph lint${X} — ${quads.length} quads across ${files.length} graph(s)\n`);

  // The report used to iterate a HARDCODED list of check names. Any check not on that list was
  // counted in the totals and then never printed — so the linter would say "3 error(s)" and
  // show you nothing, which is worse than not checking at all: it tells you something is
  // wrong and refuses to say what. Exactly what happened when conflicting-status was added.
  //
  // The display is now DERIVED from the findings. A new check cannot be invisible, because
  // nothing has to remember to list it. Errors first — a warning must never push an error off
  // the top of the report.
  const groups = [
    ...new Set(findings.filter((f) => f.level === 'error').map((f) => f.check)),
    ...new Set(findings.filter((f) => f.level !== 'error').map((f) => f.check)),
  ];
  for (const group of groups) {
    const hits = findings.filter((f) => f.check === group);
    if (!hits.length) continue;
    const c = hits[0].level === 'error' ? R : Y;
    console.log(`${c}${B}${group}${X} (${hits.length})`);
    for (const f of hits) console.log(`  ${short(f.subject)} ${D}${f.file}${X}\n    ${f.msg}`);
    console.log('');
  }
  if (!findings.length) console.log(`${G}✓ clean — no invariant violations.${X}`);
  else console.log(`${errors.length ? R : G}${errors.length} error(s)${X}, ${warns.length} warning(s).`);
}

// ── Optionally queue for human review in the app (same shape as the other offline jobs).
if (PENDING_OUT && findings.length) {
  const now = new Date().toISOString();
  const existing = readTextOr(PENDING, '');
  /*
   * UNSCOPED FINDINGS ARE PRINTED, NEVER QUEUED.
   *
   * A finding about a file no workspace space links to has no `kb` to carry, and since the row
   * contract landed (2026-11-10, 57f75023) a row without `kb` is refused outright — stampRow
   * throws, and that throw used to kill graph-lint mid-run, after the report but before the exit
   * code. The contract is right and stays right: a row must name the space it is for; it is never
   * guessed. So this keeps the old "retained rather than imported" outcome honestly, at the
   * source: an unscoped finding is counted and printed (check, subject, file) on stdout, and
   * never appended. Scoped findings queue exactly as before.
   */
  const spaceOf = spaceForFileMap();
  let queued = 0;
  const unscoped: Finding[] = [];
  for (const f of findings) {
    if (!spaceOf.has(f.file)) { unscoped.push(f); continue; }
    const question = `[graph-lint/${f.check}] ${short(f.subject)} — ${f.msg}`;
    if (existing.includes(JSON.stringify(question).slice(1, -1))) continue; // idempotent re-runs
    appendQueueText(PENDING, JSON.stringify({
      subject: f.subject,
      predicate: `urn:sweep:pred/graph-lint`,
      question,
      type: f.level === 'error' ? 'drift-warning' : 'question',
      kb: spaceOf.get(f.file),
      agent: 'offline:graph-lint',
      priority: f.level === 'error' ? 'high' : 'medium',
      addedAt: now,
      addedByMcp: true,
    }) + '\n');
    queued++;
  }
  console.log(`\n${queued} finding(s) queued → ${PENDING} (review in Reckons.AI).`);
  if (unscoped.length) {
    console.log(`${unscoped.length} finding(s) name a file no workspace space links to — not queued (the row contract refuses a row with no kb):`);
    for (const f of unscoped) console.log(`  ${f.check} — ${short(f.subject)} — ${f.file}`);
  }
}

process.exit(errors.length ? 1 : 0);

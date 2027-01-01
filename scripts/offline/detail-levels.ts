#!/usr/bin/env npx tsx
/**
 * DETAIL LEVELS (F139.2, kb:entity-detail-levels) — the agent-tier refinement job.
 *
 * Matt, 2026-11-24 (roadmap kpred:decided): evidence is too generic a concept to pull every
 * entity together; if a statement is a reviewed fact that supports a claim, then it is evidence.
 * Parts 1–6 (the code) are merged. What remains is THIS job: for each example or private
 * workspace, propose a kpred:detail-level for the entities whose DERIVED level looks wrong, as
 * pending entries a person reviews. Private workspaces get their proposals in the private
 * workspace, never in this repository.
 *
 * TIER: agent (classification-judgment), the ground → prompt → validate → emit-proposal ladder
 * (F74.3). Everything here that can be a rule is a rule: reading the file with the app's own
 * importer (read-graph.ts), computing the derived level with the app's own
 * entityDetailLevels(), selecting the candidates, validating the panel's verdicts. The local
 * panel (scripts/agent/local-panel.ts) is the one judgment call — which rung an entity truly
 * belongs on — and its output is a PROPOSAL a human gates, never a write to a TTL file.
 *
 * CANDIDATES — the two classes where a derived level is suspect:
 *   A. The derived level is exactly `judgment` and every fact that puts it there carries an
 *      UNCLASSIFIED predicate. Judgment is then not a table verdict, it is the fail-upward
 *      DEFAULT for a predicate nobody has placed — the class a rule cannot settle, and the only
 *      one a panel may.
 *   B. The entity is the subject of a reviewed supports link. These are the claim-supporters
 *      Matt's decision names as evidence, and a panel that reads them against their claims can
 *      see whether the derived rung fits.
 * An entity that already carries a kpred:detail-level literal is skipped: a person's call is
 * not re-judged by a panel (the app honours the literal over the derived level, and so must we).
 *
 * THE STARTER STATUS RULE, STATED. A clean (non-annotated) file imports with every statement
 * `pending`, and pending is not reviewed — so evidence derivation would never fire on the
 * shipped examples. The app does not work that way for its examples: example-space.ts re-stamps
 * every source-less statement `confirmed` when it imports an example. This job emulates the app
 * for clean files by default (--assume-reviewed, on), and leaves annotated files' real
 * per-statement statuses alone (flip with --as-is).
 *
 * HUB MODE (--hub=<iri>): the kb:evidence hub's children are re-parented by the claims they
 * support, BY PROPOSAL. A child supporting exactly ONE reviewed claim gets a broader-link
 * proposal to that claim, with a note to remove its old link to the hub on acceptance. A child
 * with NO reviewed supports link, or with TWO OR MORE, is a judgment call the panel is not
 * asked to make — it becomes a question line instead. A queue row can only ADD a fact; the
 * removal of the old link is therefore instruction in the note, not a row.
 *
 * Usage:
 *   npx tsx scripts/offline/detail-levels.ts --file=<ttl> --kb=<workspace-name>
 *     [--queue=<path>] [--limit=30] [--accept=unanimous|majority]
 *     [--models=qwen3.8-160k:latest] [--votes=3] [--dry-run] [--as-is] [--no-emit]
 *   npx tsx scripts/offline/detail-levels.ts --file=<ttl> --kb=<workspace-name> --hub=<hub-iri>
 *     [--queue=<path>] [--dry-run]
 *
 * Output goes to the APP'S live workspace queue (~/.local/share/reckons/private-workspace/knowledge.pending.jsonl
 * by default), where a person reviews it; never into this repository. `--dry-run` prints the
 * candidates or the hub plan and writes nothing.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  DETAIL_LEVEL_PREDICATE,
  altitudeOf,
  effectiveAfterEvidence,
  entityDetailLevels,
  isAltitude,
  isClassified,
  isReviewed,
  type Altitude,
} from '../../src/lib/rdf/fact-altitude.js';
import type { Statement } from '../../src/lib/rdf/types.js';
import { readGraph } from './read-graph.js';
import {
  DEFAULT_PANEL,
  runPanel,
  type Accept,
  type PanelTask,
  type Verdict,
} from '../agent/local-panel.js';
import { queueFindings, type Finding } from './pending-queue.js';

const KPRED = 'urn:kbase:predicate/';
const SUPPORTS = `${KPRED}supports`;
const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
const LEVELS: Altitude[] = ['decision', 'judgment', 'evidence', 'record', 'log'];
const DEFAULT_QUEUE = join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'reckons/private-workspace/knowledge.pending.jsonl');
const MAX_FACTS_IN_CONTEXT = 14;
const MAX_LITERAL_LEN = 110;

/** Facts touching an entity — as subject or as object, the same reach entityDetailLevels uses. */
export function touching(statements: Statement[], iri: string): Statement[] {
  return statements.filter((st) => st.s.value === iri || st.o.kind === 'iri' && st.o.value === iri);
}

/** The person's own kpred:detail-level literal on the entity, when it is one the app would honour. */
export function explicitLevel(statements: Statement[], iri: string): Altitude | undefined {
  for (const st of statements) {
    if (st.p.value === DETAIL_LEVEL_PREDICATE && st.s.value === iri && st.o.kind === 'literal') {
      const v = String(st.o.value).trim().toLowerCase();
      if (isAltitude(v)) return v;
    }
  }
  return undefined;
}

const labelOf = (statements: Statement[], iri: string): string => {
  const st = statements.find(
    (s) =>
      s.s.value === iri &&
      (s.p.value === 'http://www.w3.org/2000/01/rdf-schema#label' || s.p.value === 'http://www.w3.org/2004/02/skos/core#prefLabel') &&
      s.o.kind === 'literal',
  );
  return st ? String(st.o.value) : '(no label)';
};

const typeOfEntity = (statements: Statement[], iri: string): string => {
  const st = statements.find(
    (s) => s.s.value === iri && s.p.value === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
  );
  return st ? String(st.o.value) : '(none)';
};

/** Short form of a predicate IRI for the panel context: the local name, and the table verdict. */
const predShort = (iri: string): string => iri.split(/[#/]/).pop() ?? iri;

/** One fact, rendered for the panel. The panel sees ALTITUDES, not raw tables — it judges content. */
const factLine = (st: Statement, derived: Altitude): string => {
  const own = altitudeOf(st);
  const bits = [
    `  - ${predShort(st.p.value)} (table: ${own}${isClassified(st) ? '' : ' — UNCLASSIFIED, judgment by default'}${derived !== own ? `, derived: ${derived}` : ''})`,
  ];
  if (st.o.kind === 'literal') {
    const text = String(st.o.value).replace(/\s+/g, ' ').trim();
    bits.push(`    ${text.length > MAX_LITERAL_LEN ? `${text.slice(0, MAX_LITERAL_LEN)}…` : text}`);
  } else {
    bits.push(`    → ${st.o.value}`);
  }
  if (isReviewed(st)) bits.push('    (reviewed)');
  return bits.join('\n');
};

export interface Candidate {
  iri: string;
  label: string;
  type: string;
  /** What the app derives today, from the app's own function. */
  derived: Altitude;
  /** A = judgment purely by unclassified default; B = subject of a reviewed supports link. */
  classes: Array<'A' | 'B'>;
  /** The claims this entity supports, when it is class B. */
  supportsTargets: string[];
  context: string;
}

/**
 * THE TWO CANDIDATE CLASSES (see header). Deterministic; the panel only ranks what lands here.
 * Ordering is stable so a re-run proposes the same list: class B first (Matt's own decision names
 * that class), then class A, each by fact count then IRI.
 */
export function selectCandidates(
  statements: Statement[],
  levels: Map<string, Altitude> = entityDetailLevels(statements),
  limit = 30,
): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (iri: string, classes: Array<'A' | 'B'>) => {
    if (seen.has(iri)) return;
    seen.add(iri);
    out.push(makeCandidate(statements, iri, classes, levels.get(iri) ?? 'judgment'));
  };

  // Class B: subjects of reviewed supports links. A decision has no rung above it to be
  // proposed to (Matt's rule: a decision is never lowered), so it is not a candidate at all.
  const supportsSubjects = new Map<string, string[]>();
  for (const st of statements) {
    if (st.p.value === SUPPORTS && isReviewed(st) && st.s.kind === 'iri' && st.o.kind === 'iri') {
      const targets = supportsSubjects.get(st.s.value) ?? [];
      targets.push(st.o.value);
      supportsSubjects.set(st.s.value, targets);
    }
  }
  for (const iri of [...supportsSubjects.keys()].sort()) {
    if (levels.get(iri) === 'decision') continue;
    push(iri, ['B']);
  }

  // Class A: judgment, and every fact at that rung is an unclassified default.
  const iriSet = new Set<string>();
  for (const st of statements) {
    if (st.s.kind === 'iri') iriSet.add(st.s.value);
    if (st.o.kind === 'iri') iriSet.add(st.o.value);
  }
  for (const iri of [...iriSet].sort()) {
    if (seen.has(iri)) continue;
    const derived = levels.get(iri);
    if (derived !== 'judgment') continue;
    if (explicitLevel(statements, iri)) continue; // a person has already called this entity
    const facts = touching(statements, iri);
    if (facts.length === 0) continue;
    const allAtRung = facts.filter((st) => altitudeOf(st) === 'judgment');
    if (allAtRung.length === 0) continue; // the judgment came from a table — it is not a default
    if (!allAtRung.every((st) => !isClassified(st))) continue; // a table puts it there — not suspect
    push(iri, ['A']);
  }

  const rank = (c: Candidate): number => (c.classes.includes('B') ? 0 : 1);
  return out
    .sort((a, b) => rank(a) - rank(b) || touching(statements, b.iri).length - touching(statements, a.iri).length || a.iri.localeCompare(b.iri))
    .slice(0, limit);
}

function makeCandidate(statements: Statement[], iri: string, classes: Array<'A' | 'B'>, derived: Altitude): Candidate {
  const facts = touching(statements, iri).slice(0, MAX_FACTS_IN_CONTEXT);
  const derivedOf = effectiveAfterEvidence(statements);
  const targets = classes.includes('B')
    ? [...new Set(statements.filter((st) => st.p.value === SUPPORTS && st.s.value === iri && st.o.kind === 'iri').map((st) => st.o.value))].sort()
    : [];
  const why: string[] = [];
  if (derived === 'judgment' && classes.includes('A')) why.push('its judgment rung comes only from unclassified predicates (the fail-upward default)');
  if (classes.includes('B')) why.push(`it supports a claim: ${targets.join(', ')}`);
  const context = [
    `Entity: ${iri}`,
    `Label: ${labelOf(statements, iri)}`,
    `Type: ${typeOfEntity(statements, iri)}`,
    `Derived detail level (what the app shows today): ${derived}`,
    why.length ? `Why it is a candidate: ${why.join('; ')}` : 'Why it is a candidate: see its facts',
    '',
    `Facts touching it (${facts.length} shown):`,
    ...facts.map((st) => factLine(st, derivedOf(st))),
    '',
    'The five rungs, high to low:',
    '  decision — it forecloses options (a choice that closes alternatives)',
    '  judgment — a verdict no check can settle (an opinion about whether something is any good)',
    '  evidence — a measurement under a judgment; a reviewed fact that supports a claim',
    '  record — mechanical bookkeeping (a link, a label, a status a script settles)',
    '  log — it asserts only that something happened (a date, a capture, a done-marker)',
    '',
    'Answer with the rung this entity TRULY belongs on, weighing its facts, not their labels. Use "unsure" if the facts do not settle it.',
  ].join('\n');
  return { iri, label: labelOf(statements, iri), type: typeOfEntity(statements, iri), derived, classes, supportsTargets: targets, context };
}

export function buildPanelTask(candidates: Candidate[], workspace: string): PanelTask {
  return {
    id: `detail-levels-${workspace.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    instruction:
      `One entity from the "${workspace}" workspace. What detail level should it carry? ` +
      'The level is the highest rung among the facts touching it — but if the facts show it is a ' +
      'person\'s own call, a measurement, or mere bookkeeping, name THAT rung. Judge the content of the ' +
      'facts, not the table label printed beside them.',
    answer: {
      type: 'object',
      properties: {
        level: { type: 'string', enum: [...LEVELS, 'unsure'] },
        reason: { type: 'string', maxLength: 220 },
      },
      required: ['level', 'reason'],
    },
    agreeOn: 'level',
    items: candidates.map((c) => ({ id: c.iri, context: c.context })),
  };
}

/**
 * VALIDATE a verdict before it becomes a proposal. A panel can be wrong in both directions; the
 * guards that are rules live here:
 *   - only the accepted consensus counts (unanimous, or majority with --accept=majority);
 *   - "unsure" is a refusal, never a proposal;
 *   - a level equal to the derived one is not a proposal, it is a no-op;
 *   - Matt's rule: a decision is never lowered into evidence. If the derived level is decision,
 *     only decision may stand — the panel cannot talk the entity down.
 */
export function verdictToProposal(
  v: Verdict,
  c: Candidate,
  accept: Accept,
): { level: Altitude; reason: string; agreement: number } | null {
  const okStatus = v.status === 'unanimous' || (accept === 'majority' && v.status === 'majority');
  if (!okStatus || !v.value) return null;
  const level = v.value;
  if (!LEVELS.includes(level as Altitude)) return null; // "unsure" or a value the schema should have refused
  if (level === c.derived) return null;
  if (c.derived === 'decision' && level !== 'decision') return null;
  const vote = v.votes.find((x) => x.answer && x.answer['level'] === v.value);
  const reason = (vote?.answer?.reason as string | undefined) ?? 'no reason recorded';
  return { level: level as Altitude, reason: reason.slice(0, 220), agreement: v.agreement };
}

export function proposalFinding(c: Candidate, verdict: { level: Altitude; reason: string; agreement: number }, workspace: string, model: string): Finding {
  return {
    subject: c.iri,
    predicate: DETAIL_LEVEL_PREDICATE,
    object: verdict.level,
    note: `Detail-level proposal for ${c.label} (${c.iri}). Derived today: ${c.derived} (${c.classes.includes('B') ? 'supports a claim' : 'judgment by unclassified-default'}). Panel ${model} ${Math.round(verdict.agreement * 100)}%: ${verdict.reason}. Accepting this writes ${DETAIL_LEVEL_PREDICATE} "${verdict.level}" on the entity; it overrides the derived level in the app.`,
    kb: workspace,
    type: 'suggestion',
    priority: 'low',
  };
}

// ─────────────────────────────── HUB MODE ───────────────────────────────

export interface HubChild {
  iri: string;
  label: string;
  /** Reviewed claims this child supports, deduplicated and sorted. */
  claims: string[];
}

/** The children of a broader-hub, with the reviewed claims each one supports. */
export function hubChildren(statements: Statement[], hubIri: string): HubChild[] {
  const childIris = new Set<string>();
  for (const st of statements) {
    if (st.p.value === SKOS_BROADER && st.s.kind === 'iri' && st.o.kind === 'iri' && st.o.value === hubIri) {
      childIris.add(st.s.value);
    }
  }
  return [...childIris].sort().map((iri) => ({
    iri,
    label: labelOf(statements, iri),
    claims: [
      ...new Set(
        statements
          .filter((st) => st.p.value === SUPPORTS && st.s.value === iri && st.o.kind === 'iri' && isReviewed(st))
          .map((st) => st.o.value),
      ),
    ].sort(),
  }));
}

/**
 * HUB REPLACEMENT AS PROPOSALS (see header). A child with exactly ONE reviewed claim gets a
 * broader-link proposal to it; zero or two-plus is a judgment call, and it is queued as a
 * QUESTION instead of a guess. The note on an add says what a person must also remove — a queue
 * row can only add a fact, so the removal of the child's old link to the hub is an instruction.
 */
export function hubFindings(children: HubChild[], hubIri: string, workspace: string): Finding[] {
  const out: Finding[] = [];
  for (const child of children) {
    if (child.claims.length === 1) {
      out.push({
        subject: child.iri,
        predicate: SKOS_BROADER,
        object: child.claims[0],
        note: `Re-parent ${child.label} (${child.iri}) out of the ${hubIri} hub: it supports exactly one reviewed claim, ${child.claims[0]}. Accepting this adds the link to that claim; ALSO REMOVE its ${SKOS_BROADER} ${hubIri} link, which is what the hub it is leaving is made of.`,
        kb: workspace,
        type: 'suggestion',
        priority: 'low',
      });
    } else {
      const shown = child.claims.length ? child.claims.join(', ') : 'none';
      out.push({
        subject: child.iri,
        predicate: SKOS_BROADER,
        question: `Where should ${child.label} (${child.iri}) be parented? It currently links to the ${hubIri} hub. Its reviewed supports links point at: ${shown}. ${child.claims.length >= 2 ? 'It supports more than one claim — choosing one (or keeping all of them) is a call the panel is not asked to make.' : 'It supports no reviewed claim at all, so the claims it supports is not derivable from this workspace.'}`,
        kb: workspace,
        type: 'question',
        priority: 'low',
      });
    }
  }
  return out;
}

// ────────────────────────────────── MAIN ─────────────────────────────────
// Guarded so the pure functions above can be imported from tests without the CLI body running.

async function main() {
const argv = process.argv.slice(2);
const arg = (name: string): string | undefined => argv.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
const has = (name: string): boolean => argv.includes(name);

const file = arg('--file');
const workspace = arg('--kb');
const hubIri = arg('--hub');
const queuePath = arg('--queue') ?? DEFAULT_QUEUE;
const limit = Number(arg('--limit') ?? 30);
const accept: Accept = arg('--accept') === 'majority' ? 'majority' : 'unanimous';
const models = (arg('--models') ?? DEFAULT_PANEL.join(',')).split(',').map((m) => m.trim()).filter(Boolean);
const votes = Number(arg('--votes') ?? 3);
const dryRun = has('--dry-run');
const noEmit = has('--no-emit');
// Off by default: the app re-stamps example imports `confirmed` (example-space.ts), and a job
// that reads clean files as all-pending would propose on a derived level no user ever sees.
const assumeReviewed = !has('--as-is');

if (!file || !workspace) {
  console.error('Usage: detail-levels.ts --file=<ttl> --kb=<workspace> [--hub=<iri>] [--queue=…] [--limit=30] [--accept=unanimous|majority] [--models=…] [--votes=3] [--dry-run] [--as-is]');
  process.exit(2);
}

const read = await readGraph(file);
let statements = read.statements;
if (assumeReviewed && read.syntheticSource) {
  statements = statements.map((st) => (st.status === 'pending' ? { ...st, status: 'confirmed' as const } : st));
}

if (hubIri) {
  const children = hubChildren(statements, hubIri);
  const findings = hubFindings(children, hubIri, workspace);
  console.log(`hub ${hubIri}: ${children.length} children — ${findings.filter((f) => f.type === 'suggestion').length} re-parent proposals, ${findings.filter((f) => f.type === 'question').length} questions`);
  for (const f of findings) console.log(`  ${f.type === 'suggestion' ? '→' : '?'} ${f.subject} ${f.object ? '→ ' + f.object : ''}`);
  if (dryRun || noEmit || findings.length === 0) {
    console.log(dryRun || noEmit ? 'dry-run: nothing written' : 'nothing to queue');
    process.exit(0);
  }
  const result = queueFindings(findings, { agent: 'offline:detail-levels', path: queuePath, kb: workspace });
  console.log(`queued ${result.queued}, skipped ${result.skipped}, superseded ${result.superseded} → ${queuePath}`);
  process.exit(0);
}

if (!Number.isFinite(limit) || limit < 1) {
  console.error('invalid --limit');
  process.exit(2);
}

const levels = entityDetailLevels(statements);
const candidates = selectCandidates(statements, levels, limit);
const census: Record<string, number> = { decision: 0, judgment: 0, evidence: 0, record: 0, log: 0 };
for (const a of levels.values()) census[a]++;
console.log(`${file} — ${statements.length} facts, ${levels.size} entities`);
console.log(`derived levels: ${LEVELS.map((l) => `${l}=${census[l]}`).join('  ')}`);
console.log(`candidates (${candidates.length} of ${levels.size} entities): class B=${candidates.filter((c) => c.classes.includes('B')).length}, class A=${candidates.filter((c) => c.classes.includes('A')).length}`);
for (const c of candidates) console.log(`  [${c.classes.join('')}] ${c.iri}  derived=${c.derived}  ${c.label}`);

if (dryRun) {
  console.log('dry-run: no panel, nothing written');
  process.exit(0);
}

if (candidates.length === 0) {
  console.log('no candidates — nothing to propose');
  process.exit(0);
}

const task = buildPanelTask(candidates, workspace);
console.log(`panel: ${models.join(', ')} × ${votes} votes over ${task.items.length} items (accept=${accept})`);
let result;
try {
  result = await runPanel(task, { models, votes, onProgress: (m) => console.log(m) });
} catch (e) {
  console.error(`panel failed (nothing queued): ${(e as Error).message}`);
  process.exit(1);
}
console.log(`verdicts: ${Object.entries(result.counts).map(([k, v]) => `${k}=${v}`).join('  ')}`);

const byIri = new Map(candidates.map((c) => [c.iri, c]));
const proposals: Finding[] = [];
const declined: string[] = [];
for (const v of result.verdicts) {
  const c = byIri.get(v.item);
  if (!c) continue;
  const verdict = verdictToProposal(v, c, accept);
  if (verdict) {
    proposals.push(proposalFinding(c, verdict, workspace, models[0]));
  } else {
    declined.push(`${c.iri} (${v.status}${v.value ? `:${v.value}` : ''})`);
  }
}
console.log(`proposals: ${proposals.length} (accepted ${accept}-or-better, level ≠ derived, decision never lowered into evidence)`);
for (const p of proposals) console.log(`  → ${p.subject} ${p.predicate.split('/').pop()}="${p.object}"`);
if (declined.length) console.log(`declined: ${declined.join('; ')}`);

if (dryRun || noEmit || proposals.length === 0) {
  console.log(dryRun || noEmit ? 'dry-run: nothing written' : 'nothing to queue');
  process.exit(0);
}
const result2 = queueFindings(proposals, { agent: 'offline:detail-levels', path: queuePath, kb: workspace });
console.log(`queued ${result2.queued}, skipped ${result2.skipped}, superseded ${result2.superseded} → ${queuePath}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();

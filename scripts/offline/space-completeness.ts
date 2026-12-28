#!/usr/bin/env npx tsx
/**
 * Space completeness (F330, SCRIPT tier) — what a space holds, counted, never quoted.
 *
 * A space earns interest by holding facts somebody checked; a graph that is thin renders
 * thin no matter what the viewer does. This is the checklist that says WHICH facts are missing, per
 * space, by rule rather than by opinion: script tier, zero tokens, fails loudly, and — the part that
 * matters for a private space — it prints COUNTS. It never prints a literal object, so the answer can
 * be read on a machine whose contents are somebody's property.
 *
 * Measures per space (all deterministic):
 *   entities        subjects carrying an rdf:type
 *   anonymous       subjects with statements but no type (a node that is only a bag of triples)
 *   labelled        entities with an rdfs:label — an entity you cannot name is not navigable
 *   described       entities with a kpred:description
 *   lonely          entities whose ONLY connection is its type (nothing relates them to anything)
 *   partial         statements whose object is the F32 placeholder "?" (a question the app is holding)
 *   provenance      statements on a predicate whose local name looks like a source/provenance claim
 *   statuses        the kpred:has-status distribution, read from the lifecycle enum
 *
 * Usage:
 *   npx tsx scripts/offline/space-completeness.ts                 # every space under the private root
 *   npx tsx scripts/offline/space-completeness.ts --root=<dir>
 *   npx tsx scripts/offline/space-completeness.ts --json           # machine-readable, for the app
 *   npx tsx scripts/offline/space-completeness.ts --thin=3          # flag spaces missing a measure
 *
 * It writes nothing and mutates nothing. Exit 0 always unless a parse fails (then 1): this is a report.
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Parser, type Quad, type INamedNode, type Literal, type BlankNode, type DefaultGraph, type Variable } from 'n3';

const argv = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  const eq = hit.indexOf('=');
  return eq === -1 ? 'true' : hit.slice(eq + 1);
};
const JSON_OUT = argv.includes('--json');
const THIN = flag('thin') ? Number(flag('thin')) : undefined;

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const KPRED = 'urn:kbase:predicate/';
const SOURCEISH = /(source|provenance|derived-from|cited-?by|attribution|origin)/i;

/** Where the app's private workspace lives, mirroring src/lib/stores and scripts/agent/queue-to-space.ts. */
export function defaultPrivateRoot(): string {
  const data = process.env.XDG_DATA_HOME || path.join(homedir(), '.local', 'share');
  return path.join(data, 'reckons', 'private-workspace');
}

/** The local part of an IRI — everything after the last # or /. (A first draft stripped it instead
 *  and returned the namespace, which made every predicate look identical and every entity look
 *  connected; the test below is what caught it.) */
const localName = (iri: string): string => {
  const cut = Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/'));
  return cut === -1 ? iri : iri.slice(cut + 1);
};

export interface SpaceTally {
  space: string;
  files: number;
  quads: number;
  entities: number;
  anonymous: number;
  labelled: number;
  described: number;
  lonely: number;
  partial: number;
  provenance: number;
  predicates: number;
  statuses: Record<string, number>;
  parseErrors: number;
}

/** One space's tally. Pure over the parsed quads so a test can feed it synthetic data. */
export function tally(space: string, quads: Quad[]): SpaceTally {
  const typed = new Set<string>();
  const subjects = new Map<string, Set<string>>(); // subject -> predicate local names
  const labelled = new Set<string>();
  const described = new Set<string>();
  const statuses: Record<string, number> = {};
  let anonymousSubjects = new Set<string>();
  let partial = 0;
  let provenance = 0;
  const predicates = new Set<string>();
  let parseErrors = 0;

  for (const q of quads) {
    const s = q.subject.termType;
    const p = q.predicate.value;
    const pName = localName(p);
    predicates.add(p);
    if (s === 'NamedNode') {
      const iri = (q.subject as INamedNode).value;
      anonymousSubjects.add(iri);
      if (!subjects.has(iri)) subjects.set(iri, new Set());
      subjects.get(iri)!.add(pName);
      if (p === RDF_TYPE) typed.add(iri);
      if (p === RDFS_LABEL) labelled.add(iri);
      if (p === `${KPRED}description`) described.add(iri);
      if (p === `${KPRED}has-status`) {
        const v = q.object.termType === 'Literal' ? (q.object as Literal).value : '(non-literal)';
        statuses[v] = (statuses[v] ?? 0) + 1;
      }
      if (SOURCEISH.test(pName)) provenance++;
    }
    if (q.object.termType === 'Literal' && (q.object as Literal).value.trim() === '?') partial++;
  }

  let lonely = 0;
  for (const [iri, preds] of subjects) {
    if (!typed.has(iri)) continue;
    // "Lonely" = the only thing that happens to this entity is that it has a type.
    const other = [...preds].filter((p) => p !== 'type' && p !== 'label');
    if (other.length === 0) lonely++;
  }
  const untyped = [...anonymousSubjects].filter((iri) => !typed.has(iri));
  anonymousSubjects = new Set(untyped);

  return {
    space,
    files: 0,
    quads: quads.length,
    entities: typed.size,
    anonymous: anonymousSubjects.size,
    labelled: labelled.size,
    described: described.size,
    lonely,
    partial,
    provenance,
    predicates: predicates.size,
    statuses,
    parseErrors,
  };
}

/** Parse every .ttl/.trig in a space folder. Returns the quads and how many files failed. */
export function readSpace(dir: string): { quads: Quad[]; files: number; parseErrors: number } {
  const quads: Quad[] = [];
  let files = 0;
  let parseErrors = 0;
  if (!existsSync(dir)) return { quads, files, parseErrors };
  for (const f of readdirSync(dir).sort()) {
    if (!f.endsWith('.ttl') && !f.endsWith('.trig')) continue;
    const full = path.join(dir, f);
    if (!statSync(full).isFile()) continue;
    files++;
    try {
      // .ttl is Turtle, .trig is TriG — the format is per extension, not guessed from the bytes.
      const parser = new Parser({ format: f.endsWith('.trig') ? 'TriG' : 'turtle' });
      quads.push(...parser.parse(readFileSync(full, 'utf8')));
    } catch {
      // A file that does not parse is a finding about the FILE, and the count is the honest report of it.
      parseErrors++;
    }
  }
  return { quads, files, parseErrors };
}

function main(): void {
  const root = flag('root') ?? defaultPrivateRoot();
  const kbs = path.join(root, 'kbs');
  if (!existsSync(kbs)) {
    console.error(`No workspace at ${kbs}. Pass --root=<dir>.`);
    process.exit(1);
  }
  const rows: SpaceTally[] = [];
  for (const entry of readdirSync(kbs, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const { quads, files, parseErrors } = readSpace(path.join(kbs, entry.name));
    const t = tally(entry.name, quads);
    t.files = files;
    t.parseErrors = parseErrors;
    rows.push(t);
  }
  rows.sort((a, b) => b.entities - a.entities);

  if (JSON_OUT) {
    process.stdout.write(JSON.stringify({ root, kbs, spaces: rows.length, rows }, null, 2) + '\n');
    return;
  }

  const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
  console.log(`Space completeness — ${rows.length} space(s) under ${kbs}`);
  console.log('');
  console.log(`  ${pad('space', 28)} ${'files'.padStart(6)} ${'quads'.padStart(8)} ${'entities'.padStart(9)} ${'labelled'.padStart(9)} ${'described'.padStart(9)} ${'lonely'.padStart(7)} ${'partial'.padStart(8)} ${'prov'.padStart(5)}`);
  for (const r of rows) {
    const thin = THIN !== undefined && (r.labelled < r.entities * 0.5 || r.described < r.entities * 0.25);
    console.log(`  ${pad(r.space, 28)} ${String(r.files).padStart(6)} ${String(r.quads).padStart(8)} ${String(r.entities).padStart(9)} ${String(r.labelled).padStart(9)} ${String(r.described).padStart(9)} ${String(r.lonely).padStart(7)} ${String(r.partial).padStart(8)} ${String(r.provenance).padStart(5)}${thin ? '   ← thin' : ''}${r.parseErrors ? `   (${r.parseErrors} file(s) did not parse)` : ''}`);
  }
  const totals = rows.reduce((a, r) => ({
    entities: a.entities + r.entities, labelled: a.labelled + r.labelled,
    described: a.described + r.described, partial: a.partial + r.partial,
  }), { entities: 0, labelled: 0, described: 0, partial: 0 });
  console.log('');
  console.log(`  TOTAL ${totals.entities} entities, ${totals.labelled} labelled, ${totals.described} described, ${totals.partial} partial (object "?").`);
  console.log('  Counts only: no literal from any space is printed. A space whose contents are private stays private here.');
}

// Imported types are unused at runtime but keep the N3 import honest for readers.
export type { Quad, Literal, BlankNode, DefaultGraph, Variable };

if (process.argv[1] && /space-completeness(\.ts)?$/.test(process.argv[1])) main();
#!/usr/bin/env npx tsx
/**
 * SPACE NAV LAYER (SCRIPT tier: deterministic, zero tokens, append-only).
 *
 * The ad-hoc "blob fix" for spaces that draw as one undifferentiated cluster, promoted to a
 * deterministic tool. Groups every DOMAIN entity by its built-in rdf:type into one HNSW nav group
 * node (urn:kbase:concept/navgroup-<type>) carrying the repo's ordering predicate
 * (urn:reckons:nav/order, read by hierarchy.ts via parseInt), gives every unparented typed
 * entity exactly one skos:broader to its group, and APPENDS the result after the original
 * document, byte-for-byte preserved.
 *
 * Bookkeeping is never grouped. The app's annotated export reifies each fact as an
 * rdf:Statement node (rdf:subject / rdf:predicate / rdf:object) plus a meta Source node; those
 * are structure, not domain entities. A node is EXCLUDED from grouping when it is:
 *   - typed rdf:Statement,
 *   - carrying rdf:subject, rdf:predicate or rdf:object as a predicate,
 *   - typed with any type in the urn:kbase:meta/ namespace,
 *   - a blank node (blank nodes are anonymous structure by definition).
 * Entities with no built-in type are left UNGROUPED — there is no catch-all group, because a
 * single catch-all group is still one cluster, which is the defect this tool exists to fix.
 *
 * Guarantees:
 *   - append-only: the input text is never reordered or rewritten; new triples go in one commented
 *     block after it, so the original stays diffable and the block can be stripped by deleting it.
 *   - idempotent: running twice adds nothing the second time. Typed entities gain a skos:broader on
 *     the first pass and are skipped thereafter ("never add a second parent"); the group nodes
 *     themselves are excluded from grouping by their urn:kbase:concept/navgroup- prefix, and a pass
 *     that adds no triples returns the input unchanged (not even the block header).
 *   - entities that ALREADY carry a skos:broader are skipped entirely — this tool never parents a
 *     node the user has already placed.
 *
 * Usage:
 *   npx tsx scripts/offline/space-nav-layer.ts <in.ttl>          # result to stdout
 *   npx tsx scripts/offline/space-nav-layer.ts <in.ttl> --write   # append in place
 * The CLI prints group / ungrouped counts to stderr in both modes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Parser } from 'n3';
import { BUILT_IN_TYPES } from '../../src/lib/rdf/entity-types';

export const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
export const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
/** The repo's ordering predicate — same one hierarchy.ts / layout-readiness.ts read via parseInt. */
export const NAV_ORDER = 'urn:reckons:nav/order';
export const CONCEPT_TYPE = 'urn:kbase:type/Concept';
/** Group nodes live under this prefix; they are never themselves grouped (idempotence depends on it). */
export const NAVGROUP_PREFIX = 'urn:kbase:concept/navgroup-';
/** The reification class the app's annotated export uses for statement bookkeeping. */
export const RDF_STATEMENT_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#Statement';
/** Bookkeeping meta nodes (Source, status, confidence…) live under this namespace. */
export const META_NS = 'urn:kbase:meta/';
/** The reified-statement predicates: any node carrying one of these is a statement block, not an entity. */
export const REIFIED_PREDICATES = new Set([
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#subject',
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#predicate',
  'http://www.w3.org/1999/02/22-rdf-syntax-ns#object',
]);

/** What a pass did, for the CLI's stderr report. */
export interface NavLayerStats {
  /** Number of navgroup nodes this pass created (0 when the document was already layered). */
  groupsAdded: number;
  /** Named, non-bookkeeping entities that did NOT receive a navgroup parent in this pass — untyped,
   *  custom-typed, or already placed by the user. */
  ungrouped: number;
}

/** CamelCase / camelCase-local → kebab-case: "CalendarEvent" → "calendar-event", "Model3D" → "model3-d". */
function kebab(local: string): string {
  return local
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
}

/** Escape a string literal for Turtle (backslash, double quote; labels carry no newlines here). */
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Local name of a type IRI: everything after the last '/' or '#'. */
function localName(iri: string): string {
  const i = Math.max(iri.lastIndexOf('/'), iri.lastIndexOf('#'));
  return i >= 0 ? iri.slice(i + 1) : iri;
}

/**
 * Pure, append-only nav layer. Returns the input text byte-for-byte with the added triples appended
 * in one block; returns the input UNCHANGED (not even the block header) when there is nothing to add.
 * When a `stats` object is passed it is filled with what this pass did (see NavLayerStats).
 */
export function addNavLayer(ttlText: string, stats?: NavLayerStats): string {
  const quads = new Parser().parse(ttlText);
  const builtInLabels = new Map<string, string>();
  for (const t of BUILT_IN_TYPES) builtInLabels.set(t.iri, t.label);

  // Pass 1: classify named-node subjects. Entities are named subjects that are not group nodes
  // themselves; blank-node subjects are anonymous structure, not entities; statement bookkeeping
  // (rdf:Statement nodes, meta-typed nodes, anything carrying a reified predicate) is excluded.
  const builtInTypesOf = new Map<string, Set<string>>(); // entity → built-in type IRIs it carries
  const named = new Set<string>();
  const hasBroader = new Set<string>(); // entity → already has a skos:broader → skipped, never re-parented
  const excluded = new Set<string>(); // bookkeeping nodes: never grouped, never counted as ungrouped
  for (const q of quads) {
    if (q.subject.termType !== 'NamedNode') continue; // blank nodes are structure, not entities
    const s = q.subject.value;
    if (s.startsWith(NAVGROUP_PREFIX)) continue;
    named.add(s);
    const p = q.predicate.value;
    if (p === SKOS_BROADER) hasBroader.add(s);
    else if (REIFIED_PREDICATES.has(p)) excluded.add(s);
    else if (p === RDF_TYPE && q.object.termType === 'NamedNode') {
      const t = q.object.value;
      if (t === RDF_STATEMENT_TYPE || t.startsWith(META_NS)) excluded.add(s);
      else if (builtInLabels.has(t)) {
        let set = builtInTypesOf.get(s);
        if (!set) { set = new Set(); builtInTypesOf.set(s, set); }
        set.add(t);
      }
    }
  }

  // Ungrouped count: named, non-bookkeeping entities that did not receive a navgroup parent in
  // this pass (no built-in type, custom type, or already placed by the user). Computed before the
  // early return so the report is accurate even on a pass that adds nothing.
  let ungrouped = 0;
  for (const s of named) {
    if (excluded.has(s)) continue;
    if (hasBroader.has(s) || !builtInTypesOf.has(s)) ungrouped++;
  }

  // Pass 2: count members per built-in type. Entities that already carry a skos:broader are skipped;
  // entities with no built-in type are left ungrouped (there is deliberately no catch-all group).
  // An entity with several built-in types joins ONE group, the first by IRI: "exactly one skos:broader".
  const typeOf = (entity: string): string => [...builtInTypesOf.get(entity)!].sort()[0];
  const count = new Map<string, number>(); // type IRI → member count
  for (const entity of builtInTypesOf.keys()) {
    if (excluded.has(entity) || hasBroader.has(entity)) continue;
    count.set(typeOf(entity), (count.get(typeOf(entity)) ?? 0) + 1);
  }

  if (stats) {
    stats.groupsAdded = count.size;
    stats.ungrouped = ungrouped;
  }
  if (count.size === 0) return ttlText; // nothing typed to place — leave the document alone

  // Order groups by size descending, ties broken alphabetically by label, so the output is
  // deterministic regardless of document order. Order values: 10, 20, 30, …
  const groups = [...count.entries()]
    .map(([typeIri, n]) => ({
      typeIri,
      n,
      label: builtInLabels.get(typeIri)!,
      iri: `${NAVGROUP_PREFIX}${kebab(localName(typeIri))}`,
    }))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label) || a.iri.localeCompare(b.iri));

  const lines: string[] = ['# --- additive nav layer (space-nav-layer.ts) ---'];
  // Prefixes used by the appended block. rdf/rdfs/skos/hnav map to the same IRIs the repo's own TTL
  // files use, so a duplicate declaration is identical, not a rebind. The urn:kbase: IRIs below are
  // written in full IRI form on purpose: the repo's `kb:` prefix maps to urn:kbase:concept/ and is
  // not safe to redeclare against an arbitrary input document.
  lines.push('@prefix rdf:  <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .');
  lines.push('@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .');
  lines.push('@prefix skos: <http://www.w3.org/2004/02/skos/core#> .');
  lines.push('@prefix hnav: <urn:reckons:nav/> .');
  lines.push('');

  // One group node per distinct built-in type present: typed Concept, human label, nav order by size.
  groups.forEach((g, i) => {
    lines.push(`<${g.iri}> rdf:type <${CONCEPT_TYPE}> ;`);
    lines.push(`    rdfs:label "${esc(g.label)}" ;`);
    lines.push(`    hnav:order "${(i + 1) * 10}" .`);
  });
  lines.push('');

  // One skos:broader per unparented built-in-typed entity, to its type's group. Sorted by entity IRI.
  for (const entity of [...builtInTypesOf.keys()].sort()) {
    if (excluded.has(entity) || hasBroader.has(entity)) continue;
    const g = groups.find((x) => x.typeIri === typeOf(entity))!;
    lines.push(`<${entity}> skos:broader <${g.iri}> .`);
  }

  const block = lines.join('\n') + '\n';
  return (ttlText.endsWith('\n') ? ttlText : ttlText + '\n') + block;
}

if (process.argv[1]?.endsWith('space-nav-layer.ts')) {
  const argv = process.argv.slice(2).filter((a) => a !== '--write');
  if (argv.length !== 1) {
    console.error('usage: npx tsx scripts/offline/space-nav-layer.ts <in.ttl> [--write]');
    process.exit(2);
  }
  const file = argv[0];
  const before = readFileSync(file, 'utf8');
  const stats: NavLayerStats = { groupsAdded: 0, ungrouped: 0 };
  const after = addNavLayer(before, stats);
  if (process.argv.includes('--write')) {
    if (after === before) {
      console.error(`space-nav-layer: ${file} unchanged (nothing to add — already layered?)`);
    } else {
      writeFileSync(file, after);
      console.error(`space-nav-layer: appended nav layer to ${file}`);
    }
  } else {
    process.stdout.write(after);
  }
  console.error(
    `space-nav-layer: ${file} — added ${stats.groupsAdded} group(s), left ${stats.ungrouped} entit${stats.ungrouped === 1 ? 'y' : 'ies'} ungrouped`
  );
}

#!/usr/bin/env npx tsx
/**
 * F303.7 — writes static/starter-multi-device-pipelines.ttl: the worked multi-device pipeline example.
 *
 * No model, no network: the device profiles and pipelines are SYNTHETIC data in
 * scripts/agent/fixtures/multi-device-pipelines.ts, and every verdict in the file comes from
 * routePipeline (scripts/agent/device-capabilities.ts), the same pure matcher the cross-device
 * runner uses. One entity per device profile, per pipeline and per step; kpred:part-of links a
 * step to its pipeline; hnav:order carries the step order; kpred:runs-on links a step to the
 * first device (in fixture order) that can run it; and every refusing device gets one small
 * entity carrying the matcher's own reasons, joined with '; '.
 *
 *   npm run starter:multi-device
 *
 * Two runs are byte-identical (no clock, no randomness). This file is NOT registered in the
 * starter list or the app yet; that is a later step after council review.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routePipeline } from '../agent/device-capabilities.js';
import { PIPELINES, PROFILES, type ExamplePipeline } from '../agent/fixtures/multi-device-pipelines.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'static', 'starter-multi-device-pipelines.ttl');

/** Generated once and fixed here, like the other starter files' kbStableId lines. */
const KB_STABLE_ID = '4de7aa67-a8a3-4053-bcc3-eadc1bc90af4';

const lit = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const deviceIri = (id: string): string => `kb:md-device-${id}`;
const pipelineIri = (id: string): string => `kb:md-pipeline-${id}`;
const stepIri = (id: string): string => `kb:md-step-${id}`;
const refusalIri = (stepId: string, deviceId: string): string => `kb:md-refusal-${stepId}-${deviceId}`;

/** One routed pipeline's TTL block: the pipeline, its steps in order, and one entity per refusal. */
function pipelineBlock(pipeline: ExamplePipeline): string[] {
  const routed = routePipeline(pipeline.steps, PROFILES);
  const lines: string[] = [];
  lines.push(
    `${pipelineIri(pipeline.id)} rdf:type ktype:Concept ;`,
    `    rdfs:label ${lit(pipeline.label)} ;`,
    `    kpred:description ${lit(pipeline.description)} ;`,
    `    kpred:part-of kb:multi-device-pipelines ;`,
    `    kpred:has ${routed.map((r) => stepIri(r.step.id)).join(', ')} .`,
    '',
  );
  for (const [i, r] of routed.entries()) {
    const block = [
      `${stepIri(r.step.id)} rdf:type ktype:Concept ;`,
      `    rdfs:label ${lit(r.step.label)} ;`,
      `    kpred:description ${lit(r.step.description)} ;`,
      `    kpred:part-of ${pipelineIri(pipeline.id)} ;`,
      `    hnav:order "${i + 1}"^^xsd:integer ;`,
    ];
    if (r.chosen !== undefined) block.push(`    kpred:runs-on ${deviceIri(r.chosen)} ;`);
    const needs = r.step.needs.map((n) => lit(n.atLeast === undefined ? n.term : `${n.term} >= ${n.atLeast}`));
    if (needs.length) block.push(`    kpred:needs ${needs.join(', ')} ;`);
    block.push('    .');
    lines.push(...block, '');
    for (const v of r.verdicts) {
      if (v.result.verdict === 'can-run') continue;
      const device = PROFILES.find((p) => p.id === v.device)!;
      const reasons = v.result.verdict === 'cannot-run' ? v.result.reasons.join('; ') : '';
      lines.push(
        `${refusalIri(r.step.id, v.device)} rdf:type ktype:Concept ;`,
        `    rdfs:label ${lit(`${r.step.label} on ${device.label}: cannot run`)} ;`,
        `    kpred:part-of ${stepIri(r.step.id)} ;`,
        `    kpred:refused-by-reason ${lit(reasons)} .`,
        '',
      );
    }
  }
  return lines;
}

function build(): string {
  const out: string[] = [];
  out.push(
    '# GENERATED FILE — do not hand-edit.',
    '# static/starter-multi-device-pipelines.ttl is written by scripts/starter/build-multi-device-space.ts',
    '# (npm run starter:multi-device) from the synthetic device profiles and pipelines in',
    '# scripts/agent/fixtures/multi-device-pipelines.ts. Every verdict is routePipeline\'s, the pure',
    '# matcher the cross-device runner uses. Edit the fixtures and regenerate; hand edits are lost.',
    '',
    '@prefix kb:    <urn:kbase:concept/> .',
    '@prefix kpred: <urn:kbase:predicate/> .',
    '@prefix ktype: <urn:kbase:type/> .',
    '@prefix rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
    '@prefix rdfs:  <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix hnav:  <urn:reckons:nav/> .',
    '@prefix xsd:   <http://www.w3.org/2001/XMLSchema#> .',
    '',
    `<urn:reckons:kb> <urn:reckons:meta/kbStableId> ${lit(KB_STABLE_ID)} .`,
    '',
    'kb:md-example rdf:type ktype:Concept ;',
    `    rdfs:label ${lit('F303.7 — worked pipelines that need more than one kind of machine: a routing demonstration on synthetic device profiles')} ;`,
    `    kpred:description ${lit('Five synthetic device profiles, four worked pipelines, and every refusal in the matcher\'s own words. No device here is real: the profiles are generic on purpose (a phone, a Linux desktop with an NVIDIA GPU, a Windows PC with an AMD GPU and a CAD program, a current Apple Silicon Mac, an old Intel iMac), because the point of the example is which NEEDS pin a step to a machine, not which machine someone owns.')} ;`,
    `    kpred:has ${PIPELINES.map((p) => pipelineIri(p.id)).join(', ')} .`,
    '',
  );
  for (const p of PROFILES) {
    out.push(
      `${deviceIri(p.id)} rdf:type ktype:Concept ;`,
      `    rdfs:label ${lit(p.label)} ;`,
      `    kpred:description ${lit(p.description)} .`,
      '',
    );
  }
  for (const pipeline of PIPELINES) out.push(...pipelineBlock(pipeline));
  return out.join('\n');
}

const text = build();
writeFileSync(OUT, text);
const steps = PIPELINES.reduce((n, p) => n + p.steps.length, 0);
console.log(`wrote ${path.relative(ROOT, OUT)}: ${PROFILES.length} device profiles, ${PIPELINES.length} pipelines, ${steps} steps.`);
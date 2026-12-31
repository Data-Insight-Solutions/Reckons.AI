#!/usr/bin/env npx tsx
/**
 * view-params-check (F309.1, SCRIPT tier) — keeps the view-parameter registry honest. No model,
 * no network, read-only: every check here has a checkable answer, so it belongs in code rather
 * than in a model's judgment (the routing ladder, F74.3).
 *
 * The registry is src/lib/view-state/view-params.ts (VIEW_PARAMS). This check fails when:
 *   unregistered-param   a data-view-param attribute on a control file names a parameter that is
 *                        not in VIEW_PARAMS — a control has drifted ahead of the registry
 *   missing-attribute    a registered spec whose control is not 'url-only' has no data-view-param
 *                        attribute anywhere — a control exists in the registry but not in the UI
 *   missing-test          a registered parameter has no test named after it in the test file —
 *                        F309.1's done-test asks for one unit test per parameter
 *   unattributed-control a control's onclick=/onchange= handler changes a registered parameter
 *                        (SETTERS below) but the same opening tag carries no data-view-param
 *                        naming it — THE case F309.1 exists for: a new UI control that drives a
 *                        view parameter without being wired to the registry. UI → registry, the
 *                        mirror of missing-attribute; the tag scanner is a pure function in
 *                        lib/view-params-scan.ts so its tests exercise the exact parsing.
 *
 * Usage:
 *   npm run check:view-params
 */
import { readFileSync } from 'fs';
import { VIEW_PARAMS } from '../../src/lib/view-state/view-params.js';
import { scanControlTags } from './lib/view-params-scan.js';

/** Files whose data-view-param attributes must match the registry. Extend as controls spread. */
const CONTROL_FILES = ['src/routes/(app)/+page.svelte'];
const TEST_FILE = 'src/lib/view-state/__tests__/view-params.test.ts';

/**
 * The handler patterns that change each controlled parameter in the page, taken from the code:
 * the assignment or toggle call the control's onclick=/onchange= makes. Every opening tag whose
 * handler matches one of these must carry data-view-param naming the parameter — the UI → registry
 * direction of the check. Clear-all chips that EMPTY a list count as controls of that parameter
 * too (selectedSources/selectedTypes/multiSelected = new Set()). Patterns run through
 * RegExp.test, so none carries /g. A parameter with no pattern here is checked by the registry
 * → UI directions only (sel, focus, cite, view, shelly, cam, lit have no clean single-call setter
 * in the page's markup; sel= and focus= are url-only controls set by canvas clicks and story
 * steps, and view= is written by the Saved view select's inline handler, which the council
 * ruled out of scope).
 */
const SETTERS: Record<string, RegExp[]> = {
  f: [/toggleFilter\(/],
  perspective: [/switchPerspective\(/],
  layout: [/\blayout = /],
  detail: [/\bdetailLevel = /],
  src: [/toggleSource\(/, /selectedSources = new Set\(\)/],
  types: [/toggleType\(/, /selectedTypes = new Set\(\)/],
  sels: [/multiSelected = new Set\(\)/],
  interactive: [/\binteractive = /],
  a: [/compareA = /],
  b: [/compareB = /],
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const registered = new Set(VIEW_PARAMS.map((s) => s.name));
const problems: string[] = [];

// 1. Every attribute names a registered parameter.
const attributed = new Set<string>();
for (const file of CONTROL_FILES) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/data-view-param=["']([^"']+)["']/g)) {
    attributed.add(m[1]);
    if (!registered.has(m[1])) {
      problems.push(`${file}: data-view-param="${m[1]}" names a parameter that is not in VIEW_PARAMS`);
    }
  }
}

// 2. Every registered spec with a real control carries that attribute somewhere.
for (const spec of VIEW_PARAMS) {
  if (spec.control !== 'url-only' && !attributed.has(spec.name)) {
    problems.push(`${spec.name} (control "${spec.control}") has no data-view-param attribute in any control file`);
  }
}

// 3. Every registered parameter has a test named after it (strict quotes: 'sel' must not match 'sels').
const testText = readFileSync(TEST_FILE, 'utf8');
for (const spec of VIEW_PARAMS) {
  const re = new RegExp(`it\\(\\s*['"\`]${escapeRe(spec.name)}['"\`]`);
  if (!re.test(testText)) {
    problems.push(`${spec.name} has no test named after it in ${TEST_FILE}`);
  }
}

// 4. UI → registry: every control whose handler changes a registered parameter (SETTERS)
//    carries data-view-param naming that parameter in the SAME opening tag. This is the case
//    F309.1 exists for: a new control driving a view parameter without being wired to the
//    registry. The scanner is a pure function (lib/view-params-scan.ts) with its own tests.
let handlerControls = 0;
for (const file of CONTROL_FILES) {
  const text = readFileSync(file, 'utf8');
  for (const tag of scanControlTags(text, SETTERS)) {
    if (tag.params.length > 0) handlerControls++;
    for (const p of tag.params) {
      if (!tag.attributed.includes(p)) {
        problems.push(`unattributed-control ${file}:${tag.line} ${p}`);
      }
    }
  }
}

if (problems.length > 0) {
  for (const p of problems) console.error(p);
  console.error(`view-params-check: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exit(1);
}

const controlled = VIEW_PARAMS.filter((s) => s.control !== 'url-only').length;
console.log(`view-params-check: OK — ${VIEW_PARAMS.length} registered parameters (${controlled} with a control, ${VIEW_PARAMS.length - controlled} url-only), ${attributed.size} attributed name(s), ${handlerControls} handler-driven control tag(s) checked across ${CONTROL_FILES.length} control file(s)`);
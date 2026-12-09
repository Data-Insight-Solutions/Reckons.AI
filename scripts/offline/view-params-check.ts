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
 *
 * Usage:
 *   npm run check:view-params
 */
import { readFileSync } from 'fs';
import { VIEW_PARAMS } from '../../src/lib/view-state/view-params.js';

/** Files whose data-view-param attributes must match the registry. Extend as controls spread. */
const CONTROL_FILES = ['src/routes/(app)/+page.svelte'];
const TEST_FILE = 'src/lib/view-state/__tests__/view-params.test.ts';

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

if (problems.length > 0) {
  for (const p of problems) console.error(p);
  console.error(`view-params-check: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  process.exit(1);
}

const controlled = VIEW_PARAMS.filter((s) => s.control !== 'url-only').length;
console.log(`view-params-check: OK — ${VIEW_PARAMS.length} registered parameters (${controlled} with a control, ${VIEW_PARAMS.length - controlled} url-only), ${attributed.size} attributed name(s) across ${CONTROL_FILES.length} control file(s)`);
import { test, expect, type Page, type Locator } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { minimalPdf } from '../../scripts/lib/minimal-pdf';
import { buildReceipt, writeReceipt, type DocTiming } from '../../scripts/offline/lib/timing-receipt';
import { clearStorage, waitForApp } from '../e2e/helpers';

/**
 * F306.1 TIMING RUN — the instrument the done-test's "within 5 minutes per
 * document on a person's machine" is measured with.
 *
 * One test, two pairs:
 *  - pair 1: two synthetic web pages (the compare-demo notes, served locally
 *    exactly like tests/e2e/two-source-ingest.test.ts does), through the
 *    configured reader — the mock reader in mock mode, the real reader in a
 *    real run;
 *  - pair 2: two synthetic PDFs built with scripts/lib/minimal-pdf.ts. Skipped
 *    (recorded as not-run with a reason) in mock mode, and in a real run
 *    without MISTRAL_API_KEY.
 *
 * The wall clock per document and the verdict against the bound are written
 * to a private receipt (mode 0o600) in the local state folder. A time OVER
 * the bound is a RESULT, printed in the receipt and the one line below — not
 * a test failure. The test fails only on wiring errors: no cmp-done, a page
 * error, or a side that never reaches 'added' or 'failed'.
 */

const BOUND_MS = 5 * 60_000; // the proposed starting value: 5 minutes per document
const MOCK = process.env.TIMING_BACKEND === 'mock';
const OLLAMA_PS = 'http://localhost:11434/api/ps';
const PAIR_LIMIT_MS = 20 * 60_000; // per pair; the whole test has 40 minutes
const POLL_MS = 500;

const demo = JSON.parse(readFileSync('tests/fixtures/compare-demo/notes.json', 'utf8')) as {
  seed: { title: string; text: string };
  change: { title: string; text: string };
};

const PAGE_A = 'http://fixture.test/orchard-seed';
const PAGE_B = 'http://fixture.test/orchard-meeting';

/** Same local routing as the e2e spec: the synthetic notes served as web pages. */
async function servePages(page: Page) {
  const body = (url: string) => {
    const note = url.includes('seed') ? demo.seed : demo.change;
    return `Title: ${note.title}\n\n${note.text}`;
  };
  await page.route('http://fixture.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: `<html><body>${route.request().url()}</body></html>` }));
  await page.route('https://r.jina.ai/**', (route) => {
    const url = route.request().url().replace('https://r.jina.ai/', '');
    return route.fulfill({ status: 200, contentType: 'text/plain', body: body(url) });
  });
}

/** Same IndexedDB read as the e2e spec: sources and the statements with their sourceIds. */
async function dbSnapshot(page: Page) {
  return page.evaluate(async () => {
    const runtimeImport = (p: string) => import(/* @vite-ignore */ p);
    const { db } = await runtimeImport('/src/lib/storage/db.ts');
    const sources = (await db.sources.toArray()) as { id: string; uri: string }[];
    const stmts = (await db.statements.toArray()) as { s: { value: string }; p: { value: string }; o: { value: string }; sourceId: string }[];
    return {
      sources: sources.map((s) => ({ id: s.id, uri: s.uri })),
      stmts: stmts.map((s) => ({ s: s.s.value, p: s.p.value.split('/').pop(), o: s.o.value, sourceId: s.sourceId })),
    };
  });
}

async function sideText(page: Page, side: 'a' | 'b'): Promise<string> {
  const loc: Locator = page.getByTestId(`cmp-side-${side}`);
  if (!(await loc.count())) return '';
  return ((await loc.textContent()) ?? '').trim();
}

type Tracked = { wallMs: number | null; outcome: 'added' | 'failed' | null; firstText: string };

const terminal = (t: string) => t.includes('added') || t.includes('failed');

/**
 * After clicking cmp-start: wait until the panel has reset (both sides no
 * longer show a previous run's result), then watch each side and record the
 * time from t0 until its text first reaches 'added' or 'failed'.
 */
async function trackPair(page: Page, t0: number): Promise<{ a: Tracked; b: Tracked }> {
  const a: Tracked = { wallMs: null, outcome: null, firstText: '' };
  const b: Tracked = { wallMs: null, outcome: null, firstText: '' };
  let reset = false;
  const started = Date.now();
  for (;;) {
    const ta = await sideText(page, 'a');
    const tb = await sideText(page, 'b');
    if (!reset) {
      if (!terminal(ta) && !terminal(tb)) reset = true;
    } else {
      if (a.wallMs === null && terminal(ta)) {
        a.wallMs = Date.now() - t0;
        a.outcome = ta.includes('failed') ? 'failed' : 'added';
        a.firstText = ta;
      }
      if (b.wallMs === null && terminal(tb)) {
        b.wallMs = Date.now() - t0;
        b.outcome = tb.includes('failed') ? 'failed' : 'added';
        b.firstText = tb;
      }
    }
    if (a.wallMs !== null && b.wallMs !== null) return { a, b };
    if (Date.now() - started > PAIR_LIMIT_MS) {
      throw new Error(`a side never reached 'added' or 'failed' within ${PAIR_LIMIT_MS / 60000} minutes (A: "${ta}", B: "${tb}")`);
    }
    await page.waitForTimeout(POLL_MS);
  }
}

async function cmpDone(page: Page) {
  await expect(page.getByTestId('cmp-done')).toBeVisible({ timeout: PAIR_LIMIT_MS });
}

/** How many statements carry the comparison's document-a/-b id, found by the comparison's label. */
async function statementsFor(page: Page, label: string, side: 'a' | 'b'): Promise<number> {
  const snap = await dbSnapshot(page);
  const rows = snap.stmts.filter((s) => s.s.startsWith('urn:reckons:comparison/'));
  const titled = rows.find((s) => s.p === 'rdf-schema#label' && s.o === label);
  if (!titled) return 0;
  const id = rows.find((s) => s.s === titled.s && s.p === `comparison-document-${side}`)?.o;
  if (!id) return 0;
  return snap.stmts.filter((s) => s.sourceId === id).length;
}

async function loadedModelNames(): Promise<string[]> {
  const res = await fetch(OLLAMA_PS);
  if (!res.ok) throw new Error(`Ollama's /api/ps answered ${res.status} — is Ollama running?`);
  const body = (await res.json()) as { models?: { name: string }[] };
  return (body.models ?? []).map((m) => m.name);
}

/** Guard: a real run loads a model next to whatever is already loaded, and two at once has crashed Ollama here. */
async function assertNoForeignModelLoaded() {
  const loaded = await loadedModelNames();
  const wanted = process.env.TIMING_MODEL;
  const strangers = loaded.filter((n) => n !== wanted);
  if (strangers.length > 0) {
    throw new Error(
      `Ollama already has loaded: ${strangers.join(', ')} — this run loads ${wanted ? `"${wanted}"` : 'the model the app picks automatically'} alongside it, and two models at once has crashed Ollama on this machine. ` +
      'This run will not unload it, because someone else may be using it: unload it (ollama stop), then start again.',
    );
  }
}

/** Hand the key to the app's settings the same way the page does — never through the console. */
async function giveMistralKey(page: Page, key: string) {
  await page.evaluate(async (k) => {
    const runtimeImport = (p: string) => import(/* @vite-ignore */ p);
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts');
    await updateSettings({ mistralApiKey: k });
  }, key);
}

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('compare two: two pages, then two PDFs — each document timed against the bound, receipt written', async ({ page }) => {
  const startedAt = new Date().toISOString();
  const appCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  const backend = MOCK ? 'mock' : 'ollama';
  const model = process.env.TIMING_MODEL ?? 'automatic (the app chooses)';
  const mistralKey = process.env.MISTRAL_API_KEY;
  const docs: DocTiming[] = [];
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  const seenModels: string[] = [];

  if (!MOCK) await assertNoForeignModelLoaded();
  await servePages(page);
  await page.goto('/ingest');
  await page.getByTestId('tab-compare').click();
  await expect(page.getByTestId('two-source')).toBeVisible();

  const notRun = (side: 'a' | 'b', label: string, reason: string): DocTiming => ({
    side, kind: 'pdf', label, wallMs: null, pageReported: 'not run', statements: 0, outcome: 'not-run', reason,
  });

  // ── Pair 1: the two synthetic web pages ─────────────────────────────────
  await page.getByTestId('cmp-name').fill('Orchard pages (timing)');
  await page.getByTestId('cmp-url-a').fill(PAGE_A);
  await page.getByTestId('cmp-url-b').fill(PAGE_B);
  const t0 = Date.now();
  await page.getByTestId('cmp-start').click();
  const tracked = await trackPair(page, t0);
  await cmpDone(page);
  if (pageErrors.length) throw new Error(`page errors during the page pair: ${pageErrors.join(' | ')}`);
  pageErrors.length = 0;

  const finalA = await sideText(page, 'a');
  const finalB = await sideText(page, 'b');
  const stmtsA = await statementsFor(page, 'Orchard pages (timing)', 'a');
  const stmtsB = await statementsFor(page, 'Orchard pages (timing)', 'b');
  docs.push(
    { side: 'a', kind: 'page', label: demo.seed.title, wallMs: tracked.a.wallMs, pageReported: finalA, statements: stmtsA, outcome: tracked.a.outcome ?? 'failed' },
    { side: 'b', kind: 'page', label: demo.change.title, wallMs: tracked.b.wallMs, pageReported: finalB, statements: stmtsB, outcome: tracked.b.outcome ?? 'failed' },
  );
  if (!MOCK) {
    for (const n of await loadedModelNames()) if (!seenModels.includes(n)) seenModels.push(n);
  }

  // ── Pair 2: the two synthetic PDFs ───────────────────────────────────────
  if (MOCK) {
    docs.push(notRun('a', `${demo.seed.title}.pdf`, 'mock mode does not read PDFs'));
    docs.push(notRun('b', `${demo.change.title}.pdf`, 'mock mode does not read PDFs'));
  } else if (!mistralKey) {
    docs.push(notRun('a', `${demo.seed.title}.pdf`, 'needs a Mistral key: set MISTRAL_API_KEY for this run'));
    docs.push(notRun('b', `${demo.change.title}.pdf`, 'needs a Mistral key: set MISTRAL_API_KEY for this run'));
  } else {
    await giveMistralKey(page, mistralKey);
    await page.getByTestId('cmp-name').fill('Orchard pdfs (timing)');
    await page.getByTestId('cmp-file-a').setInputFiles({
      name: `${demo.seed.title.toLowerCase().replace(/\s+/g, '-')}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(minimalPdf(demo.seed.title, demo.seed.text)),
    });
    await page.getByTestId('cmp-file-b').setInputFiles({
      name: `${demo.change.title.toLowerCase().replace(/\s+/g, '-')}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(minimalPdf(demo.change.title, demo.change.text)),
    });
    const t1 = Date.now();
    await page.getByTestId('cmp-start').click();
    const tracked2 = await trackPair(page, t1);
    await cmpDone(page);
    if (pageErrors.length) throw new Error(`page errors during the PDF pair: ${pageErrors.join(' | ')}`);
    const finalA2 = await sideText(page, 'a');
    const finalB2 = await sideText(page, 'b');
    const stmtsA2 = await statementsFor(page, 'Orchard pdfs (timing)', 'a');
    const stmtsB2 = await statementsFor(page, 'Orchard pdfs (timing)', 'b');
    docs.push(
      { side: 'a', kind: 'pdf', label: `${demo.seed.title}.pdf`, wallMs: tracked2.a.wallMs, pageReported: finalA2, statements: stmtsA2, outcome: tracked2.a.outcome ?? 'failed' },
      { side: 'b', kind: 'pdf', label: `${demo.change.title}.pdf`, wallMs: tracked2.b.wallMs, pageReported: finalB2, statements: stmtsB2, outcome: tracked2.b.outcome ?? 'failed' },
    );
    for (const n of await loadedModelNames()) if (!seenModels.includes(n)) seenModels.push(n);
  }

  // ── The receipt and the one line ────────────────────────────────────────
  const receipt = buildReceipt({ docs, boundMs: BOUND_MS, backend, model, loadedModels: seenModels, appCommit, startedAt });
  const file = writeReceipt(receipt);
  console.log(`[timing] ${file} — verdict ${receipt.verdict} — ` +
    docs.map((d) => `${d.side}:${d.kind} ${d.label}: ${d.wallMs === null ? 'not measured' : `${d.wallMs} ms`}`).join(' | '));
});

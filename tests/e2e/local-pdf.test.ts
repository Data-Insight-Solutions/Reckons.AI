import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { minimalPdf } from '../../scripts/lib/minimal-pdf';
import { clearStorage, waitForApp } from './helpers';

/**
 * F221.1 — a PDF is read on the device, with no key and no network, in both places that read one:
 * the Ingest page's document tab and the 'compare two' entry (F306.1).
 *
 * The PDFs are synthetic, written by hand from the compare-demo notes. A "scanned" page is drawn
 * as blanks (minimalPdf's blankPages), which is how a page with no text layer looks to pdf.js. Any
 * request to Mistral fails the test: OCR must not be reached for a PDF that carries its own text,
 * and no key is saved here anyway.
 */
const demo = JSON.parse(readFileSync('tests/fixtures/compare-demo/notes.json', 'utf8')) as {
  seed: { title: string; text: string };
  change: { title: string; text: string };
};
const LONG = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the orchard notes says the pears ripen late.`).join(' ');
const pdf = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });

async function forbidMistral(page: Page): Promise<() => number> {
  let calls = 0;
  await page.route('https://api.mistral.ai/**', (route) => { calls++; return route.abort(); });
  return () => calls;
}

async function openDocumentTab(page: Page) {
  await page.goto('/ingest?mode=document');
  const input = page.locator('input[type="file"][accept*=".pdf"]');
  await expect(input).toBeAttached({ timeout: 20_000 });
  return input;
}

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('document tab: a born-digital PDF is read on this device with no key', async ({ page }) => {
  const mistralCalls = await forbidMistral(page);
  const input = await openDocumentTab(page);
  await expect(page.getByText('PDFs and images are read', { exact: false })).toBeVisible();
  await input.setInputFiles(pdf('orchard-seed.pdf', minimalPdf(demo.seed.title, demo.seed.text)));
  await expect(page.getByTestId('doc-loaded')).toContainText('chars loaded from orchard-seed.pdf', { timeout: 30_000 });
  await expect(page.locator('[data-ingest-error]')).toHaveCount(0);
  await expect(page.getByTestId('pdf-unread-notice')).toHaveCount(0);
  expect(mistralCalls()).toBe(0);
});

test('document tab: a PDF with no text layer says it looks scanned and names what reading it needs', async ({ page }) => {
  const mistralCalls = await forbidMistral(page);
  const input = await openDocumentTab(page);
  await input.setInputFiles(pdf('scan.pdf', minimalPdf('Scan', 'Nothing here can be read without OCR.', { blankPages: [1] })));
  const err = page.locator('[data-ingest-error]');
  await expect(err).toContainText('looks scanned', { timeout: 30_000 });
  await expect(err).toContainText('add a Mistral key in Settings');
  await expect(page.getByTestId('doc-loaded')).toHaveCount(0);
  expect(mistralCalls()).toBe(0);
});

test('document tab: a partly scanned PDF keeps its text and says how many pages were not read', async ({ page }) => {
  const input = await openDocumentTab(page);
  await input.setInputFiles(pdf('mixed.pdf', minimalPdf('Long notes', LONG, { blankPages: [2] })));
  await expect(page.getByTestId('doc-loaded')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('pdf-unread-notice')).toContainText(/^1 of \d+ pages have no text layer/);
});

test('compare two: two PDFs are read on this device with no key and both are added', async ({ page }) => {
  const mistralCalls = await forbidMistral(page);
  await page.goto('/ingest');
  await page.getByTestId('tab-compare').click();
  await expect(page.getByTestId('two-source')).toBeVisible();
  await page.getByTestId('cmp-name').fill('Orchard PDFs');
  await page.getByTestId('cmp-file-a').setInputFiles(pdf('orchard-seed.pdf', minimalPdf(demo.seed.title, demo.seed.text)));
  await page.getByTestId('cmp-file-b').setInputFiles(pdf('orchard-meeting.pdf', minimalPdf(demo.change.title, demo.change.text)));
  await page.getByTestId('cmp-start').click();
  await expect(page.getByTestId('cmp-done')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('cmp-side-a')).toContainText('added');
  await expect(page.getByTestId('cmp-side-b')).toContainText('added');
  await expect(page.getByTestId('cmp-link')).toHaveAttribute('href', /^\/\?layout=compare&a=[^&]+&b=[^&]+$/);
  expect(mistralCalls()).toBe(0);
});

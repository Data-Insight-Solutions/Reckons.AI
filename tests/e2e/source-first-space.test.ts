import { test, expect, type Page } from '@playwright/test';
import { clearStorage } from './helpers';

/**
 * F332 — a space made by hand, start to finish, with no model.
 *
 * The backend is forced to 'wasm', the one a new person without a key gets, and the consent
 * auto-dismisser is NOT installed: any model-download prompt stays on screen and fails the test.
 * Every request to a host other than the app is recorded and must be none.
 */
async function open(page: Page): Promise<string[]> {
  const outside: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (/^https?:$/.test(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname)) outside.push(r.url());
  });
  await page.goto('/');
  await clearStorage(page);
  await page.addInitScript(() => localStorage.setItem('__reckons_test_backend__', 'wasm'));
  await page.goto('/?add=source');
  await expect(page.getByRole('form', { name: 'Add a source' })).toBeVisible({ timeout: 20_000 });
  await page.evaluate(async () => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
    await updateSettings({ prefer2D: true });
  });
  return outside;
}

async function addSource(page: Page, title: string, text: string) {
  const form = page.getByRole('form', { name: 'Add a source' });
  if (!(await form.isVisible())) await page.getByRole('button', { name: '+ Add a source' }).click();
  await form.getByLabel('Title').fill(title);
  await form.getByLabel('Text').fill(text);
  await form.getByRole('button', { name: 'Add source' }).click();
  await expect(page.getByRole('region', { name: 'Source details' }).getByRole('heading', { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
}

const rows = (page: Page) => page.evaluate(async () => {
  const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
  const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
  return { statements: await db.statements.toArray(), sources: await db.sources.toArray(), runs: await db.extractionRuns.count() };
});

test('add sources, arrange them, and write a statement from the text, with no model', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  const outside = await open(page);

  await addSource(page, 'Harbor memo', 'The harbor ferry leaves Pier Nine at dawn. It carries forty people.');
  const details = page.getByRole('region', { name: 'Source details' });

  // Select words in the passage, then write the statement they support.
  await details.locator('.source-document-text').evaluate((p) => {
    const text = p.firstChild!;
    const at = text.textContent!.indexOf('leaves Pier Nine');
    const range = document.createRange();
    range.setStart(text, at); range.setEnd(text, at + 'leaves Pier Nine'.length);
    const sel = document.getSelection()!; sel.removeAllRanges(); sel.addRange(range);
    p.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  const write = details.getByRole('form', { name: 'Write a statement' });
  await expect(write.locator('blockquote')).toHaveText('leaves Pier Nine');
  await write.getByLabel('Thing', { exact: true }).fill('Harbor Ferry');
  await write.getByLabel('Relation').fill('leaves from');
  await write.getByLabel('Other thing').fill('Pier Nine');
  await write.getByRole('button', { name: 'Add statement' }).click();
  await expect(write.getByText('Added: Harbor Ferry leaves from Pier Nine')).toBeVisible();
  // A second one, typed against what is now an existing space: this is what used to ask for a model.
  await write.getByLabel('Relation').fill('carries');
  await write.getByLabel('This is a value').check();
  await write.getByLabel('Value', { exact: true }).fill('forty people');
  await write.getByRole('button', { name: 'Add statement' }).click();
  await expect(write.getByText('Added: Harbor Ferry carries forty people')).toBeVisible();
  await expect(details.locator('.source-document-boundary')).toContainText('1 confirmed');
  await page.screenshot({ path: testInfo.outputPath('source-first-write.png') });

  const made = await rows(page);
  const fact = made.statements.find((s) => s.p.value.endsWith('/leaves-from'))!;
  expect(fact).toMatchObject({ status: 'confirmed', grounded: true, excerpt: 'leaves Pier Nine', sourceId: made.sources[0].id });
  expect(made.runs).toBe(0);

  // A second source, dragged somewhere, is still there after a reload.
  await addSource(page, 'Tide table', 'High water is at six.');
  await details.getByRole('button', { name: 'Close source details' }).click();
  const graph = page.getByRole('region', { name: 'Sources graph' });
  await expect(graph).toHaveAttribute('data-graph-settled', 'true', { timeout: 25_000 });
  const label = page.locator('.node-label-wrap', { hasText: 'Tide table' }).first();
  const style = (await label.getAttribute('style')) ?? '';
  const x = Number(/--lx:\s*([-\d.]+)px/.exec(style)?.[1]);
  const y = Number(/--ly:\s*([-\d.]+)px/.exec(style)?.[1]);
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 120, y + 90, { steps: 10 }); await page.mouse.up();
  const place = async () => (await rows(page)).statements
    .filter((s) => /urn:reckons:nav\/[xy]$/.test(s.p.value)).map((s) => `${s.s.value} ${s.p.value} ${s.o.value}`).sort();
  await expect.poll(async () => (await place()).length).toBe(2);
  const before = await place();
  const tide = (await rows(page)).sources.find((s) => s.title === 'Tide table')!;
  expect(before.every((p) => p.startsWith(`urn:kbase:source/${tide.id} `))).toBe(true);
  await page.reload();
  await expect(graph).toHaveAttribute('data-graph-settled', 'true', { timeout: 25_000 });
  expect(await place()).toEqual(before);
  await expect(page.locator('.source-picker')).not.toContainText('Your own statements');

  // The same sources by time, placed by the day they were added.
  await page.goto('/?perspective=sources&layout=timeline');
  await expect(graph).toHaveAttribute('data-graph-settled', 'true', { timeout: 25_000 });
  // "Visible" is not enough: a label placed outside the canvas still counts as visible.
  for (const title of ['Harbor memo', 'Tide table']) {
    const label = page.locator('.node-label', { hasText: title }).first();
    await expect(label).toBeInViewport({ ratio: 1 });
    // Nor may it sit under the Sources panel.
    const panel = (await page.locator('.source-picker').boundingBox())!;
    await expect.poll(async () => (await label.boundingBox())!.x).toBeGreaterThan(panel.x + panel.width);
  }
  await expect(page.locator('.marker-label').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('source-first-time.png') });

  await expect(page.locator('.consent-dialog')).toHaveCount(0);
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});

test('declining the model keeps the source and invents nothing', async ({ page }) => {
  await open(page);
  await page.goto('/ingest');
  await page.getByTestId('ingest-title').fill('Declined note');
  await page.getByTestId('ingest-text').fill('The kiln is fired on Fridays.');
  await page.getByTestId('ingest-submit').click();
  await page.getByRole('button', { name: /not now/i }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/perspective=sources/, { timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Source details' }).getByRole('heading', { name: 'Declined note' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Source document' })).toContainText('The kiln is fired on Fridays.');
  const made = await rows(page);
  expect(made.statements).toEqual([]);
  expect(made.sources).toHaveLength(1);
});

test('on a phone, "add a source" opens on the form and not on a folded list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await clearStorage(page);
  await page.goto('/?add=source');
  const form = page.getByRole('form', { name: 'Add a source' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.getByLabel('Title').fill('Harbor memo');
  await form.getByLabel('Text').fill('The harbor ferry leaves Pier Nine at dawn.');
  await form.getByRole('button', { name: 'Add source' }).click();
  // The new source is what the reader wants to see next, so the list folds out of its way.
  await expect(page.getByRole('region', { name: 'Source details' })).toBeVisible({ timeout: 15_000 });
  await expect(form).toBeHidden();
});

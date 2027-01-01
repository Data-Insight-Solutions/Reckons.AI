import { test, expect, type Page } from '@playwright/test';
import { clearStorage } from './helpers';

/**
 * F333 — the choice on a kept source, and setting up AI from nothing.
 *
 * Ollama is played by the test, so each thing that can be wrong with it happens in turn: absent,
 * refusing this site, running with no model, then downloading one. No real model is contacted.
 */
type Fake = { state: 'off' | 'blocked' | 'empty' | 'ready'; pulled: string[]; chats: number };

async function fakeOllama(page: Page): Promise<Fake> {
  const fake: Fake = { state: 'off', pulled: [], chats: 0 };
  await page.route('http://localhost:11434/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (fake.state === 'off') return route.abort('connectionrefused');
    if (fake.state === 'blocked') {
      // What a browser sees: a read is refused, an opaque request goes through.
      const opaque = request.headers()['sec-fetch-mode'] === 'no-cors' || !request.headers()['origin'];
      return opaque ? route.fulfill({ status: 403, body: '' }) : route.abort('failed');
    }
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (path === '/api/tags') return route.fulfill({ headers, json: { models: fake.state === 'ready' ? [{ name: 'gemma3:4b', size: 3_400_000_000 }] : [] } });
    if (path === '/api/pull') {
      fake.pulled.push(request.postDataJSON().model);
      fake.state = 'ready';
      return route.fulfill({ headers, body: '{"status":"pulling","total":100,"completed":40}\n{"status":"success"}\n' });
    }
    if (path === '/api/chat') {
      fake.chats++;
      const content = JSON.stringify([{ subject: 'Harbor Ferry', predicate: 'leaves-from', object: 'Pier Nine', object_type: 'entity', confidence: 0.9, excerpt: 'harbor ferry leaves Pier Nine' }]);
      return route.fulfill({ headers, json: { message: { role: 'assistant', content }, done: true } });
    }
    return route.fulfill({ status: 404, headers, body: '' });
  });
  return fake;
}

async function start(page: Page) {
  await page.goto('/');
  await clearStorage(page);
  // Claude with no key: what a new install has. Nothing is ready to read a source.
  await page.addInitScript(() => localStorage.setItem('__reckons_test_backend__', 'claude'));
  await page.goto('/?add=source');
  const form = page.getByRole('form', { name: 'Add a source' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await form.getByLabel('Title').fill('Harbor memo');
  await form.getByLabel('Text').fill('The harbor ferry leaves Pier Nine at dawn.');
  await form.getByRole('button', { name: 'Add source' }).click();
}
const rows = (page: Page) => page.evaluate(async () => {
  const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
  const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
  return { statements: await db.statements.toArray(), sources: await db.sources.toArray() };
});

test('from no AI at all to a source read on this computer', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chrome', 'a phone is told this needs a computer, so there is no setup to walk through');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const fake = await fakeOllama(page);
  await start(page);
  const details = page.getByRole('region', { name: 'Source details' });
  await expect(details.getByText('No AI is set up yet.')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: info.outputPath('choice.png') });
  await details.getByRole('button', { name: 'Simplify with AI' }).click();

  await expect(page).toHaveURL(/\/settings\/local-ai\?source=/);
  const guide = page.getByRole('region', { name: 'Set up AI on your own computer' });
  await expect(guide.getByText('Ollama did not answer on this computer.')).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: info.outputPath('setup-off.png'), fullPage: true });

  // From here the page notices each change without a press.
  fake.state = 'blocked';
  await expect(guide.getByText('it does not accept this site yet')).toBeVisible({ timeout: 15_000 });
  await expect(guide.locator('code')).toContainText(new URL(page.url()).origin);
  await page.screenshot({ path: info.outputPath('setup-blocked.png'), fullPage: true });
  fake.state = 'empty';
  await expect(guide.getByText('Ollama is running')).toBeVisible({ timeout: 15_000 });
  await guide.getByRole('radio', { name: /^8 GB/ }).check();
  await page.screenshot({ path: info.outputPath('setup-model.png'), fullPage: true });
  await guide.getByRole('button', { name: /Download small/ }).click();
  await expect(guide.getByText('1 installed')).toBeVisible({ timeout: 15_000 });
  expect(fake.pulled).toEqual(['gemma3:4b']);

  await guide.getByRole('button', { name: 'Read this sample' }).click();
  await expect(guide.locator('.found')).toContainText('Harbor Ferry leaves from Pier Nine', { timeout: 15_000 });
  await guide.getByRole('button', { name: 'Use it to read my sources' }).click();
  await page.screenshot({ path: info.outputPath('setup-done.png'), fullPage: true });
  await guide.getByRole('link', { name: 'Go to “Harbor memo”' }).click();

  await expect(details.getByText('Ollama reads it on this computer.')).toBeVisible({ timeout: 15_000 });
  const before = fake.chats;
  await details.getByRole('button', { name: 'Simplify with AI' }).click();
  // The names are matched with a small model afterwards; declining it must not lose the reading.
  const notNow = page.getByRole('button', { name: /not now/i });
  await expect(async () => {
    if (await notNow.isVisible()) await notNow.click();
    await expect(page).toHaveURL(/\/review\?view=compare/, { timeout: 500 });
  }).toPass({ timeout: 30_000 });
  expect(fake.chats).toBeGreaterThan(before);
  const made = await rows(page);
  expect(made.sources).toHaveLength(1); // read in place, not added again
  expect(made.sources[0]).toMatchObject({ title: 'Harbor memo', extractionBackend: 'ollama' });
  expect(made.statements.length).toBeGreaterThan(0);
  expect(made.statements.every((s) => s.status === 'pending' && s.sourceId === made.sources[0].id)).toBe(true);
});

test('a source nobody has read is a document: no statements, entities or review', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fakeOllama(page);
  await start(page);
  const details = page.getByRole('region', { name: 'Source details' });
  await expect(details.getByText('The harbor ferry leaves Pier Nine at dawn.')).toBeVisible({ timeout: 15_000 });
  await expect(details.getByRole('heading', { name: 'Document', exact: true })).toBeVisible();
  await expect(details).not.toContainText(/statement|entit|passage|review|extract/i);
  await expect(page.locator('.source-option')).not.toContainText(/statement|entit/i);
  await page.screenshot({ path: info.outputPath('document.png') });
});

test('by hand turns AI off in the space, everywhere, until it is turned back on', async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const fake = await fakeOllama(page);
  await start(page);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const details = page.getByRole('region', { name: 'Source details' });
  await expect(nav.getByRole('button', { name: 'Analyze space' })).toBeVisible();
  await details.getByRole('button', { name: 'I’ll do it by hand' }).click();

  const form = details.getByRole('form', { name: 'Write a statement' });
  await expect(form).toBeVisible();
  await expect(details.getByText('AI is off in this space.')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Simplify with AI' })).toHaveCount(0);
  await expect(nav.getByRole('button', { name: 'Analyze space' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'reckon', exact: true })).toBeVisible(); // a meme or a PDF needs no AI
  await page.screenshot({ path: info.outputPath('by-hand.png') });

  // Every other way in keeps a document too, and says nothing about models.
  await page.goto('/ingest?mode=note');
  await page.getByTestId('ingest-title').fill('Kiln note');
  await page.getByTestId('ingest-text').fill('The kiln is fired on Fridays.');
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'use any LLM' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('by-hand-add.png') });
  await page.getByTestId('ingest-keep').click();
  await expect(details.getByText('The kiln is fired on Fridays.')).toBeVisible({ timeout: 20_000 });
  const kept = await rows(page);
  expect(kept.sources.map((s) => s.title).sort()).toEqual(['Harbor memo', 'Kiln note']);
  expect(kept.sources.every((s) => !s.extractionBackend)).toBe(true);
  expect(kept.statements).toEqual([]);

  // Shelly keeps her guides and loses her chat.
  await page.goto('/?shelly=learn&perspective=sources&layout=force');
  await expect(page.getByRole('tab', { name: 'learn' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('tab', { name: 'chat' })).toHaveCount(0);

  await page.goto('/settings/local-ai');
  await page.getByRole('button', { name: 'Turn AI on' }).click();
  await expect(nav.getByRole('button', { name: 'Analyze space' })).toBeVisible();
  await page.reload();
  await expect(nav.getByRole('button', { name: 'Analyze space' })).toBeVisible({ timeout: 20_000 });
  expect(fake.chats).toBe(0);
});

test('a reading that fails says so and keeps the source', async ({ page }) => {
  const fake = await fakeOllama(page);
  await start(page);
  await page.evaluate(async () => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
    await updateSettings({ ingestBackend: 'ollama' });
  });
  const details = page.getByRole('region', { name: 'Source details' });
  await details.getByRole('button', { name: 'Simplify with AI' }).click();
  await expect(details.getByRole('alert')).toContainText('the source is still here', { timeout: 20_000 });
  expect(fake.chats).toBe(0);
  const made = await rows(page);
  expect(made.sources).toHaveLength(1);
  expect(made.statements).toEqual([]);
});

test('choosing setup in the download question is not undone when the add finishes', async ({ page }) => {
  await page.goto('/');
  await clearStorage(page);
  await page.addInitScript(() => localStorage.setItem('__reckons_test_backend__', 'wasm'));
  await fakeOllama(page);
  await page.goto('/ingest');
  await page.getByTestId('ingest-title').fill('Kiln note');
  await page.getByTestId('ingest-text').fill('The kiln is fired on Fridays.');
  await page.getByTestId('ingest-submit').click();
  await expect(page.getByRole('button', { name: 'Not now, I’ll do it by hand' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Set up a better AI on your computer' }).click();
  await expect(page).toHaveURL(/\/settings\/local-ai/);
  await expect.poll(async () => (await rows(page)).sources.length).toBe(1);
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/settings\/local-ai/);
});

test('a Chrome with its own AI offers it, and it reads the source with nothing to install', async ({ page }, info) => {
  test.setTimeout(60_000);
  await fakeOllama(page);
  await page.addInitScript(() => {
    (globalThis as unknown as { LanguageModel: unknown }).LanguageModel = {
      availability: async () => 'downloadable',
      create: async () => ({
        prompt: async () => JSON.stringify([{ subject: 'harbor ferry', predicate: 'leaves from', object: 'Pier Nine', objectType: 'entity', confidence: 0.9 }]),
        destroy() {},
      }),
    };
  });
  await start(page);
  await expect(page.getByRole('region', { name: 'Source details' }).getByText('No AI is set up yet.')).toBeVisible({ timeout: 15_000 });
  await page.goto('/settings/local-ai');
  await page.getByText('Other ways to use AI').click();
  await page.screenshot({ path: info.outputPath('others.png'), fullPage: true });
  await page.getByRole('button', { name: 'The AI built into this Chrome' }).click();
  await expect(page).toHaveURL(/perspective=sources/);
  const before = await rows(page);
  expect(before.statements).toHaveLength(0);
  await page.getByRole('button', { name: /Harbor memo/ }).first().click();
  await page.getByRole('region', { name: 'Source details' }).getByRole('button', { name: 'Simplify with AI' }).click();
  await page.getByRole('button', { name: 'Not now' }).click({ timeout: 15_000 }); // the search model, not the reader
  await expect.poll(async () => (await rows(page)).statements.some((s) => s.o.value.toLowerCase().includes('pier'))).toBe(true);
});

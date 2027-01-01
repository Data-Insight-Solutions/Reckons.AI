import { test, expect, type Page } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * MATT, 2026-12-29: Reckon said "Shelly needs permission before showing your notes to a language model" and gave no
 * way to give it. The other Reckon tests use the mock backend, which needs no permission, so none could see it. This
 * one uses a real provider (Ollama) and answers its requests here, so no model runs.
 */
async function useOllama(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route('http://localhost:11434/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() !== 'POST') return route.fulfill({ headers, json: { models: [{ name: 'test-model' }] } });
    asked.push(route.request().postData() ?? '');
    const content = 'OVERVIEW\nA written plan from the test model.';
    return route.fulfill({ headers, json: { message: { role: 'assistant', content }, response: content, done: true, choices: [{ message: { role: 'assistant', content } }] } });
  });
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('kbase');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction('settings', 'readwrite'), store = tx.objectStore('settings');
      const get = store.get('main');
      get.onsuccess = () => store.put({ ...(get.result ?? {}), key: 'main', chatBackend: 'ollama', ollamaBaseUrl: 'http://localhost:11434', ollamaModel: 'test-model', aiUsageConsent: undefined });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  return asked;
}

async function toConfirm(page: Page) {
  // Reckon needs facts to work from, so open the Getting started example first.
  await page.goto('/');
  await page.getByRole('button', { name: /getting started/i }).first().click();
  await expect(page.locator('[data-graph-renderer][data-graph-ready="true"]')).toBeVisible({ timeout: 20_000 });
  await page.goto('/reckoning');
  await page.locator('textarea').first().fill('The club has no meeting place.');
  await page.locator('.btn-next').click();
  await page.locator('textarea').last().fill('Choose a meeting place by spring.');
  await page.getByRole('button', { name: /review/i }).click();
  await expect(page.getByTestId('generate-proposal')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(90_000); // it opens the 3D example first, which is slow on the phone profile
  await clearStorage(page);
  await waitForApp(page);
});

test('Reckon asks before a model sees the facts, where the person asked, and yes carries on', async ({ page }) => {
  const asked = await useOllama(page);
  await toConfirm(page);
  const ask = page.getByTestId('ai-permission');
  await expect(ask).toHaveCount(0); // not before the person asks for a proposal
  await page.getByTestId('generate-proposal').click();
  await expect(ask).toContainText('sends to Ollama at http://localhost:11434');
  await expect(page.getByText(/needs permission/i)).toHaveCount(0);
  expect(asked, 'nothing is sent before the answer').toHaveLength(0);

  await ask.getByRole('button', { name: 'Allow and generate' }).click();
  await expect(page.getByText('A written plan from the test model.').first()).toBeVisible({ timeout: 15_000 });
  expect(asked.length).toBeGreaterThan(0);
  await expect(ask).toHaveCount(0);
});

test('Not now sends nothing, and the answer can be changed in the same place', async ({ page }) => {
  const asked = await useOllama(page);
  await toConfirm(page);
  await page.getByTestId('generate-proposal').click();
  const ask = page.getByTestId('ai-permission');
  await ask.getByRole('button', { name: 'Not now' }).click();
  await expect(ask).toContainText('You said no');
  expect(asked).toHaveLength(0);
  await ask.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByText('A written plan from the test model.').first()).toBeVisible({ timeout: 15_000 });
});

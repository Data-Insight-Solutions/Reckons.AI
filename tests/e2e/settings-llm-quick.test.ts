import { test, expect } from '@playwright/test';
import { addPlugins, clearStorage, waitForApp } from './helpers';

/**
 * AI models (F334.2). Matt found configuring the LLM "painfully difficult", so one control still sets
 * every job; and he asked (2026-12-29) for "clear transparent sourcing of the AI models", so each
 * one says who makes it, where the text goes, what it costs and under what license.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('one choice gives every job to the same AI, says when a key is missing, and is kept', async ({ page }) => {
  await addPlugins(page, 'model-openai');
  await page.goto('/settings#s-choice');
  const all = page.getByTestId('one-for-all');
  await all.getByRole('combobox', { name: 'Use one AI for everything' }).selectOption('openai');
  await expect(all).toContainText('OpenAI needs a key first');

  await all.getByRole('link', { name: 'Add it' }).click();
  const card = page.getByTestId('provider-openai');
  await expect(card).toContainText('In use for: simplify sources, suggest improvements');
  await card.getByLabel('Key', { exact: true }).fill('sk-test-key');
  await card.getByLabel('Key', { exact: true }).blur();
  await expect(card).toContainText('A key is saved');

  await page.reload(); // the address still names it, so it opens again
  await expect(card.getByLabel('Key', { exact: true })).toHaveValue('sk-test-key');
  await page.goto('/settings#s-choice');
  await expect(all).not.toContainText('needs a key first');
  await page.goto('/settings#job-read');
  await expect(page.getByRole('combobox', { name: 'Who does “Simplify sources”' })).toHaveValue('openai');
});

test('every model says who makes it, where the text goes, its cost and its license', async ({ page }) => {
  for (const id of ['ollama', 'chrome-ai', 'wasm', 'claude', 'openai', 'gemini', 'openrouter', 'reckons']) {
    await page.goto(`/settings#s-${id}`);
    const card = page.getByTestId(`provider-${id}`);
    for (const term of ['Made by', 'Your text goes', 'Cost', 'License', 'Needs']) await expect(card.getByText(term, { exact: true })).toBeVisible();
  }
  await page.goto('/settings#s-claude');
  await expect(page.getByTestId('provider-claude').getByRole('link', { name: /What it does with your text/ })).toHaveAttribute('href', /anthropic|claude\.com/);
});

test('Ollama is described from its own answer, license included', async ({ page }) => {
  await page.route('http://localhost:11434/api/tags', (r) => r.fulfill({ json: { models: [{ name: 'tiny:1b', size: 1_300_000_000, capabilities: ['completion'] }] } }));
  await page.route('http://localhost:11434/api/show', (r) => r.fulfill({ json: { license: '\n  Apache License\n Version 2.0', details: { family: 'tiny', parameter_size: '1.2B', quantization_level: 'Q4_K_M' } } }));
  await page.goto('/settings#s-ollama');
  await expect(page.getByTestId('provider-ollama')).toContainText('tiny:1b tiny family, 1.2B, Q4_K_M, 1.3 GB on the disk, Apache License');
});

test('Ollama that does not answer is a warning with a way on', async ({ page }) => {
  await page.route('http://localhost:11434/**', (r) => r.abort());
  await page.goto('/settings#s-ollama');
  await expect(page.getByTestId('provider-ollama')).toContainText('did not answer');
});

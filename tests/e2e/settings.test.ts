import { test, expect, type Page } from '@playwright/test';
import { addPlugins, clearStorage, waitForApp } from './helpers';

/**
 * Settings (F334.4). Matt, 2026-12-29: "There will be some duplication of settings if split by those
 * two facets, but we need some text search and filtering options for settings, not a bunch of lengthy
 * tabs", then "we would want Settings to just list currently installed plugins" (F334.5). So: one page
 * with the core and what was added, found by typing or by two filters, changed where it is found.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

const EVERY_PLUGIN = ['mistral', 'github', 'google', 'indico', 'n8n', 'cameras', 'mesh-radio', 'phone', 'triple-check', 'tavily', 'voice', 'meshy', 'publishing',
  'model-ollama', 'model-chrome-ai', 'model-claude', 'model-openai', 'model-gemini', 'model-openrouter', 'model-reckons'];
const rows = (page: Page) => page.getByTestId('setting');
const row = (page: Page, id: string) => page.locator(`[data-setting="${id}"]`);
const search = (page: Page) => page.getByRole('searchbox', { name: 'Search settings' });

test('the gear opens one page with a search box and no tabs', async ({ page }) => {
  await page.goto('/review');
  const gear = page.locator('nav a[href="/settings"]').first();
  if (!(await gear.isVisible())) await page.getByRole('button', { name: /more/i }).first().click();
  await page.locator('a[href="/settings"]:visible').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(search(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Settings pages' })).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0); // groups first, so the page is short
  expect(await page.locator('[data-testid^="group-"]').count()).toBeGreaterThan(8);
});

test('typing finds a setting, and it is changed right there', async ({ page }) => {
  await page.goto('/settings');
  await search(page).fill('text size');
  await expect(rows(page).first()).toHaveAttribute('data-setting', 's-display');
  await rows(page).first().getByRole('button', { name: /Text size/ }).click();
  await page.getByRole('button', { name: 'large', exact: true }).click();
  await expect(row(page, 's-display').locator('.state')).toHaveText('large');

  await page.reload(); // the search is in the address, the choice in the space
  await expect(search(page)).toHaveValue('text size');
  await expect(row(page, 's-display').locator('.state')).toHaveText('large');

  await search(page).fill('zebra');
  await expect(page.getByText('No setting here matches.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(search(page)).toHaveValue('');
});

test('the two filters work alone and together', async ({ page }) => {
  await addPlugins(page, 'model-gemini', 'google', 'github');
  await page.goto('/settings');
  await page.getByTestId('facet-from').selectOption('google');
  await expect(row(page, 's-gemini')).toBeVisible();
  await expect(row(page, 's-google')).toBeVisible();
  await expect(row(page, 's-openai')).toHaveCount(0);
  await expect(page).toHaveURL(/from=google/);

  await page.getByTestId('facet-for').selectOption('backup');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toHaveAttribute('data-setting', 's-google');

  await page.goto('/settings?from=github');
  await expect(page.getByTestId('facet-from')).toHaveValue('github');
  await expect(row(page, 's-github')).toBeVisible();
});

test('a setting with two uses is listed under both, and only one copy is open', async ({ page }) => {
  await addPlugins(page, 'google');
  await page.goto('/settings');
  for (const g of ['read', 'backup']) await page.getByTestId(`group-${g}`).getByRole('button').first().click();
  const inRead = page.getByTestId('group-read').locator('[data-setting="s-google"]');
  const inBackup = page.getByTestId('group-backup').locator('[data-setting="s-google"]');
  await inRead.getByRole('button').first().click();
  await expect(inRead.getByRole('group')).toBeVisible();
  await inBackup.getByRole('button').first().click();
  await expect(inBackup.getByRole('group')).toBeVisible();
  await expect(inRead.getByRole('group')).toHaveCount(0);
  await expect(page.locator('#s-google')).toHaveCount(1);
});

test('arranged by who provides it, the groups are companies', async ({ page }) => {
  await addPlugins(page, 'model-claude');
  await page.goto('/settings');
  await page.getByTestId('arrange').selectOption('provider');
  await page.getByTestId('group-anthropic').getByRole('button').first().click();
  await expect(page.getByTestId('group-anthropic').locator('[data-setting="s-claude"]')).toBeVisible();
  await expect(page).toHaveURL(/by=provider/);
});

test('a key makes a service show under “only what is in use”', async ({ page }) => {
  await page.goto('/settings#s-github');
  const github = page.locator('#s-github');
  await expect(github.locator('input[type="password"]')).toBeInViewport();
  await github.locator('input[type="password"]').fill('test-token');
  await github.locator('input[type="password"]').blur();
  await expect(github.locator('.state')).toHaveText('set up');
  await page.goto('/settings');
  await page.getByTestId('facet-set').check();
  await expect(row(page, 's-github')).toBeVisible();
  await expect(row(page, 's-meshy')).toHaveCount(0);
});

test('older links open the setting they meant', async ({ page }) => {
  for (const [from, id] of [['/settings/models#s-claude', 's-claude'], ['/settings/integrations#s-tavily', 's-tavily'], ['/settings#s-chrome', 's-chrome-ai'], ['/settings/triple-check', 'triple-check']]) {
    await page.goto(from);
    await expect(page.locator(`#${id}`).getByRole('group').first(), from).toBeVisible();
    await expect(page.locator(`#${id}`), from).toBeInViewport();
  }
  await page.goto('/settings/turtle');
  await expect(page.getByTestId('facet-for')).toHaveValue('shelly');
});

test('only the core and what was added is listed; the rest is one link away', async ({ page }) => {
  await addPlugins(page, 'model-claude');
  await page.goto('/settings?q=key');
  await expect(row(page, 's-claude')).toBeVisible();
  await expect(row(page, 's-openai')).toHaveCount(0);
  await page.getByTestId('elsewhere').getByRole('link', { name: /OpenAI/ }).click();
  await expect(page.getByTestId('plugin-model-openai')).toBeInViewport();
  await page.getByTestId('plugin-model-openai').getByRole('button', { name: 'Add', exact: true }).click();
  await page.goto('/settings?q=key');
  await expect(row(page, 's-openai')).toBeVisible();
});

test('every setting opens without an error', async ({ page }) => {
  test.setTimeout(90_000);
  await addPlugins(page, ...EVERY_PLUGIN);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/settings?for=ai');
  for (const feature of await page.getByTestId('facet-for').locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean))) {
    await page.getByTestId('facet-for').selectOption(feature);
    for (const button of await rows(page).locator('> button').all()) {
      await button.click();
      const panel = page.locator('.panel');
      await expect(panel, await button.innerText()).toHaveCount(1);
      expect((await panel.innerText()).trim().length, await button.innerText()).toBeGreaterThan(10);
      expect(errors, await button.innerText()).toEqual([]);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('source refresh is saved, and reset puts it back', async ({ page }) => {
  await page.goto('/settings#s-refresh');
  await page.locator('#refresh-every').fill('45');
  await page.locator('#refresh-every').blur();
  await page.reload();
  await expect(page.locator('#refresh-every')).toHaveValue('45', { timeout: 8_000 });

  await page.goto('/settings#s-reset');
  await page.getByRole('button', { name: 'reset…' }).click();
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Yes, reset everything' }).click()]); // it reloads itself
  await page.goto('/settings?for=arrivals');
  await expect(row(page, 's-refresh').locator('.state')).toHaveText('off', { timeout: 10_000 });
});

test('the settings profile can be saved and brought in', async ({ page }) => {
  await page.goto('/settings#s-defaults');
  await expect(page.getByRole('button', { name: '↓ .json' })).toBeVisible();
  const importLabel = page.locator('label.btn').filter({ hasText: /import/i }).first();
  await expect(importLabel).toBeVisible();
  await expect(importLabel.locator('input[type="file"][accept=".json"]')).toBeAttached();
});

test('backup offers the exports', async ({ page }) => {
  await page.goto('/settings#s-backup');
  await expect(page.locator('#s-backup').getByRole('button', { name: '↓ .ttl' }).first()).toBeVisible();
  await expect(page.locator('#s-backup').getByRole('button', { name: '↓ .csv' })).toBeVisible();
});

test('voice features require an explicit opt-in', async ({ page }) => {
  await page.goto('/settings#shelly-hume');
  await expect(page.locator('#shelly-hume')).toContainText('Turn on voice first');
  await page.locator('#shelly-hume').getByRole('link', { name: 'voice' }).click();

  const optIn = page.getByRole('checkbox', { name: 'Enable voice features' });
  await expect(optIn).toBeVisible({ timeout: 8_000 });
  await expect(optIn).not.toBeChecked();
  await optIn.check();

  // Shelly's settings wait 500 ms before they are written.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Enable voice features' })).toBeChecked({ timeout: 8_000 });
});

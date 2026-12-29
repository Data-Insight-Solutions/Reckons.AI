import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * The "This space" page: display, refresh, defaults, backup. AI is in plugin-library and settings-llm-quick.
 */

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('this space holds display, backup and identity, and no AI setup', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'This space' })).toBeVisible({ timeout: 8_000 });
  for (const name of [/display/i, /source refresh/i, /backup/i, /identity/i]) await expect(page.getByRole('heading', { name }).first()).toBeVisible();
  await expect(page.getByText(/api key/i).filter({ has: page.locator('input') })).toHaveCount(0);
});

test('source refresh is saved, and reset puts it back', async ({ page }) => {
  await page.goto('/settings');
  await page.locator('#refresh-every').fill('45');
  await page.locator('#refresh-every').blur();
  await page.reload();
  await expect(page.locator('#refresh-every')).toHaveValue('45', { timeout: 8_000 });

  await page.getByRole('button', { name: 'reset…' }).click();
  await page.getByRole('button', { name: 'Yes, reset everything' }).click();
  await expect(page.locator('#refresh-every')).toHaveValue('0', { timeout: 10_000 });
});

test('settings profile export button is present', async ({ page }) => {
  await page.goto('/settings');

  // Scroll to My Defaults section
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  await expect(
    page.getByRole('button', { name: /\.json|export profile|↓/i }).first()
  ).toBeVisible({ timeout: 8_000 });
});

test('import profile button renders file input', async ({ page }) => {
  await page.goto('/settings');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  // "import…" is a <label class="btn ghost"> wrapping a hidden <input type="file">
  // The label may not be "visible" (ghost button with hidden input) — check attached instead
  const importLabel = page.locator('label.btn').filter({ hasText: /import/i }).first();
  await expect(importLabel).toBeVisible({ timeout: 8_000 });

  // The file input inside is display:none but should be attached to the DOM
  await expect(importLabel.locator('input[type="file"][accept=".json"]')).toBeAttached();
});

test('backup & export section shows export buttons', async ({ page }) => {
  await page.goto('/settings');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  await expect(page.getByText(/backup.*export|export.*backup/i).first()).toBeVisible({ timeout: 8_000 });
  await expect(page.getByRole('button', { name: /↓ \.ttl|clean export/i }).first()).toBeVisible({ timeout: 8_000 });
});

test('every settings page is reached from the row of tabs', async ({ page }) => {
  await page.goto('/settings');
  const tabs = page.getByRole('navigation', { name: 'Settings pages' });
  for (const name of ['plugins', 'AI models', 'this space', 'entity types', 'this device']) {
    await tabs.getByRole('link', { name, exact: true }).click();
    await expect(tabs.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page', { timeout: 8_000 });
  }
});

test('voice features require an explicit opt-in', async ({ page }) => {
  await page.goto('/settings/turtle');

  const optIn = page.getByRole('checkbox', { name: 'Enable voice features' });
  await expect(optIn).toBeVisible({ timeout: 8_000 });
  await expect(optIn).not.toBeChecked();
  await expect(page.getByRole('heading', { name: 'Hume.AI Voice Persona' })).toHaveCount(0);

  await optIn.check();
  await expect(page.getByRole('heading', { name: 'Hume.AI Voice Persona' })).toBeVisible();

  // Turtle settings intentionally debounce IndexedDB writes by 500 ms.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Enable voice features' })).toBeChecked({ timeout: 8_000 });
});

test('integrations page loads', async ({ page }) => {
  await page.goto('/settings/integrations');
  await expect(page.locator('h1, h2, section').first()).toBeVisible({ timeout: 8_000 });
});

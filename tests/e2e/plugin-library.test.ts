import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * The settings home (F334, on F296.1). Matt, 2026-12-29: "the plugin framework is core, core AI
 * features like ingest are a plugin that is optional, No AI mode is clear". Each test changes a
 * switch here and then looks at the screen it is supposed to change.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('the gear opens Plugins', async ({ page }) => {
  await page.goto('/review');
  const gear = page.locator('nav a[href="/settings/plugins"]').first();
  if (!(await gear.isVisible())) await page.getByRole('button', { name: /more/i }).first().click();
  await page.locator('a[href="/settings/plugins"]:visible').first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Plugins' })).toBeVisible();
});

test('No AI turns every job off, takes AI out of the other screens, and comes back', async ({ page }) => {
  await page.goto('/settings/plugins');
  const jobs = page.locator('[data-testid^="ai-feature-"]');
  await expect(jobs).toHaveCount(7);
  await page.getByTestId('ai-mode-off').check();
  for (const job of await jobs.all()) {
    await expect(job.getByRole('switch')).not.toBeChecked();
    await expect(job.getByRole('switch')).toBeDisabled();
    await expect(job).toContainText('Without it:'); // it still says how to do the job yourself
  }

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('AI is off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await page.goto('/settings/models');
  await expect(page.getByText('Not in use: AI is off in this space.')).toHaveCount(8);

  await page.goto('/settings/plugins');
  await expect(page.getByTestId('ai-mode-off')).toBeChecked(); // kept over a reload
  await page.getByTestId('ai-mode-on').check();
  await expect(page.getByTestId('ai-feature-read').getByRole('switch')).toBeChecked();
  await page.goto('/ingest?mode=note');
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('one job can be off while the rest stay on, and its own screen offers the way back', async ({ page }) => {
  await page.goto('/settings/plugins');
  await page.getByTestId('ai-feature-read').getByRole('switch').uncheck();
  await expect(page.getByTestId('ai-feature-chat').getByRole('switch')).toBeChecked();

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('“Simplify sources” is turned off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await expect(page.getByTestId('ingest-keep')).toBeVisible(); // keeping a source never needed it
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('the library filters, and warns about what each plugin needs', async ({ page }) => {
  await page.goto('/settings/plugins');
  const cards = page.locator('[data-testid^="plugin-card-"]');
  const compare = page.getByTestId('plugin-card-two-source-compare');
  await expect(compare).toBeVisible();
  const everything = await cards.count();
  expect(everything).toBeGreaterThan(15);

  await page.getByTestId('plugin-filter-text').fill('two-document');
  await expect(cards).toHaveCount(1);
  await expect(compare).toBeVisible();
  await page.getByTestId('plugin-filter-text').fill('');
  await page.getByTestId('plugin-chip-cloud').click();
  await expect(compare).toHaveCount(0);
  await expect(page.getByTestId('plugin-card-meshy')).toContainText('Needs a paid Meshy account and a key.');
  await expect(page.getByTestId('plugin-card-meshy')).toContainText('Sends: The description, to Meshy.');
  await page.getByTestId('plugin-chip-cloud').click();
  await expect(cards).toHaveCount(everything);

  const voice = page.getByTestId('plugin-card-voice');
  await expect(voice).toContainText('download of about 88 MB');
  await voice.getByText('Adds 2 packages').click();
  await expect(voice).toContainText('378 MB if you install the code yourself');
});

test('the two-document compare opens its form in place', async ({ page }) => {
  await page.goto('/settings/plugins');
  await page.getByTestId('plugin-open-two-source-compare').click();
  await expect(page.locator('[data-testid="cmp-name"]')).toBeVisible();
  await expect(page.locator('[data-testid="cmp-start"]')).toBeVisible();
  // the canvas link only appears after a run — nothing has run yet
  await expect(page.locator('[data-testid="cmp-link"]')).toHaveCount(0);
});

test('a key entered under Connections shows the plugin as set up', async ({ page }) => {
  await page.goto('/settings/plugins');
  const github = page.getByTestId('plugin-card-github');
  await expect(github.getByText('set up', { exact: true })).toHaveCount(0);
  await github.getByRole('link', { name: 'Set it up' }).click();
  await expect(page).toHaveURL(/integrations#s-github/);
  const field = page.locator('#s-github input');
  await field.fill('test-token');
  await field.blur();
  await expect(page.locator('#s-github')).toContainText('key saved');
  await page.goto('/settings/plugins');
  await expect(github.getByText('set up', { exact: true })).toBeVisible();
});

test('an old link into the settings page still arrives', async ({ page }) => {
  await page.goto('/settings#s-claude');
  await expect(page).toHaveURL(/\/settings\/models#s-claude$/);
  await expect(page.getByTestId('provider-claude')).toBeInViewport();
});

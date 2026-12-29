import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * The plugin gallery (F334, on F296.1) and the AI switches. Matt, 2026-12-29: the gallery "would need
 * to contain filter-able multitudes of providers and features", and "No AI mode is clear". Each
 * switch test changes it here and then looks at the screen it is supposed to change.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('No AI turns every job off, takes AI out of the other screens, and comes back', async ({ page }) => {
  await page.goto('/settings#ai-mode');
  await page.getByTestId('ai-mode-off').check();
  await page.goto('/settings/plugins?kind=job');
  const jobs = page.locator('[data-testid^="ai-feature-"]');
  await expect(jobs).toHaveCount(7);
  for (const job of await jobs.all()) {
    await expect(job.getByRole('switch')).not.toBeChecked();
    await expect(job.getByRole('switch')).toBeDisabled();
    await expect(job).toContainText('Without it:'); // it still says how to do the job yourself
  }

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('AI is off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await page.goto('/settings#s-ollama');
  await expect(page.getByText('Not in use: AI is off in this space.')).toBeVisible();

  await page.goto('/settings#ai-mode');
  await expect(page.getByTestId('ai-mode-off')).toBeChecked(); // kept over a reload
  await page.getByTestId('ai-mode-on').check();
  await expect(page.locator('#job-read .state')).not.toHaveText('off');
  await page.goto('/ingest?mode=note');
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('one job can be off while the rest stay on, and its own screen offers the way back', async ({ page }) => {
  await page.goto('/settings/plugins?kind=job');
  await page.getByTestId('ai-feature-read').getByRole('switch').uncheck();
  await expect(page.getByTestId('ai-feature-chat').getByRole('switch')).toBeChecked();

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('“Simplify sources” is turned off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await expect(page.getByTestId('ingest-keep')).toBeVisible(); // keeping a source never needed it
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('the gallery filters by provider, by use and by kind, and warns about what each part needs', async ({ page }) => {
  await page.goto('/settings/plugins');
  const cards = page.locator('main article');
  const compare = page.getByTestId('plugin-card-two-source-compare');
  await expect(compare).toBeVisible();
  const everything = await cards.count();
  expect(everything).toBeGreaterThan(30);

  await page.getByTestId('facet-text').fill('two-document');
  await expect(cards).toHaveCount(1);
  await expect(compare).toBeVisible();
  await page.getByTestId('facet-text').fill('');

  // One provider: its AI, the jobs it could do, and its other plugins.
  await page.getByTestId('facet-from').selectOption('google');
  for (const id of ['gallery-model-gemini', 'gallery-job-read', 'plugin-card-google']) await expect(page.getByTestId(id)).toBeVisible();
  await expect(compare).toHaveCount(0);
  await page.getByTestId('facet-for').selectOption('backup');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(cards).toHaveCount(everything);

  await page.getByTestId('gallery-kind').selectOption('model');
  await expect(cards).toHaveCount(8);
  await page.getByTestId('gallery-kind').selectOption('make');
  await expect(page.getByTestId('plugin-card-meshy')).toContainText('Needs a paid Meshy account and a key.');
  await expect(page.getByTestId('plugin-card-meshy')).toContainText('Sends: The description, to Meshy.');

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

test('a card opens its setting, and shows it as set up afterwards', async ({ page }) => {
  await page.goto('/settings/plugins');
  const github = page.getByTestId('plugin-card-github');
  await expect(github.getByText('set up', { exact: true })).toHaveCount(0);
  await github.getByRole('link', { name: 'Set it up' }).click();
  await expect(page).toHaveURL(/settings#s-github/);
  const field = page.locator('#s-github input');
  await field.fill('test-token');
  await field.blur();
  await expect(page.locator('#s-github')).toContainText('key saved');
  await page.goto('/settings/plugins');
  await expect(github.getByText('set up', { exact: true })).toBeVisible();
});

import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * The plugin library's first slice (F296.1). Matt, 2026-12-09: for the two-document compare,
 * "the plugin is required" — it ships only as a plugin in the library, never as a loose form.
 * One page lists every plugin; the text filter, the kind chips and the locality chips each narrow
 * it; opening the compare's card expands its two-document form in place. The cmp-link that opens
 * the canvas only exists after a real run, so this test stops at the form itself.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('the library page filters, and the two-document compare opens its form in place', async ({ page }) => {
  await page.goto('/settings/plugins');

  const cards = page.locator('[data-testid^="plugin-card-"]');
  const twoSourceCard = page.locator('[data-testid="plugin-card-two-source-compare"]');
  await expect(cards).toHaveCount(5);
  await expect(twoSourceCard).toBeVisible();

  // the text filter: only the two-document compare is about comparing two documents
  const textFilter = page.locator('[data-testid="plugin-filter-text"]');
  await textFilter.fill('compare');
  await expect(cards).toHaveCount(1);
  await expect(twoSourceCard).toBeVisible();

  // cleared, then the 'cloud' chip: the compare runs on this device, so it hides
  await textFilter.fill('');
  await expect(cards).toHaveCount(5);
  await page.locator('[data-testid="plugin-chip-cloud"]').click();
  await expect(cards).toHaveCount(2);
  await expect(twoSourceCard).toHaveCount(0);
  await expect(page.locator('[data-testid="plugin-card-publishing"]')).toBeVisible();
  await expect(page.locator('[data-testid="plugin-card-integrations"]')).toBeVisible();

  // chip off again, then open the compare: its two-document form expands here, in place
  await page.locator('[data-testid="plugin-chip-cloud"]').click();
  await expect(cards).toHaveCount(5);
  await page.locator('[data-testid="plugin-open-two-source-compare"]').click();
  await expect(page.locator('[data-testid="cmp-name"]')).toBeVisible();
  await expect(page.locator('[data-testid="cmp-start"]')).toBeVisible();
  // the canvas link only appears after a run — nothing has run yet
  await expect(page.locator('[data-testid="cmp-link"]')).toHaveCount(0);
});
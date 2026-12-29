/**
 * User Story: the JSON-LD and llms.txt exports (F69), opened from an old address on the one
 * settings page (F334.4).
 */
import { E2E_BASE } from '../../../scripts/lib/e2e-port';
import { test, expect } from '@playwright/test';
import { screenshotTo } from '../kb-seed';

const APP = E2E_BASE;

test('the old Publishing address opens the exports in Settings', async ({ page }) => {
  await page.goto(`${APP}/settings/publishing`);
  await expect(page.locator('#publishing')).toContainText('Exports for search engines and AI crawlers');
  await expect(page.getByRole('button', { name: /\.jsonld/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /llms\.txt/i })).toBeVisible();
  await screenshotTo(page, 'settings-publishing', '01-publishing');
});

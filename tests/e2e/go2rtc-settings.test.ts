import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * kb:camera-wall: the go2rtc address is set in Integrations settings. A refused address says why and
 * is not saved; an accepted one is normalized and survives a reload. Synthetic addresses only.
 */
test('the go2rtc address field refuses credentials and saves a plain address', async ({ page }) => {
  await clearStorage(page); await waitForApp(page);
  await page.goto('/settings/integrations', { waitUntil: 'domcontentloaded' });
  const input = page.getByTestId('go2rtc-base-input');
  await expect(input).toBeVisible({ timeout: 30_000 });

  await input.fill('http://user:pw@localhost:1984');
  await input.blur();
  await expect(page.getByRole('alert').filter({ hasText: 'Credentials stay in go2rtc' })).toBeVisible();

  await input.fill('http://localhost:1985/');
  await input.blur();
  await expect(page.getByRole('alert').filter({ hasText: 'Credentials stay in go2rtc' })).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('go2rtc-base-input')).toHaveValue('http://localhost:1985', { timeout: 30_000 });
});

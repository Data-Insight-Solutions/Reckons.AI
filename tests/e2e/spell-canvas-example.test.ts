import { test, expect } from '@playwright/test';
import { waitForApp } from './helpers';

// F314.2: the game is offered as an example on the About page and the landing page. It opens the
// game route, which creates its own four spaces; it never imports a copy the game would not read.
const enterSpace = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Enter space', exact: true });

test('the About page lists Spell Canvas and its card opens the game', async ({ page }) => {
  await page.goto('/about');
  const card = page.getByTestId('starter-card-spell-canvas');
  await expect(card).toContainText('Spell Canvas');
  await expect(card).toContainText('play →');
  await card.click();
  await page.waitForURL(/\/interact$/);
  await expect(enterSpace(page)).toBeVisible({ timeout: 30_000 });
});

test('/about?example=spell-canvas opens the game', async ({ page }) => {
  await page.goto('/about?example=spell-canvas');
  await page.waitForURL(/\/interact$/, { timeout: 20_000 });
  await expect(enterSpace(page)).toBeVisible({ timeout: 30_000 });
});

test('the landing page offers Spell Canvas and its card opens the game', async ({ page }) => {
  await page.goto('/');
  await waitForApp(page);
  const card = page.getByTestId('landing-example-spell-canvas');
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toContainText('Spell Canvas');
  await card.click();
  await page.waitForURL(/\/interact$/);
  await expect(enterSpace(page)).toBeVisible({ timeout: 30_000 });
});

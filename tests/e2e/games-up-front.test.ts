import { test, expect } from '@playwright/test';

/** Matt, 2026-12-31: games are a highlight on the welcome page and About, and the example spaces come before the explanations. */
test('games and example spaces come first, on the welcome page and on About', async ({ page }) => {
  test.setTimeout(90_000);
  const top = async (sel: string) => (await page.locator(sel).boundingBox())!.y;
  await page.goto('/about'); const games = page.locator('#play'); await expect(games.getByRole('link', { name: /^Fox adventure/ })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId(/^starter-card-/).first()).toBeVisible();
  const triple = (await page.getByRole('heading', { name: 'What is a Triple?' }).boundingBox())!.y; expect(await top('#play')).toBeLessThan(await top('#examples')); expect(await top('#examples')).toBeLessThan(triple);
  // On a phone the words of a card get the whole width, not a narrow column beside the button.
  await page.setViewportSize({ width: 390, height: 844 }); const card = page.getByTestId(/^starter-card-/).first(); const words = (await card.locator('.starter-info').boundingBox())!, all = (await card.boundingBox())!; expect(words.width).toBeGreaterThan(all.width * 0.6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.goto('/'); await page.getByTestId('landing-games').click({ timeout: 40_000 }); await expect(page).toHaveURL(/\/interact\?make=new/);
});

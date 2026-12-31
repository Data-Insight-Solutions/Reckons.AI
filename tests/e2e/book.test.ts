import { test, expect } from '@playwright/test';

/** The picture book maker (F294.11): plan and light are proved in book.test.ts; this proves that a person can make one and find it again. */
test('answers become a book that can be changed, found again and saved as a file', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/book'); await expect(page.locator('.picture[data-drawn=true]').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /A brave night/ }).click({ timeout: 40_000 });
  await page.getByLabel('Name').fill('Mo'); await page.getByRole('button', { name: /^Next/ }).click();
  await page.getByLabel('Who made it?').fill('Ana and Bo'); await page.getByRole('button', { name: 'Make my book' }).click();
  await page.waitForURL(/\/book\?kb=/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Mo and the little light' })).toBeVisible(); await expect(page.getByText('by Ana and Bo')).toBeVisible();
  await page.getByLabel('Next page').click(); await expect(page.getByText('1 of 8')).toBeVisible();
  await page.getByRole('button', { name: 'Change this page' }).click();
  await page.getByLabel('What does page 1 say?').fill('Mo had a plan.'); await page.getByRole('button', { name: 'Windy hill' }).click(); await page.getByRole('button', { name: 'Jumps' }).click();
  await expect(page.getByRole('img', { name: 'Mo. Jumps. Windy hill' })).toBeVisible(); await expect(page.getByText('Saved in this browser')).toBeVisible({ timeout: 20_000 });
  await page.reload(); await page.getByLabel('Next page').click({ timeout: 40_000 });
  await expect(page.locator('.text')).toHaveText('Mo had a plan.'); await expect(page.getByRole('img', { name: 'Mo. Jumps. Windy hill' })).toBeVisible();
  const file = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save as a file to send' }).click(); expect((await file).suggestedFilename()).toMatch(/\.html$/);
  await page.getByRole('link', { name: 'All books' }).click(); await expect(page.getByRole('link', { name: /Mo and the little light/ })).toBeVisible({ timeout: 40_000 });
  expect(errors).toEqual([]);
});

test('the example can be read without making anything', async ({ page }) => {
  test.slow(); await page.goto('/book?read=puddles'); await expect(page.getByRole('heading', { name: 'Bramble and the biggest puddle' })).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('ArrowRight'); await expect(page.getByText('1 of 8')).toBeVisible(); await page.keyboard.press('ArrowLeft'); await expect(page.getByText('Cover')).toBeVisible();
});

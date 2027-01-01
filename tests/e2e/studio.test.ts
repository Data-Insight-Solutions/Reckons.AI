import { test, expect, type Page } from '@playwright/test';
import { advertiseRunner, finishJob, jobRequests, linkRunner } from './synthetic-runner';

/** The studio (F294.10): which picture is chosen is proved in gallery.test.ts; this proves a person can look, choose, go back, and see the line of jobs. */
async function madeGame(page: Page) {
  test.setTimeout(180_000); await page.goto('/interact'); await page.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 40_000 });
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: /^Next/ }).click(); await page.getByRole('button', { name: 'Make my game' }).click();
  await page.getByRole('link', { name: /^Studio/ }).click({ timeout: 40_000 }); await expect(page.getByRole('heading', { name: 'Catch the golden moon', level: 1 })).toBeVisible({ timeout: 40_000 });
}

test('a made game shows what it holds, its pictures and its hardware, with nothing connected', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); await madeGame(page);
  await expect(page.getByTestId('studio-space')).toContainText(/Pictures\s*7/); await expect(page.getByTestId('studio-gallery').locator('.shelf')).toHaveCount(7); await expect(page.getByRole('button', { name: 'Make more' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Hardware' })).toBeVisible(); await expect(page.getByRole('heading', { name: 'Jobs' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /^Look at version 1 of rocket/ }).click(); await expect(page.getByRole('dialog', { name: 'Pictures of rocket' })).toContainText('1 of 1, in use'); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play', exact: true }).click(); await expect(page).toHaveURL(/\/claw\?kb=/); expect(errors).toEqual([]);
});

test('ask for four versions, choose one, change your mind, and keep it after a reload', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'a phone has no folder to connect');
  await madeGame(page); await advertiseRunner(page); await linkRunner(page);
  const moon = page.locator('.shelf[data-shelf="golden moon"]'), used = () => moon.locator('li[data-standing="used"] img').getAttribute('src'), first = await used();
  await moon.getByRole('button', { name: 'Make more' }).click({ timeout: 20_000 }); await moon.getByLabel('What should it look like?').fill('a moon of cheese'); await moon.getByRole('button', { name: 'Make 4', exact: true }).click();
  await expect.poll(async () => (await jobRequests(page)).length).toBe(4); const jobs = await jobRequests(page); expect(new Set(jobs.map((j) => (j as unknown as { seed: number }).seed)).size).toBe(4); for (const j of jobs) expect(j.prompt).toContain('a moon of cheese');
  await expect(moon.getByText('Drawing…')).toHaveCount(4); await expect(page.locator('ol li[data-state="queued"]')).toHaveCount(4);
  await finishJob(page, jobs[0].id, 'failed'); await expect(page.locator('ol li[data-state="failed"]')).toContainText('Synthetic generation failure', { timeout: 30_000 });
  for (const j of jobs.slice(1)) await finishJob(page, j.id, 'completed', false, true);
  await expect(moon.locator('li[data-standing="new"]')).toHaveCount(3, { timeout: 40_000 }); expect(await used()).toBe(first); await expect(moon.getByText('Drawing…')).toHaveCount(0);

  await moon.getByRole('button', { name: /^Look at version 2/ }).click(); const large = page.getByRole('dialog'); await page.keyboard.press('ArrowRight'); await expect(large).toContainText('3 of 4, new');
  const picked = await large.locator('img').getAttribute('src'); await large.getByRole('button', { name: 'Use it' }).click(); await expect(large).toContainText('1 of 4, in use'); await large.getByRole('button', { name: 'Close' }).click();
  expect(await used()).toBe(picked); await expect(moon.locator('li[data-standing="before"]')).toHaveCount(1);
  await moon.getByRole('button', { name: 'Put 2 new ones away' }).click(); await expect(moon.locator('li[data-standing="before"]')).toHaveCount(3); await expect(page.getByTestId('studio-space')).toContainText('Nothing waits for review.');
  await page.reload(); await expect(moon.locator('li[data-standing="used"]')).toHaveCount(1, { timeout: 40_000 }); expect(await used()).toBe(picked);
  await moon.locator('li').filter({ has: page.locator(`img[src="${first}"]`) }).getByRole('button', { name: 'Use it' }).click(); await expect.poll(used).toBe(first); await expect(moon.locator('li[data-standing="before"]')).toHaveCount(3);
});

test('an ordinary knowledge base has a studio too, one press from the list', async ({ page }) => {
  test.slow(); await page.goto('/kb'); await page.getByRole('link', { name: /^Studio · / }).first().click({ timeout: 40_000 }); await expect(page).toHaveURL(/\/studio/); await expect(page.getByText('There are no pictures yet.')).toBeVisible({ timeout: 40_000 }); await expect(page.getByRole('link', { name: 'Play', exact: true })).toHaveCount(0);
});

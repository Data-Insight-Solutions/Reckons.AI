import { test, expect, type Page } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * F336.1. Matt, 2026-12-29: "I want a video game, about 40% like this game, in these ways, and 60%
 * like this game in art style. That is a clear objective." The fox game's own space is the situation.
 * It opens with the three real games Matt named (2026-12-29); the two in here are made up.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

async function openFox(page: Page) {
  await page.goto('/about?example=fox-adventure');
  await page.waitForURL((u) => u.pathname === '/', { timeout: 20_000 });
  await page.goto('/reckoning');
  await page.getByTestId('started-reckonings').getByRole('link').first().click();
  await expect(page).toHaveURL(/r=fox/);
  await expect(page.getByTestId('target-picker')).toBeVisible({ timeout: 10_000 });
}

test('the fox game gets a target made of a statement and two weighted examples, and keeps it', async ({ page }) => {
  await openFox(page);
  await expect(page.getByTestId('target-picker').locator('input[type="checkbox"]:checked')).toHaveCount(1);

  // It opens with the games it really follows. Taken away here, to fill in others by hand.
  await expect(page.getByTestId('reference')).toHaveCount(3);
  await expect(page.getByTestId('reference').nth(0).getByLabel('Like what?')).toHaveValue('Tunic');
  await expect(page.getByTestId('reference').nth(1).getByLabel('Counts for')).toHaveValue('45');
  for (let left = 3; left > 0; left--) { await page.getByTestId('reference').first().getByRole('button', { name: 'Remove' }).click(); await expect(page.getByTestId('reference')).toHaveCount(left - 1); }
  await expect(page.getByTestId('target-entity').locator('option:checked')).toHaveText('Fox adventure');
  await page.getByTestId('add-reference').click();
  await page.getByTestId('add-reference').click();
  const [plays, looks] = [page.getByTestId('reference').nth(0), page.getByTestId('reference').nth(1)];
  const next = page.getByTestId('target-next');
  await expect(next).toBeDisabled(); // an unfinished example is said, not dropped
  await expect(plays).toContainText('Give it a name.');

  await plays.getByLabel('Like what?').fill('Example Climber');
  await expect(plays).toContainText('Say at least one way');
  await plays.getByLabel(/In which ways/).fill('You always see where to go next\nA missed jump costs a few seconds');
  await plays.getByLabel('Counts for').fill('40');
  await plays.getByLabel(/do you not want/).fill('Lives');
  await looks.getByLabel('Like what?').fill('Example Forest');
  await looks.getByLabel(/In which ways/).fill('Light comes from behind the trees');
  await expect(page.getByTestId('shares')).toContainText('Together that is 90%, so they count as 44% and 56%.');
  await looks.getByLabel('Counts for').fill('60');
  await expect(page.getByTestId('shares')).not.toContainText('Together');
  await next.click();

  const summary = page.locator('.confirm-preview');
  for (const line of ['This must be true: Fox adventure tried on a real tablet', 'This is about: Fox adventure', 'Be like "Example Forest" (60%) in these ways: Light comes from behind the trees.', 'Not wanted from it: Lives.']) await expect(summary).toContainText(line);

  await page.reload();
  await expect(plays.getByLabel('Like what?')).toHaveValue('Example Climber', { timeout: 10_000 });
  await expect(plays.getByLabel(/In which ways/)).toHaveValue('You always see where to go next\nA missed jump costs a few seconds');
  await expect(looks.getByLabel('Counts for')).toHaveValue('60');
  await expect(page.getByTestId('target-picker').locator('input[type="checkbox"]:checked')).toHaveCount(1);

  // A name this space already holds becomes a link to it; taking an example away really removes it.
  await looks.getByLabel('Like what?').fill('The bright glade');
  await expect(looks).toContainText('Linked to “The bright glade”');
  await plays.getByRole('button', { name: 'Remove' }).click();
  await next.click();
  await expect(summary).toContainText('Be like "The bright glade" (100%)'); // saved before this step shows
  await page.reload();
  await expect(page.getByTestId('reference')).toHaveCount(1, { timeout: 10_000 });
  await expect(page.getByTestId('reference')).toContainText('Linked to “The bright glade”');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('any version stands beside the example, and what a person says of it is kept', async ({ page }, info) => {
  const fetched: string[] = [];
  // The makers' pictures are never fetched in a test: a small drawing answers in their place.
  await page.route('https://img.itch.zone/**', (route) => { fetched.push(route.request().url()); return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="teal"/></svg>' }); });
  await openFox(page);
  const record = page.getByTestId('track-record'), versions = record.getByTestId('version'), way = record.getByTestId('way').first();
  await expect(versions).toHaveCount(9);
  await expect(versions.last()).toHaveAttribute('aria-pressed', 'true');
  const mine = record.getByTestId('version-picture');
  const drawn = () => mine.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0);
  await expect.poll(drawn).toBe(true);

  // Nothing is asked of the other game's site until the person says so.
  await record.getByRole('button', { name: /Evolving Islands/ }).click();
  expect(fetched).toEqual([]);
  await record.getByRole('button', { name: 'Show them from the web' }).click();
  await expect(record.getByAltText(/Evolving Islands, from its own page/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('track-record.png'), fullPage: true });

  const before = await mine.getAttribute('src');
  await versions.first().click();
  await expect(mine).not.toHaveAttribute('src', before!);
  await record.getByRole('button', { name: 'from the side' }).click();
  await expect(mine).toHaveAttribute('src', /v1-side/);
  await expect.poll(drawn).toBe(true);
  await way.getByRole('button', { name: 'Not yet' }).click();
  await expect(record.getByTestId('track-note')).toContainText('You have judged 1 of');
  await versions.last().click();
  await expect(way.getByRole('button', { name: 'Not yet' })).toHaveAttribute('aria-pressed', 'false');
  await way.getByRole('button', { name: 'Like it' }).click();
  await expect(way.getByRole('button', { name: 'Like it' })).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await record.getByRole('button', { name: /Evolving Islands/ }).click();
  await expect(way.getByRole('button', { name: 'Like it' })).toHaveAttribute('aria-pressed', 'true');
  await way.getByRole('button', { name: 'Nearly' }).click(); // changing one's mind replaces it
  await expect(way.getByRole('button', { name: 'Like it' })).toHaveAttribute('aria-pressed', 'false');
  await way.getByRole('button', { name: 'Nearly' }).click(); // and the same again takes it back
  await expect(record.getByTestId('track-note')).toContainText('You have judged 0 of');
  await versions.first().click();
  await expect(way.getByRole('button', { name: 'Not yet' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

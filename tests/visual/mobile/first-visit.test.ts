import { test, expect } from '@playwright/test';
import { screenshotTo } from '../kb-seed';
import { APP, contrast, declineModelDownload, horizontalOverflow, isUncovered, openGettingStarted, overlappingPairs } from '../first-visit-measure';

/**
 * The first visit on a phone (Pixel 7, 412×915, from the mobile project). Same questions as the
 * desktop file, asked where they are hardest to get right: Shelly is a bottom sheet, the source
 * list folds into a picker, and every target has to take a thumb.
 */

const SHOTS = 'first-visit-mobile';

test('the tour sheet keeps its link to Review on screen, uncovered and thumb-sized', async ({ page }) => {
  await openGettingStarted(page);
  const link = page.getByRole('link', { name: /3 facts wait for your decision in Review/ });
  await expect(link).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1_500); // let the mock tour's first message land and the sheet settle
  await link.scrollIntoViewIfNeeded();
  await expect.poll(() => isUncovered(link), { message: 'the Review link is covered by something' }).toBe(true);
  const box = (await link.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.height, 'touch target height').toBeGreaterThanOrEqual(44);
  expect(box.y + box.height, 'inside the screen').toBeLessThanOrEqual(vp.height);
  expect(box.x + box.width, 'inside the screen').toBeLessThanOrEqual(vp.width);
  expect(await contrast(link)).toBeGreaterThanOrEqual(4.5);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await screenshotTo(page, SHOTS, 'tour');
});

test('Sources: the picker lists the seven samples without overlap, and a document opens readable', async ({ page }) => {
  await openGettingStarted(page);
  const shelly = page.getByRole('dialog', { name: 'Shelly' });
  if (await shelly.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) {
    await page.keyboard.press('Escape');
    await expect(shelly).toBeHidden();
  }
  await page.getByRole('button', { name: 'Sources', exact: true }).click();
  await page.locator('.source-picker > summary').click();
  const rows = page.getByRole('checkbox', { name: /^Sample: / });
  await expect(rows).toHaveCount(7);
  expect(await overlappingPairs(rows), 'source rows drawn on top of each other').toBe(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await screenshotTo(page, SHOTS, 'sources-picker');
  const routeNotes = page.getByRole('checkbox', { name: /^Sample: route notes/ });
  if (!(await routeNotes.isChecked())) await routeNotes.check();
  await page.getByRole('button', { name: 'Inspect source Sample: route notes' }).click();
  const document = page.getByRole('region', { name: 'Source details' }).getByRole('region', { name: 'Source document' });
  await expect(document).toContainText('327 mi');
  const passage = document.getByText(/Alex's drive from San Francisco to Lake George/).first();
  await passage.scrollIntoViewIfNeeded();
  await expect(passage).toBeVisible();
  expect(await contrast(passage)).toBeGreaterThanOrEqual(4.5);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await screenshotTo(page, SHOTS, 'source-document');
});

test('Review: the count and the first decision are on screen and readable', async ({ page }) => {
  await openGettingStarted(page);
  await page.goto(`${APP}/review`);
  await declineModelDownload(page);
  const headline = page.getByText(/^\s*3 pending changes\s*$/i).first();
  await expect(headline).toBeVisible({ timeout: 20_000 });
  await headline.scrollIntoViewIfNeeded();
  await expect.poll(() => isUncovered(headline), { message: 'the count of waiting facts is covered' }).toBe(true);
  expect(await contrast(headline)).toBeGreaterThanOrEqual(4.5);
  // Review opens on one group at a time; its first decision has to be reachable without scrolling.
  const decide = page.getByRole('button', { name: /Confirm all/ }).first();
  await expect(decide).toBeVisible();
  await expect.poll(() => isUncovered(decide), { message: 'the first decision is covered' }).toBe(true);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  await screenshotTo(page, SHOTS, 'review');
});

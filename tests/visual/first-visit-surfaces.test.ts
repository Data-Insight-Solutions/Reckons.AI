import { test, expect } from '@playwright/test';
import { screenshotTo } from './kb-seed';
import { APP, contrast, declineModelDownload, horizontalOverflow, isUncovered, openGettingStarted, overlappingPairs } from './first-visit-measure';

/**
 * The first-visit surfaces of v0.2.5 and v0.2.6 — VISUAL, because their e2e tests prove the words
 * are on the page and say nothing about whether a person can see them.
 *
 * Getting started (F248) now arrives with sample sources and three facts left for the person; the
 * Sources view, the source document, the Review triage and the spaces map are what a first visit
 * shows. Each check below MEASURES what the browser painted — no sideways overflow, no element
 * covered by another, readable contrast, a touch-sized target — and saves the frame for a person
 * to look at (tests/visual/screenshots/first-visit/). Pixel snapshots are deliberately not used:
 * the graph moves, and a test that fails on every layout tick gets switched off.
 */

const SHOTS = 'first-visit';

test.describe('first visit, desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the tour ends at a visible, uncovered, touch-sized link to the person\'s first decision', async ({ page }) => {
    await openGettingStarted(page);
    const link = page.getByRole('link', { name: /3 facts wait for your decision in Review/ });
    await expect(link).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => isUncovered(link), { message: 'the Review link is covered by something' }).toBe(true);
    const box = (await link.boundingBox())!;
    expect(box.height, 'touch target height').toBeGreaterThanOrEqual(44);
    expect(box.x + box.width, 'inside the viewport').toBeLessThanOrEqual(1280);
    expect(await contrast(link), 'link text contrast').toBeGreaterThanOrEqual(4.5);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await screenshotTo(page, SHOTS, 'tour-1280');
  });

  test('Sources lists the samples without overlap, and the source document is readable', async ({ page }) => {
    await openGettingStarted(page);
    const shelly = page.getByRole('dialog', { name: 'Shelly' });
    if (await shelly.isVisible().catch(() => false)) await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Sources', exact: true }).click();
    const rows = page.getByRole('checkbox', { name: /^Sample: / });
    await expect(rows).toHaveCount(7);
    expect(await overlappingPairs(rows), 'source rows drawn on top of each other').toBe(0);
    const routeNotes = page.getByRole('checkbox', { name: /^Sample: route notes/ });
    if (!(await routeNotes.isChecked())) await routeNotes.check();
    await page.getByRole('button', { name: 'Inspect source Sample: route notes' }).click();
    const document = page.getByRole('region', { name: 'Source details' }).getByRole('region', { name: 'Source document' });
    await expect(document).toContainText('327 mi');
    const passage = document.getByText(/Alex's drive from San Francisco to Lake George/).first();
    await expect(passage).toBeVisible();
    expect(await contrast(passage), 'passage text contrast').toBeGreaterThanOrEqual(4.5);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await screenshotTo(page, SHOTS, 'sources-1280');
  });

  test('Review says the three facts are the person\'s to decide, readable and in view', async ({ page }) => {
    await openGettingStarted(page);
    await page.goto(`${APP}/review`);
    await declineModelDownload(page);
    const headline = page.getByText(/^\s*3 pending changes\s*$/i).first();
    await expect(headline).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => isUncovered(headline), { message: 'the count of waiting facts is covered' }).toBe(true);
    expect(await contrast(headline), 'headline contrast').toBeGreaterThanOrEqual(4.5);
    // Review opens on one group at a time; its first decision has to be reachable without scrolling.
    const decide = page.getByRole('button', { name: /Confirm all/ }).first();
    await expect(decide).toBeVisible();
    await expect.poll(() => isUncovered(decide), { message: 'the first decision is covered' }).toBe(true);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await screenshotTo(page, SHOTS, 'review-1280');
  });

  test('the spaces map draws the first space with nothing spilling sideways', async ({ page }) => {
    await openGettingStarted(page);
    await page.goto(`${APP}/kb`);
    const map = page.getByRole('group', { name: 'Map of your spaces and the leaps between them' });
    await expect(map).toBeVisible({ timeout: 20_000 });
    const box = (await map.boundingBox())!;
    expect(box.width * box.height, 'the map has area').toBeGreaterThan(10_000);
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    await screenshotTo(page, SHOTS, 'spaces-1280');
  });
});

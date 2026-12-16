import { test, expect } from '@playwright/test';

/**
 * F248: Getting started arrives with sample sources and a review history, so a first visit shows
 * provenance and review instead of an empty Sources view and an empty Review tab.
 */
for (const width of [1280, 390]) {
  test(`Getting started shows its sample sources, their passages, and three facts to review at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });

    await page.goto('/');
    await page.getByRole('button', { name: /getting started/i }).click();
    await expect(page.getByRole('group', { name: 'Graph perspective' })).toBeVisible({ timeout: 30_000 });
    // Shelly's tour ends at the person's first decision, with or without a model to run it (step 4).
    const shelly = page.getByRole('dialog', { name: 'Shelly' });
    const tourOpen = await shelly.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false);
    const panel = tourOpen ? shelly : page;
    await expect(panel.getByRole('link', { name: /3 facts wait for your decision in Review/ })).toBeVisible({ timeout: 15_000 });
    if (tourOpen) {
      await page.keyboard.press('Escape');
      await expect(shelly).toBeHidden();
    }

    // Sources: every sample is listed, and its text was kept, so it opens as a document.
    await page.getByRole('button', { name: 'Sources', exact: true }).click();
    await expect(page).toHaveURL(/perspective=sources/);
    if (width < 600) await page.locator('.source-picker > summary').click();
    await expect(page.getByRole('checkbox', { name: /^Sample: / })).toHaveCount(7);
    await expect(page.getByText(/Source details unavailable/)).toHaveCount(0);
    const routeNotes = page.getByRole('checkbox', { name: /^Sample: route notes/ });
    if (!(await routeNotes.isChecked())) await routeNotes.check();
    await page.getByRole('button', { name: 'Inspect source Sample: route notes' }).click();
    const details = page.getByRole('region', { name: 'Source details' });
    const document = details.getByRole('region', { name: 'Source document' });
    await expect(document).toContainText('327 mi');
    await expect(document).not.toContainText('was not kept');
    await page.screenshot({ path: testInfo.outputPath(`starter-sources-${width}.png`) });

    // F122.1.4: from a statement's Evidence, Open in source marks its quote in the document.
    const evidence = details.getByRole('region', { name: 'Evidence' }).filter({ has: page.getByRole('button', { name: 'Open in source' }) }).first();
    await evidence.scrollIntoViewIfNeeded();
    await evidence.getByRole('button', { name: 'Open in source' }).click();
    const mark = document.locator('.source-document-mark');
    await expect(mark).toHaveCount(1);
    await expect(mark).toBeInViewport({ ratio: 1 });
    const quoted = (await mark.textContent())?.trim() ?? '';
    expect(quoted.length).toBeGreaterThan(5);
    await expect(document.locator('.source-document-passage.open')).toHaveCount(1);
    if (process.env.JUMP_SHOT) await page.screenshot({ path: `${process.env.JUMP_SHOT}-${width === 1280 ? 'desktop' : 'phone'}.png` });

    // Review: the three facts the sample review left open are the person's first decision.
    await page.goto('/review');
    await page.getByTestId('follow-show-all').click();
    await expect(page.getByTestId('review-pending-count')).toHaveText(/\b3\b/, { timeout: 20_000 });
    // They are the person's to decide. A reviewing agent does not exist on a first visit.
    await expect(page.getByText(/3 to review — all of them yours to decide/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`starter-review-${width}.png`) });
    expect(errors).toEqual([]);
  });
}

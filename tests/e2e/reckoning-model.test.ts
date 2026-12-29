import { test, expect, type Page } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';
import { advertiseRunner, finishJob, jobRequests, linkRunner } from './synthetic-runner';

/**
 * F321.3: a 3D model as the goal of a Reckoning, end to end with a SYNTHETIC runner (no GPU job runs; the finished
 * model is a file from the repository). The item has a picture, so the model is made from it; the result waits on
 * the option with the model on show, and the item gets it only when the person keeps it.
 */
const ITEM = 'urn:kbase:concept/stone-turtle';

async function addItem(page: Page) {
  await page.evaluate(async (iri) => {
    const path = '/src/lib/stores/kb.svelte.ts';
    const kb = await import(/* @vite-ignore */ path);
    const row = (id: string, p: string, value: string) => ({
      id, s: { kind: 'iri', value: iri }, p: { kind: 'iri', value: p }, o: { kind: 'literal', value }, g: { kind: 'iri', value: 'urn:kbase:source/e2e' },
      sourceId: 'e2e', status: 'confirmed', confidence: 1, createdAt: 1, updatedAt: 1,
    });
    const rows = [row('e2e-label', 'http://www.w3.org/2000/01/rdf-schema#label', 'Stone turtle'), row('e2e-size', 'urn:kbase:predicate/size', 'as big as a loaf'),
      row('e2e-photo', 'urn:kbase:predicate/photo', '/generated/carved-turtle/image.webp')];
    await kb.persistSourceBatch({ id: 'e2e', title: 'Garden list', uri: 'note://e2e', kind: 'note', ingestedAt: 1 }, await kb.prepareStatementsForWrite(rows, 'e2e', { origin: 'manual' }));
  }, ITEM);
}
const itemRows = (page: Page) => page.evaluate(async (iri) => {
  const path = '/src/lib/stores/kb.svelte.ts';
  const kb = await import(/* @vite-ignore */ path);
  return kb.statements().filter((s: any) => s.s.value === iri && /glbModel|generated-asset/.test(s.p.value)).map((s: any) => ({ p: s.p.value.split(/[/#]/).pop(), o: s.o.value, status: s.status }));
}, ITEM);

test('a 3D model goal: pick the item, accept, and the model waits until it is kept', async ({ page }) => {
  test.setTimeout(90_000);
  await clearStorage(page);
  await waitForApp(page);
  await addItem(page);
  await page.goto('/reckoning');
  await advertiseRunner(page);
  await page.locator('[data-testid="situation-picker"]').getByText(/as big as a loaf/).click();
  await page.getByTestId('situation-next').click();
  await page.getByLabel('Make an asset').check();
  await page.getByLabel('3D model').check();
  await expect(page.getByTestId('target-next')).toBeDisabled();
  await page.getByTestId('model-item-picker').getByText('Stone turtle').click();
  await expect(page.getByTestId('model-pictures').locator('img')).toHaveCount(1);
  await page.getByTestId('target-next').click();
  await page.getByTestId('generate-proposal').click();
  const first = page.getByTestId('proposal-option').first();
  await expect(first).toContainText('Make it from the picture Stone turtle already has');
  await expect(page.getByTestId('proposal-option')).toHaveCount(4);

  await linkRunner(page);
  await expect.poll(() => page.evaluate(async () => {
    const path = '/src/lib/stores/generation-jobs.svelte.ts';
    return !!(await import(/* @vite-ignore */ path)).generationJobs.capabilities;
  }), { timeout: 15_000 }).toBe(true);
  await first.getByTestId('accept-option').click();
  await first.getByTestId('accept-confirm-yes').click();
  await expect(first.getByText('Accepted by you.')).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await jobRequests(page)).length).toBe(1);
  const [job] = await jobRequests(page);
  expect(job).toMatchObject({ stage: 'mesh', forEntity: ITEM });
  expect(job.pictureSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(job.parentId).toBeUndefined();

  await finishJob(page, job.id);
  const result = page.getByTestId('generated-result');
  await expect(result.locator('canvas')).toBeVisible({ timeout: 20_000 });
  const waiting = await itemRows(page);
  expect(waiting.map((r: any) => r.status)).toEqual(['pending', 'pending']);
  expect(waiting.find((r: any) => r.p === 'glbModel').o).toMatch(/^asset:model\/[0-9a-f]{32}\.glb$/);
  await result.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: test.info().outputPath('result.png') });

  // one decision keeps the model and everything written about it, and reaches the goal
  await page.getByTestId('keep-result').click();
  await expect(result).toContainText('You kept this 3D model.');
  expect((await itemRows(page)).map((r: any) => r.status)).toEqual(['confirmed', 'confirmed']);
  await expect(page.getByTestId('proposal-status')).toContainText('Completed');

  // and it is still there after a reload, read from this browser's own copy
  await page.reload();
  await expect(page.getByTestId('generated-result').locator('canvas')).toBeVisible({ timeout: 20_000 });
});

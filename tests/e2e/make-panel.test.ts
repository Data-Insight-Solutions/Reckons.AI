import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { advertiseRunner, finishJob, jobRequests, linkRunner } from './synthetic-runner';

/** The editor beside the space (F58.14) and the meme maker in it (F161): a story step, Reckoning and a link open the same one. */
test('a story step opens the meme maker, and the meme is kept in the space with what it means', async ({ page }) => {
  test.setTimeout(180_000); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 });
  await page.goto('/?story=&step=2'); const maker = page.locator('[data-output=meme]'); await expect(maker.getByText('From The new coffee machine')).toBeVisible({ timeout: 60_000 });
  await maker.getByRole('button', { name: /^The office got a new/ }).click(); await maker.getByRole('button', { name: 'Not this, but that' }).click();
  await maker.getByLabel('What do you want to say with it?').fill('Pressing every button'); await maker.getByRole('button', { name: 'Make the meme' }).click();
  await expect(maker.getByRole('img', { name: /The office got a new coffee machine.* \/ Pressing every button/ })).toBeVisible();
  await maker.getByLabel('What you want', { exact: true }).fill('Tea, then'); await maker.getByRole('button', { name: 'Keep it in this space' }).click(); await expect(maker.getByRole('button', { name: 'Kept in this space' })).toBeVisible({ timeout: 20_000 });
  await maker.getByLabel('What you want', { exact: true }).fill('Just tea'); await maker.getByRole('button', { name: 'Keep the changes' }).click(); await expect(maker.getByRole('button', { name: 'Kept in this space' })).toBeVisible({ timeout: 20_000 });
  await page.goto('/?make=meme'); await maker.getByRole('button', { name: /Just tea/ }).click({ timeout: 40_000 }); await expect(maker.getByLabel('What you want', { exact: true })).toHaveValue('Just tea');
  // The other person opens the file on the page for memes and sees the picture first, the meaning one tap away.
  await maker.getByRole('button', { name: 'Send it with what it is about' }).click(); const file = page.waitForEvent('download'); await maker.getByRole('button', { name: 'Save the file' }).click({ timeout: 40_000 }); const path = await (await file).path();
  await page.goto('/meme'); await page.locator('input[type=file][accept*=html]').setInputFiles({ name: 'meme.html', mimeType: 'text/html', buffer: readFileSync(path) });
  await expect(page.getByRole('img', { name: /Just tea/ })).toBeVisible({ timeout: 20_000 }); await expect(page.getByText('Pressing every button')).toBeHidden(); await page.getByText('What this is about').click(); await expect(page.getByText('Pressing every button')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Reckoning opens the same editor for every kind of output', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 });
  await page.goto('/reckoning'); const outputs = page.getByRole('navigation', { name: 'What should come out?' }); await outputs.getByRole('link', { name: 'Picture book' }).click({ timeout: 40_000 });
  const book = page.locator('[data-output=book]'); await book.getByRole('button', { name: /A brave night/ }).click({ timeout: 40_000 }); await expect(book.getByText('Page 1 of 8')).toBeVisible({ timeout: 40_000 });
  await book.getByLabel('What does page 1 say?').fill('Once more.'); await expect(book.getByText('Saved', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel('What to make').selectOption('game'); await page.locator('[data-output=game]').getByRole('button', { name: 'Start' }).click(); await expect(page.locator('[data-output=game]').getByRole('region', { name: 'Questions' })).toBeVisible({ timeout: 20_000 }); await expect.poll(() => page.url()).toContain('make=game');
  await page.getByRole('button', { name: 'Close the maker', exact: true }).click(); await expect(page.locator('[data-output]')).toHaveCount(0); await expect.poll(() => page.url()).not.toContain('make=');
});

test('a 3D model is made by way of a picture, and only the finished shape is offered to the selected thing', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 }); await page.goto('/?make=model&sel=i:urn:kbase:concept/coffee-machine'); const maker = page.locator('[data-output=model]'); await expect(maker.getByText('From The new coffee machine')).toBeVisible({ timeout: 40_000 });
  await advertiseRunner(page); await linkRunner(page); await maker.getByLabel('What thing should it be?').fill('A round copper coffee machine'); const draw = maker.getByRole('button', { name: 'Draw it first' }); await expect(draw).toBeEnabled({ timeout: 20_000 }); await draw.click();
  await expect.poll(async () => (await jobRequests(page)).length, { timeout: 15_000 }).toBe(1); const [first] = await jobRequests(page) as { id: string; stage: string; prompt: string; forEntity?: string }[]; expect(first.stage).toBe('image'); expect(first.prompt).toContain('plain white background'); expect(first.forEntity).toBeUndefined(); await finishJob(page, first.id);
  await maker.getByRole('button', { name: 'Make this one 3D' }).click({ timeout: 20_000 }); await expect.poll(async () => (await jobRequests(page)).length, { timeout: 15_000 }).toBe(2); const shape = (await jobRequests(page) as { id: string; stage: string; parentId?: string; forEntity?: string }[]).find((r) => r.stage === 'splat')!; expect(shape.parentId).toBe(first.id); expect(shape.forEntity).toBe('urn:kbase:concept/coffee-machine'); await finishJob(page, shape.id);
  await expect(maker.getByRole('region', { name: 'The 3D object' })).toBeVisible({ timeout: 30_000 }); await maker.getByRole('button', { name: 'Keep this object' }).click(); await expect(maker.getByText('Kept. You can find it here again later.')).toBeVisible();
});

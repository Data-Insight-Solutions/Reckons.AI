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
  await page.goto('/reckoning'); const outputs = page.getByRole('navigation', { name: 'What should come out?' }); await outputs.getByRole('button', { name: /Make something new/ }).click({ timeout: 40_000 });
  // Nothing is connected: what needs a plugin is apart, and names it.
  await expect(outputs.locator('[data-ready=true]')).toHaveCount(6); await expect(outputs.locator('[data-type=video][data-ready=false]')).toContainText('Video on this computer, not connected');
  await outputs.getByRole('link', { name: /^Picture book/ }).click();
  const book = page.locator('[data-output=book]'); await book.getByRole('button', { name: /A brave night/ }).click({ timeout: 40_000 }); await expect(book.getByText('Page 1 of 8')).toBeVisible({ timeout: 40_000 });
  await book.getByLabel('What does page 1 say?').fill('Once more.'); await expect(book.getByText('Saved', { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /^Making: Picture book/ }).click(); await page.locator('[data-output] .choose').getByRole('button', { name: /^Game/ }).click(); await page.locator('[data-output=game]').getByRole('button', { name: 'Start' }).click(); await expect(page.locator('[data-output=game]').getByRole('region', { name: 'Questions' })).toBeVisible({ timeout: 20_000 }); await expect.poll(() => page.url()).toContain('make=game');
  await page.getByRole('button', { name: 'Close the maker', exact: true }).click(); await expect(page.locator('[data-output]')).toHaveCount(0); await expect.poll(() => page.url()).not.toContain('make=');
});

test('a 3D model is made by way of a picture, and only the finished shape is offered to the selected thing', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 }); await page.goto('/?make=model&sel=i:urn:kbase:concept/coffee-machine'); const maker = page.locator('[data-output=model]'); await expect(maker.getByText('From The new coffee machine')).toBeVisible({ timeout: 40_000 });
  await advertiseRunner(page); await linkRunner(page); await maker.getByRole('button', { name: 'Make a new one' }).click(); await maker.getByLabel('What thing should it be?').fill('A round copper coffee machine'); const draw = maker.getByRole('button', { name: 'Draw it first' }); await expect(draw).toBeEnabled({ timeout: 20_000 }); await draw.click();
  await expect.poll(async () => (await jobRequests(page)).length, { timeout: 15_000 }).toBe(1); const [first] = await jobRequests(page) as { id: string; stage: string; prompt: string; forEntity?: string }[]; expect(first.stage).toBe('image'); expect(first.prompt).toContain('plain white background'); expect(first.forEntity).toBeUndefined(); await finishJob(page, first.id);
  await maker.getByRole('button', { name: 'Make this one 3D' }).click({ timeout: 20_000 }); await expect.poll(async () => (await jobRequests(page)).length, { timeout: 15_000 }).toBe(2); const shape = (await jobRequests(page) as { id: string; stage: string; parentId?: string; forEntity?: string }[]).find((r) => r.stage === 'splat')!; expect(shape.parentId).toBe(first.id); expect(shape.forEntity).toBe('urn:kbase:concept/coffee-machine'); await finishJob(page, shape.id);
  await expect(maker.getByRole('region', { name: 'The 3D object' })).toBeVisible({ timeout: 30_000 }); await maker.getByRole('button', { name: 'Keep this object' }).click(); await expect(maker.getByText('Kept. You can find it here again later.')).toBeVisible();
});

test('a PDF starts from the accepted facts of the selected thing, and leaves those facts alone', async ({ page }) => {
  test.setTimeout(120_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 }); await page.addInitScript(() => { window.print = () => {}; });
  await page.goto('/?make=pdf&sel=i:urn:kbase:concept/coffee-machine'); const maker = page.locator('[data-output=pdf]'); await expect(maker.getByLabel('Title')).toHaveValue('The new coffee machine', { timeout: 40_000 });
  const text = maker.getByLabel('What it says'); await expect(text).toHaveValue(/office got a new/); await text.fill('# Plan\n- <b>Tea</b> first'); await maker.getByRole('button', { name: 'Save as PDF or print' }).click();
  const paper = page.frameLocator('iframe[title="The document, for printing"]'); await expect(paper.getByRole('heading', { name: 'Plan' })).toBeAttached(); await expect(paper.getByText('<b>Tea</b> first')).toBeAttached();
  await maker.getByRole('button', { name: 'Undo my changes' }).click(); await expect(text).toHaveValue(/office got a new/);
});

test('a type that nothing can make yet says what to connect, and becomes ready when that is there', async ({ page }) => {
  test.setTimeout(150_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 }); await page.goto('/?make=video'); const maker = page.locator('[data-output=video]'), needs = maker.getByRole('region', { name: 'What this needs' });
  await expect(needs.getByRole('link', { name: 'Pictures on this computer' })).toBeVisible({ timeout: 40_000 }); await expect(needs).toContainText('needs your own computer');
  await advertiseRunner(page); await linkRunner(page); await expect(needs).toHaveCount(0, { timeout: 20_000 }); await maker.getByLabel('What does the clip show?').fill('A lighthouse'); await maker.getByRole('button', { name: 'Draw it first' }).click();
  await expect.poll(async () => (await jobRequests(page)).length, { timeout: 15_000 }).toBe(1); await finishJob(page, (await jobRequests(page))[0].id);
  const go = maker.getByRole('button', { name: 'Make the clip' }); await expect(go).toBeDisabled({ timeout: 20_000 }); await maker.getByLabel('What should move?').fill('The light turns'); await go.click();
  await expect.poll(async () => (await jobRequests(page)).find((r) => r.stage === 'video')?.prompt, { timeout: 15_000 }).toBe('The light turns');
  await page.goto('/settings/plugins?makes=video'); await expect(page.getByTestId('facet-makes')).toHaveValue('video'); await expect(page.locator('article.plugin')).toHaveCount(2, { timeout: 20_000 });
});

test('making starts in Reckoning, not among the filters, and keeps the selected thing', async ({ page }) => {
  test.setTimeout(120_000); await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 });
  await page.goto('/?make=&sel=i:urn:kbase:concept/coffee-machine'); const reckon = page.getByRole('button', { name: /Reckon with these/ }); await expect(reckon).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('.overlay-group').first()).toBeAttached(); await expect(page.locator('.overlay-group', { hasText: 'something new' })).toHaveCount(0);
  await reckon.click(); const outputs = page.getByRole('navigation', { name: 'What should come out?' }); await outputs.getByRole('button', { name: /Make something new/ }).click({ timeout: 40_000 });
  await outputs.getByRole('link', { name: /^Meme/ }).click(); await expect(page.locator('[data-output=meme]').getByText('From The new coffee machine')).toBeVisible({ timeout: 40_000 });
});

import { pathToFileURL } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { advertiseRunner, finishJob, jobRequests, linkRunner } from './synthetic-runner';

/** The game maker (F294.9): the answers and the rules are proved in plan.test.ts; this proves a person gets from the first question to playing. */
const next = (page: Page) => page.getByRole('button', { name: /^Next/ }).click();
async function start(page: Page) {
  test.slow(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/interact'); await page.getByRole('button', { name: 'Start', exact: true }).click({ timeout: 40_000 }); return errors;
}

test('questions to game: made, played, sent as a file that plays by itself, changed, and found again', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const errors = await start(page), asks = page.locator('.asks');
  await page.getByRole('button', { name: /^Catch and carry/ }).click(); await expect(asks).toHaveAttribute('data-question', 'place');
  await page.getByRole('button', { name: 'Under the sea' }).click(); await expect(asks).toHaveAttribute('data-question', 'things');
  await page.getByLabel('Thing 1, the lightest', { exact: true }).fill('boat'); await page.getByLabel('Emoji for Thing 1, the lightest').fill('⛵'); await next(page);
  await page.getByLabel('The prize', { exact: true }).fill('sunken bell');
  // Back and forth keeps what was said.
  await page.getByRole('button', { name: 'Back', exact: true }).click(); await expect(page.getByLabel('Thing 1, the lightest', { exact: true })).toHaveValue('boat'); await next(page); await next(page);
  await page.getByRole('button', { name: /^Little kids/ }).click();
  await expect(asks.locator('.so')).toContainText('A claw game on a coral reef, for little kids. You win the sunken bell.');
  await page.reload(); // the answers survive it
  await expect(asks.locator('.so')).toContainText('sunken bell', { timeout: 40_000 }); for (let i = 0; i < 5; i++) await next(page);
  await page.getByLabel('Like what?').fill('A quiet film'); await page.getByLabel(/What do you like about it/).fill('slow light'); await next(page);
  await page.getByLabel('Name', { exact: true }).fill('Bell hunt'); await page.getByRole('button', { name: 'Make my game' }).click();

  await expect(page.getByRole('heading', { name: 'Bell hunt' })).toBeVisible({ timeout: 40_000 }); expect(new URL(page.url()).searchParams.get('kb')).toBeTruthy();
  await page.getByRole('link', { name: 'Play', exact: true }).click(); await expect(page).toHaveURL(/\/claw\?kb=/);
  const dialog = page.getByRole('dialog', { name: 'Bell hunt' }); await dialog.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 }); await expect(dialog).toBeHidden();
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'aim'); await expect(page.locator('.hint')).toBeVisible(); await expect(page.getByRole('img', { name: /^sunken bell/ }).first()).toBeAttached(); await expect(page.locator('.board')).toContainText('Warming up');

  // Sent as a file, it plays from disk with the network off, and can be opened here again to change it.
  await page.goBack(); await page.getByRole('button', { name: 'Send it' }).click({ timeout: 40_000 }); const saving = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save the file' }).click({ timeout: 60_000 }); const file = info.outputPath('bell-hunt.html'); await (await saving).saveAs(file);
  const away = await browser.newContext({ offline: true }), alone = await away.newPage(), asked: string[] = []; alone.on('pageerror', (e) => errors.push(e.message)); alone.on('request', (r) => { if (!/^(file|data|blob):/.test(r.url())) asked.push(r.url()); });
  await alone.goto(pathToFileURL(file).href); const told = alone.getByRole('dialog', { name: 'Bell hunt' }); await expect(told.getByRole('link', { name: 'Change this game in Reckons.AI' })).toHaveAttribute('href', /\/interact$/, { timeout: 60_000 });
  await told.getByRole('button', { name: 'Play', exact: true }).click({ timeout: 60_000 }); await expect(alone.locator('main')).toHaveAttribute('data-phase', 'aim'); await expect(alone.getByRole('img', { name: /^sunken bell/ }).first()).toBeAttached(); expect(asked).toEqual([]); await away.close();
  await page.goto('/interact'); await page.getByLabel('Open a game somebody sent you').setInputFiles(file); await expect(page.getByText('Bell hunt').first()).toBeVisible({ timeout: 40_000 });

  // One changed answer changes the game.
  await page.goto('/interact'); await page.getByRole('link', { name: 'Change it' }).click({ timeout: 40_000 }); await page.getByRole('button', { name: 'Change my answers' }).click({ timeout: 40_000 });
  await page.getByRole('button', { name: /^Aim and kick/ }).click(); for (let i = 0; i < 5; i++) await next(page); await page.getByRole('button', { name: 'Save my changes' }).click();
  await expect(page.getByRole('heading', { name: 'Bell hunt' })).toBeVisible(); await expect(page.locator('header p')).toContainText('A soccer shootout on a coral reef');
  await page.getByRole('link', { name: 'Play', exact: true }).click(); await expect(page).toHaveURL(/\/soccer\?kb=/); await expect(page.getByRole('dialog', { name: 'Bell hunt' })).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('a photo from the device becomes the place, and stays in the browser', async ({ page }) => {
  const away: string[] = []; page.on('request', (r) => { if (r.method() !== 'GET') away.push(r.url()); });
  await start(page); await page.getByRole('button', { name: /^Aim and kick/ }).click();
  await page.locator('input[type=file]').setInputFiles('static/assets/maker/farm-view.webp');
  await expect(page.locator('.so')).toContainText('in a place of your own'); await expect(page.locator('.face img')).toHaveAttribute('src', /^data:image\/(webp|jpeg);base64,/);
  await page.locator('input[type=file]').setInputFiles({ name: 'not.png', mimeType: 'image/png', buffer: Buffer.from('nothing') }); await expect(page.getByRole('alert')).toContainText('cannot open that file');
  expect(away).toEqual([]);
});

test('the four games are there to play, and an old link to the spell game still opens it', async ({ page }) => {
  test.slow(); await page.goto('/interact');
  for (const [name, href] of [['Fox adventure', '/fox'], ['Soccer shootout', '/soccer'], ['Candy claw', '/claw'], ['Spell Canvas', '/spells']]) await expect(page.locator(`a[href="${href}"]`).filter({ hasText: name })).toBeVisible({ timeout: 40_000 });
  await expect(page.locator('.game .by')).toHaveText(['Made by Aspen Roe and Matthew Roe', 'Made by Orion Roe', 'Made by Skylar Roe', 'Made by Aspen Roe and Matthew Roe']);
  await page.goto('/interact?lesson=easy'); await expect(page).toHaveURL(/\/spells\?lesson=easy/, { timeout: 40_000 });
  await page.goto('/claw?kb=not-here'); await expect(page.getByText('That game is not in this browser')).toBeVisible({ timeout: 60_000 }); await expect(page.locator('main')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
});

test('a picture drawn by this computer waits for a yes, and then is the prize', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'a phone has no folder to connect');
  test.setTimeout(180_000); await start(page); for (let i = 0; i < 6; i++) await next(page); await page.getByRole('button', { name: 'Make my game' }).click(); await expect(page.getByRole('heading', { name: 'Catch the golden moon' })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: 'Draw a new one' })).toHaveCount(0); await advertiseRunner(page); await linkRunner(page);
  const prize = page.locator('main li').filter({ hasText: 'golden moon' }), shown = () => prize.locator('.face img').getAttribute('src'), before = await shown();
  const ask = async (words: string) => { await prize.getByRole('button', { name: 'Draw a new one' }).click({ timeout: 20_000 }); await prize.getByLabel('What should it look like?').fill(words); const had = (await jobRequests(page)).map((j) => j.id); await prize.getByRole('button', { name: 'Draw it' }).click(); await expect.poll(async () => (await jobRequests(page)).length).toBe(had.length + 1); const job = (await jobRequests(page)).find((j) => !had.includes(j.id))!; expect(job.prompt).toContain(words); await finishJob(page, job.id); };
  await ask('a silver moon'); await prize.getByRole('button', { name: 'No', exact: true }).click({ timeout: 30_000 }); await expect(prize.locator('.new')).toHaveCount(0); expect(await shown()).toBe(before);
  await ask('a moon of cheese'); await expect(prize.locator('.new img')).toBeVisible({ timeout: 30_000 }); expect(await shown()).toBe(before);
  await prize.getByRole('button', { name: 'Use it' }).click(); await expect.poll(shown).toMatch(/^data:image\/webp;base64,/); await expect(prize.locator('.new')).toHaveCount(0);
  await page.getByRole('link', { name: 'Play', exact: true }).click(); await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src', /^data:image\/webp/, { timeout: 60_000 });
});

test('a link to one kind of game starts that kind', async ({ page }) => {
  await page.goto('/interact?make=soccer'); await expect(page.locator('.asks .so')).toContainText('soccer shootout', { timeout: 40_000 });
});

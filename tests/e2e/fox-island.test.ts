import { test, expect, type Page } from '@playwright/test';

/** The fox game (F316): the rules are proved in island.test.ts and game.test.ts; this proves a person can reach them. */
const place = (page: Page) => page.locator('main').evaluate((m) => ({ x: Number((m as HTMLElement).dataset.x), z: Number((m as HTMLElement).dataset.z) }));
async function open(page: Page) {
  test.slow(); // a machine without a graphics card draws a few pictures a second, and the walk takes as long as it takes
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/fox/island'); // the island's first address still leads to it
  await expect(page).toHaveURL(/\/fox\?view=bird/);
  await expect(page.getByRole('status')).toHaveText('Sand. Salt wind. Nobody else here.');
  await expect(page.locator('main')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 }); // the words come before the controls do
  return errors;
}
/** Walks with the arrow keys, looking where it is after each short press. */
async function walkTo(page: Page, x: number, z: number, until = async () => false) {
  await expect(async () => {
    if (await until()) return;
    const at = await place(page), dx = x - at.x, dz = z - at.z, keys = [];
    if (Math.abs(dx) > 0.3) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
    if (Math.abs(dz) > 0.3) keys.push(dz > 0 ? 'ArrowDown' : 'ArrowUp');
    for (const k of keys) await page.keyboard.down(k);
    if (keys.length) await page.waitForTimeout(Math.min(300, Math.max(60, Math.max(Math.abs(dx), Math.abs(dz)) * 120)));
    for (const k of keys) await page.keyboard.up(k);
    expect(keys).toEqual([]);
  }).toPass({ timeout: 60_000, intervals: [20] }); // a slow machine walks slowly: 25 s was not enough on two CI runs (2026-12-31)
}

test('a page is found and read with the keyboard, and doing what it shows opens the way', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'keyboard');
  const errors = await open(page);
  await expect(page.getByRole('button', { name: 'Pages 0/4' })).toBeVisible();
  const book = page.getByRole('dialog', { name: 'Pages and clues' });
  // Up to the page and no further: reading stops the walk.
  await walkTo(page, 3.3, 10.5, () => book.isVisible());
  await expect(book).toBeVisible();
  await expect(book.getByRole('img')).toHaveAccessibleName(/a small fox sitting at the end of the shadow/);
  await page.keyboard.press('Escape');
  await expect(book).toBeHidden();
  await walkTo(page, -1.4, 7);
  await expect(page.locator('main')).toHaveAttribute('data-bridge', 'false');
  await page.keyboard.press(' ', { delay: 200 });
  await expect(page.locator('main')).toHaveAttribute('data-bridge', 'true', { timeout: 15_000 });
  await expect(page.getByRole('status')).toContainText('stones come up through the water');
  expect(errors).toEqual([]);
});

test('a finger held on the land walks there, and the buttons fit the screen', async ({ page }, info) => {
  const errors = await open(page), hint = page.getByText('Hold a finger on the ground');
  // Told only where there is no keyboard, and only until it has been done.
  if (info.project.name.startsWith('mobile')) await expect(hint).toBeVisible(); else await expect(hint).toBeHidden();
  const box = (await page.locator('canvas').boundingBox())!, from = await place(page);
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.45);
  await page.mouse.down();
  await expect.poll(async () => (await place(page)).x, { timeout: 15_000 }).toBeGreaterThan(from.x + 0.8);
  await page.mouse.up();
  await expect(hint).toHaveCount(0);
  for (const name of ['Sit', 'Sniff', 'Dig', 'Call', 'Go in', /^Pages/]) {
    const b = (await page.getByRole('button', { name }).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(box.width);
    expect(b.y + b.height).toBeLessThanOrEqual(box.height);
  }
  expect(errors).toEqual([]);
});

test('the nose says where to dig, and digging finds something', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'keyboard');
  const errors = await open(page), status = page.getByRole('status');
  await page.keyboard.press('f');
  await expect(status).toContainText(/to the /);
  await page.keyboard.press('g');
  await expect(status).not.toContainText('ribbon');
  // The page lies on the way, and reading it stops the walk.
  const book = page.getByRole('dialog', { name: 'Pages and clues' });
  await walkTo(page, 3.3, 10.5, () => book.isVisible());
  await page.keyboard.press('Escape');
  await walkTo(page, 6, 9.5);
  await page.keyboard.press('g');
  await expect(status).toContainText('ribbon');
  expect(errors).toEqual([]);
});

test('one fox in two views: into a place from the island, and out again where it stood', async ({ page }) => {
  const errors = await open(page), main = page.locator('main');
  const into = page.getByRole('button', { name: 'Go in' });
  // Near enough to go in is near enough: a slow machine lets go of a key late and steps past an exact spot for ever (2026-12-31).
  await walkTo(page, -5.6, 11, () => into.isEnabled());
  const at = await place(page);
  await expect(into).toBeEnabled();
  await into.click();
  await expect(main).toHaveAttribute('data-view', 'side');
  await expect(main).toHaveAttribute('data-place', 'den');
  const buttons = page.locator('.bottom button'), wide = page.viewportSize()!.width;
  for (const b of await buttons.all()) { const r = (await b.boundingBox())!; expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(wide); }
  await page.getByRole('button', { name: 'Bird view' }).click();
  await expect(main).toHaveAttribute('data-view', 'bird');
  const back = await place(page);
  expect(Math.hypot(back.x - at.x, back.z - at.z)).toBeLessThan(1.6);
  expect(errors).toEqual([]);
});

test('the side view follows a finger too, and touching higher is a jump', async ({ page }, info) => {
  test.slow();
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  const main = page.locator('main'), hint = page.getByText('Hold a finger where the fox should go');
  await page.goto('/fox?view=den'); // straight in: getting here on foot is the test above
  await expect(main).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await expect(main).toHaveAttribute('data-place', 'den');
  if (info.project.name.startsWith('mobile')) await expect(hint).toBeVisible(); else await expect(hint).toBeHidden();
  const box = (await page.locator('canvas').boundingBox())!, x = async () => (await place(page)).x, y = box.y + box.height * 0.6;
  const from = await x();
  await page.mouse.move(box.x + 6, y);
  await page.mouse.down();
  await expect.poll(x, { timeout: 15_000 }).toBeLessThan(from - 0.6);
  await expect(hint).toHaveCount(0);
  // Moving the finger to the other side turns the fox round, without lifting it.
  await page.mouse.move(box.x + box.width - 6, y);
  const turned = await x();
  await expect.poll(x, { timeout: 15_000 }).toBeGreaterThan(turned + 0.4);
  // The highest it gets, watched in the page: a jump is short.
  await main.evaluate((m) => { const w = window as unknown as { high: number }; w.high = 0; new MutationObserver(() => (w.high = Math.max(w.high, Number(m.dataset.y)))).observe(m, { attributes: true }); });
  const top = () => page.evaluate(() => (window as unknown as { high: number }).high), before = await top();
  await page.mouse.move(box.x + box.width - 6, box.y + box.height * 0.2);
  await expect.poll(top, { timeout: 15_000 }).toBeGreaterThan(before + 0.5);
  await page.mouse.up();
  const stood = await x();
  await page.waitForTimeout(600);
  expect(Math.abs((await x()) - stood)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('the end in the cave: the nest wakes, and three calls bring the family', async ({ page }) => {
  test.slow();
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/fox?view=cave');
  const main = page.locator('main'), status = page.getByRole('status'), call = page.getByRole('button', { name: 'Call' });
  await expect(main).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Sniff' }).click();
  await expect(status).toHaveText('Damp stone and old smoke. And faintly, leather wings: high up, to the west.');
  // Hopping back and forth over the ledge until a hop lands on it: how far one carries depends on the machine.
  await page.keyboard.down('ArrowUp');
  await expect(async () => {
    if (await call.isVisible()) return;
    const key = (await place(page)).x > 7 ? 'ArrowLeft' : 'ArrowRight';
    await page.keyboard.down(key); await page.waitForTimeout(250); await page.keyboard.up(key);
    expect(await call.isVisible()).toBe(true);
  }).toPass({ timeout: 45_000, intervals: [20] });
  await page.keyboard.up('ArrowUp');
  await expect(main).toHaveAttribute('data-heard', 'scream', { timeout: 25_000 });
  for (const who of ['brother', 'sister', 'mother']) { await expect(call).toBeEnabled({ timeout: 25_000 }); await call.click(); await expect(status).toContainText(who); }
  await expect(page.getByText('You found 1 of 4 traces and 0 of 4 pages.')).toBeVisible({ timeout: 60_000 });
  await expect(main).toHaveAttribute('data-heard', 'peep');
  await page.getByRole('button', { name: 'Begin again' }).click();
  await expect(main).toHaveAttribute('data-place', 'cliff');
  expect(errors).toEqual([]);
});

test('sound can be turned off, and stays off', async ({ page }) => {
  const errors = await open(page), main = page.locator('main'), sound = page.getByRole('button', { name: 'Sound' });
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(async () => { await page.getByRole('button', { name: 'Call' }).click(); await expect(main).toHaveAttribute('data-heard', 'yip', { timeout: 500 }); }).toPass({ timeout: 25_000 });
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Sniff' }).click();
  await expect(main).toHaveAttribute('data-heard', 'yip');
  await page.reload();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('the recordings are played, and without them the game still has sound', async ({ page }) => {
  const asked: string[] = []; page.on('response', (r) => { if (r.url().includes('/sound/fox/')) asked.push(`${r.status()} ${r.url().split('/').pop()}`); });
  const errors = await open(page), main = page.locator('main'), call = page.getByRole('button', { name: 'Call' });
  await expect(async () => { await call.click(); await expect(main).toHaveAttribute('data-heard', 'yip', { timeout: 500 }); }).toPass({ timeout: 25_000 });
  await expect.poll(() => asked.filter((a) => /^20\d /.test(a)).length).toBe(8);
  expect(errors).toEqual([]);
  await page.route('**/sound/fox/**', (r) => r.abort());
  await page.reload();
  await expect(async () => { await call.click({ timeout: 2_000 }); await expect(main).toHaveAttribute('data-heard', 'yip', { timeout: 500 }); }).toPass({ timeout: 25_000 });
});

import { test, expect, type Page } from '@playwright/test';

/** The fox island (F316): the rules are proved in island.test.ts; this proves a person can reach them. */
const place = (page: Page) => page.locator('main').evaluate((m) => ({ x: Number((m as HTMLElement).dataset.x), z: Number((m as HTMLElement).dataset.z) }));
async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/fox/island');
  await expect(page.getByRole('status')).toHaveText('Sand. Salt wind. Nobody else here.');
  await expect(page.locator('main')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 }); // the words come before the controls do
  return errors;
}
/** Walks with the arrow keys, looking where it is after each short press. */
async function walkTo(page: Page, x: number, z: number) {
  await expect(async () => {
    const at = await place(page), dx = x - at.x, dz = z - at.z, keys = [];
    if (Math.abs(dx) > 0.3) keys.push(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
    if (Math.abs(dz) > 0.3) keys.push(dz > 0 ? 'ArrowDown' : 'ArrowUp');
    for (const k of keys) await page.keyboard.down(k);
    if (keys.length) await page.waitForTimeout(Math.min(300, Math.max(60, Math.max(Math.abs(dx), Math.abs(dz)) * 120)));
    for (const k of keys) await page.keyboard.up(k);
    expect(keys).toEqual([]);
  }).toPass({ timeout: 25_000, intervals: [20] });
}

test('a page is found and read with the keyboard, and doing what it shows opens the way', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'keyboard');
  const errors = await open(page);
  await expect(page.getByRole('button', { name: 'Pages 0/3' })).toBeDisabled();
  // Up to the page and no further: reading stops the walk.
  await page.keyboard.down('ArrowRight');
  await expect.poll(async () => (await place(page)).x, { timeout: 15_000 }).toBeGreaterThan(2.9);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.down('ArrowUp');
  const book = page.getByRole('dialog', { name: 'Pages found' });
  await expect(book).toBeVisible({ timeout: 15_000 });
  await page.keyboard.up('ArrowUp');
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

test('a finger held on the land walks there, and the buttons fit the screen', async ({ page }) => {
  const errors = await open(page);
  const box = (await page.locator('canvas').boundingBox())!, from = await place(page);
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.45);
  await page.mouse.down();
  await expect.poll(async () => (await place(page)).x, { timeout: 15_000 }).toBeGreaterThan(from.x + 0.8);
  await page.mouse.up();
  for (const name of ['Sit', /^Pages/]) {
    const b = (await page.getByRole('button', { name }).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(box.width);
    expect(b.y + b.height).toBeLessThanOrEqual(box.height);
  }
  expect(errors).toEqual([]);
});

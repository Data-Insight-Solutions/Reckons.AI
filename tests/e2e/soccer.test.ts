import { test, expect, type Page } from '@playwright/test';

/** The soccer shootout (F315): the rules are proved in shootout.test.ts and hands.test.ts; this proves a hand can reach them. */
const main = (page: Page) => page.locator('main');
async function open(page: Page) {
  test.slow(); // a machine without a graphics card draws a few pictures a second
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/soccer');
  await expect(main(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  return errors;
}
const powerOver = (page: Page, n: number) => page.waitForFunction((least) => Number(document.querySelector('main')!.dataset.power) > least, n, { polling: 'raf' });

test('mouse: pointing aims, a click is far too soft, and holding gives power', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'mouse');
  const errors = await open(page), size = page.viewportSize()!;
  await expect(page.getByRole('status')).toHaveText('Point, hold the button, and let go in the green');
  await page.mouse.move(size.width * 0.58, size.height * 0.5);
  await expect.poll(async () => Number(await main(page).getAttribute('data-x'))).toBeGreaterThan(0.5);
  const x = await main(page).getAttribute('data-x');
  await page.mouse.click(size.width * 0.58, size.height * 0.5);
  await expect(main(page)).toHaveAttribute('data-result', 'short', { timeout: 30_000 });
  await expect(main(page)).toHaveAttribute('data-x', x!);
  await expect(main(page)).toHaveAttribute('data-phase', 'aim', { timeout: 30_000 }); // the next shot comes by itself
  await page.mouse.down(); await powerOver(page, 0.55); await page.mouse.up();
  await expect(main(page)).toHaveAttribute('data-shot', '2', { timeout: 30_000 });
  await expect(main(page)).toHaveAttribute('data-heard', /\w/); // a real sound was started
  expect(errors).toEqual([]);
});

test('finger: the first touch aims and does not kick; the second is held for power', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'touch');
  const errors = await open(page), size = page.viewportSize()!, cdp = await page.context().newCDPSession(page);
  const touch = (type: string, x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  await expect(page.getByRole('status')).toHaveText('Touch where the ball should go');
  await touch('touchStart', size.width * 0.4, size.height * 0.52); await touch('touchMove', size.width * 0.3, size.height * 0.52);
  await expect.poll(async () => Number(await main(page).getAttribute('data-x'))).toBeLessThan(-1);
  const x = await main(page).getAttribute('data-x');
  await touch('touchEnd');
  await expect(page.getByRole('status')).toHaveText('Now hold, and let go in the green');
  await expect(main(page)).toHaveAttribute('data-phase', 'aim');
  await touch('touchStart', size.width * 0.8, size.height * 0.75); await expect(main(page)).toHaveAttribute('data-phase', 'charge');
  await powerOver(page, 0.55); await touch('touchEnd');
  await expect(main(page)).toHaveAttribute('data-shot', '1', { timeout: 30_000 });
  await expect(main(page)).toHaveAttribute('data-x', x!);
  expect(errors).toEqual([]);
});

test('keyboard: arrows aim, and Space held gives power', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'keyboard');
  await open(page);
  await page.keyboard.down('ArrowLeft'); await expect.poll(async () => Number(await main(page).getAttribute('data-x'))).toBeLessThan(-0.3); await page.keyboard.up('ArrowLeft');
  await page.keyboard.down(' '); await powerOver(page, 0.3); await page.keyboard.up(' ');
  await expect(main(page)).toHaveAttribute('data-shot', '1', { timeout: 30_000 });
});

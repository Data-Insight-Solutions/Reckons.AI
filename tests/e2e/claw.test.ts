import { test, expect, type Page } from '@playwright/test';

/** The candy claw (F326): the rules are proved in machine.test.ts; this proves a hand can reach them. */
const main = (page: Page) => page.locator('main');
async function open(page: Page) {
  test.slow(); // a machine without a graphics card draws a few pictures a second
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/claw');
  await expect(main(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  return errors;
}
const at = async (page: Page, k: 'x' | 'z') => Number(await main(page).getAttribute(`data-${k}`));
/** The ring is green while a drop would catch the coin. Watched in the page, because a round trip would be too late. */
const dropOnGreen = (page: Page) => page.evaluate(() => new Promise<void>((done) => { const m = document.querySelector('main')!, look = () => { if (m.dataset.under === 'coin' && m.dataset.phase === 'aim') { (m.querySelector('button.drop') as HTMLButtonElement).click(); done(); } else requestAnimationFrame(look); }; look(); }));

test('mouse: the claw follows, a miss gives it back, and a caught coin wins at the chute', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'mouse');
  test.setTimeout(240_000);
  const errors = await open(page), size = page.viewportSize()!;
  await expect(page.getByText('6 tries left')).toBeVisible();
  // The far corner, where no cart comes: a miss.
  await page.mouse.move(size.width * 0.34, size.height * 0.54);
  await expect.poll(() => at(page, 'x'), { timeout: 30_000 }).toBeLessThan(-2);
  await page.mouse.down(); await page.mouse.up();
  await expect(main(page)).toHaveAttribute('data-event', 'miss', { timeout: 30_000 });
  await expect(main(page)).toHaveAttribute('data-phase', 'aim', { timeout: 30_000 });
  await expect(page.getByText('5 tries left')).toBeVisible();
  // It can be moved again at once, which it could not before 2026-12-30.
  await page.mouse.move(size.width * 0.55, size.height * 0.77);
  await expect.poll(() => at(page, 'x'), { timeout: 30_000 }).toBeGreaterThan(0.2);
  await expect(async () => { await dropOnGreen(page); await expect(main(page)).toHaveAttribute('data-phase', /carry|aim/, { timeout: 15_000 }); await expect(main(page)).toHaveAttribute('data-held', 'coin', { timeout: 1000 }); }).toPass({ timeout: 120_000 });
  await expect(page.getByRole('button', { name: 'Let go' })).toBeEnabled();
  await page.mouse.move(size.width * 0.32, size.height * 0.8);
  await expect.poll(() => at(page, 'x'), { timeout: 30_000 }).toBeLessThan(-2.1); await expect.poll(() => at(page, 'z')).toBeGreaterThan(1.4);
  await page.getByRole('button', { name: 'Let go' }).click();
  await expect(main(page)).toHaveAttribute('data-phase', 'won', { timeout: 30_000 });
  await expect(main(page)).toHaveAttribute('data-heard', 'won');
  await page.getByRole('button', { name: 'Level 2' }).click();
  await expect(main(page)).toHaveAttribute('data-level', '2'); await expect(main(page)).toHaveAttribute('data-coins', '1'); await expect(main(page)).toHaveAttribute('data-stored', '1');
  await expect(page.getByRole('img', { name: 'gumdrop, still to bring' })).toHaveCount(2);
  // Only this level's sweets are drawn. Until 2026-12-30 the last level's stood still among the carts.
  await expect.poll(async () => { const [drawn, there] = (await main(page).getAttribute('data-sweets'))!.split('/'); return drawn === there; }).toBe(true);
  if (process.env.CLAW_SHOT) await page.screenshot({ path: process.env.CLAW_SHOT });
  expect(errors).toEqual([]);
});

test('finger: dragging moves the claw and lifting does not drop it; the button does', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('mobile'), 'touch');
  const errors = await open(page), size = page.viewportSize()!, cdp = await page.context().newCDPSession(page);
  const touch = (type: string, x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  await touch('touchStart', size.width * 0.5, size.height * 0.6); await touch('touchMove', size.width * 0.8, size.height * 0.62);
  await expect.poll(() => at(page, 'x')).toBeGreaterThan(1.2);
  await touch('touchEnd'); await expect(main(page)).toHaveAttribute('data-phase', 'aim');
  await page.getByRole('button', { name: 'Drop' }).tap(); await expect(page.getByText('5 tries left')).toBeVisible();
  await expect(main(page)).toHaveAttribute('data-phase', /aim|carry/, { timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('keyboard: arrows move it and Space drops it', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'keyboard');
  await open(page); const x = await at(page, 'x');
  await page.keyboard.down('ArrowRight'); await expect.poll(() => at(page, 'x')).toBeGreaterThan(x + 0.4); await page.keyboard.up('ArrowRight');
  await page.keyboard.press(' '); await expect(page.getByText('5 tries left')).toBeVisible();
});

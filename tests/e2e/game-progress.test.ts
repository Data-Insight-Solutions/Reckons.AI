import { test, expect, type Page } from '@playwright/test';

/** Coming back to a game (F294.9): the counting is proved in progress.test.ts; this proves it is kept by the page and by the made game. */
const main = (page: Page) => page.locator('main');
const ready = (page: Page) => expect(main(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });

test('a made game keeps the level in itself, through a change of answers, and starts anew as another kind', async ({ page }) => {
  test.slow(); await page.goto('/interact'); await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible({ timeout: 40_000 });
  const told = await page.evaluate(async () => {
    const at = '/src/lib/game/maker/', games = await import(/* @vite-ignore */ `${at}games.ts`), { startPlan } = await import(/* @vite-ignore */ `${at}plan.ts`), { KBaseDB } = await import(/* @vite-ignore */ '/src/lib/storage/db.ts' as string);
    const plan = { ...startPlan('claw', 'sea'), name: 'Kept game' }, id = await games.makeGame(plan), other = await games.makeGame(startPlan('claw', 'moon')), now = async (kind: string, of = id) => (await games.gameToPlay(kind, `?kb=${of}`)).progress;
    await games.keepProgress(id, { level: 1, best: 1 }); await games.keepProgress(id, { level: 2, best: 2 }); await games.changeGame(id, { ...plan, story: 'Another story.' });
    const db = new KBaseDB(id), rows = (await db.statements.toArray()).filter((s: { p: { value: string } }) => /game-next-level|game-levels-won/.test(s.p.value)).length; db.close();
    const third = await games.makeGame(startPlan('claw', 'moon')); await games.keepProgress(third, { level: 3, best: 3 }); await games.changeGame(third, { ...startPlan('claw', 'moon'), kind: 'soccer' });
    return { id, rows, mine: await now('claw'), other: await now('claw', other), third: await now('soccer', third) };
  });
  expect(told).toMatchObject({ rows: 2, mine: { level: 2, best: 2 }, other: { level: 0, best: 0 }, third: { level: 0, best: 0 } });

  await page.goto(`/claw?kb=${told.id}`); const ask = page.getByRole('dialog', { name: 'Kept game' }); await expect(ask).toContainText('Level 3 is next.', { timeout: 40_000 });
  await ask.getByRole('button', { name: 'Go on at level 3' }).click({ timeout: 60_000 }); await expect(ask).toBeHidden(); await expect(main(page)).toHaveAttribute('data-level', '3'); await expect(main(page)).toHaveAttribute('data-coins', '2');
  await page.reload(); await ask.getByRole('button', { name: 'Start again' }).click({ timeout: 60_000 }); await expect(main(page)).toHaveAttribute('data-level', '1'); await expect(main(page)).toHaveAttribute('data-coins', '0');
  await expect(main(page)).toHaveAttribute('data-stored', '0', { timeout: 20_000 }); await page.reload(); await expect(ask).toContainText('Most levels won: 2.', { timeout: 40_000 }); await expect(ask.getByRole('button', { name: 'Start again' })).toHaveCount(0);
});

test('soccer: a level that was won is behind you after a reload', async ({ page }) => {
  test.setTimeout(240_000); await page.goto('/soccer'); await ready(page); await expect(page.getByRole('dialog')).toHaveCount(0);
  // Shoots into the corner and lets go in the green, watched in the page: a round trip would be too late.
  await page.evaluate(() => new Promise<void>((done) => {
    const m = document.querySelector('main')!, key = (type: string, k: string) => dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true })); let holding = false, aiming = false;
    const look = () => {
      const { phase, power, x } = m.dataset, go = document.querySelector<HTMLButtonElement>('.end .go');
      if (go?.textContent?.includes('Level 2')) return done(); if (go) go.click();
      if (phase === 'aim') { holding = false; if (Number(x) < 2.3) { if (!aiming) { aiming = true; key('keydown', 'ArrowRight'); } } else { if (aiming) { aiming = false; key('keyup', 'ArrowRight'); } key('keydown', ' '); holding = true; } }
      else if (phase === 'charge' && holding && document.querySelector('.meter .green')) { const g = document.querySelector<HTMLElement>('.meter .green')!, from = parseFloat(g.style.left) / 100; if (Number(power) >= from) { holding = false; key('keyup', ' '); } }
      requestAnimationFrame(look);
    }; look();
  }));
  await page.reload(); const ask = page.getByRole('dialog', { name: 'Soccer shootout' }); await ask.getByRole('button', { name: 'Go on at level 2' }).click({ timeout: 60_000 }); await expect(main(page)).toHaveAttribute('data-level', '2');
  await page.goto('/interact'); await expect(page.locator('a[href="/soccer"]').filter({ hasText: 'Level 2 is next' })).toBeVisible({ timeout: 40_000 });
});

test('fox: the walk goes on where it stopped, or starts again', async ({ page }) => {
  test.slow(); await page.goto('/interact');
  await page.evaluate(async () => {
    const at = '/src/lib/game/fox/', { startGame } = await import(/* @vite-ignore */ `${at}game.ts`), { pack } = await import(/* @vite-ignore */ `${at}saved.ts`), g = startGame();
    localStorage.setItem('reckons:game-progress:fox', JSON.stringify(pack({ ...g, view: 'bird', side: { ...g.side, phase: 'play', clearing: 'den' }, island: { ...g.island, bridge: true } })));
  });
  await page.goto('/fox'); await ready(page); const ask = page.getByRole('dialog', { name: 'Fox adventure' }); await expect(ask).toContainText('You were on the island'); const x = Number(await main(page).getAttribute('data-x'));
  await ask.getByRole('button', { name: 'Go on' }).click(); await expect(main(page)).toHaveAttribute('data-view', 'bird'); await expect(main(page)).toHaveAttribute('data-bridge', 'true');
  await page.keyboard.down('ArrowRight'); await expect.poll(async () => Number(await main(page).getAttribute('data-x')), { timeout: 30_000 }).toBeGreaterThan(x + 0.5); await page.keyboard.up('ArrowRight'); const far = Number(await main(page).getAttribute('data-x'));
  await page.reload(); await ready(page); await expect(ask).toBeVisible(); expect(Number(await main(page).getAttribute('data-x'))).toBeGreaterThanOrEqual(far - 0.1); // kept as the page closed
  await ask.getByRole('button', { name: 'Start again' }).click(); await expect(ask).toBeHidden(); await expect(main(page)).toHaveAttribute('data-view', 'side'); await expect(main(page)).toHaveAttribute('data-bridge', 'false');
});

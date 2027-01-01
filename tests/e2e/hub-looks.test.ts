import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/** F342: a hub that asks for a look is drawn as that object in the 3D view, and picking it still works. */
test('a hub is drawn as a tree with a branch for each leap', async ({ page }) => {
  test.setTimeout(110_000);
  const wrong: string[] = [];
  page.on('console', (m) => { if (/\[hub\]|shader|THREE\.WebGLProgram/i.test(m.text())) wrong.push(m.text().slice(0, 300)); });
  await page.route('**/starter-guide.ttl*', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()) + '\nguide:ReckonsAI <urn:kbase:meta/hubLook> "tree" .\n' });
  });
  await clearStorage(page);
  await waitForApp(page);
  await page.getByText('explore the full concept graph').click();
  const drawn = page.locator('main canvas[data-hubs="1"]').first();
  await expect(drawn).toBeVisible({ timeout: 60_000 });
  // The guide has nine leaps, and it is the only hub, so the tree has nine branches.
  await expect(drawn).toHaveAttribute('data-hub-parts', '9');
  await page.waitForTimeout(1500);
  expect(wrong).toEqual([]);
});

test('the looks page draws all four and follows the number of leaps', async ({ page }) => {
  const wrong: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text().slice(0, 300)); });
  await page.goto('/hubs');
  await expect(page.locator('canvas[data-drawn="1"]')).toBeAttached({ timeout: 40_000 });
  await expect(page.getByRole('img', { name: /linked spaces/ })).toHaveCount(4);
  await page.getByRole('slider').fill('12');
  await expect(page.getByRole('img', { name: 'Tree, 12 linked spaces' })).toBeVisible();
  expect(wrong).toEqual([]);
});

import { expect, test, type Page } from '@playwright/test';
import { OrthographicCamera, Vector3 } from 'three';

test.setTimeout(60_000);
const cast = (page: Page, name: string) => page.locator('.chips').getByRole('button', { name, exact: true }).click();
async function choose(page: Page, kind: string) {
  await page.locator('.target-button').click();
  await page.getByRole('button', { name: new RegExp(`^Select ${kind} `) }).first().click();
}
async function command(page: Page, text: string) {
  await page.getByLabel('Owl', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByLabel('Owl', { exact: true })).toHaveValue('');
}
async function enter(page: Page) {
  await page.getByRole('button', { name: 'Enter space', exact: true }).click();
}

test('legacy URL, graph settings, import/export and spell lock', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/spells?source=legacy');
  await expect(page).toHaveURL(/\/interact\?source=legacy$/);
  await expect(page.locator('.chips button')).toHaveCount(24);
  await command(page, 'set balloons to 1');
  await enter(page);
  await choose(page, 'balloon');
  await page.getByRole('button', { name: 'Lock spell', exact: true }).click();
  await expect(page.getByLabel('Ready spell', { exact: true })).toBeDisabled();
  await expect(page.locator('.chips').getByRole('button', { name: 'Bombarda', exact: true })).toBeDisabled();
  await cast(page, 'Wingardium Leviosa');
  await page.getByRole('button', { name: 'Spell locked', exact: true }).click();
  await page.getByRole('button', { name: 'Room settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('reckons-spells.json');
  const stream = await file.createReadStream(); const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const settings = JSON.parse(Buffer.concat(chunks).toString());
  expect(settings.settings.balloonCount).toBe(1);
  await page.getByLabel('Import settings file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  await expect(page.getByRole('dialog')).toContainText('not valid JSON');
  settings.settings.balloonCount = 3;
  await page.getByLabel('Import settings file').setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(settings)) });
  await expect(page.getByRole('dialog')).toContainText('Settings imported');
  await page.reload(); await enter(page);
  await page.locator('.target-button').click();
  await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('three lessons leap between distinct spaces and unlock free play', async ({ page }) => {
  await page.goto('/interact'); await command(page, 'set balloons to 1'); await enter(page);
  await choose(page, 'balloon'); await cast(page, 'Finite Incantatem');
  await expect(page.getByRole('heading', { name: 'The Great Escape' })).toBeVisible();
  await page.getByRole('button', { name: 'Next lesson', exact: true }).click();
  await expect(page).toHaveURL(/\/interact\?kb=/);
  await expect(page.locator('.round-info')).toContainText('Ember Workshop');
  const workshopUrl = page.url(); await enter(page);
  await page.locator('.target-button').click();
  await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(0);
  await page.getByRole('button', { name: /^Select box / }).first().click();
  await cast(page, 'Finite Incantatem');
  await expect(page.getByLabel('Round ending')).toContainText('broke it before it landed');
  await page.getByRole('button', { name: 'Next lesson', exact: true }).click();
  await expect(page.locator('.round-info')).toContainText('Glass Grove');
  expect(page.url()).not.toBe(workshopUrl);
  await enter(page); await choose(page, 'balloon'); await cast(page, 'Avifors');
  await page.getByRole('button', { name: 'Open free play', exact: true }).click();
  await expect(page.locator('.round-info')).toContainText('Free play');
  await expect(page.getByRole('status').first()).toContainText('weird affects might occur');
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page.locator('.round-info')).toContainText('Ember Workshop');
  await expect(page.locator('.round-info')).toContainText('Free play');
});

test('box levitation wins, and five missed boxes lose without any balloons', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('reckons.interact.tutorial.v1', '{"version":1,"level":2,"unlocked":false}'));
  await page.goto('/interact'); await command(page, 'set box interval to 2'); await enter(page);
  await choose(page, 'box'); await cast(page, 'Wingardium Leviosa');
  await expect(page.getByLabel('Round ending')).toContainText('held it aloft for five seconds', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Again', exact: true }).click();
  await expect(page.getByLabel('Round ending')).toContainText('Five boxes reached the floor', { timeout: 25_000 });
  await expect(page.locator('.losses')).toContainText('5 / 5 boxes missed');
});

test('keepy-uppy supports an ordinary timed win and a grounded loss', async ({ page }) => {
  await page.goto('/interact'); await command(page, 'set balloons to 1'); await enter(page);
  await choose(page, 'balloon'); await cast(page, 'Wingardium Leviosa');
  await expect(page.getByLabel('Round ending')).toContainText('Still floating', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Again', exact: true }).click();
  await choose(page, 'balloon'); await cast(page, 'Nox');
  await expect(page.getByLabel('Round ending')).toContainText('A balloon touched down', { timeout: 15_000 });
});

test('dragging moves a frozen object without casting; tapping its new position casts the locked spell', async ({ page }) => {
  await page.goto('/interact'); await command(page, 'set balloons to 1'); await enter(page);
  await choose(page, 'balloon'); await cast(page, 'Stupefy');
  await page.getByLabel('Ready spell', { exact: true }).selectOption('wingardium-leviosa');
  await page.getByRole('button', { name: 'Lock spell', exact: true }).click();
  await page.getByRole('button', { name: 'Tap to cast off', exact: true }).click();
  const bounds = (await page.locator('canvas').boundingBox())!;
  const aspect = bounds.width / bounds.height, halfWidth = Math.max(3.2, aspect * 4.1), halfHeight = halfWidth / aspect;
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 50);
  camera.position.set(0, 6, 12); camera.lookAt(0, 3.1, 0); camera.updateMatrixWorld();
  const p = new Vector3(0, 2.8, 0.4).project(camera);
  const x = bounds.x + (p.x + 1) * bounds.width / 2, y = bounds.y + (1 - p.y) * bounds.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  await page.mouse.move(x + 70, y - 30, { steps: 10 }); await page.mouse.up();
  await expect(page.getByRole('status').first()).not.toContainText('Wingardium Leviosa ·');
  await page.mouse.click(x + 70, y - 30);
  await expect(page.getByRole('status').first()).toContainText('Wingardium Leviosa ·');
});

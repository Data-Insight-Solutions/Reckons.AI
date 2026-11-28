import { expect, test, type Page } from '@playwright/test';
import { OrthographicCamera, Vector3 } from 'three';

test.setTimeout(60_000);
const issues = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, baseURL }) => {
  const found: string[] = []; issues.set(page, found);
  page.on('pageerror', error => found.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(baseURL!).origin) found.push(`External request: ${request.url()}`); });
});
test.afterEach(async ({ page }) => { expect(issues.get(page)).toEqual([]); });
async function menu(page: Page) { if (!await page.getByRole('dialog').isVisible()) await page.locator('.menu-button').click(); }
async function cast(page: Page, name: string) { await menu(page); await page.locator('.chips').getByRole('button', { name, exact: true }).click(); }
async function choose(page: Page, kind: string) {
  await page.locator('.target-button').click();
  await page.getByRole('button', { name: new RegExp(`^Select ${kind} `) }).first().click();
}
async function command(page: Page, text: string) {
  await menu(page);
  await page.getByLabel('Owl', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByLabel('Owl', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
}
async function enter(page: Page) {
  await page.getByRole('button', { name: 'Enter space', exact: true }).click();
}

test('legacy URL, graph settings, import/export and spell lock', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/spells?source=legacy');
  await expect(page).toHaveURL(/\/interact\?source=legacy$/);
  await menu(page);
  await expect(page.locator('.chips button')).toHaveCount(24);
  await expect(page.locator('.chips svg')).toHaveCount(24);
  await command(page, 'set balloons to 1');
  await enter(page);
  await choose(page, 'balloon');
  await menu(page);
  await page.getByRole('button', { name: 'Lock spell', exact: true }).click();
  await expect(page.getByLabel('Ready spell', { exact: true })).toBeDisabled();
  await expect(page.locator('.chips').getByRole('button', { name: 'Bombarda', exact: true })).toBeDisabled();
  await cast(page, 'Wingardium Leviosa');
  await menu(page);
  await page.getByRole('button', { name: 'Spell locked', exact: true }).click();
  await page.getByRole('button', { name: 'Space settings', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download JSON', exact: true }).click();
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
  await menu(page); await page.getByRole('button', { name: 'Workshop', exact: true }).click();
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
  await menu(page);
  await page.getByLabel('Ready spell', { exact: true }).selectOption('wingardium-leviosa');
  await menu(page);
  await page.getByRole('button', { name: 'Lock spell', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tap to cast on', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  const bounds = (await page.locator('canvas').boundingBox())!;
  const aspect = bounds.width / bounds.height, halfWidth = Math.max(3.6, aspect * 5.4), halfHeight = halfWidth / aspect;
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

test('pause works during setup, play and ending; bundled models and sky load locally', async ({ page }) => {
  await page.goto('/interact');
  await expect(page.getByRole('button', { name: 'Pause game', exact: true })).toBeEnabled();
  await expect(page.locator('canvas')).toHaveAttribute('data-models', '13');
  await expect(page.locator('canvas')).toHaveAttribute('data-environment', 'bundled-hdri');
  await page.keyboard.press('q'); await expect(page.getByRole('dialog', { name: 'Spell menu' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible();
  await command(page, 'set balloons to 1'); await enter(page);
  await expect.poll(async () => parseFloat(await page.locator('.score').innerText())).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pause game', exact: true }).click();
  await page.waitForTimeout(200); const elapsed = await page.locator('.score').innerText();
  await page.waitForTimeout(400); await expect(page.locator('.score')).toHaveText(elapsed);
  await page.keyboard.press('q'); await choose(page, 'balloon'); await cast(page, 'Finite Incantatem');
  await expect(page.getByLabel('Round ending')).toBeVisible();
  await page.keyboard.press('q'); await expect(page.getByRole('dialog', { name: 'Spell menu' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByLabel('Round ending')).toBeVisible();
});

test('a narrow space editor persists story, dimensions and object placement in the graph', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/interact');
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible();
  await expect(page.locator('.spell-deck button:visible')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await menu(page); await page.getByRole('button', { name: 'Edit space', exact: true }).click();
  await page.getByLabel('Width', { exact: true }).fill('18');
  await page.getByLabel('Depth', { exact: true }).fill('22');
  await page.getByLabel('Welcome story').fill('Find the quiet lantern.');
  await page.keyboard.type(' q'); await expect(page.getByRole('dialog', { name: 'Edit space' })).toBeVisible();
  await page.locator('.object-editor summary').first().click();
  await page.getByLabel('Across (x)', { exact: true }).first().fill('-1.5');
  await page.getByLabel('Object size', { exact: true }).first().fill('1.4');
  await page.getByRole('button', { name: 'Save and restart space', exact: true }).click();
  await expect(page.locator('.welcome')).toContainText('Find the quiet lantern. q');
  await menu(page); await page.getByRole('button', { name: 'Edit space', exact: true }).click();
  await expect(page.getByLabel('Width', { exact: true })).toHaveValue('18');
  await expect(page.getByLabel('Depth', { exact: true })).toHaveValue('22');
  await page.locator('.object-editor summary').first().click();
  await expect(page.getByLabel('Across (x)', { exact: true }).first()).toHaveValue('-1.5');
  await expect(page.getByLabel('Object size', { exact: true }).first()).toHaveValue('1.4');
});

test('background props materialize on a default tap cast; the chest opens once and the door leads onward', async ({ page }) => {
  await page.goto('/interact'); await menu(page);
  await expect(page.getByRole('button', { name: 'Tap to cast on', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Ready spell', { exact: true }).selectOption('alohomora');
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await enter(page);
  await expect(page.locator('.background-prop')).toHaveCount(6);
  await page.locator('.target-button').click();
  await expect(page.locator('.target-list [data-object-id="room-chest"]')).toHaveAttribute('data-materialized', 'false');
  await page.locator('.target-list [data-object-id="room-chest"]').click();
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await expect(page.locator('.background-prop')).toHaveCount(6);
  const chest = page.locator('.background-prop[data-object-id="room-chest"]');
  const box = (await chest.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(chest).toHaveCount(0);
  await page.locator('.target-button').click();
  await expect(page.locator('.target-list [data-object-id="room-chest"]')).toHaveAttribute('data-opened', 'true');
  await expect(page.locator('.target-list [data-object-id="room-chest"]')).toHaveAttribute('data-materialized', 'true');
  await expect(page.getByRole('button', { name: /^Select star / })).toHaveCount(1);
  await page.locator('.target-list [data-object-id="room-chest"]').click(); await cast(page, 'Alohomora');
  await page.locator('.target-button').click(); await expect(page.getByRole('button', { name: /^Select star / })).toHaveCount(1);
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  const touch = await page.context().newCDPSession(page);
  const plant = (await page.locator('.background-prop[data-object-id="room-plant"]').boundingBox())!;
  const x = plant.x + plant.width / 2, y = plant.y + plant.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 40, y: y - 70, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.background-prop[data-object-id="room-plant"]')).toHaveCount(1);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('status').first()).toContainText('Alohomora opens a chest or a door');
  await expect(page.locator('.background-prop[data-object-id="room-plant"]')).toHaveCount(1);
  await menu(page); await page.getByLabel('Ready spell', { exact: true }).selectOption('wingardium-leviosa');
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.background-prop[data-object-id="room-plant"]')).toHaveCount(0);
  await menu(page); await page.getByLabel('Ready spell', { exact: true }).selectOption('alohomora');
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  const door = (await page.locator('.background-prop[data-object-id="room-door"]').boundingBox())!;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: door.x + door.width / 2, y: door.y + door.height / 2, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.round-info')).toContainText('Ember Workshop');
  await expect(page).toHaveURL(/\/interact\?kb=/);
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible();
});

test('the image fills the viewport above the footer and a saved tap preference survives reload', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport); await page.goto('/interact');
    await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible();
    await expect(page.locator('.space-backdrop')).toBeVisible();
    const image = (await page.locator('.space-backdrop').boundingBox())!, footer = (await page.locator('.spell-deck').boundingBox())!;
    expect(image.x).toBe(0); expect(image.y).toBe(0); expect(image.width).toBe(viewport.width);
    expect(Math.abs(image.height - footer.y)).toBeLessThan(1);
    expect(Math.abs(footer.y + footer.height - viewport.height)).toBeLessThan(1);
    expect(await page.locator('.space-backdrop').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  await menu(page); await page.getByRole('button', { name: 'Tap to cast on', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Tap to cast off', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.reload(); await menu(page);
  await expect(page.getByRole('button', { name: 'Tap to cast off', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

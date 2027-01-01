import { test, expect as check, type Page } from '@playwright/test';

// Every edit builds the room again. Drawn without a graphics card, as here, that holds the page for 2 to 3 seconds
// (measured 2026-12-30; half a second with one), and these tests make several edits in a row.
const expect = check.configure({ timeout: 20_000 });

// These are deliberately small integration checks. The full lesson/physics suite is separate.
test.setTimeout(90_000);
const concept = 'urn:kbase:concept/';
const predicate = 'urn:kbase:predicate/';
async function editFact(page: Page, subject: string, key: string, value: string, status = 'refined') {
  await page.evaluate(async ({ subject, key, value, status }) => {
    // Use the same Dexie write path as the editor so cross-tab invalidation is exercised.
    const path = '/src/lib/storage/db.ts';
    const { db } = await import(/* @vite-ignore */ path);
    const rows = await db.statements.where('[s.value+p.value]').equals([subject, key]).toArray();
    const current = rows.find((s: { status: string }) => ['confirmed', 'refined'].includes(s.status));
    if (!current) throw new Error(`Missing fixture fact: ${subject} ${key}`);
    if (status === 'pending') {
      await db.statements.put({ ...current, id: crypto.randomUUID(), o: { kind: 'literal', value }, status, updatedAt: Date.now() });
    } else await db.statements.update(current.id, { o: { kind: 'literal', value }, status, updatedAt: Date.now() });
  }, { subject, key, value, status });
}
async function roomEditor(page: Page) {
  await page.goto('/spells');
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.locator('.menu-button').click();
  await page.getByRole('button', { name: 'Edit space', exact: true }).click();
  const href = await page.getByRole('link', { name: 'Edit in another tab' }).getAttribute('href');
  const editor = await page.context().newPage();
  await editor.goto(`${href}&sel=${encodeURIComponent('i:' + concept + 'spell-room-potion')}`);
  await expect(editor.locator('.np-label-btn')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await page.locator('.target-button').click();
  return editor;
}

test('main editor changes reach the live game and survive reopening', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const editor = await roomEditor(page);
  const target = page.locator('[data-object-id="room-potion"]');
  const navigation = await page.evaluate(() => performance.timeOrigin);
  // A real editor operation, not just a synthetic database mutation.
  await editor.locator('.np-label-btn').click();
  await editor.locator('.np-label-input').fill('My study potion');
  await editor.locator('.np-label-input').press('Enter');
  await expect(target).toContainText('My study potion', { timeout: 20_000 });
  await editor.getByRole('button', { name: /Game attributes/ }).click();
  await editor.getByLabel('object-kind', { exact: true }).fill('rabbit');
  await editor.getByLabel('object-kind', { exact: true }).press('Enter');
  // Saved first, so a failed save fails here with its own message; then the same 20s the label
  // edit above allows for the cross-tab update. With the 5s default this failed twice on CI
  // (2026-12-01) and passed on the third attempt: slow, not lost.
  await expect(editor.locator('.schema-save-status')).toHaveText('Saved', { timeout: 20_000 });
  await expect(target).toHaveAttribute('aria-label', /^Select rabbit /, { timeout: 20_000 });
  await expect(page.locator('canvas[data-runtime]')).toHaveCount(1);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.locator('.target-button').click();
  await expect(target).toContainText('My study potion');
  await expect(target).toHaveAttribute('aria-label', /^Select rabbit /);
  expect(errors).toEqual([]);
});

test('pending and invalid room edits do not replace the last valid game; corrections recover', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const editor = await roomEditor(page);
  const target = page.locator('[data-object-id="room-potion"]');
  await editFact(editor, concept + 'spell-room-potion', predicate + 'object-kind', 'rabbit', 'pending');
  // Wait for a known committed change so absence of an update is meaningful.
  await editFact(editor, concept + 'spell-room', 'http://www.w3.org/2000/01/rdf-schema#label', 'Edited study');
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('aria-label', /^Edited study/);
  await expect(target).toHaveAttribute('aria-label', /^Select potion /);
  await editFact(editor, concept + 'spell-room-potion', predicate + 'position', 'NaN 2 3');
  await expect(page.locator('.panel-notice')).toContainText('Invalid space object');
  await expect(target).toHaveAttribute('aria-label', /^Select potion /);
  await editFact(editor, concept + 'spell-room-potion', predicate + 'position', '1 2 3');
  await editFact(editor, concept + 'spell-room-potion', predicate + 'object-kind', 'bird');
  await expect(target).toHaveAttribute('aria-label', /^Select bird /);
  await expect(page.locator('canvas[data-runtime]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a model uploaded on the graph entity replaces its running game representation', async ({ page }) => {
  const editor = await roomEditor(page);
  const canvas = page.locator('canvas[data-runtime]');
  const originalModels = Number(await canvas.getAttribute('data-models'));
  const navigation = await page.evaluate(() => performance.timeOrigin);
  // Self-contained, synthetic GLB: a single triangle, not a personal asset.
  const positions = Buffer.from(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 2, 0]).buffer);
  const json = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: positions.length }],
    bufferViews: [{ buffer: 0, byteLength: positions.length }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 2, 0] }] });
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const glb = Buffer.alloc(12 + 8 + text.length + 8 + positions.length);
  glb.writeUInt32LE(0x46546c67, 0); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(text.length, 12); glb.writeUInt32LE(0x4e4f534a, 16); text.copy(glb, 20);
  glb.writeUInt32LE(positions.length, 20 + text.length); glb.writeUInt32LE(0x004e4942, 24 + text.length); positions.copy(glb, 28 + text.length);
  await editor.locator('.np-icon3d').getByTitle('remove', { exact: true }).click();
  await editor.getByLabel('📁 choose .glb').setInputFiles({ name: 'triangle.glb', mimeType: 'model/gltf-binary', buffer: glb });
  await page.bringToFront();
  await expect(canvas).toHaveAttribute('data-models', String(originalModels + 1), { timeout: 20_000 });
  await expect(canvas).toHaveCount(1);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
});

test('spellbook settings saved in another tab change the current balloon count immediately', async ({ page }) => {
  await page.goto('/spells');
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.locator('.target-button').click();
  await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(5);
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await page.locator('.menu-button').click();
  await page.getByRole('button', { name: 'Edit space', exact: true }).click();
  const bookUrl = await page.getByRole('link', { name: 'Edit spellbook in another tab' }).getAttribute('href');
  const editor = await page.context().newPage();
  await editor.goto(`${bookUrl}&sel=${encodeURIComponent('i:' + concept + 'spell-balloons')}`);
  await editor.getByRole('button', { name: /Game attributes/ }).click();
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await page.locator('.target-button').click();
  await editor.getByLabel('count', { exact: true }).fill('8');
  await editor.getByLabel('count', { exact: true }).press('Enter');
  await page.bringToFront();
  await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(8, { timeout: 20_000 });
  await expect(page.locator('.panel-notice')).toContainText('fresh practice attempt');
});

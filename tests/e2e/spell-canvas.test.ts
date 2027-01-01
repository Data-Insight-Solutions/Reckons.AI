import { expect as baseExpect, test, type Page } from '@playwright/test';
import { PerspectiveCamera, Vector3 } from 'three';
import { installSpellXR } from './fixtures/spell-xr';

test.setTimeout(240_000); // what takes 30 s on a desk took over 2 minutes on two CI runs (2026-12-31)
const expect = baseExpect.configure({ timeout: 15_000 });
// CI renders PBR with a software GPU. Keep the real assets, physics, CSS viewport
// and pointer coordinates, while reducing framebuffer work for interaction checks.
// Pixel fidelity is inspected separately by the real-data visual pass.
test.use({ deviceScaleFactor: 0.5 });
const issues = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, baseURL }) => {
  const found: string[] = []; issues.set(page, found);
  page.on('pageerror', error => found.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(baseURL!).origin) found.push(`External request: ${request.url()}`); });
});
test.afterEach(async ({ page }) => { expect(issues.get(page)).toEqual([]); });
async function menu(page: Page) { if (!await page.getByRole('dialog').isVisible()) await page.locator('.menu-button').click(); }
async function close(page: Page) { await page.getByRole('button', { name: 'Close panel', exact: true }).click(); }
async function readySpell(page: Page, name: string) {
  if (!await page.getByRole('dialog').isVisible() && (await page.locator('.ready-spell').innerText()).includes(name)) return;
  await menu(page); await page.locator('.chips').getByRole('button', { name, exact: true }).click();
}
async function cast(page: Page, name: string) { await readySpell(page, name); await page.getByRole('button', { name: 'Cast', exact: true }).click(); }
async function choose(page: Page, kind: string, index = 0, optional = false) {
  // Native keyboard activation avoids mouse actionability waiting on rendered frames
  // while these timed lessons run. Separate tests exercise pointer and touch casting.
  await page.locator('.target-button').press('Enter');
  const chooser = page.getByRole('dialog', { name: 'Choose an object', exact: true });
  await expect(chooser).toBeVisible();
  // The open chooser PAUSES the round and lists only objects still in play, so an unlisted
  // object cannot arrive while it is open. Waiting for one hung this suite for four minutes per
  // attempt on CI (2026-12-01): a balloon touched down between the test's last check and this
  // call. An optional target that is gone closes the chooser; a required one fails within 15s.
  const options = chooser.getByRole('button', { name: new RegExp(`^Select ${kind} `) });
  if (optional && await options.count() <= index) { await close(page); return false; }
  await options.nth(index).press('Enter', { timeout: 15_000 });
  return true;
}
async function targetCast(page: Page, kind: string, spell: string, index = 0, optional = false) {
  await readySpell(page, spell);
  const manual = /manual/i.test(await page.locator('.round-info').textContent() ?? '');
  if (!await choose(page, kind, index, optional)) return false;
  if (manual) await page.getByRole('button', { name: 'Cast', exact: true }).press('Enter');
  return true;
}
/** One round of "Catch the falling sky": two balloons, Ascendio as they fall. */
async function keepTwoAloft(page: Page): Promise<'won' | 'lost'> {
  const result = page.getByLabel('Lesson result'), ending = page.getByRole('region', { name: 'Round ending', exact: true });
  const over = async () => await result.isVisible() || await ending.isVisible();
  await page.locator('.target-button').press('Enter');
  await expect(page.getByRole('dialog', { name: 'Choose an object', exact: true }).getByRole('button', { name: /^Select balloon / })).toHaveCount(2);
  await page.getByRole('button', { name: 'Close panel', exact: true }).press('Enter');
  // Use the lesson's elapsed time, not a delay added after every pair of UI interactions.
  // Six timely waves still use the real physics and the lesson's twelve-cast budget.
  for (let wave = 0; wave < 6 && !await over(); wave++) {
    await expect.poll(async () => await over() ? 20
      : Number((await page.locator('.score').textContent())?.replace('s', '')), { timeout: 15_000 }).toBeGreaterThanOrEqual(2 + wave * 3);
    for (let i = 0; i < 2 && !await over(); i++) await targetCast(page, 'balloon', 'Ascendio', i, true);
  }
  await expect.poll(async () => await ending.isVisible() ? 'lost'
    : (await page.locator('.round-info').textContent() ?? '').includes('Level 4') ? 'won' : 'running', { timeout: 25_000 }).not.toBe('running');
  return await ending.isVisible() ? 'lost' : 'won';
}
async function enter(page: Page) { await page.getByRole('button', { name: 'Enter space', exact: true }).click({ timeout: 30_000 }); }
async function lessons(page: Page) { await menu(page); await page.getByRole('dialog').getByRole('button', { name: 'Lessons & discoveries', exact: true }).click(); }
async function liftAll(page: Page) { for (let i = 0; i < 5; i++) await targetCast(page, 'balloon', 'Wingardium Leviosa', i); }
async function expectTimedFinish(page: Page) {
  // Physics limits catch-up per frame: software rendering can need more than
  // 35 wall-clock seconds to finish the unchanged 20-second simulation.
  await expect(page.getByLabel('Seconds aloft')).toHaveText('20.0s', { timeout: 150_000 });
}
async function point(page: Page, at: [number, number, number]) {
  const bounds = (await page.locator('canvas[data-runtime]').boundingBox())!, aspect = bounds.width / bounds.height;
  const camera = new PerspectiveCamera(bounds.width < bounds.height ? 90 : 60, aspect, 0.1, 100);
  camera.position.set(0, 1.75, 5.7); camera.lookAt(0, 2.8, -1); camera.updateMatrixWorld();
  const p = new Vector3(...at).project(camera); return { x: bounds.x + (p.x + 1) * bounds.width / 2, y: bounds.y + (1 - p.y) * bounds.height / 2 };
}

// Isolated fixture for interaction regressions, not evidence of earned progression.
// Raw IndexedDB keeps this usable against the production build without a runtime backdoor.
async function unlockFixtureSpells(page: Page) {
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.evaluate(async () => {
    const request = <T,>(value: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      value.onsuccess = () => resolve(value.result); value.onerror = () => reject(value.error);
    });
    for (const info of await indexedDB.databases()) {
      const db = await request(indexedDB.open(info.name!));
      if (!db.objectStoreNames.contains('statements')) { db.close(); continue; }
      const rows = await request(db.transaction('statements').objectStore('statements').getAll());
      const achievements = rows.filter(row => row.p.value === 'urn:kbase:predicate/achievement-id'
        && ['first-lift', 'rising-practice', 'workshop-trial', 'grove-trial'].includes(row.o.value));
      if (achievements.length !== 4) { db.close(); continue; }
      const tx = db.transaction('statements', 'readwrite'), now = Date.now();
      const done = new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      for (const row of achievements) tx.objectStore('statements').put({ ...row, id: crypto.randomUUID(),
        p: { kind: 'iri', value: 'urn:kbase:predicate/earned-mode' }, o: { kind: 'literal', value: 'tap' },
        status: 'refined', createdAt: now, updatedAt: now });
      await done; db.close(); return;
    }
    throw new Error('The isolated fixture could not find the spellbook.');
  });
  await page.reload();
}

for (const auto of [false, true]) test(`Alohomora only casts on a compatible selected object with auto-cast ${auto ? 'on' : 'off'}`, async ({ page }) => {
  await page.goto('/spells'); await unlockFixtureSpells(page);
  if (!auto) { await menu(page); await page.getByRole('button', { name: /^Auto-cast on/ }).click(); await close(page); }
  await enter(page); await readySpell(page, 'Alohomora');
  const castButton = page.getByRole('button', { name: 'Cast', exact: true });
  await expect(castButton).toBeDisabled();
  await choose(page, 'balloon'); await expect(castButton).toBeDisabled();
  await page.locator('.target-button').click();
  await expect(page.locator('[data-object-id="room-door"]')).toHaveAttribute('data-opened', 'false');
  await expect(page.locator('[data-object-id="room-grove-door"]')).toHaveAttribute('data-opened', 'false');
  await expect(page.locator('[data-object-id="room-chest"]')).toHaveAttribute('data-opened', 'false'); await close(page);
  // Choosing a spell with an already selected compatible object still must not cast.
  if (!auto) {
    await choose(page, 'chest'); await readySpell(page, 'Lumos'); await readySpell(page, 'Alohomora');
    await page.locator('.target-button').click();
    await expect(page.locator('[data-object-id="room-chest"]')).toHaveAttribute('data-opened', 'false'); await close(page);
    await castButton.click();
  } else {
    await readySpell(page, 'Alohomora');
    const chest = await point(page, [-6.3, 0.27, -2.5]);
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...chest, id: 1 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(page.getByLabel('Collected treasures')).toContainText(/Ward|Keep-aloft/);
  await page.locator('.target-button').click(); await page.locator('[data-object-id="room-door"]').click();
  if (!auto) {
    await page.locator('.target-button').click();
    await expect(page.locator('[data-object-id="room-door"]')).toHaveAttribute('data-opened', 'false'); await close(page);
    await castButton.click();
  }
  await expect(page.locator('.round-info')).toContainText('Ember Workshop', { timeout: 30_000 });
});

test('default easy entry, locked spells, settings import/export and saved tap preference', async ({ page }) => {
  await page.goto('/interact?source=legacy'); await expect(page).toHaveURL(/\/spells\?source=legacy$/);
  await expect(page.locator('.ready-spell')).toContainText('Wingardium Leviosa');
  await menu(page); await expect(page.locator('.chips button')).toHaveCount(24); await expect(page.locator('.chips svg')).toHaveCount(24);
  await expect(page.locator('.chips').getByRole('button', { name: 'Alohomora Level 3' })).toBeDisabled();
  await page.getByRole('button', { name: 'Lock spell', exact: true }).click(); await expect(page.getByLabel('Ready spell', { exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Spell locked', exact: true }).click();
  await page.getByRole('button', { name: /^Auto-cast on/ }).click();
  await page.getByRole('button', { name: 'Space settings', exact: true }).click();
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download JSON', exact: true }).click();
  const file = await download; expect(file.suggestedFilename()).toBe('reckons-spells.json');
  const stream = await file.createReadStream(), chunks: Buffer[] = []; for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  const settings = JSON.parse(Buffer.concat(chunks).toString()); expect(settings.settings.clickToCast).toBe(false);
  await page.getByLabel('Import settings file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{bad') });
  await expect(page.getByRole('dialog')).toContainText('not valid JSON');
  settings.settings.micGain = 2;
  await page.getByLabel('Import settings file').setInputFiles({ name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(settings)) });
  await expect(page.getByRole('dialog')).toContainText('Settings imported');
  await page.reload(); await menu(page); await expect(page.getByRole('button', { name: /^Auto-cast off/ })).toHaveAttribute('aria-pressed', 'false');
});

test('earned progression persists, reaches level five, opens a real chest and a labelled route', async ({ page }) => {
  // Room for up to three rounds of the timed Ascendio lesson below, at software-GPU speed.
  test.setTimeout(420_000);
  await page.goto('/spells'); await enter(page); await liftAll(page);
  await expectTimedFinish(page);
  await expect(page.locator('.round-info')).toContainText('Level 3', { timeout: 35_000 });
  await expect(page.getByLabel('Lesson result')).toContainText('Stay and explore');
  await targetCast(page, 'potion', 'Accio'); await expect(page.locator('.notice')).toContainText('Accio');
  await page.reload(); await lessons(page);
  await expect(page.getByRole('dialog')).toContainText('Earned: tap');
  await page.getByRole('button', { name: 'Play Catch the falling sky', exact: true }).click();
  // Scripted casts race real physics. On CI's software GPU a slow stretch can let a balloon touch
  // down before the next Ascendio, and the game ends the round as lost, exactly as it would for a
  // person. A person presses Try Again, so the test does too, at most three rounds, and records
  // each loss in the report so a run that needed a retry says so instead of passing silently.
  const ending = page.getByRole('region', { name: 'Round ending', exact: true });
  for (let round = 1; await keepTwoAloft(page) === 'lost'; round++) {
    const why = (await ending.textContent())?.replace(/\s+/g, ' ').trim();
    test.info().annotations.push({ type: 'retried round', description: `Catch the falling sky, round ${round} lost: ${why}` });
    expect(round, `Catch the falling sky lost three rounds in a row; last: ${why}`).toBeLessThan(3);
    await ending.getByRole('button', { name: 'Try Again', exact: true }).click();
  }
  await expect(page.locator('.round-info')).toContainText('Level 4', { timeout: 25_000 });
  await lessons(page); await page.getByRole('button', { name: 'Play A difficult delivery', exact: true }).click();
  await expect(page.locator('.round-info')).toContainText('Ember Workshop'); await enter(page);
  await targetCast(page, 'box', 'Bombarda');
  await expect(page.locator('.round-info')).toContainText('Level 5', { timeout: 15_000 });
  await targetCast(page, 'chest', 'Alohomora');
  await expect(page.getByLabel('Collected treasures')).toContainText(/Slow-fall|Freeze-guard/);
  await page.locator('.target-button').click(); await expect(page.locator('[data-object-id="workshop-chest"]')).toHaveAttribute('data-opened', 'true');
  await expect(page.getByRole('button', { name: /^Select star / })).toHaveCount(0);
  await page.locator('[data-object-id="workshop-chest"]').click();
  await expect(page.getByLabel('Collected treasures').getByRole('button')).toHaveCount(1);
  await targetCast(page, 'door', 'Alohomora');
  await expect(page.locator('.round-info')).toContainText('Moon Study', { timeout: 20_000 });
  await lessons(page); await expect(page.getByRole('dialog')).toContainText('Tools of the trade'); await expect(page.getByRole('dialog')).toContainText('The other side of the door');
  await page.getByRole('button', { name: 'Play Three new possibilities', exact: true }).click(); await enter(page);
  for (let i = 0; i < 3; i++) await targetCast(page, 'balloon', 'Lapifors');
  await expect(page.locator('.round-info')).toContainText('Level 6'); await menu(page);
  await expect(page.locator('.chips button:enabled')).toHaveCount(24);
});

test('a door stays where it stands when a spell lifts it (Matt, 2026-12-03 iPad test)', async ({ page }) => {
  await page.goto('/spells'); await enter(page);
  // The object list renders only while the chooser is open (it pauses the round), so open it to read.
  const doors = page.locator('.target-list [data-object-id$="door"]');
  const where = async () => {
    await page.locator('.target-button').press('Enter'); await expect(doors.first()).toBeAttached();
    const at = await doors.evaluateAll(list => list.map(b => b.getAttribute('data-position')));
    await page.getByRole('button', { name: 'Close panel', exact: true }).press('Enter');
    return at;
  };
  const before = await where(); expect(before.length).toBeGreaterThan(0);
  // Before the fix, Wingardium Leviosa un-froze the door, and the bounds clamp pulled it into the room.
  await targetCast(page, 'door', 'Wingardium Leviosa');
  await page.waitForTimeout(1_500);
  expect(await where()).toEqual(before);
});

test('very easy is optional and does not advance the skill ladder', async ({ page }) => {
  await page.goto('/spells'); await lessons(page);
  await page.getByRole('button', { name: 'Play The quietest spell', exact: true }).click(); await cast(page, 'Petrificus Totalus');
  await page.locator('.target-button').click(); await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(5); await close(page);
  await expect(page.getByLabel('Lesson result')).toContainText('The quietest spell complete');
  for (const name of ['Choose Lesson', 'Try Again', 'Explore']) await expect(page.getByLabel('Lesson result').getByRole('button', { name, exact: true })).toBeVisible();
  await page.getByLabel('Lesson result').getByRole('button', { name: 'Explore', exact: true }).click();
  await expect(page.getByLabel('Lesson result')).not.toBeVisible();
  await expect(page.locator('.round-info')).toContainText('Level 1');
  await lessons(page); await expect(page.getByRole('button', { name: 'Play Catch the falling sky', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Play A little lift', exact: true }).click(); await expect(page.locator('.ready-spell')).toContainText('Wingardium');
  const ending = page.getByRole('region', { name: 'Round ending', exact: true });
  await expect(ending).toBeVisible({ timeout: 35_000 });
  for (const name of ['Choose Lesson', 'Try Again', 'Explore']) await expect(ending.getByRole('button', { name, exact: true })).toBeVisible();
  await ending.getByRole('button', { name: 'Explore', exact: true }).click(); await expect(ending).not.toBeVisible();
  await cast(page, 'Lumos'); await expect(page.locator('.notice')).toContainText('Lumos');
});

test('Lumos reveals the moonlit willow and earns Moonwatcher once, persisting after reload', async ({ page }) => {
  await page.goto('/spells'); await enter(page);
  await cast(page, 'Lumos'); await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'false');
  await targetCast(page, 'window', 'Lumos');
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'true');
  await expect(page.getByLabel('Space reaction')).toContainText('werewolf');
  await cast(page, 'Lumos'); await lessons(page);
  await expect(page.getByRole('dialog')).toContainText('25 experience'); await expect(page.getByRole('dialog')).toContainText('Moonwatcher');
  await page.reload(); await lessons(page);
  await expect(page.getByRole('dialog')).toContainText('25 experience'); await expect(page.getByRole('dialog')).toContainText('Moonwatcher');
});

test('the game editor and spaces gallery both lead into the interactive view', async ({ page }) => {
  await page.goto('/spells'); await menu(page);
  await page.getByRole('button', { name: 'Space settings', exact: true }).click();
  await page.getByRole('button', { name: 'Open full editor', exact: true }).click();
  await page.getByRole('link', { name: 'Enter interactive view', exact: true }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/spells\?kb=/); await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.goto('/kb');
  await page.getByRole('link', { name: 'Enter interactive view · Spell Canvas · The Moon Study', exact: true }).click();
  await expect(page).toHaveURL(/\/spells\?kb=/); await expect(page.locator('.round-info')).toContainText('Moon Study', { timeout: 30_000 });
});

test('a conventional remote can choose spells and targets without casting on focus', async ({ page }) => {
  await page.goto('/spells'); await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  const focusWithArrows = async (name: string) => {
    const desired = page.getByRole('button', { name, exact: true });
    for (let i = 0; i < 45; i++) {
      if (await desired.evaluate(el => document.activeElement === el)) return;
      await page.keyboard.press('ArrowDown');
    }
    throw new Error(`Remote could not reach ${name}`);
  };
  await focusWithArrows('Enter space'); await page.keyboard.press('Enter');
  await focusWithArrows('Choose ready spell'); await page.keyboard.press('Enter');
  await focusWithArrows('Lumos'); await page.keyboard.press('Enter');
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'false');
  await focusWithArrows('Select an object'); await page.keyboard.press('Enter');
  const windowButton = page.getByRole('button', { name: /^Select window / });
  const name = (await windowButton.getAttribute('aria-label'))!;
  await focusWithArrows(name);
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'false');
  await page.keyboard.press('Enter');
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'true');
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', keyCode: 461, bubbles: true })));
  await expect(page.getByRole('dialog', { name: 'Spell menu', exact: true })).toBeVisible();
});

test('manual mastery is distinct and changing casting mode mid-round makes practice', async ({ page }) => {
  test.setTimeout(420_000); // Two real timed rounds, including setup and the manual target/Cast inputs.
  await page.goto('/spells'); await menu(page); await page.getByRole('button', { name: /^Auto-cast on/ }).click();
  await expect(page.getByRole('button', { name: /^Auto-cast off/ })).toHaveAttribute('aria-pressed', 'false'); await close(page);
  await enter(page); await liftAll(page); await expectTimedFinish(page);
  await expect(page.locator('.round-info')).toContainText('Level 3', { timeout: 35_000 });
  await lessons(page); await expect(page.getByRole('dialog')).toContainText('Earned: manual');
  await page.getByRole('button', { name: 'Replay A little lift', exact: true }).click(); await liftAll(page);
  await menu(page); await page.getByRole('button', { name: /^Auto-cast off/ }).click();
  await expect(page.getByRole('button', { name: /^Auto-cast on/ })).toHaveAttribute('aria-pressed', 'true'); await close(page);
  await expectTimedFinish(page);
  await expect(page.getByLabel('Lesson result')).toContainText('Practice complete', { timeout: 35_000 });
  await lessons(page); await expect(page.getByRole('dialog')).toContainText('225 experience');
  await expect(page.getByRole('dialog')).not.toContainText('Earned: manual + tap');
});

test('mouse and touch materialize scenery only on a spell; dragging marks practice', async ({ page }) => {
  await page.goto('/spells'); await menu(page); await page.getByRole('button', { name: /^Auto-cast on/ }).click(); await close(page); await enter(page);
  await page.locator('.target-button').click(); const plant = page.locator('[data-object-id="room-plant"]');
  await expect(plant).toHaveAttribute('data-materialized', 'false'); await plant.click();
  const p = await point(page, [5.3, 0.38, -3.1]);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 40, p.y - 40, { steps: 4 }); await page.mouse.up();
  await page.locator('.target-button').click(); await expect(plant).toHaveAttribute('data-materialized', 'false'); await plant.click();
  await menu(page); await page.getByRole('button', { name: /^Auto-cast off/ }).click(); await close(page);
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.locator('.target-button').click(); await expect(plant).toHaveAttribute('data-materialized', 'true');
  await close(page);
  // A levitated plant rises; freeze the active world before the drag assertion.
  await cast(page, 'Petrificus Totalus');
  await expect(page.locator('.notice')).toContainText('Petrificus');
  await page.mouse.move(p.x, p.y - 5); await page.mouse.down(); await page.mouse.move(p.x - 80, p.y - 65, { steps: 6 }); await page.mouse.up();
  await page.keyboard.press('q'); await expect(page.getByRole('dialog')).toBeVisible();
  const elapsed = await page.locator('.score').innerText(); await page.waitForTimeout(350); await expect(page.locator('.score')).toHaveText(elapsed);
});

test('custom objects and treasure selection authored in the graph survive reload on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/spells'); await menu(page);
  await page.getByRole('button', { name: 'Edit space', exact: true }).click();
  const href = await page.getByRole('link', { name: 'Edit in another tab' }).getAttribute('href');
  const editor = await page.context().newPage();
  await editor.goto(`${href}&sel=${encodeURIComponent('i:urn:kbase:concept/spell-room')}`);
  await editor.getByRole('button', { name: /Game attributes/ }).click();
  for (const [field, value] of [['custom-mode', 'true'], ['custom-rabbit-count', '2'], ['custom-balloon-count', '3'], ['treasure-pool', 'bonus-cast']]) {
    await editor.getByLabel(field, { exact: true }).fill(value);
    await editor.getByLabel(field, { exact: true }).press('Enter');
    await expect(editor.locator('.schema-save-status')).toHaveText('Saved');
    await expect(editor.getByLabel(field, { exact: true })).toHaveValue(value);
  }
  await editor.reload();
  await editor.getByRole('button', { name: /Game attributes/ }).click();
  await expect(editor.getByLabel('treasure-pool', { exact: true })).toHaveValue('bonus-cast');
  await page.bringToFront(); await page.reload();
  await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
  await enter(page);
  await page.locator('.target-button').click();
  await expect(page.getByRole('button', { name: /^Select rabbit / })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^Select balloon / })).toHaveCount(3);
});

test('the live 3D viewport fills desktop, portrait and landscape above the slim footer', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport); await page.goto('/spells'); await expect(page.getByRole('button', { name: 'Enter space', exact: true })).toBeVisible({ timeout: 30_000 });
    const canvas = page.locator('canvas[data-runtime]'); await expect(canvas).toHaveAttribute('data-scenery', 'live-3d'); await expect(canvas).toHaveAttribute('data-materials', 'scanned-pbr');
    const box = (await canvas.boundingBox())!, footer = (await page.locator('.spell-deck').boundingBox())!;
    expect(box.x).toBe(0); expect(box.y).toBe(0); expect(box.width).toBe(viewport.width); expect(Math.abs(box.height - footer.y)).toBeLessThan(1); expect(Math.abs(footer.y + footer.height - viewport.height)).toBeLessThan(1);
    await page.keyboard.press('q'); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('q'); await expect(page.getByRole('dialog')).not.toBeVisible();
  }
});

test('WebXR entry renders stereo, controller casting works, and session end restores the page', async ({ page }) => {
  await installSpellXR(page); await page.goto('/spells'); await page.getByRole('button', { name: 'Enter VR', exact: true }).click();
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-xr', 'presenting');
  await page.waitForTimeout(400);
  await page.evaluate(() => (window as any).__spellXR.select());
  await expect(page.locator('.notice')).toContainText('Wingardium Leviosa');
  // In-headset Pause/Resume: rays aim at world-space button centres, relative to the rig.
  await page.evaluate(() => (window as any).__spellXR.aim([0.89, 1.52, -2])); await page.waitForTimeout(100);
  await page.evaluate(() => (window as any).__spellXR.select()); const time = await page.locator('.score').innerText(); await page.waitForTimeout(350); await expect(page.locator('.score')).toHaveText(time);
  await page.evaluate(() => (window as any).__spellXR.select());
  await page.evaluate(() => (window as any).__spellXR.end()); await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-xr', 'idle');
  await page.keyboard.press('q'); await expect(page.getByRole('dialog')).toBeVisible();
});

test('look controls and background dragging move the camera while targets retain their identities', async ({ page }) => {
  await page.goto('/spells'); await expect(page.getByRole('button', { name: 'Look left', exact: true })).toBeVisible({ timeout: 30_000 });
  const canvas = page.locator('canvas[data-runtime]');
  await page.getByRole('button', { name: 'Look left', exact: true }).click();
  await expect.poll(() => canvas.getAttribute('data-look-angle')).toMatch(/^-0\.3/);
  await page.getByRole('button', { name: 'Centre view', exact: true }).click();
  await expect.poll(async () => Math.abs(Number(await canvas.getAttribute('data-look-angle')))).toBeLessThan(0.01);
  await page.keyboard.press('ArrowRight'); await expect.poll(async () => Number(await canvas.getAttribute('data-look-angle'))).toBeGreaterThan(0.25);
  await page.getByRole('button', { name: 'Centre view', exact: true }).click(); await enter(page);
  const bounds = (await canvas.boundingBox())!, x = bounds.width * 0.85, y = bounds.height * 0.85;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 150, y, { steps: 10 }); await page.mouse.up();
  await expect.poll(async () => Number(await canvas.getAttribute('data-look-angle'))).toBeGreaterThan(0.3);
  await page.locator('.target-button').click(); await expect(page.locator('[data-object-id="room-door"]')).toContainText('To Ember Workshop'); await expect(page.locator('[data-object-id="room-grove-door"]')).toContainText('To Glass Grove');
  await expect(page.locator('[data-object-id="room-door"]')).toHaveAttribute('data-materialized', 'false');
});

test('WebXR permission rejection is recoverable and gaze can activate headset controls', async ({ page }) => {
  await installSpellXR(page); await page.goto('/spells');
  await page.evaluate(() => (window as any).__spellXR.deny(true)); await page.getByRole('button', { name: 'Enter VR', exact: true }).click();
  await menu(page); await expect(page.getByRole('dialog')).toContainText('Headset permission denied');
  await page.evaluate(() => (window as any).__spellXR.deny(false)); await page.getByRole('button', { name: 'Enter VR', exact: true }).click();
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-xr', 'presenting'); await page.waitForTimeout(400);
  // The balloons rise first and hover near 4.6 for about two seconds: the one place a still gaze can rest on one.
  await page.evaluate(() => (window as any).__spellXR.gaze([0, 4.5, -5.3]));
  await expect(page.locator('.notice')).toContainText('Wingardium', { timeout: 20_000 });
  await readySpell(page, 'Lumos');
  // The lower centre of the window clears the balloons and the gap between the VR buttons.
  await page.evaluate(() => (window as any).__spellXR.gaze([0, 0.5, -14.1]));
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-moon-discovered', 'true', { timeout: 10_000 });
  await page.evaluate(() => (window as any).__spellXR.gaze([0.89, 0.92, -2]));
  await expect(page.locator('canvas[data-runtime]')).toHaveAttribute('data-xr', 'idle', { timeout: 10_000 });
});

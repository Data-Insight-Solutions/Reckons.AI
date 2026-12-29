import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { clearStorage } from './helpers';

/** F334.3 — files and notes in Sources, start to finish, with no AI: nothing here may contact a model. */
const stored = (page: Page) => page.evaluate(async () => {
  const load = (path: string) => import(/* @vite-ignore */ path);
  const { db } = await load('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
  const { readRetainedSourceText } = await load('/src/lib/stores/source-corpus.ts') as typeof import('../../src/lib/stores/source-corpus');
  const sources = await db.sources.toArray();
  return {
    statements: await db.statements.count(),
    sources: await Promise.all(sources.map(async (s) => ({ id: s.id, title: s.title, folder: s.folder, kind: s.kind, text: await readRetainedSourceText(s.hash) }))),
  };
});
const byTitle = async (page: Page, title: string) => (await stored(page)).sources.find((s) => s.title === title);

async function openFiles(page: Page) {
  await page.goto('/?add=source');
  const form = page.getByRole('form', { name: 'Add a source' });
  await expect(form).toBeVisible({ timeout: 20_000 });
  await page.getByRole('group', { name: 'Source presentation' }).getByRole('button', { name: 'Files', exact: true }).click();
  // The list needs the room on a phone, where the picker and the list share the screen.
  const close = page.getByRole('button', { name: 'Close', exact: true });
  if (await close.isVisible()) await close.click();
  const pane = page.getByRole('region', { name: 'Files' });
  await expect(pane).toBeVisible();
  return pane;
}
async function writeNote(page: Page, title: string, folder: string, text: string) {
  const pane = page.getByRole('region', { name: 'Files' });
  await pane.getByRole('button', { name: 'New note' }).click();
  const note = pane.getByRole('form', { name: 'New note' });
  await note.getByLabel('Title').fill(title);
  await note.getByLabel('Folder').fill(folder);
  await note.getByLabel('Text').fill(text);
  await note.getByRole('button', { name: 'Save note' }).click();
  await expect(note).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await clearStorage(page);
});

test('write a note, change it, and find both the note and its new text after a reload', async ({ page }, info) => {
  const pane = await openFiles(page);
  await writeNote(page, '', 'Harbor', 'Ferry times\nThe ferry leaves at dawn.');
  // Titled by its first line, and the folder it was filed in is open.
  await expect(pane.getByRole('button', { name: /^Ferry times/ })).toBeVisible();
  await expect(pane.getByRole('navigation', { name: 'Folder' }).getByRole('button', { name: 'Harbor' })).toHaveAttribute('aria-current', 'page');

  await pane.getByRole('button', { name: 'Edit Ferry times' }).click();
  const note = pane.getByRole('form', { name: 'Edit note' });
  await expect(note.getByLabel('Text')).toHaveValue(/leaves at dawn/);
  await note.getByLabel('Text').fill('The ferry leaves at noon.');
  await page.screenshot({ path: info.outputPath('note.png') });
  // Changing the view must not lose what was typed.
  const modes = page.getByRole('group', { name: 'Source presentation' });
  if (!await modes.isVisible()) await page.locator('.source-picker > summary').click(); // folded on a phone
  await modes.getByRole('button', { name: 'Graph', exact: true }).click();
  await modes.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(note.getByLabel('Text')).toHaveValue('The ferry leaves at noon.');
  await note.getByRole('button', { name: 'Cancel' }).click();
  await expect(note.getByRole('button', { name: 'Discard what you wrote' })).toBeVisible();
  await note.getByRole('button', { name: 'Keep writing' }).click();
  await note.getByRole('button', { name: 'Save note' }).click();
  await expect(note).toBeHidden();

  await page.reload();
  await openFiles(page);
  await pane.getByRole('button', { name: /Harbor/ }).click();
  await pane.getByRole('button', { name: /^Ferry times/ }).click();
  await expect(page.getByRole('region', { name: 'Source details' }).getByText('The ferry leaves at noon.')).toBeVisible();
  expect((await stored(page)).sources).toHaveLength(1);
});

test('add several files: the readable ones arrive, a repeat and a picture are named and left out', async ({ page }, info) => {
  const pane = await openFiles(page);
  const text = (name: string, body: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
  await pane.getByLabel('Add files').setInputFiles([
    text('tides.txt', 'High tide at six.'), text('crew.md', '# Crew\nAda is the captain.'),
    text('tides-copy.txt', 'High tide at six.'), { name: 'boat.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 0, 0]) },
  ]);
  await expect(pane.getByText('2 files added.')).toBeVisible();
  await expect(pane.getByText(/Already here, not added again: tides-copy\.txt/)).toBeVisible();
  await expect(pane.getByText(/boat\.png is not a text or PDF file/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('files.png') });
  expect((await stored(page)).sources.map((s) => s.title).sort()).toEqual(['crew', 'tides']);

  // The copy saved out is the file that went in.
  await pane.getByLabel('Select crew').check();
  const waiting = page.waitForEvent('download');
  await pane.getByRole('button', { name: 'Save a copy' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('crew.md');
  expect(await readFile(await download.path(), 'utf8')).toBe('# Crew\nAda is the captain.');
});

test('drop files on the list, into the folder that is open', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-chrome', 'dropping needs a mouse');
  const pane = await openFiles(page);
  await writeNote(page, 'Anchor', 'Harbor', 'Text.');
  const data = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(['Low tide at noon.'], 'low.txt', { type: 'text/plain' })); return d; });
  await pane.locator('.source-files').dispatchEvent('drop', { dataTransfer: data });
  await expect(pane.getByText('1 file added.')).toBeVisible();
  expect(await byTitle(page, 'low')).toMatchObject({ folder: 'Harbor', text: 'Low tide at noon.' });
});

test('rename, move, rename the folder, search', async ({ page }) => {
  const pane = await openFiles(page);
  for (const t of ['One', 'Two', 'Three']) {
    await writeNote(page, t, '', `Text of ${t}.`);
  }
  await pane.getByLabel('Select One').check();
  await pane.getByRole('button', { name: 'Rename', exact: true }).click();
  await pane.getByRole('form', { name: 'Rename file' }).getByLabel('Name').fill('First');
  await page.keyboard.press('Enter');
  await expect(pane.getByRole('button', { name: /^First/ })).toBeVisible();

  await pane.getByLabel('Select First').check();
  await pane.getByLabel('Select Two').check();
  await pane.getByRole('button', { name: 'Move', exact: true }).click();
  await pane.getByRole('form', { name: 'Move files' }).getByLabel('Move to folder').fill('Trips / 2026');
  await page.keyboard.press('Enter');
  await expect(pane.getByRole('button', { name: /Trips 2 files/ })).toBeVisible();

  await pane.getByRole('button', { name: /Trips/ }).click();
  await pane.getByRole('button', { name: 'Rename folder' }).click();
  await pane.getByRole('form', { name: 'Rename folder' }).getByLabel('Folder').fill('Journeys');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await byTitle(page, 'Two'))?.folder).toBe('Journeys/2026');

  await pane.getByRole('button', { name: 'All files' }).click();
  await pane.getByRole('searchbox').fill('first');
  await expect(pane.getByRole('button', { name: /^First.*in Journeys\/2026/ })).toBeVisible();
  await expect(pane.getByRole('button', { name: /^Three/ })).toBeHidden();
});

test('deleting says what goes with it, and undo brings back every statement', async ({ page }, info) => {
  const pane = await openFiles(page);
  await writeNote(page, 'Ferry', '', 'The harbor ferry leaves Pier Nine.');
  const { id } = (await byTitle(page, 'Ferry'))!;
  await page.evaluate(async (sourceId) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { addStatements } = await load('/src/lib/stores/kb.svelte.ts') as typeof import('../../src/lib/stores/kb.svelte');
    const { iri, lit } = await load('/src/lib/rdf/types.ts') as typeof import('../../src/lib/rdf/types');
    const now = Date.now();
    await addStatements(['Pier Nine', 'Pier Ten'].map((o, i) => ({ id: `s${i}`, s: iri('urn:kbase:concept/ferry'), p: iri('urn:kbase:predicate/leaves'), o: lit(o), g: iri(`urn:kbase:source/${sourceId}`), sourceId, status: 'confirmed', confidence: 1, createdAt: now, updatedAt: now })) as never);
  }, id);
  await expect(pane.getByRole('button', { name: /^Ferry.*2 statements/ })).toBeVisible();
  await pane.getByLabel('Select Ferry').check();
  await pane.getByRole('button', { name: 'Delete', exact: true }).click();
  const ask = pane.getByRole('form', { name: 'Confirm deletion' });
  await expect(ask).toContainText('Delete 1 file and the 2 statements that came from it?');
  await page.screenshot({ path: info.outputPath('delete.png') });
  expect((await stored(page)).statements).toBe(2);
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect(pane.getByText(/Deleted “Ferry” and 2 statements/)).toBeVisible();
  expect(await stored(page)).toEqual({ statements: 0, sources: [] });
  await pane.getByRole('button', { name: 'Undo' }).click();
  await expect(pane.getByRole('button', { name: /^Ferry.*2 statements/ })).toBeVisible();
  expect((await stored(page)).statements).toBe(2);
});

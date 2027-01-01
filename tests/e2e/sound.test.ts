import { test, expect, type Locator } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';
import { advertiseRunner, finishJob, jobRequests, linkRunner } from './synthetic-runner';

/** F337.1: a tune and a spoken text are made, kept and played. The voice is the silent stand-in: only a person can say how the real one sounds. */
test.beforeEach(async ({ page }) => { await page.addInitScript(() => localStorage.setItem('reckons-test-voice', '1')); await clearStorage(page); await page.evaluate(() => localStorage.setItem('reckons-test-voice', '1')); await waitForApp(page); });
const plays = async (audio: Locator, seconds: number) => {
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.error?.message ?? Math.round(a.duration))).toBe(seconds);
  await audio.evaluate((a: HTMLAudioElement) => { a.muted = true; return a.play(); });
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.1);
};

test('a tune is made without AI, kept, and plays after a reload', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/sound');
  await page.getByRole('button', { name: 'Brave' }).click();
  await page.getByRole('button', { name: '15 seconds' }).click();
  await page.getByRole('button', { name: 'Make a tune' }).click();
  const tune = page.getByTestId('tune');
  await plays(tune.locator('audio'), 15);
  // It is a sound, not silence.
  expect(await tune.locator('audio').evaluate(async (a: HTMLAudioElement) => { const d = await new AudioContext().decodeAudioData(await (await fetch(a.src)).arrayBuffer()); return Math.max(...d.getChannelData(0).slice(0, 48000)); })).toBeGreaterThan(0.1);
  await tune.getByRole('button', { name: 'Save to this space' }).click();
  await expect(tune.getByRole('button', { name: 'Saved in this space' })).toBeDisabled();
  await page.screenshot({ path: info.outputPath('sound.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await page.reload();
  const kept = page.getByTestId('kept-sound');
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText('Brave tune');
  await plays(kept.locator('audio'), 15); // kept, so the page's own rules must let it play

  // On the canvas it is a sound with a player, not a wall of text.
  await page.goto('/');
  const collapse = page.getByRole('button', { name: 'Collapse notifications', exact: true });
  await page.addLocatorHandler(collapse, () => collapse.click()); // a welcome note arrives when it likes
  await page.getByPlaceholder('search nodes or facts…').fill('Brave tune');
  await page.locator('.sb-node-row').filter({ hasText: 'Brave tune' }).first().click();
  await plays(page.getByTestId('sound-detail'), 15);
  await expect(page.getByRole('region', { name: 'Node sources' })).not.toContainText('data:audio');
  if (!info.project.name.startsWith('mobile')) {
    await page.locator('[data-testid^="asset-open-sound"]').click();
    await plays(page.getByTestId('asset-audio'), 15);
  }
  await page.screenshot({ path: info.outputPath('canvas.png') });
  await page.goto('/sound');
  await kept.getByRole('button', { name: 'Delete' }).click();
  await kept.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(kept).toHaveCount(0);
});

test('a text is read aloud and kept with who read it', async ({ page }) => {
  await page.goto('/sound');
  await expect(page.getByRole('button', { name: 'Read it aloud' })).toBeDisabled();
  await page.getByLabel('Text').fill('The fox woke up. The sea was calm.');
  await page.getByLabel('Voice').selectOption('af_bella');
  await page.getByRole('button', { name: 'Read it aloud' }).click();
  const speech = page.getByTestId('speech');
  await speech.getByRole('button', { name: 'Save to this space' }).click();
  await expect(page.getByTestId('kept-sound')).toContainText('Spoken: The fox woke up.');
});

test('the plugin cards lead to it', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('searchbox').first().fill('narration');
  await expect(page.locator('[data-setting="sound"]')).toBeVisible();
});

test('music from a description is asked of the runner, arrives, and is kept until it is deleted', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile'), 'a phone cannot run it');
  await page.goto('/sound');
  const music = page.getByTestId('music');
  await expect(music).toContainText('no browser or phone can run it');
  await expect(music.getByRole('button', { name: 'Make music' })).toHaveCount(0); // nothing to press before there is a runner
  await advertiseRunner(page, ['music']); await linkRunner(page);
  await expect(music).toContainText('music: synthetic missing model', { timeout: 15_000 });
  await page.reload(); await advertiseRunner(page); await linkRunner(page);
  await music.getByLabel('What it should sound like').fill('Calm piano and strings');
  await music.getByRole('button', { name: '1 minute' }).click();
  await music.getByRole('button', { name: 'Make music' }).click();
  const piece = page.getByTestId('piece');
  await expect(piece).toContainText('Waiting for its turn');
  await expect.poll(async () => (await jobRequests(page)).length).toBe(1); // the request is written just after the words appear
  const [job] = await jobRequests(page);
  expect(job).toMatchObject({ stage: 'music', prompt: 'Calm piano and strings', seconds: 60 });
  await finishJob(page, job.id);
  await expect(piece).toContainText('waits in Review', { timeout: 15_000 });
  await expect.poll(() => piece.locator('audio').evaluate((a: HTMLAudioElement) => a.duration)).toBeGreaterThan(1);
  const kept = page.getByTestId('kept-sound');
  await expect(kept).toContainText('Music: Calm piano and strings');
  await expect.poll(() => kept.locator('audio').evaluate((a: HTMLAudioElement) => a.error?.message ?? a.duration)).toBeGreaterThan(1);
  await page.screenshot({ path: info.outputPath('music.png'), fullPage: true });
  await kept.getByRole('button', { name: 'Delete' }).click(); await kept.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(kept).toHaveCount(0);
});

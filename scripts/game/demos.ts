/** Manual local queue job: capture the actual game, never synthesize evidence of a spell. */
import { chromium } from '@playwright/test';
import { Parser } from 'n3';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

if (!process.argv.includes('--capture')) {
  console.log('Manual job: queue spell-canvas-demos with --capture. No browser launched.');
} else {
  const probe = createServer();
  const port = await new Promise<number>(done => probe.listen(0, '127.0.0.1', () => {
    const address = probe.address(); const value = address && typeof address === 'object' ? address.port : 0;
    probe.close(() => done(value));
  }));
  const server = spawn(process.execPath, [resolve('node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const root = join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'reckons/spell-demos', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(root, { recursive: true, mode: 0o700 });
  let serverErrors = ''; server.stderr.on('data', chunk => { serverErrors = (serverErrors + chunk).slice(-4000); });
  server.stdout.resume();
  const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const results: unknown[] = [];
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let tries = 0; ; tries++) {
      try { if ((await fetch(base + '/interact')).ok) break; } catch { /* starting */ }
      if (tries > 90 || server.exitCode !== null) throw new Error(`Local demo server failed: ${serverErrors}`);
      await new Promise(done => setTimeout(done, 500));
    }
    const quads = new Parser().parse(readFileSync('static/starter-spellbook.ttl', 'utf8'));
    const spells = quads.filter((q: { predicate: { value: string } }) => q.predicate.value === 'urn:kbase:predicate/spell-id');
    for (const spell of spells) {
      const title = quads.find((q: { subject: { value: string }; predicate: { value: string } }) => q.subject.value === spell.subject.value && q.predicate.value === 'urn:kbase:predicate/incantation')?.object.value;
      const context = await browser.newContext({ viewport: { width: 1000, height: 760 }, recordVideo: { dir: root, size: { width: 1000, height: 760 } } });
      const page = await context.newPage(); const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + '/interact');
      await page.getByRole('button', { name: 'Enter space', exact: true }).click({ timeout: 60000 });
      // A disposable demo profile exposes the entire spellbook; it is not evidence of earned play.
      await page.evaluate(async () => {
        const modulePath = '/src/lib/game/spells/spaces.ts';
        const { openGameSpaces } = await import(modulePath);
        const spaces = await openGameSpaces(() => {}, (message: string) => { throw new Error(message); });
        try { for (const id of ['first-lift', 'rising-practice', 'workshop-trial', 'grove-trial']) await spaces.earn(id, 'tap'); }
        finally { spaces.dispose(); }
      });
      await page.reload(); await page.getByRole('button', { name: 'Enter space', exact: true }).click({ timeout: 60000 });
      await page.locator('.menu-button').click();
      await page.getByRole('button', { name: /^Auto-cast on/ }).click();
      await page.getByRole('button', { name: 'Close panel', exact: true }).click();
      await page.locator('.target-button').click();
      await page.getByRole('button', { name: spell.object.value === 'alohomora' ? /^Select chest / : 'Select balloon 1', exact: spell.object.value !== 'alohomora' }).first().click();
      if (spell.object.value === 'liberacorpus') {
        await page.locator('.menu-button').click();
        await page.locator('.chips').getByRole('button', { name: 'Stupefy', exact: true }).click();
        await page.getByRole('button', { name: 'Cast', exact: true }).click();
      }
      if (!await page.getByRole('dialog', { name: 'Spell menu' }).isVisible()) await page.keyboard.press('q');
      await page.locator('.chips').getByRole('button', { name: title, exact: true }).click();
      await page.getByRole('button', { name: 'Cast', exact: true }).click();
      await page.waitForTimeout(1600);
      if (errors.length) throw new Error(`${spell.object.value}: ${errors.join('; ')}`);
      const video = page.video(); await context.close();
      if (!video) throw new Error('Browser did not record a video.');
      const file = `${spell.object.value}.webm`; await video.saveAs(join(root, file));
      results.push({ spell: spell.object.value, file, status: 'captured-needs-human-review' });
      writeFileSync(join(root, 'receipt.json'), JSON.stringify({ source: 'actual /interact route', profile: 'Isolated demonstration profile; lesson achievements preloaded to expose all spells. These recordings are not evidence of earned progression.', videos: results }, null, 2));
    }
    console.log(`Captured ${results.length} spell videos for local review in ${root}. No videos published or lifecycle statuses promoted.`);
  } finally { await browser.close(); server.kill('SIGTERM'); }
}

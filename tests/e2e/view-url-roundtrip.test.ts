/**
 * F309.1 — the browser half of the done-test: **a URL copied from any view reopens the same view**.
 *
 * static/reckons-roadmap.ttl, kb:view-state-params. The unit tests in
 * src/lib/view-state/__tests__/view-params.test.ts prove the registry parses and writes each
 * parameter; they cannot prove that the page's own writer leaves a parameter in the address after
 * the reader has applied it, or that a second page opened at that address shows the same control as
 * active. This spec drives each CONTROLLED parameter (control !== 'url-only' in VIEW_PARAMS) through
 * the visible control, copies the address, opens it in a new page of the same browser context and
 * reads the view back. Synthetic fixture data only (urn:view-roundtrip-fixture/…,
 * https://example.test/…).
 *
 * Two of these are worth reading first if a failure turns up:
 *
 *  - **layout=map** is the bug this branch fixed. The page's old hand-maintained whitelist did not
 *    list 'map', so a shared address naming the map layout was parsed as an unknown value and the
 *    writer deleted it: the address quietly stopped saying what the view was. The registry lists all
 *    ten LAYOUTS values, so the address now survives settle.
 *  - **a / b** travel together or not at all (+page.svelte:615-616 writes both only while the
 *    compare layout is on and both are set), so they get one test rather than two.
 *
 * Every parameter in VIEW_PARAMS whose control is not 'url-only' is covered here: perspective,
 * layout, interactive, f, src, types, detail, a+b, view. The 'url-only' ones (shelly, sel, focus,
 * cite, cam, lit, sels) have no labelled control to click — the page sets them from a canvas click,
 * a story step or a test URL — so they are out of scope for this file by construction; their parse
 * and write behaviour is the unit suite's.
 *
 * lit= is the exception, and it is here because F309's done-test names it: "lit=<iris> spotlights
 * from a link". The last two tests drive lit= through the address the way a story-step link does
 * (key form 'i:<iri>', confirmed in shelly-bridge.svelte.ts's setSpotlightKeys) and read the
 * page's data-spotlit-count attribute — without that attribute no browser test could see a
 * spotlight, which is why the attribute exists.
 */
import { test, expect, type BrowserContext, type Page } from '@playwright/test';

interface SeedOptions {
  /** One fact declaring an entity type — the type filter menu is offered only when a type occurs. */
  types?: boolean;
  /** One GPS coordinate — the map layout is offered only when coordinates exist. */
  coordinates?: boolean;
  /** Saved views for the Saved view select, which is offered only when at least one exists. */
  savedViews?: { id: string; name: string }[];
}

/**
 * Seed two provenance records with a handful of labelled entities between them, then reload so the
 * page reads them. Same shape as tests/e2e/interactive-mode.test.ts's seed(): a runtime import of
 * the app's own db and term constructors, a bulkPut, a setting, then a reload.
 */
async function seed(page: Page, opts: SeedOptions = {}) {
  await page.goto('/');
  await page.locator('nav').waitFor();
  await page.evaluate(async (opts: SeedOptions) => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
    const { iri, lit } = await runtimeImport('/src/lib/rdf/types.ts') as typeof import('../../src/lib/rdf/types');
    const NS = 'urn:view-roundtrip-fixture/';
    const KP = 'urn:kbase:predicate/';
    const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
    const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
    const SKOS_PREFLABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
    const at = Date.UTC(2026, 11, 1);
    const provenances = [
      { id: 'fixture-a', title: 'Fixture provenance A', kind: 'note' as const },
      { id: 'fixture-b', title: 'Fixture provenance B', kind: 'document' as const },
    ].map((p, n) => ({ ...p, uri: `https://example.test/${p.id}`, ingestedAt: at - n * 86_400_000 }));
    // Three entities in the first provenance record, two in the second; the first holds the ones that
    // connect to each other, so the hubs/islands filters have something to count.
    const st = (id: string, sourceId: string, subject: string, predicate: string, object: import('../../src/lib/rdf/types').Term) =>
      ({ id, sourceId, s: iri(NS + subject), p: iri(predicate), o: object, g: iri(`urn:kbase:source/${sourceId}`),
         confidence: 0.9, status: 'confirmed' as const, createdAt: at, updatedAt: at });
    const rows = [
      ...['hall', 'lamp', 'chair'].flatMap((name, n) => [
        st(`label-${name}`, 'fixture-a', name, RDFS_LABEL, lit(name)),
        ...(n > 0 ? [st(`contains-${name}`, 'fixture-a', 'hall', `${KP}contains`, iri(NS + name))] : []),
      ]),
      ...['bench', 'table'].flatMap((name) => [
        st(`label-${name}`, 'fixture-b', name, SKOS_PREFLABEL, lit(name)),
      ]),
    ];
    if (opts.types) rows.push(st('type-lamp', 'fixture-a', 'lamp', RDF_TYPE, iri('urn:kbase:type/Person')));
    if (opts.coordinates) rows.push(st('coord-bench', 'fixture-b', 'bench', `${KP}coordinates`, lit('37.7716, -119.0715')));
    await db.sources.bulkPut(provenances);
    await db.statements.bulkPut(rows);
    if (opts.savedViews?.length) {
      const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
      await updateSettings({
        prefer2D: true,
        researchViews: opts.savedViews.map((v) => ({ ...v, entities: [], predicates: [], statementIds: [] })),
      });
      return;
    }
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
    await updateSettings({ prefer2D: true });
  }, opts);
  await page.reload();
  await settled(page);
}

/** The canvas is up and laid out. In the provenance perspective the page draws no canvas at all. */
async function settled(page: Page) {
  await expect(page.locator('[data-graph-renderer="2d"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-graph-settled="true"]')).toBeVisible({ timeout: 20_000 });
}

/** The value the address currently carries for `name`, decoded. */
const param = async (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

/** Wait for the address to carry `name`, then hand the whole address back. */
async function copiedFrom(page: Page, name: string, value: string): Promise<string> {
  await expect.poll(() => param(page, name), {
    timeout: 15_000,
    message: `the address should carry ${name}=${value} once the control is used`,
  }).toBe(value);
  return page.url();
}

/** Open a copied address in a new page of the same context — same IndexedDB, same settings. */
async function reopen(context: BrowserContext, url: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

/**
 * A chip whose label reads `label`, found by its data-view-param attribute so the locator names the
 * URL parameter it is testing rather than a string that could appear in two controls.
 */
const chip = (scope: Page, viewParam: string, label: string) =>
  scope.locator(`button[data-view-param="${viewParam}"]`).filter({ has: scope.locator('span.lbl', { hasText: label }) });

/** The layout menu's trigger label: it reads the arrangement the page is currently showing. */
const trigger = (scope: Page, testId: string) => scope.getByTestId(testId).locator('span.lbl');

/**
 * The chip that opens a filter menu, named by the word on it ('sources', 'types'). Its own count is
 * the number the reopened page has to show again, which is what makes it a control and not a label.
 */
const triggerChip = (scope: Page, label: string) =>
  scope.locator('button.chip').filter({ has: scope.locator('span.lbl', { hasText: label }) });

test.describe('a URL copied from any view reopens the same view (F309.1)', () => {
  test.setTimeout(180_000);

  test('perspective: the address copied after switching to Sources reopens in Sources', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    await page.getByRole('group', { name: 'Graph perspective' })
      .getByRole('button', { name: 'Sources', exact: true }).click();
    const url = await copiedFrom(page, 'perspective', 'sources');

    const reopened = await reopen(context, url);
    // The same control reads as active: the Sources button is pressed, the Statements one is not.
    await expect(reopened.getByRole('group', { name: 'Graph perspective' })
      .getByRole('button', { name: 'Sources', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(reopened.getByRole('group', { name: 'Graph perspective' })
      .getByRole('button', { name: 'Statements', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => param(reopened, 'perspective')).toBe('sources');
    await reopened.close();
  });

  test('layout: the address copied after choosing the hub layout reopens it', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    await page.getByTestId('layout-trigger').click();
    await page.getByTestId('layout-hub').click();
    const url = await copiedFrom(page, 'layout', 'hub');

    const reopened = await reopen(context, url);
    await settled(reopened);
    // The menu's trigger names the arrangement it is showing.
    await expect(trigger(reopened, 'layout-trigger')).toHaveText('hub');
    await expect.poll(() => param(reopened, 'layout')).toBe('hub');
    await reopened.close();
  });

  test('layout: an address naming the map layout keeps it after settle', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The map arrangement is offered only when the fixture states a coordinate.
    await seed(page, { coordinates: true });

    // This is the bug the registry fixed: the page's hand-maintained whitelist did not list 'map',
    // so the address lost it on the first write and the view opened as the free arrangement.
    await page.goto('/?layout=map');
    await settled(page);
    await expect(trigger(page, 'layout-trigger')).toHaveText('map');
    // The writer did not drop it: the address still says what the view is, after the layout ran.
    await expect.poll(() => param(page, 'layout')).toBe('map');
    await page.waitForTimeout(1_000);
    await expect(page).toHaveURL(/[?&]layout=map\b/);

    // And a copy of that address reopens it, through the context's own page rather than a reload.
    const url = page.url();
    const reopened = await reopen(context, url);
    await settled(reopened);
    await expect(trigger(reopened, 'layout-trigger')).toHaveText('map');
    await expect.poll(() => param(reopened, 'layout')).toBe('map');
    await reopened.close();
  });

  test('interactive: the address copied after the toggle reopens the mode', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    await page.getByTestId('interactive-toggle').click();
    await expect(page.getByTestId('interactive-toggle')).toHaveAttribute('aria-pressed', 'true');
    const url = await copiedFrom(page, 'interactive', '1');

    const reopened = await reopen(context, url);
    await settled(reopened);
    await expect(reopened.getByTestId('interactive-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => param(reopened, 'interactive')).toBe('1');
    await reopened.close();
  });

  test('f: the address copied after a filter chip is clicked reopens the filter', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // The confirmed chip is always offered. Every fact in the fixture is confirmed, so the filter
    // dims nothing here — what it is checked for is that the filter travels and comes back.
    const confirmedChip = chip(page, 'f', 'confirmed');
    await expect(confirmedChip).toHaveCount(1);
    await confirmedChip.click();
    const url = await copiedFrom(page, 'f', 'confirmed');

    const reopened = await reopen(context, url);
    await settled(reopened);
    await expect(chip(reopened, 'f', 'confirmed')).toHaveClass(/\bactive\b/);
    await expect.poll(() => param(reopened, 'f')).toBe('confirmed');
    await reopened.close();
  });

  test('src: the address copied after a provenance chip is clicked reopens the filter', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // The provenance filter menu is a popover: its trigger reads the count, its items live in a
    // portal on <body> while it is open.
    await triggerChip(page, 'sources').click();
    // These items carry their title as bare text (no span.lbl), so they are matched on the text.
    const item = page.locator('button[data-view-param="src"]').filter({ hasText: 'Fixture provenance A' });
    await expect(item).toHaveCount(1);
    await item.click();
    const url = await copiedFrom(page, 'src', 'fixture-a');

    const reopened = await reopen(context, url);
    await settled(reopened);
    // The trigger now counts what the filter holds: one of the two provenance records.
    await expect(triggerChip(reopened, 'sources').locator('span.num')).toHaveText('1');
    await expect.poll(() => param(reopened, 'src')).toBe('fixture-a');
    await reopened.close();
  });

  test('types: the address copied after a type chip is clicked reopens the filter', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    // The type filter menu is offered only when a type occurs in the fixture.
    await seed(page, { types: true });

    await triggerChip(page, 'types').click();
    const typeChip = chip(page, 'types', 'Person');
    await expect(typeChip).toHaveCount(1);
    await typeChip.click();
    const url = await copiedFrom(page, 'types', 'urn:kbase:type/Person');

    const reopened = await reopen(context, url);
    await settled(reopened);
    await expect(triggerChip(reopened, 'types').locator('span.num')).toHaveText('1');
    await expect.poll(() => param(reopened, 'types')).toBe('urn:kbase:type/Person');
    await reopened.close();
  });

  test('detail: the address copied after a detail rung is clicked reopens the rung', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // The detail menu's trigger carries the current rung's title (see tests/e2e/detail-rungs.test.ts).
    await page.locator('button.chip[title^="Above logs. Records"]').click();
    await chip(page, 'detail', 'all').click();
    const url = await copiedFrom(page, 'detail', 'all');

    const reopened = await reopen(context, url);
    await settled(reopened);
    // The trigger now names the 'all' rung, and its title is that rung's own title.
    const reopenedTrigger = reopened.locator('button.chip[title^="Everything, including logs"]');
    await expect(reopenedTrigger).toHaveCount(1);
    await expect(reopenedTrigger.locator('span.lbl')).toHaveText('all');
    await expect.poll(() => param(reopened, 'detail')).toBe('all');
    await reopened.close();
  });

  test('a and b: the address copied from the compare layout reopens both compared provenance records', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // The compare arrangement needs two provenance records with facts between them.
    await page.getByTestId('layout-trigger').click();
    await page.getByTestId('layout-compare').click();
    await expect(page.getByTestId('compare-panel')).toBeVisible();

    await page.getByTestId('compare-source-a').selectOption('fixture-a');
    await page.getByTestId('compare-source-b').selectOption('fixture-b');
    const a = await copiedFrom(page, 'a', 'fixture-a');
    await expect.poll(() => param(page, 'b')).toBe('fixture-b');

    const reopened = await reopen(context, a);
    await settled(reopened);
    await expect(reopened.getByTestId('compare-source-a')).toHaveValue('fixture-a');
    await expect(reopened.getByTestId('compare-source-b')).toHaveValue('fixture-b');
    await expect.poll(() => param(reopened, 'a')).toBe('fixture-a');
    await expect.poll(() => param(reopened, 'b')).toBe('fixture-b');
    await reopened.close();
  });

  test('view: the address copied after choosing a saved view reopens it', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page, { savedViews: [{ id: 'view-alpha', name: 'Saved view alpha' }] });

    const select = page.locator('select[data-view-param="view"]');
    await expect(select).toBeVisible();
    await select.selectOption('view-alpha');
    const url = await copiedFrom(page, 'view', 'view-alpha');

    const reopened = await reopen(context, url);
    await settled(reopened);
    await expect(reopened.locator('select[data-view-param="view"]')).toHaveValue('view-alpha');
    await expect.poll(() => param(reopened, 'view')).toBe('view-alpha');
    await reopened.close();
  });

  test('lit: an address naming two entities spotlights them, and keeps them after settle', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);

    // Two entity keys from the fixture, in the form the page uses for entities: 'i:<iri>'
    // (shelly-bridge.svelte.ts setSpotlightKeys — "as the `lit` URL parameter carries it").
    // hall and lamp are two of the three fixture entities that connect to each other.
    const keys = ['i:urn:view-roundtrip-fixture/hall', 'i:urn:view-roundtrip-fixture/lamp'];
    await page.goto(`/?lit=${keys.join(',')}`);
    await settled(page);

    // The spotlight came from the address, and the page says so in markup a test can read.
    await expect(page.locator('[data-spotlit-count]')).toHaveAttribute('data-spotlit-count', '2');
    // The writer did not drop it: the address still names both keys, before and after settle.
    await expect.poll(() => param(page, 'lit'), {
      timeout: 15_000,
      message: 'the address should carry both lit keys once the view has settled',
    }).toBe(keys.join(','));
    await page.waitForTimeout(1_000);
    await expect(page).toHaveURL(/[?&]lit=/);
    await expect.poll(() => param(page, 'lit')).toBe(keys.join(','));
    await expect(page.locator('[data-spotlit-count]')).toHaveAttribute('data-spotlit-count', '2');
  });

  test('lit: an address without lit= spotlights nothing', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page);
    await page.goto('/');
    await settled(page);

    // This is what makes the first test mean something: the count is 0, not merely smaller.
    await expect(page.locator('[data-spotlit-count]')).toHaveAttribute('data-spotlit-count', '0');
    await expect(param(page, 'lit')).resolves.toBeNull();
  });
});
import { expect, type Locator, type Page } from '@playwright/test';
import { clearAllKbs } from './kb-seed';

/**
 * Measurements of what the browser PAINTED, shared by the first-visit visual tests (desktop and
 * mobile). Each answers a question a person looking at the screen would ask: can I see all of it,
 * is something on top of it, can I read it, can I press it.
 */

export const APP = 'http://localhost:5174';

/** The page scrolls sideways when its content is wider than the viewport. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

/** Is the element the topmost thing at its own centre, so a person can see and press it? */
export async function isUncovered(el: Locator): Promise<boolean> {
  return el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && (top === node || node.contains(top));
  });
}

/** WCAG contrast ratio of an element's text against the first opaque background behind it. */
export async function contrast(el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const c = [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const fg = rgb(getComputedStyle(node).color);
    let bg: number[] = [10, 15, 20]; // --bg, when nothing in the chain paints one
    for (let n: Element | null = node; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c.length >= 3 && (c.length < 4 || c[3] > 0.9)) { bg = c; break; }
    }
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
}

/** Boxes of the visible elements that overlap one another by more than a pixel or two. */
export async function overlappingPairs(els: Locator): Promise<number> {
  const boxes = (await els.evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))));
  let pairs = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (dx > 2 && dy > 2) pairs++;
  }
  return pairs;
}

/** A fresh browser opens Getting started, the way a first visit does. */
export async function openGettingStarted(page: Page) {
  await clearAllKbs(page);
  await page.goto(APP);
  await page.getByRole('button', { name: /getting started/i }).click();
  await expect(page.getByRole('group', { name: 'Graph perspective' })).toBeVisible({ timeout: 30_000 });
}

/** A first visit to Review asks to download the 33 MB embedding model over the page; decline it. */
export async function declineModelDownload(page: Page) {
  const download = page.getByRole('dialog').filter({ hasText: /download model/i });
  if (await download.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false)) {
    await download.getByRole('button', { name: 'Not now' }).click();
    await expect(download).toBeHidden();
  }
}

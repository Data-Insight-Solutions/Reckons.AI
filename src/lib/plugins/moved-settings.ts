/**
 * Where a link into an older settings page now leads (F334.4). Links such as `/settings#s-chrome` and
 * `/settings/models#s-claude` are in bookmarks, old notes and the browser extension, so they keep
 * working. Every setting is on /settings now, under the same id wherever it had one.
 */
const RENAMED: Record<string, string> = {
  '#s-status': '#s-choice', '#s-backends': '#s-choice', '#s-preference': '#s-choice', '#s-chrome': '#s-chrome-ai',
  '#s-analyze': '#job-improve', '#s-features': '?for=ai',
};
const OLD_PAGES: Record<string, string> = {
  '/settings/models': '?for=ai', '/settings/integrations': '?by=provider', '/settings/turtle': '?for=shelly',
  '/settings/publishing': '#publishing', '/settings/triple-check': '#triple-check',
};

/** The new address, or null when this one is right as it is. */
export function movedSetting(pathname: string, hash: string): string | null {
  const page = OLD_PAGES[pathname.replace(/\/$/, '')];
  if (RENAMED[hash]) return `/settings${RENAMED[hash]}`;
  return page ? `/settings${hash || page}` : null;
}

/**
 * Where a link into the old single settings page now leads (F334). Links to `/settings#s-claude` and
 * the like are in saved bookmarks, old notes and the browser extension, so they keep working.
 */
const MOVED: Record<string, string> = {
  's-status': '/settings/models', 's-backends': '/settings/models', 's-chrome': '/settings/models#s-chrome-ai',
  's-analyze': '/settings/plugins#ai-jobs',
  ...Object.fromEntries(['claude', 'openai', 'gemini', 'openrouter', 'ollama', 'wasm'].map((id) => [`s-${id}`, `/settings/models#s-${id}`])),
  ...Object.fromEntries(['mistral', 'meshy', 'google'].map((id) => [`s-${id}`, `/settings/integrations#s-${id}`])),
};
const MOVED_FROM_CONNECTIONS: Record<string, string> = {
  's-models': '/settings/models#s-models', 's-features': '/settings/plugins#ai-jobs', 's-preference': '/settings/models',
};

export function movedSetting(pathname: string, hash: string): string | null {
  const table = pathname.replace(/\/$/, '') === '/settings/integrations' ? MOVED_FROM_CONNECTIONS : MOVED;
  return table[hash.replace(/^#/, '')] ?? null;
}

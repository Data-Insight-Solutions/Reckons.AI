/**
 * The default Gemini model, in one place (the app and the browser extension both import it).
 *
 * Google shut `gemini-2.0-flash` down on 2026-06-01 (ai.google.dev/gemini-api/docs/deprecations), and
 * it was written out in a dozen fallbacks, so every person on the default got a failed call.
 * `gemini-3.5-flash` answered a real generateContent call on 2026-12-28.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash';

/** Shut down by Google: a saved setting naming one of these can only fail. */
const RETIRED_GEMINI = /^gemini-2\.0-flash(-lite)?(-001)?$/;

/** The model to call for a saved or configured name: a retired or empty one becomes the default. Pure. */
export function currentGeminiModel(saved: string | undefined | null): string {
  const m = saved?.trim();
  return !m || RETIRED_GEMINI.test(m) ? DEFAULT_GEMINI_MODEL : m;
}

/**
 * What each installed Ollama model says about itself: size, precision and license (F334.2). Read from
 * the server, never from a table of ours, because a person can install anything. Runs no model.
 */
import { textModels } from './ollama-setup';

export type OllamaModelFacts = { name: string; details: string };

/** The first line of a license that names it. Files start with blank lines and centered titles. */
export function licenseName(license: unknown): string {
  const lines = String(license ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return 'license not stated';
  const name = lines[0].replace(/^#+\s*/, '');
  return (/license|terms|agreement/i.test(name) ? name : `${name} license`).slice(0, 80);
}

const post = async (url: string, body: unknown) => (await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(4000) })).json();

/** Null when the server does not answer. A model it cannot describe is still listed. */
export async function describeOllamaModels(baseUrl: string): Promise<OllamaModelFacts[] | null> {
  const base = baseUrl.replace(/\/+$/, '');
  let models;
  try {
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    models = textModels(await r.json());
  } catch { return null; }
  return Promise.all(models.map(async (m) => {
    const size = m.bytes ? `${(m.bytes / 1e9).toFixed(1)} GB on the disk` : '';
    try {
      const d = await post(`${base}/api/show`, { model: m.name });
      return { name: m.name, details: [d.details?.family && `${d.details.family} family`, d.details?.parameter_size, d.details?.quantization_level, size, licenseName(d.license)].filter(Boolean).join(', ') };
    } catch { return { name: m.name, details: size || 'no details' }; }
  }));
}

import { describe, it, expect, vi, beforeEach } from 'vitest';

const ollamaChatMock = vi.fn();

vi.mock('../ollama-client.js', () => ({
  ollamaChat: (...args: unknown[]) => ollamaChatMock(...args),
}));

import {
  extractSvg,
  validateSvg,
  svgToDataUrl,
  generateSvg,
  SVG_SYSTEM_PROMPT,
  SVG_DIAGRAM_SYSTEM_PROMPT,
  MAX_SVG_BYTES,
} from '../generate-svg.js';

beforeEach(() => {
  ollamaChatMock.mockReset();
});

const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><circle cx="64" cy="64" r="40" fill="#2E7D32"/></svg>';

describe('SVG_SYSTEM_PROMPT', () => {
  it('carries the ethics preamble and the one-root-svg / no-script rules', () => {
    expect(SVG_SYSTEM_PROMPT).toContain('CONTENT ETHICS');
    expect(SVG_SYSTEM_PROMPT).toMatch(/one root <svg>/i);
    expect(SVG_SYSTEM_PROMPT).toMatch(/NO <script>/);
  });
});

describe('extractSvg', () => {
  it('returns the svg unchanged when already clean', () => {
    expect(extractSvg(GOOD)).toBe(GOOD);
  });
  it('strips markdown fences and surrounding prose', () => {
    const raw = 'Here is your icon:\n```svg\n' + GOOD + '\n```\nHope you like it!';
    expect(extractSvg(raw)).toBe(GOOD);
  });
  it('trims to the first <svg> and last </svg>', () => {
    const raw = 'junk <svg viewBox="0 0 1 1"><rect/></svg> trailing </svg> noise';
    const out = extractSvg(raw);
    expect(out.startsWith('<svg')).toBe(true);
    expect(out.endsWith('</svg>')).toBe(true);
  });
  it('returns empty string when there is no svg', () => {
    expect(extractSvg('no vector here')).toBe('');
    expect(extractSvg('')).toBe('');
  });
});

describe('validateSvg', () => {
  it('accepts a well-formed, safe svg', () => {
    const v = validateSvg(GOOD);
    expect(v.valid).toBe(true);
    expect(v.issues).toEqual([]);
    expect(v.elementCount).toBeGreaterThanOrEqual(2);
  });

  it('rejects empty input', () => {
    expect(validateSvg('').valid).toBe(false);
    expect(validateSvg('   ').valid).toBe(false);
  });

  it('rejects a non-svg root', () => {
    const v = validateSvg('<div>hi</div>');
    expect(v.valid).toBe(false);
    expect(v.issues.join(' ')).toMatch(/root <svg>/);
  });

  it('rejects a missing viewBox and size', () => {
    const v = validateSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(v.valid).toBe(false);
    expect(v.issues.join(' ')).toMatch(/viewBox/);
  });

  it('rejects <script>', () => {
    const bad = '<svg viewBox="0 0 1 1" width="1" height="1"><script>alert(1)</script></svg>';
    expect(validateSvg(bad).valid).toBe(false);
    expect(validateSvg(bad).issues.join(' ')).toMatch(/script/);
  });

  it('rejects an inline event handler', () => {
    const bad = '<svg viewBox="0 0 1 1" width="1" height="1"><rect onload="x()"/></svg>';
    expect(validateSvg(bad).issues.join(' ')).toMatch(/event handler/);
  });

  it('rejects an external href and a raster <image>', () => {
    const extHref = '<svg viewBox="0 0 1 1" width="1" height="1"><a href="https://evil.test"><rect/></a></svg>';
    expect(validateSvg(extHref).issues.join(' ')).toMatch(/external/);
    const img = '<svg viewBox="0 0 1 1" width="1" height="1"><image href="x.png"/></svg>';
    expect(validateSvg(img).issues.join(' ')).toMatch(/image|external/);
  });

  it('allows an internal url(#id) reference', () => {
    const ok =
      '<svg viewBox="0 0 1 1" width="1" height="1"><defs><linearGradient id="g"/></defs><rect fill="url(#g)"/></svg>';
    expect(validateSvg(ok).valid).toBe(true);
  });

  it('rejects oversize output', () => {
    const huge = '<svg viewBox="0 0 1 1" width="1" height="1">' + '<rect/>'.repeat(5000) + '</svg>';
    const v = validateSvg(huge);
    expect(v.bytes).toBeGreaterThan(MAX_SVG_BYTES);
    expect(v.valid).toBe(false);
    expect(v.issues.join(' ')).toMatch(/too large/);
  });

  it('honors a custom maxBytes (diagrams get a higher ceiling)', () => {
    const mid = '<svg viewBox="0 0 1 1" width="1" height="1">' + '<rect/>'.repeat(5000) + '</svg>';
    expect(validateSvg(mid).valid).toBe(false); // over the icon ceiling
    expect(validateSvg(mid, 48_000).valid).toBe(true); // under the diagram ceiling
  });

  it('flags more than one root <svg>', () => {
    const two = GOOD + GOOD;
    // extractSvg would collapse these; validate the raw concatenation directly
    expect(validateSvg(two).issues.join(' ')).toMatch(/more than one/);
  });
});

describe('svgToDataUrl', () => {
  it('produces a base64 image/svg+xml data URL that round-trips to the SVG', () => {
    const url = svgToDataUrl(GOOD);
    expect(url).toMatch(/^data:image\/svg\+xml;base64,/);
    const decoded = Buffer.from(url.split(',')[1], 'base64').toString('utf8');
    expect(decoded).toBe(GOOD);
  });
});

describe('generateSvg', () => {
  it('returns a valid result and an icon2d proposal when an entity is named', async () => {
    ollamaChatMock.mockResolvedValueOnce('```svg\n' + GOOD + '\n```');
    const r = await generateSvg({ prompt: 'a green node', entity: 'urn:kbase:concept/alpha' }, 'FACTS: alpha is green');
    expect(r.validation.valid).toBe(true);
    expect(r.svg).toBe(GOOD);
    expect(r.slug).toBe('alpha');
    expect(r.proposal).toBeDefined();
    expect(r.proposal?.predicate).toBe('urn:kbase:predicate/icon2d');
    // The valid SVG rides inline as a self-contained data URL (F58.4 preview channel),
    // and decodes back to exactly the generated markup.
    expect(r.proposal?.object).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(Buffer.from(r.proposal!.object.split(',')[1], 'base64').toString('utf8')).toBe(GOOD);
    // the suggested file path is preserved in the note for the human who accepts it
    expect(r.proposal?.note).toContain('/svg/alpha.svg');
    expect(r.proposal?.agent).toBe('qwen4-svg');
    // thinking disabled + budget raised
    expect(ollamaChatMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ think: false, options: expect.objectContaining({ num_predict: 4000 }) }),
    );
  });

  it('omits the proposal when no entity is named', async () => {
    ollamaChatMock.mockResolvedValueOnce(GOOD);
    const r = await generateSvg({ prompt: 'a lone icon' }, '');
    expect(r.proposal).toBeUndefined();
    expect(r.slug).toBe('a-lone-icon');
  });

  it('falls back to the file-path object when the SVG is invalid even after a retry', async () => {
    const bad = '<svg><script>x</script></svg>'; // no viewBox + script, invalid both tries
    ollamaChatMock.mockResolvedValueOnce(bad).mockResolvedValueOnce(bad);
    const r = await generateSvg({ prompt: 'broken', entity: 'urn:kbase:concept/alpha' }, '');
    expect(r.validation.valid).toBe(false);
    expect(r.proposal).toBeDefined();
    expect(r.proposal?.object).toBe('/svg/alpha.svg'); // no inline data URL for a broken asset
  });

  it('retries once when the first output is invalid and keeps the better result', async () => {
    ollamaChatMock
      .mockResolvedValueOnce('<svg><script>bad</script></svg>') // invalid: script + no viewBox
      .mockResolvedValueOnce(GOOD);
    const r = await generateSvg({ prompt: 'retry me' }, '');
    expect(ollamaChatMock).toHaveBeenCalledTimes(2);
    expect(r.validation.valid).toBe(true);
    expect(r.svg).toBe(GOOD);
  });

  it('diagram mode uses the diagram prompt, a bigger budget, and emits no proposal even with an entity', async () => {
    ollamaChatMock.mockResolvedValueOnce(GOOD);
    const r = await generateSvg(
      { prompt: 'draw it', entity: 'urn:kbase:concept/alpha', mode: 'diagram' },
      'alpha -> beta; beta -> gamma',
    );
    expect(r.validation.valid).toBe(true);
    expect(r.proposal).toBeUndefined(); // diagram placement is an open question
    const [messages, opts] = ollamaChatMock.mock.calls[0];
    expect((messages as Array<{ content: string }>)[0].content).toBe(SVG_DIAGRAM_SYSTEM_PROMPT);
    expect((opts as { options: { num_predict: number } }).options.num_predict).toBe(6000);
  });
});

describe('SVG_DIAGRAM_SYSTEM_PROMPT', () => {
  it('carries the ethics preamble, the node-link instruction, and the same safety clause', () => {
    expect(SVG_DIAGRAM_SYSTEM_PROMPT).toContain('CONTENT ETHICS');
    expect(SVG_DIAGRAM_SYSTEM_PROMPT).toMatch(/node-link diagram/i);
    expect(SVG_DIAGRAM_SYSTEM_PROMPT).toMatch(/NO <script>/);
    expect(SVG_DIAGRAM_SYSTEM_PROMPT).toMatch(/never invent nodes or edges/i);
  });
});
